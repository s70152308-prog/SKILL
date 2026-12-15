-- =========================================================
--  SKILL BARBERSHOP — push-уведомления о новых записях
--  Выполнить ОДИН раз ПОСЛЕ 1-schema.sql и 2-staff.sql.
--  Можно запускать повторно.
-- =========================================================

-- Отметка «уведомление уже отправлено» (чтобы не прислать дважды)
alter table public.entries add column if not exists notified boolean not null default false;

-- ---------- Подписки устройств на уведомления ----------
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
-- Напрямую таблицу не видит никто; работа только через функции ниже
revoke all on public.push_subscriptions from anon, authenticated;
grant all on public.push_subscriptions to service_role;

-- Кабинет сохраняет подписку этого телефона для вошедшего сотрудника
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from staff where user_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or char_length(coalesce(p_p256dh, '')) not between 20 and 200
     or char_length(coalesce(p_auth, '')) not between 8 and 100 then
    raise exception 'invalid';
  end if;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end;
$$;

-- При выходе из кабинета или выключении уведомлений
create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql security definer set search_path = public
as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- ---------- Новая запись → вызвать функцию отправки push ----------
create extension if not exists pg_net;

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

drop trigger if exists entries_notify on public.entries;
create trigger entries_notify
  after insert on public.entries
  for each row when (new.type = 'booking')
  execute function public.notify_new_booking();

-- Готово. Внизу должно появиться «Success. No rows returned».
