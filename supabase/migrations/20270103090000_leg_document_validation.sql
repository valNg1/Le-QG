-- LEG-0020 lot 3: one validation authority for every write path (Data API, RPC, merge results).
-- Isolated recipe only until explicit migration / GO PROD. No real data is touched by this file.
-- Rollback: supabase/rollback/20270103090000_leg_document_validation.down.sql (tested, see
-- tests/supabase-uat/migration.test.cjs).
--
-- Why: before this file the size, nesting and field-name limits lived only inside the RPC, and only
-- on the patch, so a direct Data API write or a series of merges could persist a document that the
-- RPC would have refused. The limits now apply to the FINAL persisted document, whatever wrote it.
-- Everything stays SECURITY INVOKER: RLS, column grants and the auth.uid() owner are untouched.

-- 1. The single, pure validator. Returns NULL when the document is acceptable, otherwise a short code.
--    Limits: a JSON object, at most 256 KiB as text, containers nested at most 16 levels below the root,
--    and no field named __proto__, constructor or prototype at any depth (arrays included).
--    The cheap size test runs first so that an oversized document is never traversed.
create function public.leg_document_payload_error(payload jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when pg_catalog.jsonb_typeof(payload) is distinct from 'object' then 'not_object'
    when pg_catalog.octet_length(payload::text) > 262144 then 'too_large'
    when pg_catalog.jsonb_path_exists(payload, 'strict $.**{17 to last} ? (@.type() == "object" || @.type() == "array")') then 'too_deep'
    when pg_catalog.jsonb_path_exists(payload, '$.**."__proto__"')
      or pg_catalog.jsonb_path_exists(payload, '$.**."constructor"')
      or pg_catalog.jsonb_path_exists(payload, '$.**."prototype"') then 'forbidden_name'
    else null
  end
$$;

-- 2. The trigger is what every write path goes through, after any merge has produced the final value.
--    Its messages never contain the document, so neither the client error nor the server log carries data.
create function leg_private.guard_document_payload() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_error text := public.leg_document_payload_error(new.payload);
begin
  if v_error = 'too_large' then
    raise exception 'document too large' using errcode = '54000';
  elsif v_error = 'too_deep' then
    raise exception 'document nesting too deep' using errcode = '54001';
  elsif v_error = 'forbidden_name' then
    raise exception 'invalid field name' using errcode = '22023';
  elsif v_error is not null then
    raise exception 'payload must be a JSON object' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function leg_private.guard_document_payload() from public, anon, authenticated;

create trigger leg_documents_payload_guard before insert or update of payload on public.leg_documents
for each row execute function leg_private.guard_document_payload();

-- 3. Backstop that holds even if the trigger were ever disabled or dropped by mistake.
alter table public.leg_documents
  add constraint leg_documents_payload_valid check (public.leg_document_payload_error(payload) is null);

-- 4. Merge helper: same Firestore set(..., {merge:true}) result as before, computed in one pass instead of
--    one full copy of the document per key, and bounded on its own because it is callable by any
--    authenticated user as an RPC. Objects merge recursively, every other value replaces the old one.
create or replace function public.leg_jsonb_merge(base jsonb, patch jsonb, depth integer default 0)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_base jsonb;
begin
  if depth > 16 then
    raise exception 'document nesting too deep' using errcode = '54001';
  end if;
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'merge patch must be a JSON object' using errcode = '22023';
  end if;
  if depth = 0 and (pg_catalog.octet_length(patch::text) > 262144 or pg_catalog.octet_length(coalesce(base, 'null'::jsonb)::text) > 262144) then
    raise exception 'document too large' using errcode = '54000';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(patch) as f(name) where f.name in ('__proto__', 'constructor', 'prototype')) then
    raise exception 'invalid field name' using errcode = '22023';
  end if;
  v_base := case when jsonb_typeof(base) = 'object' then base else '{}'::jsonb end;
  return v_base || coalesce((
    select pg_catalog.jsonb_object_agg(
      e.key,
      case when jsonb_typeof(e.value) = 'object'
        then public.leg_jsonb_merge(case when jsonb_typeof(v_base -> e.key) = 'object' then v_base -> e.key else '{}'::jsonb end, e.value, depth + 1)
        else e.value end)
    from pg_catalog.jsonb_each(patch) as e
  ), '{}'::jsonb);
end;
$$;

-- 5. The batch RPC no longer carries its own copy of the document limits: the patch is bounded by the merge
--    helper and every resulting document by the trigger above, in the same transaction (all-or-nothing).
create or replace function public.leg_apply_documents(ops jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_op jsonb;
  v_kind text;
  v_key text;
  v_payload jsonb;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(ops) is distinct from 'array' then
    raise exception 'ops must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(ops) < 1 or jsonb_array_length(ops) > 50 then
    raise exception 'between 1 and 50 operations are required' using errcode = '54000';
  end if;
  if pg_catalog.octet_length(ops::text) > 1048576 then
    raise exception 'operation list too large' using errcode = '54000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('leg_documents:' || v_uid::text, 0));

  for v_op in select value from pg_catalog.jsonb_array_elements(ops) loop
    if jsonb_typeof(v_op) is distinct from 'object' then
      raise exception 'each operation must be a JSON object' using errcode = '22023';
    end if;
    if exists (select 1 from pg_catalog.jsonb_object_keys(v_op) as f(name) where f.name not in ('op', 'key', 'payload')) then
      raise exception 'unknown operation field' using errcode = '22023';
    end if;
    v_kind := v_op ->> 'op';
    v_key := v_op ->> 'key';
    if v_kind is null or v_kind not in ('set', 'merge', 'delete') then
      raise exception 'unknown operation' using errcode = '22023';
    end if;
    if v_key is null or v_key !~ '^[A-Za-z0-9._:-]{1,255}$' then
      raise exception 'invalid document key' using errcode = '22023';
    end if;

    if v_kind = 'delete' then
      if v_op ? 'payload' then
        raise exception 'delete takes no payload' using errcode = '22023';
      end if;
      delete from public.leg_documents d where d.owner_id = v_uid and d.document_key = v_key;
    else
      v_payload := v_op -> 'payload';
      if jsonb_typeof(v_payload) is distinct from 'object' then
        raise exception 'payload must be a JSON object' using errcode = '22023';
      end if;
      if v_kind = 'set' then
        insert into public.leg_documents (owner_id, document_key, payload)
        values (v_uid, v_key, v_payload)
        on conflict (owner_id, document_key) do update set payload = excluded.payload;
      else
        insert into public.leg_documents (owner_id, document_key, payload)
        values (v_uid, v_key, public.leg_jsonb_merge('{}'::jsonb, v_payload))
        on conflict (owner_id, document_key)
        do update set payload = public.leg_jsonb_merge(public.leg_documents.payload, v_payload);
      end if;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- 6. Explicit execution rights. Nothing is callable by anon or by the default PUBLIC role.
revoke all on function public.leg_document_payload_error(jsonb) from public, anon, authenticated;
revoke all on function public.leg_jsonb_merge(jsonb, jsonb, integer) from public, anon, authenticated;
revoke all on function public.leg_apply_documents(jsonb) from public, anon, authenticated;
grant execute on function public.leg_document_payload_error(jsonb) to authenticated;
grant execute on function public.leg_jsonb_merge(jsonb, jsonb, integer) to authenticated;
grant execute on function public.leg_apply_documents(jsonb) to authenticated;
