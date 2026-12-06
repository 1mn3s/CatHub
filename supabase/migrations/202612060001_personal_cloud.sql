-- CatHub personal sync. No notes, passwords or admin keys belong in this file.
-- Access is denied until an administrator adds the intended Auth user to the allowlist.
begin;

create schema if not exists cathub_private;
revoke all on schema cathub_private from public, anon, authenticated;
create table if not exists cathub_private.cloud_owners (
  owner_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on cathub_private.cloud_owners from public, anon, authenticated;

create table if not exists public.cathub_cloud_vaults (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  keyring jsonb,
  revision bigint not null default 0 check (revision >= 0)
);
create table if not exists public.cathub_cloud_items (
  owner_id uuid not null references public.cathub_cloud_vaults(owner_id) on delete cascade,
  entity_id text not null check (entity_id ~ '^[a-zA-Z0-9_-]{4,80}$'),
  ciphertext jsonb not null,
  primary key (owner_id, entity_id)
);
create table if not exists cathub_private.cloud_history (
  owner_id uuid not null references public.cathub_cloud_vaults(owner_id) on delete cascade,
  entity_id text not null,
  revision bigint not null,
  ciphertext jsonb not null,
  primary key (owner_id, entity_id, revision)
);
alter table public.cathub_cloud_vaults enable row level security;
alter table public.cathub_cloud_items enable row level security;
alter table cathub_private.cloud_owners enable row level security;
alter table cathub_private.cloud_history enable row level security;
revoke all on public.cathub_cloud_vaults, public.cathub_cloud_items from public, anon, authenticated;
revoke all on cathub_private.cloud_history from public, anon, authenticated;
-- No direct table grants: authenticated access goes through the allowlisted RPCs below.
drop policy if exists cathub_cloud_owner_read on public.cathub_cloud_vaults;
create policy cathub_cloud_owner_read on public.cathub_cloud_vaults
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists cathub_cloud_owner_read on public.cathub_cloud_items;
create policy cathub_cloud_owner_read on public.cathub_cloud_items
  for select to authenticated using (owner_id = (select auth.uid()));

create or replace function cathub_private.require_cloud_owner() returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists (select 1 from cathub_private.cloud_owners where owner_id = actor) then
    raise exception 'Personal cloud access denied' using errcode = '42501';
  end if;
  return actor;
end $$;
revoke all on function cathub_private.require_cloud_owner() from public, anon, authenticated;

create or replace function public.cathub_cloud_open() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := cathub_private.require_cloud_owner(); result jsonb;
begin
  insert into public.cathub_cloud_vaults(owner_id) values (actor) on conflict do nothing;
  select jsonb_build_object('revision', revision, 'keyring', keyring) into result
    from public.cathub_cloud_vaults where owner_id = actor;
  return result;
end $$;

create or replace function public.cathub_cloud_initialize(p_keyring jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := cathub_private.require_cloud_owner(); result jsonb;
begin
  if p_keyring is null or jsonb_typeof(p_keyring) <> 'object' or
    p_keyring->>'format' is distinct from 'cathub-offline-encrypted' or octet_length(p_keyring::text) > 20000 then
    raise exception 'Invalid encrypted keyring' using errcode = '22023';
  end if;
  insert into public.cathub_cloud_vaults(owner_id) values (actor) on conflict do nothing;
  perform 1 from public.cathub_cloud_vaults where owner_id = actor for update;
  update public.cathub_cloud_vaults set keyring = p_keyring where owner_id = actor and keyring is null;
  select jsonb_build_object('revision', revision, 'keyring', keyring) into result
    from public.cathub_cloud_vaults where owner_id = actor;
  return result;
end $$;

create or replace function public.cathub_cloud_pull(p_revision bigint, p_after text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := cathub_private.require_cloud_owner(); current_revision bigint;
  records jsonb; last_id text;
begin
  select revision into current_revision from public.cathub_cloud_vaults where owner_id = actor for share;
  if current_revision is null or current_revision is distinct from p_revision then
    raise exception 'Cloud changed; retry sync' using errcode = '40001';
  end if;
  if p_after is null then raise exception 'Invalid cursor' using errcode = '22023'; end if;
  with candidates as (
    select entity_id, ciphertext from public.cathub_cloud_items
      where owner_id = actor and entity_id > p_after order by entity_id limit 100
  ), bounded as (
    select *, sum(octet_length(ciphertext::text) + 200) over (order by entity_id) as bytes from candidates
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', entity_id, 'ciphertext', ciphertext) order by entity_id), '[]'::jsonb), max(entity_id)
    into records, last_id from bounded where bytes <= 24 * 1024 * 1024;
  return jsonb_build_object('items', records, 'more', exists (
    select 1 from public.cathub_cloud_items where owner_id = actor and entity_id > coalesce(last_id, p_after)
  ));
end $$;

create or replace function public.cathub_cloud_push(p_revision bigint, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := cathub_private.require_cloud_owner(); current_revision bigint; item jsonb;
begin
  select revision into current_revision from public.cathub_cloud_vaults
    where owner_id = actor and keyring is not null for update;
  if current_revision is null or current_revision is distinct from p_revision then
    raise exception 'Cloud changed; retry sync' using errcode = '40001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 100 or octet_length(p_items::text) > 32 * 1024 * 1024 then
    raise exception 'Batch too large' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if item->>'id' is null or item->>'id' !~ '^[a-zA-Z0-9_-]{4,80}$' or
      jsonb_typeof(item->'ciphertext') is distinct from 'object' or
      item->'ciphertext'->>'v' is distinct from '1' or
      length(coalesce(item->'ciphertext'->>'iv', '')) <> 16 or
      length(coalesce(item->'ciphertext'->>'tag', '')) <> 24 or
      length(coalesce(item->'ciphertext'->>'data', '')) < 4 or
      octet_length((item->'ciphertext')::text) > 16 * 1024 * 1024 then
      raise exception 'Invalid encrypted record' using errcode = '22023';
    end if;
    insert into cathub_private.cloud_history(owner_id, entity_id, revision, ciphertext)
      select owner_id, entity_id, current_revision, ciphertext from public.cathub_cloud_items
      where owner_id = actor and entity_id = item->>'id' on conflict do nothing;
    insert into public.cathub_cloud_items(owner_id, entity_id, ciphertext)
      values (actor, item->>'id', item->'ciphertext')
      on conflict (owner_id, entity_id) do update set ciphertext = excluded.ciphertext;
    delete from cathub_private.cloud_history h where h.owner_id = actor and h.entity_id = item->>'id'
      and h.revision not in (select revision from cathub_private.cloud_history
        where owner_id = actor and entity_id = item->>'id' order by revision desc limit 30);
  end loop;
  -- Even an empty push checks the snapshot without changing its version.
  if jsonb_array_length(p_items) > 0 then
    current_revision := current_revision + 1;
    update public.cathub_cloud_vaults set revision = current_revision where owner_id = actor;
  end if;
  return jsonb_build_object('revision', current_revision);
end $$;

revoke all on function public.cathub_cloud_open() from public, anon;
revoke all on function public.cathub_cloud_initialize(jsonb) from public, anon;
revoke all on function public.cathub_cloud_pull(bigint, text) from public, anon;
revoke all on function public.cathub_cloud_push(bigint, jsonb) from public, anon;
grant execute on function public.cathub_cloud_open() to authenticated;
grant execute on function public.cathub_cloud_initialize(jsonb) to authenticated;
grant execute on function public.cathub_cloud_pull(bigint, text) to authenticated;
grant execute on function public.cathub_cloud_push(bigint, jsonb) to authenticated;
commit;
