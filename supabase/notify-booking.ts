// =========================================================
//  SKILL BARBERSHOP — Edge Function «notify-booking»
//  Отправляет push-уведомление мастеру (и владельцу) о новой записи.
//  Вставляется в Supabase: Edge Functions → Deploy a new function → Via Editor.
//
//  Нужны секреты (Edge Functions → Secrets):
//    VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
//  SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.
// =========================================================
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "https://abtladxjildpkmchvcay.supabase.co",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

function dayText(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]}, ${d} ${MONTHS[m - 1]}`;
}

Deno.serve(async (req) => {
  let id: unknown;
  try {
    ({ id } = await req.json());
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
    return new Response("bad request", { status: 400 });
  }

  // Берём запись из базы (не доверяем присланным данным), только свежую и только один раз
  const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: entry, error } = await sb
    .from("entries")
    .update({ notified: true })
    .eq("id", id)
    .eq("type", "booking")
    .eq("notified", false)
    .gte("created_at", since)
    .select("id, barber_id, day, start_time, service, client_name")
    .maybeSingle();
  if (error) {
    console.error("entry", error.message);
    return new Response("error", { status: 500 });
  }
  if (!entry) return new Response("skip");

  // Кому: этот мастер + владелец
  const { data: staff } = await sb
    .from("staff")
    .select("user_id")
    .or(`barber_id.eq.${entry.barber_id},role.eq.owner`);
  const userIds = (staff ?? []).map((s) => s.user_id);
  if (!userIds.length) return new Response("no staff");

  const { data: subs } = await sb
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .in("user_id", userIds);

  const { data: barber } = await sb.from("barbers").select("name").eq("id", entry.barber_id).maybeSingle();

  const payload = JSON.stringify({
    title: `Новая запись — ${barber?.name ?? ""}`,
    body: `${dayText(entry.day)}, ${String(entry.start_time).slice(0, 5)}\n${entry.service ?? ""}\n${entry.client_name ?? ""}`,
    tag: entry.id,
  });

  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 3600, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        // Телефон отписался или удалил приложение — убираем подписку
        await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      } else {
        console.error("push", code, (e as { body?: string }).body ?? String(e));
      }
    }
  }));

  return new Response(JSON.stringify({ sent, total: subs?.length ?? 0 }), {
    headers: { "Content-Type": "application/json" },
  });
});
