create policy deny_client_access_auth_login_attempts on public.auth_login_attempts
  for all to anon, authenticated using (false) with check (false);
create policy deny_client_access_staff_sessions on public.staff_sessions
  for all to anon, authenticated using (false) with check (false);
create index if not exists staff_sessions_staff_id_idx on public.staff_sessions(staff_id);