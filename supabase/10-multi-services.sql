-- =====================================================================
--  SKILL BARBERSHOP — запись сразу на несколько услуг
--  Клиент на сайте отмечает 2–4 услуги (например, стрижка + борода).
--  Запись одна: время = сумма длительностей, цена = сумма цен
--  (TOP или PRO — по должности мастера).
--  Запустить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- =====================================================================

-- Цена услуги (или нескольких через « + ») у мастера
create or replace function public.service_price(p_service text, p_barber text)
returns numeric
language sql stable security definer set search_path = public
as $$
  with parts as (
    select btrim(x) as name from unnest(string_to_array(coalesce(p_service, ''), ' + ')) x
  ), priced as (
    select case when b.position ilike 'top%' then coalesce(s.price_top, s.price) else s.price end as v
    from parts p
    join services s on s.name = p.name
    cross join barbers b
    where b.id = p_barber
  )
  select case
    when (select count(*) from parts) = 0 then null
    when (select count(*) from priced) <> (select count(*) from parts) then null
    when exists (select 1 from priced where v is null) then null
    else (select sum(v) from priced)
  end;
$$;
grant execute on function public.service_price(text, text) to anon, authenticated;

-- ---------- Запись с сайта: одна или несколько услуг ----------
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
    if exists (select 1 from barber_hours h where h.barber_id = v_cand)
       and not exists (select 1 from barber_hours h
                       where h.barber_id = v_cand and h.weekday = extract(dow from p_day)
                         and v_time >= h.start_time
                         and v_time + make_interval(mins => v_dur) <= h.end_time) then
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
