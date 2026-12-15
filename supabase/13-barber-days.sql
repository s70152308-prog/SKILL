-- =====================================================================
--  SKILL BARBERS — выходные и особые дни мастера
--  В журнале нажмите на имя мастера:
--   • «Мастера сегодня нет» (отменить рабочий день) — на сайте к нему
--     нельзя записаться на этот день;
--   • изменить рабочее время на один день;
--   • добавить или убрать рабочие дни (например, отпуск).
--  Запустить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- =====================================================================

create table if not exists public.barber_days (
  barber_id  text not null references public.barbers (id) on delete cascade,
  day        date not null,
  off        boolean not null default true,
  start_time time,
  end_time   time,
  note       text,
  primary key (barber_id, day),
  check (off or (start_time is not null and end_time is not null and start_time < end_time))
);
alter table public.barber_days enable row level security;
drop policy if exists "barber_days: сотрудники видят"   on public.barber_days;
drop policy if exists "barber_days: владелец меняет"    on public.barber_days;
create policy "barber_days: сотрудники видят" on public.barber_days
  for select to authenticated using (true);
create policy "barber_days: владелец меняет" on public.barber_days
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.barber_days to authenticated;
grant all on public.barber_days to service_role;

-- Работает ли мастер в это время: сначала особый день, потом недельный график
create or replace function public.barber_works(p_barber text, p_day date, p_time time, p_dur int)
returns boolean
language sql stable security definer set search_path = public
as $$
  select case
    when exists (select 1 from barber_days d where d.barber_id = p_barber and d.day = p_day) then
      exists (select 1 from barber_days d
              where d.barber_id = p_barber and d.day = p_day and not d.off
                and p_time >= d.start_time and p_time + make_interval(mins => p_dur) <= d.end_time)
    when exists (select 1 from barber_hours h where h.barber_id = p_barber) then
      exists (select 1 from barber_hours h
              where h.barber_id = p_barber and h.weekday = extract(dow from p_day)
                and p_time >= h.start_time and p_time + make_interval(mins => p_dur) <= h.end_time)
    else true
  end;
$$;
grant execute on function public.barber_works(text, date, time, int) to anon, authenticated;

-- Занятость дня для сайта: записи + нерабочее время (особый день важнее графика)
create or replace function public.get_day(p_day date)
returns table (barber_id text, start_time text, duration int)
language sql stable security definer set search_path = public
as $$
  with hrs as (
    select d.barber_id, d.start_time, d.end_time
    from barber_days d where d.day = p_day and not d.off
    union all
    select h.barber_id, h.start_time, h.end_time
    from barber_hours h
    where h.weekday = extract(dow from p_day)
      and not exists (select 1 from barber_days d where d.barber_id = h.barber_id and d.day = p_day)
  )
  -- записи и отметки «занято»
  select e.barber_id, to_char(e.start_time, 'HH24:MI'), e.duration
  from entries e where e.day = p_day
  union all
  -- мастера нет весь день: отменён рабочий день или выходной по графику
  select b.id, '10:00', 720
  from barbers b
  where exists (select 1 from barber_days d where d.barber_id = b.id and d.day = p_day and d.off)
     or (not exists (select 1 from barber_days d where d.barber_id = b.id and d.day = p_day)
         and exists (select 1 from barber_hours h where h.barber_id = b.id)
         and not exists (select 1 from barber_hours h where h.barber_id = b.id and h.weekday = extract(dow from p_day)))
  union all
  -- начинает позже 10:00
  select hrs.barber_id, '10:00', (extract(epoch from hrs.start_time) / 60 - 600)::int
  from hrs where hrs.start_time > time '10:00'
  union all
  -- заканчивает раньше 22:00
  select hrs.barber_id, to_char(hrs.end_time, 'HH24:MI'), (1320 - extract(epoch from hrs.end_time) / 60)::int
  from hrs where hrs.end_time < time '22:00';
$$;
grant execute on function public.get_day(date) to anon, authenticated;

-- ---------- Запись с сайта: учитывает выходные и особые дни ----------
create or replace function public.create_booking(
  p_barber text, p_day date, p_time text, p_service text, p_name text, p_phone text)
returns table (id uuid, barber_id text, start_time text, duration int)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare
  v_now    timestamp := now() at time zone 'Asia/Dushanbe';
  v_time   time;
  v_name   text := btrim(coalesce(p_name, ''));
  v_phone  text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_dur    int := 60;
  v_cand   text;
  v_id     uuid;
  v_parts  text[];
  v_found  int;
begin
  begin
    v_time := p_time::time;
  exception when others then
    raise exception 'invalid';
  end;

  -- Одна или несколько услуг: «Мужская стрижка + Моделирование бороды» (до 4)
  v_parts := array(select btrim(x) from unnest(string_to_array(btrim(coalesce(p_service, '')), ' + ')) x);
  if coalesce(array_length(v_parts, 1), 0) not between 1 and 4
     or (select count(distinct x) from unnest(v_parts) x) <> array_length(v_parts, 1) then
    raise exception 'invalid';
  end if;
  select count(*), sum(s.duration) into v_found, v_dur
  from services s where s.active and s.name = any (v_parts);
  if v_found <> array_length(v_parts, 1) then raise exception 'invalid'; end if;

  if p_day is null or v_time is null
     or extract(minute from v_time) not in (0, 30)
     or v_time < time '10:00'
     or extract(epoch from v_time) / 60 + v_dur > 22 * 60 then
    raise exception 'invalid';
  end if;
  if p_day + v_time <= v_now then raise exception 'taken'; end if;
  if p_day > v_now::date + 31 then raise exception 'invalid'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then raise exception 'invalid'; end if;
  if char_length(v_digits) not between 9 and 15 or char_length(v_phone) > 30 then raise exception 'invalid'; end if;

  if (select count(*) from entries e
      where e.type = 'booking'
        and regexp_replace(e.client_phone, '\D', '', 'g') = v_digits
        and e.day + e.start_time > v_now) >= 3 then
    raise exception 'limit';
  end if;

  for v_cand in
    select b.id from barbers b
    where b.active and (p_barber = 'any' or b.id = p_barber)
    order by b.sort
  loop
    if not public.barber_works(v_cand, p_day, v_time, v_dur) then
      continue;
    end if;
    begin
      insert into entries (type, barber_id, day, start_time, duration, service, client_name, client_phone, price, source)
      values ('booking', v_cand, p_day, v_time, v_dur, array_to_string(v_parts, ' + '), v_name, v_phone,
              public.service_price(array_to_string(v_parts, ' + '), v_cand), 'site')
      returning entries.id into v_id;
      return query select v_id, v_cand, to_char(v_time, 'HH24:MI'), v_dur;
      return;
    exception when exclusion_violation then
      null;
    end;
  end loop;

  raise exception 'taken';
end;
$$;
grant execute on function public.create_booking(text, date, text, text, text, text) to anon, authenticated;

-- Готово. Внизу должно появиться «Success. No rows returned».
