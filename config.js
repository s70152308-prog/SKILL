/* =========================================================
   SKILL BARBERSHOP — подключение к общей базе (Supabase)

   Вставьте сюда два значения из Supabase:
   Project Settings → API Keys (или Data API)
     supabaseUrl — Project URL, вида https://xxxx.supabase.co
     supabaseKey — Publishable key (sb_publishable_...)
                   или «anon public» ключ.

   Эти два значения НЕ секретные — их можно держать в коде сайта,
   данные защищены правилами доступа в базе.
   НИКОГДА не вставляйте сюда secret / service_role ключ!

   Пока поля пустые — сайт работает в демо-режиме
   (записи хранятся только в браузере этого устройства).
   ========================================================= */
window.SKIL_CONFIG = {
  supabaseUrl: "https://abtladxjildpkmchvcay.supabase.co",
  supabaseKey: "sb_publishable_-luGG4MHgGcm1xAwfA7jHg_6b7-hzAs",

  // Как короткий логин превращается в email аккаунта в Supabase:
  // мастер вводит «aslan» → входит как aslan.barber@gmail.com
  loginEmail: "{login}.barber@gmail.com",

  // Публичный ключ push-уведомлений (не секретный; секретная пара — только в Supabase → Edge Functions → Secrets)
  vapidPublicKey: "BOJk30m_O1UmLI7Br0LYyl8EMh-FFbgcZ9KaPnyu_PSaKmCvyPGn9LPZLIQtMBE0DfhvgkOzWlrPr7e2cIO9E_M"
};
