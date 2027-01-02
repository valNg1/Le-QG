-- LEG-0020: isolated recipe only until explicit migration/GO PROD.
-- Client data remains owner scoped. This is not a migration of real Firebase records.
create schema if not exists leg_private;
revoke all on schema leg_private from public, anon, authenticated;

create table public.leg_profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 150),
  avatar text check (avatar is null or char_length(avatar) <= 64),
  onboarding_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.leg_documents (
  owner_id uuid not null references auth.users(id) on delete cascade,
  document_key text not null check (document_key ~ '^[A-Za-z0-9._:-]{1,255}$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, document_key)
);

-- Server-only identity crosswalk; never infer or permit linking from client email.
create table leg_private.legacy_identity_map (
  firebase_uid text primary key check (char_length(firebase_uid) between 1 and 128),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  mapped_at timestamptz not null default now()
);
revoke all on table leg_private.legacy_identity_map from public, anon, authenticated;
alter table leg_private.legacy_identity_map enable row level security;

-- No client-controlled timestamps or owner/key movement.
create function leg_private.guard_document_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id or new.document_key is distinct from old.document_key then
    raise exception 'document identity is immutable' using errcode = '23514';
  end if;
  new.created_at := old.created_at;
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
create trigger leg_documents_guard before update on public.leg_documents
for each row execute function leg_private.guard_document_update();

create function leg_private.guard_profile_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'profile identity is immutable' using errcode = '23514';
  end if;
  new.created_at := old.created_at;
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
create trigger leg_profiles_guard before update on public.leg_profiles
for each row execute function leg_private.guard_profile_update();
revoke execute on function leg_private.guard_document_update() from public, anon, authenticated;
revoke execute on function leg_private.guard_profile_update() from public, anon, authenticated;

alter table public.leg_documents enable row level security;
alter table public.leg_profiles enable row level security;
revoke all on public.leg_documents, public.leg_profiles from public, anon, authenticated;

-- Explicit Data API privileges. RLS below restricts rows regardless of client filters.
grant select, delete on public.leg_documents to authenticated;
grant insert (owner_id, document_key, payload), update (owner_id, document_key, payload) on public.leg_documents to authenticated;
grant select on public.leg_profiles to authenticated;
grant insert (owner_id, display_name, avatar, onboarding_complete), update (display_name, avatar, onboarding_complete) on public.leg_profiles to authenticated;

create policy leg_documents_select on public.leg_documents for select to authenticated using ((select auth.uid()) = owner_id);
create policy leg_documents_insert on public.leg_documents for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy leg_documents_update on public.leg_documents for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy leg_documents_delete on public.leg_documents for delete to authenticated using ((select auth.uid()) = owner_id);
create policy leg_profiles_select on public.leg_profiles for select to authenticated using ((select auth.uid()) = owner_id);
create policy leg_profiles_insert on public.leg_profiles for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy leg_profiles_update on public.leg_profiles for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
