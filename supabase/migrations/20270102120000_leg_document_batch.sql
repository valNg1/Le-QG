-- LEG-0020 lot 2: atomic multi-document writes with the Firestore "set / merge / delete" semantics.
-- Isolated recipe only until explicit migration / GO PROD. No real data is touched by this file.
--
-- Security model: SECURITY INVOKER everywhere. The caller keeps the `authenticated` role, so the
-- RLS policies and column grants of 20270102075352_leg_personal_store.sql still apply to every
-- statement. The owner is never a parameter: it is always auth.uid().

-- 1. Byte-wise key ordering. Prefix ranges (startAt/endAt) and keyset paging must not depend on the
--    locale of the database server. Keys are ASCII only (see the check constraint).
alter table public.leg_documents alter column document_key type text collate "C";

-- 2. Pure helper: Firestore set(..., {merge:true}) semantics on JSON objects.
--    Objects are merged recursively, every other value (arrays, scalars, null) replaces the old one.
--    Keys that could poison a JavaScript consumer are refused. Depth is bounded.
create function public.leg_jsonb_merge(base jsonb, patch jsonb, depth integer default 0)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v jsonb;
  result jsonb;
begin
  if depth > 16 then
    raise exception 'document nesting too deep' using errcode = '54001';
  end if;
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'merge patch must be a JSON object' using errcode = '22023';
  end if;
  result := case when jsonb_typeof(base) = 'object' then base else '{}'::jsonb end;
  for k, v in select e.key, e.value from pg_catalog.jsonb_each(patch) as e loop
    if k in ('__proto__', 'constructor', 'prototype') then
      raise exception 'invalid field name' using errcode = '22023';
    end if;
    if jsonb_typeof(v) = 'object' and jsonb_typeof(result -> k) = 'object' then
      result := pg_catalog.jsonb_set(result, array[k], public.leg_jsonb_merge(result -> k, v, depth + 1), true);
    elsif jsonb_typeof(v) = 'object' then
      result := pg_catalog.jsonb_set(result, array[k], public.leg_jsonb_merge('{}'::jsonb, v, depth + 1), true);
    else
      result := pg_catalog.jsonb_set(result, array[k], v, true);
    end if;
  end loop;
  return result;
end;
$$;

-- 3. One call = one transaction = all-or-nothing. Bounded, validated, owner = auth.uid().
--    ops: [{"op":"set"|"merge"|"delete","key":"...","payload":{...}}, ...], 1 to 50 entries.
create function public.leg_apply_documents(ops jsonb)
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

  -- Serialise the writers of one account (merge is a read-modify-write). Different accounts never wait
  -- for each other, and a fixed lock order makes deadlocks between two batches impossible.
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
      if pg_catalog.octet_length(v_payload::text) > 262144 then
        raise exception 'document too large' using errcode = '54000';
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

-- 4. Explicit execution rights. Nothing is callable by anon or by the default PUBLIC role.
revoke all on function public.leg_jsonb_merge(jsonb, jsonb, integer) from public, anon, authenticated;
revoke all on function public.leg_apply_documents(jsonb) from public, anon, authenticated;
grant execute on function public.leg_jsonb_merge(jsonb, jsonb, integer) to authenticated;
grant execute on function public.leg_apply_documents(jsonb) to authenticated;
