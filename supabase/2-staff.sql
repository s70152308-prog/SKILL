-- =========================================================
--  SKIL BARBERS — привязать аккаунты к мастерам
--  Выполнять ПОСЛЕ того, как в Authentication → Users созданы
--  5 пользователей. Можно запускать повторно (например, после
--  добавления нового мастера).
--
--  Если создавали пользователей с другой почтой — замените
--  адреса ниже на свои (и укажите тот же домен в config.js).
-- =========================================================

insert into public.staff (user_id, role, barber_id)
select u.id, s.role, s.barber_id
from (values
  ('aslan.barber@gmail.com',    'barber', 'aslan'),
  ('iskandar.barber@gmail.com', 'barber', 'iskandar'),
  ('akbar.barber@gmail.com',    'barber', 'akbar'),
  ('salim.barber@gmail.com',    'barber', 'salim'),
  ('owner.barber@gmail.com',    'owner',  null)
) as s (email, role, barber_id)
join auth.users u on lower(u.email) = s.email
on conflict (user_id) do update
  set role = excluded.role, barber_id = excluded.barber_id;

-- Проверка: должно показать 5 строк — каждый аккаунт и его мастер
select u.email, st.role, b.name as мастер
from public.staff st
join auth.users u on u.id = st.user_id
left join public.barbers b on b.id = st.barber_id
order by st.role desc, b.sort;
