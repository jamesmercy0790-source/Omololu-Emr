alter table public.appointments add column if not exists appointment_window tstzrange;

create or replace function public.set_appointment_window()
returns trigger language plpgsql set search_path='' as $fn$
begin
  new.appointment_window := pg_catalog.tstzrange(
    new.scheduled_at,
    new.scheduled_at + pg_catalog.make_interval(mins => new.duration_minutes),
    '[)'
  );
  return new;
end;
$fn$;

drop trigger if exists set_appointment_window on public.appointments;
create trigger set_appointment_window
before insert or update of scheduled_at,duration_minutes,status on public.appointments
for each row execute function public.set_appointment_window();

update public.appointments
set appointment_window = pg_catalog.tstzrange(
  scheduled_at,
  scheduled_at + pg_catalog.make_interval(mins => duration_minutes),
  '[)'
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname='appointments_no_overlapping_active_slots' and conrelid='public.appointments'::regclass) then
    alter table public.appointments
      add constraint appointments_no_overlapping_active_slots
      exclude using gist (appointment_window with &&)
      where (status not in ('cancelled','no_show'));
  end if;
end $$;
