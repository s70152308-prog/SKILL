-- =====================================================================
--  SKILL BARBERS — фото мастеров и карточки услуг из админки
--  • У мастера и у услуги появляется фото (загружается в админке).
--  • У услуги — описание и галочка «Карточка на главной»: новая услуга
--    с этой галочкой сама появится в ленте услуг на сайте.
--  • Хранилище фото «photos»: смотреть могут все, загружать — только владелец.
--  Запустить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- =====================================================================

alter table public.barbers  add column if not exists photo       text;
alter table public.services add column if not exists photo       text;
alter table public.services add column if not exists description text;
alter table public.services add column if not exists card        boolean not null default false;
alter table public.services add column if not exists card_sort   int     not null default 0;

-- 7 карточек, которые уже есть на сайте
update public.services s
set card = true, photo = coalesce(s.photo, v.photo), description = coalesce(s.description, v.descr), card_sort = v.ord
from (values
  ('Мужская стрижка', 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1200&q=80', 'Форма под тип волос и черты лица, мытьё и укладка. Основа, к которой возвращаются.', 1),
  ('Укладка', 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1000&q=80', 'Укладка профессиональными средствами — на каждый день или к важному событию.', 2),
  ('Окантовка', 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=1000&q=80', 'Чёткий контур висков, шеи и бакенбард — свежий вид между стрижками.', 3),
  ('Стрижка машинкой', 'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=1000&q=80', 'Быстро, ровно и практично. Короткая форма, которая держится.', 4),
  ('Моделирование бороды', 'https://images.unsplash.com/photo-1621607512214-68297480165e?auto=format&fit=crop&w=1000&q=80', 'Форма по чертам лица, чёткий контур и уход за кожей под бородой.', 5),
  ('Уход за лицом', 'https://images.unsplash.com/photo-1532710093739-9470acff878f?auto=format&fit=crop&w=1000&q=80', 'Очищение, маска и уход — свежая кожа после стрижки и бритья.', 6),
  ('Всё включено', 'https://images.unsplash.com/photo-1605497788044-5a32c7078486?auto=format&fit=crop&w=1200&q=80', 'Стрижка, борода и уход за один визит — полный ритуал SKILL BARBERS.', 7)
) as v(name, photo, descr, ord)
where s.name = v.name;

-- Хранилище фото
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "photos: все видят"          on storage.objects;
drop policy if exists "photos: владелец загружает" on storage.objects;
drop policy if exists "photos: владелец меняет"    on storage.objects;
drop policy if exists "photos: владелец удаляет"   on storage.objects;
create policy "photos: все видят" on storage.objects
  for select using (bucket_id = 'photos');
create policy "photos: владелец загружает" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.is_owner());
create policy "photos: владелец меняет" on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.is_owner());
create policy "photos: владелец удаляет" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.is_owner());

-- Готово. Внизу должно появиться «Success. No rows returned».
