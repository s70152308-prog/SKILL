-- =====================================================================
--  SKILL BARBERS — сотрудники из админки (Настройки)
--  Владелец может сам добавить нового мастера: он сразу появится
--  в журнале, в онлайн-записи и на сайте в блоке «Мастера».
--  Уволенного мастера не удаляем (остаётся история записей и зарплат),
--  а скрываем: active = false.
--  Запустить один раз: Supabase → SQL Editor → New query → вставить → Run.
-- =====================================================================

drop policy if exists "barbers: владелец добавляет" on public.barbers;
create policy "barbers: владелец добавляет" on public.barbers
  for insert to authenticated with check (public.is_owner());
grant insert on public.barbers to authenticated;

-- Готово. Внизу должно появиться «Success. No rows returned».
