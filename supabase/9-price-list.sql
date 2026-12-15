-- =========================================================
--  SKILL BARBERSHOP — прайс-лист PRO / TOP, мастера и зарплата
--  • У каждой услуги две цены: для PRO Barber (price) и TOP Barber (price_top).
--  • Салим — TOP Barber. Зарплата: TOP и PRO — 50 % с услуг (меняется в админке → «Настройки»).
--  • У товаров появился штрихкод.
--  • Запись с сайта берёт цену по должности выбранного мастера.
--  Выполнить ОДИН раз ПОСЛЕ 8-reviews-team.sql. Можно запускать повторно.
-- =========================================================

alter table public.services add column if not exists price_top numeric(10, 2) check (price_top is null or price_top >= 0);

-- Товары: штрихкод (уникальный, если указан)
alter table public.products add column if not exists barcode text;
create unique index if not exists products_barcode_key on public.products (barcode) where barcode is not null and barcode <> '';

-- Старые услуги-заготовки, которых нет в прайсе (история записей не пострадает)
delete from public.services where name in (
  'Классическая стрижка', 'Стрижка ножницами', 'Fade / skin fade',
  'Моделирование и уход за бородой', 'Чистка лица', 'Комплекс «стрижка + борода»');

-- Прайс-лист SKILL BARBERSHOP: название, PRO, TOP, длительность (мин), категория, порядок
insert into public.services (name, price, price_top, duration, category, sort, active) values
  ('Мужская стрижка',                           90, 120,  60, 'Стрижки',            1, true),
  ('Стрижка машинкой',                          60,  90,  60, 'Стрижки',            2, true),
  ('Стрижка в одну насадку',                    40,  60,  15, 'Стрижки',            3, true),
  ('Окантовка',                                 40,  60,  30, 'Стрижки',            4, true),
  ('Моделирование бороды',                      60,  80,  30, 'Борода и бритьё',    5, true),
  ('Традиционное бритьё с машинкой',            30,  40,  30, 'Борода и бритьё',    6, true),
  ('Традиционное бритьё с шейвером',            40,  50,  30, 'Борода и бритьё',    7, true),
  ('Укладка',                                   40,  60,  30, 'Укладка',            8, true),
  ('Свадебная укладка',                        100, 120,  60, 'Укладка',            9, true),
  ('Камуфляж седины (краска)',                 100, 120,  60, 'Окрашивание',       10, true),
  ('Камуфляж бороды (краска)',                  80, 100,  30, 'Окрашивание',       11, true),
  ('Коррекция воском (2 зоны)',                 30,  30,  15, 'Уход',              12, true),
  ('Коррекция воском (всё лицо)',               50,  50,  15, 'Уход',              13, true),
  ('Чёрная маска',                              40,  40,  15, 'Уход',              14, true),
  ('Патчи (снятие отёков под глазами)',         20,  20,  15, 'Уход',              15, true),
  ('Уход за лицом',                            150, 150,  30, 'Уход',              16, true),
  ('Массаж шеи и головы',                       50,  60,  15, 'Уход',              17, true),
  ('Ламбена (удаление чёрных точек на носу)',   30,  30,  15, 'Уход',              18, true),
  ('Химическая завивка (вся длина)',           600, 600, 180, 'Химическая завивка', 19, true),
  ('Химическая завивка (только верхняя зона)', 400, 400, 180, 'Химическая завивка', 20, true),
  ('Свадебные услуги (2–3 дня)',               700, 900, 180, 'Комплексы',         21, true),
  ('Всё включено',                             400, 500, 180, 'Комплексы',         22, true)
on conflict (name) do update
  set price = excluded.price, price_top = excluded.price_top, duration = excluded.duration,
      category = excluded.category, sort = excluded.sort, active = true;

-- Мастера: Салим — TOP Barber; зарплата 50 % (TOP и PRO)
update public.barbers set position = 'TOP Barber', pay_percent = 50 where id in ('aslan', 'salim');
update public.barbers set position = 'PRO Barber', pay_percent = 50 where id = 'ismoil';

-- Цена услуги у конкретного мастера: TOP Barber — цена TOP, остальные — PRO
create or replace function public.service_price(p_service text, p_barber text)
returns numeric
language sql stable security definer set search_path = public
as $$
  select case when b.position ilike 'top%' then coalesce(s.price_top, s.price) else s.price end
  from services s, barbers b
  where s.name = p_service and b.id = p_barber;
$$;
grant execute on function public.service_price(text, text) to anon, authenticated;

-- ---------- Запись с сайта: цена по должности мастера ----------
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
begin
  begin
    v_time := p_time::time;
  exception when others then
    raise exception 'invalid';
  end;

  select s.duration into v_dur
  from services s where s.name = btrim(coalesce(p_service, '')) and s.active;
  if not found then raise exception 'invalid'; end if;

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
      values ('booking', v_cand, p_day, v_time, v_dur, btrim(p_service), v_name, v_phone,
              public.service_price(btrim(p_service), v_cand), 'site')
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
