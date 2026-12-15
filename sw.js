/* =========================================================
   SKILL BARBERSHOP — service worker кабинета.
   Нужен, чтобы уведомления появлялись на экране телефона
   (на iPhone — когда кабинет добавлен на экран «Домой»).
   ШАГ 2: сюда же будут приходить push-уведомления, когда сайт закрыт.
   Работает только на https (Netlify), не при открытии файла с компьютера.
   ========================================================= */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Нажатие на уведомление — открыть кабинет
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const cabinet = windows.find((w) => w.url.includes("barber.html"));
    if (cabinet) return cabinet.focus();
    return self.clients.openWindow("barber.html");
  })());
});

// Push-уведомление от сервера (заработает после подключения базы)
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(data.title || "Новая запись", {
    body: data.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: data.tag || undefined,
    data
  }));
});
