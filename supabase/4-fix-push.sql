-- =========================================================
--  SKILL BARBERSHOP — исправление для push-уведомлений
--  1) права серверной функции на таблицы (в проекте выключена
--     автоматическая выдача прав на новые таблицы);
--  2) имя функции в Supabase — hyper-handler.
--  Можно запускать повторно.
-- =========================================================

grant usage on schema public to service_role;
grant all on public.barbers, public.staff, public.entries, public.push_subscriptions to service_role;

create or replace function public.notify_new_booking()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform net.http_post(
    url     := 'https://abtladxjildpkmchvcay.supabase.co/functions/v1/hyper-handler',
    body    := jsonb_build_object('id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
end;
$$;

-- Готово. Внизу должно появиться «Success. No rows returned».
