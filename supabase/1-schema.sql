-- =========================================================
--  SKILL BARBERSHOP — общая база (Supabase)
--  Выполнить ОДИН раз: Supabase → SQL Editor → New query →
--  вставить весь этот текст → Run.
--  Повторный запуск ничего не ломает и не удаляет записи.
-- =========================================================

create extension if not exists btree_gist;

-- ---------- Мастера ----------
create table if not exists public.barbers (
  id   text primary key,
  name text not null,
  sort int  not null default 0
);

-- ИЗМЕНИТЕ ЗДЕСЬ: мастера (id должны совпадать с data.js)
insert into public.barbers (id, name, sort) values
  ('aslan',    'Аслан',    1),
  ('iskandar', 'Искандар', 2),
  ('akbar',    'Акбар',    3),
  ('salim',    'Салим',    4)
on conflict (id) do update set name = excluded.name, sort = excluded.sort;

-- ---------- Сотрудники: какой аккаунт — какой мастер ----------
create table if not exists public.staff (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  role      text not null check (role in ('barber', 'owner')),
  barber_id text references public.barbers (id),
  check (role = 'owner' or barber_id is not null)
);

-- ---------- Записи клиентов и отметки «занято» ----------
create table if not exists public.entries (
  id           uuid primary key default gen_random_uuid(),
  type         text not null check (type in ('booking', 'block')),
  barber_id    text not null references public.barbers (id),
  day          date not null,
  start_time   time not null,
  duration     int  not null default 60 check (duration between 15 and 240),
  service      text,
  client_name  text,
  client_phone text,
  note         text,
  created_at   timestamptz not null default now(),
  slot tsrange generated always as
    (tsrange(day + start_time, day + start_time + make_interval(mins => duration))) stored,
  -- Защита от двойной записи: у одного мастера время не может пересекаться
  constraint entries_no_overlap exclude using gist (barber_id with =, slot with &&)
);
create index if not exists entries_day_idx on public.entries (day);

-- ---------- Права доступа ----------
-- Может ли вошедший сотрудник управлять расписанием этого мастера
create or replace function public.can_manage(p_barber text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff s
    where s.user_id = auth.uid()
      and (s.role = 'owner' or s.barber_id = p_barber)
  );
$$;

alter table public.barbers enable row level security;
alter table public.staff   enable row level security;
alter table public.entries enable row level security;

drop policy if exists "barbers: все видят"      on public.barbers;
drop policy if exists "staff: свой профиль"     on public.staff;
drop policy if exists "entries: свои записи"    on public.entries;
drop policy if exists "entries: отметить занят" on public.entries;
drop policy if exists "entries: удалить"        on public.entries;

create policy "barbers: все видят" on public.barbers
  for select using (true);

create policy "staff: свой профиль" on public.staff
  for select to authenticated using (user_id = auth.uid());

-- Барбер видит только свои записи, владелец — все
create policy "entries: свои записи" on public.entries
  for select to authenticated using (public.can_manage(barber_id));

-- Сотрудник сам добавляет только отметки «занято»; записи клиентов — через create_booking
create policy "entries: отметить занят" on public.entries
  for insert to authenticated with check (type = 'block' and public.can_manage(barber_id));

create policy "entries: удалить" on public.entries
  for delete to authenticated using (public.can_manage(barber_id));

-- Явные права (на случай, если в проекте выключено «Grant API access to new tables automatically»)
grant usage on schema public to anon, authenticated;
grant select on public.barbers to anon, authenticated;
grant select on public.staff to authenticated;
grant select, insert, delete on public.entries to authenticated;
grant execute on function public.can_manage(text) to authenticated;
grant all on public.barbers, public.staff, public.entries to service_role;

-- Посетители сайта не видят таблицы напрямую (там имена и телефоны)
revoke all on public.entries from anon;
revoke all on public.staff   from anon;

-- ---------- Для сайта: занятость на день БЕЗ личных данных ----------
create or replace function public.get_day(p_day date)
returns table (barber_id text, start_time text, duration int)
language sql stable security definer set search_path = public
as $$
  select e.barber_id, to_char(e.start_time, 'HH24:MI'), e.duration
  from entries e
  where e.day = p_day
  order by e.start_time;
$$;

-- Метка изменений: сайт и кабинет по ней понимают, что пора обновиться
create or replace function public.get_version()
returns text
language sql stable security definer set search_path = public
as $$
  select count(*)::text || ':' || coalesce(max(created_at)::text, '')
  from entries
  where day >= (now() at time zone 'Asia/Dushanbe')::date - 1;
$$;

-- ---------- Для сайта: создать запись ----------
-- p_barber: id мастера или 'any' (первый свободный).
-- Ошибки: taken — время занято или прошло; limit — у телефона уже 3 будущие записи; invalid — неверные данные.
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
  v_cand   text;
  v_id     uuid;
begin
  begin
    v_time := p_time::time;
  exception when others then
    raise exception 'invalid';
  end;

  -- ИЗМЕНИТЕ ЗДЕСЬ при смене часов работы (сейчас 10:00–22:00, сеанс 1 час)
  if p_day is null or v_time is null
     or extract(minute from v_time) <> 0
     or v_time < time '10:00' or v_time > time '21:00' then
    raise exception 'invalid';
  end if;
  if p_day + v_time <= v_now then raise exception 'taken'; end if;
  if p_day > v_now::date + 31 then raise exception 'invalid'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then raise exception 'invalid'; end if;
  if char_length(v_digits) not between 9 and 15 or char_length(v_phone) > 30 then raise exception 'invalid'; end if;
  if char_length(coalesce(p_service, '')) not between 1 and 80 then raise exception 'invalid'; end if;

  -- Защита от спама: не больше 3 будущих записей на один номер
  if (select count(*) from entries e
      where e.type = 'booking'
        and regexp_replace(e.client_phone, '\D', '', 'g') = v_digits
        and e.day + e.start_time > v_now) >= 3 then
    raise exception 'limit';
  end if;

  for v_cand in
    select b.id from barbers b
    where p_barber = 'any' or b.id = p_barber
    order by b.sort
  loop
    begin
      insert into entries (type, barber_id, day, start_time, duration, service, client_name, client_phone)
      values ('booking', v_cand, p_day, v_time, 60, btrim(p_service), v_name, v_phone)
      returning entries.id into v_id;
      return query select v_id, v_cand, to_char(v_time, 'HH24:MI'), 60;
      return;
    exception when exclusion_violation then
      null; -- у этого мастера время занято — пробуем следующего
    end;
  end loop;

  raise exception 'taken';
end;
$$;

grant execute on function public.get_day(date)     to anon, authenticated;
grant execute on function public.get_version()     to anon, authenticated;
grant execute on function public.create_booking(text, date, text, text, text, text) to anon, authenticated;

-- ---------- Живое обновление кабинета ----------
do $$
begin
  alter publication supabase_realtime add table public.entries;
exception when duplicate_object then
  null; -- уже подключено
end;
$$;

-- Готово. Внизу должно появиться «Success. No rows returned».
