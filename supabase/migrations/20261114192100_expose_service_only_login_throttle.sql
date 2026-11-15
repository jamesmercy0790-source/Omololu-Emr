create table if not exists public.auth_login_attempts (
  throttle_key text primary key,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.auth_login_attempts enable row level security;
revoke all on public.auth_login_attempts from public, anon, authenticated;
grant all on public.auth_login_attempts to service_role;
create or replace function public.record_login_attempt(p_key text, p_action text)
returns table(is_locked boolean, attempts integer, lock_until timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare v_attempts integer := 0; v_locked_until timestamptz := null;
begin
  if p_action = 'success' then
    delete from public.auth_login_attempts where throttle_key = p_key;
  elsif p_action = 'failure' then
    insert into public.auth_login_attempts(throttle_key, failed_attempts, locked_until, updated_at)
    values (p_key, 1, null, pg_catalog.now())
    on conflict (throttle_key) do update
      set failed_attempts = case when public.auth_login_attempts.locked_until is not null and public.auth_login_attempts.locked_until <= pg_catalog.now() then 1 else public.auth_login_attempts.failed_attempts + 1 end,
      locked_until = case when (case when public.auth_login_attempts.locked_until is not null and public.auth_login_attempts.locked_until <= pg_catalog.now() then 1 else public.auth_login_attempts.failed_attempts + 1 end) >= 5 then pg_catalog.now() + interval '3 hours' else public.auth_login_attempts.locked_until end,
      updated_at = pg_catalog.now();
  end if;
  select coalesce(a.failed_attempts,0),a.locked_until into v_attempts,v_locked_until from public.auth_login_attempts a where a.throttle_key=p_key;
  return query select (v_locked_until is not null and v_locked_until>pg_catalog.now()),v_attempts,v_locked_until;
end $$;
revoke all on function public.record_login_attempt(text,text) from public,anon,authenticated;
grant execute on function public.record_login_attempt(text,text) to service_role;
