/* =========================================================
   SKILL BARBERS — слой данных (записи, занятость, вход барберов)

   Два режима, остальные файлы работают одинаково через window.SkilData:
   • ОБЩАЯ БАЗА (Supabase) — если в config.js заполнены адрес и ключ.
     Записи видят все клиенты и барберы, вход по настоящим паролям.
   • ДЕМО — если config.js пустой. Всё хранится в localStorage
     этого браузера, только для проверки на одном устройстве.
   ========================================================= */
(function () {
  "use strict";

  /* ИЗМЕНИТЕ ЗДЕСЬ: барберы (id те же, что в supabase/1-schema.sql) */
  const BARBERS = [
    { id: "aslan", name: "Аслан", position: "TOP Barber" },
    { id: "ismoil", name: "Исмоил", position: "PRO Barber" },
    { id: "salim", name: "Салим", position: "TOP Barber" }
  ];
  // Прежние мастера — только чтобы в истории записей было видно имя
  const FORMER = { iskandar: "Искандар", akbar: "Акбар" };

  /* ИЗМЕНИТЕ ЗДЕСЬ: услуги, цены и длительность (в минутах) */
  const PRICE_LIST = [
    ["Мужская стрижка", 90, 120, 60, "Стрижки"], ["Стрижка машинкой", 60, 90, 60, "Стрижки"],
    ["Стрижка в одну насадку", 40, 60, 15, "Стрижки"], ["Окантовка", 40, 60, 30, "Стрижки"],
    ["Моделирование бороды", 60, 80, 30, "Борода и бритьё"], ["Традиционное бритьё с машинкой", 30, 40, 30, "Борода и бритьё"],
    ["Традиционное бритьё с шейвером", 40, 50, 30, "Борода и бритьё"], ["Укладка", 40, 60, 30, "Укладка"],
    ["Свадебная укладка", 100, 120, 60, "Укладка"], ["Камуфляж седины (краска)", 100, 120, 60, "Окрашивание"],
    ["Камуфляж бороды (краска)", 80, 100, 30, "Окрашивание"], ["Коррекция воском (2 зоны)", 30, 30, 15, "Уход"],
    ["Коррекция воском (всё лицо)", 50, 50, 15, "Уход"], ["Чёрная маска", 40, 40, 15, "Уход"],
    ["Патчи (снятие отёков под глазами)", 20, 20, 15, "Уход"], ["Уход за лицом", 150, 150, 30, "Уход"],
    ["Массаж шеи и головы", 50, 60, 15, "Уход"], ["Ламбена (удаление чёрных точек на носу)", 30, 30, 15, "Уход"],
    ["Химическая завивка (вся длина)", 600, 600, 180, "Химическая завивка"],
    ["Химическая завивка (только верхняя зона)", 400, 400, 180, "Химическая завивка"],
    ["Свадебные услуги (2–3 дня)", 700, 900, 180, "Комплексы"], ["Всё включено", 400, 500, 180, "Комплексы"]
  ];
  const SERVICES = [];

  /* ИЗМЕНИТЕ ЗДЕСЬ: часы работы (Пн–Вс, 10:00–22:00) и шаг сетки.
     При изменении поправьте и проверку в supabase/1-schema.sql */
  const HOURS = { start: 10, end: 22 };
  const SLOT_STEP = 60;

  /* ---------- Вспомогательное ---------- */
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const toTime = (min) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");

  // Сегодняшняя дата по местному времени в формате ГГГГ-ММ-ДД
  function localISO(d = new Date()) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function slotTimes() {
    const out = [];
    for (let m = HOURS.start * 60; m < HOURS.end * 60; m += SLOT_STEP) out.push(toTime(m));
    return out;
  }

  function barberName(id) {
    const b = BARBERS.find((x) => x.id === id);
    return b ? b.name : (FORMER[id] || "");
  }
  // Мастера из базы (админка → Настройки → Сотрудники). Массив меняем на месте — на него ссылаются другие файлы.
  function applyBarbers(rows) {
    if (!Array.isArray(rows)) return;
    rows.filter((r) => r.active === false).forEach((r) => { FORMER[r.id] = r.name; });
    const active = rows.filter((r) => r.active !== false && r.name)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
    if (!active.length) return;
    BARBERS.splice(0, BARBERS.length, ...active.map((r) => ({ id: r.id, name: r.name, position: r.position || "", photo: r.photo || "" })));
  }
  // Уменьшить фото перед загрузкой (быстрее грузится на сайте)
  function shrinkImage(file, max) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("invalid"))), "image/jpeg", 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(Object.assign(new Error("user"), { userText: "Не удалось открыть фото. Попробуйте JPG или PNG." })); };
      img.src = url;
    });
  }
  function barberPosition(id) {
    const b = BARBERS.find((x) => x.id === id);
    return b ? b.position || "" : "";
  }

  // Несколько услуг в одной записи: «Мужская стрижка + Моделирование бороды»
  const SERVICE_SEP = " + ";
  const serviceParts = (name) => String(name || "").split(SERVICE_SEP).map((n) => SERVICES.find((x) => x.name === n.trim()));
  function serviceDuration(name) {
    const parts = serviceParts(name);
    if (!parts.length || parts.some((s) => !s)) return SLOT_STEP;
    return parts.reduce((sum, s) => sum + s.duration, 0);
  }

  // Свободен ли барбер в это время (с учётом длительности и закрытия)
  function isSlotFree(entries, barberId, date, time, duration = SLOT_STEP) {
    const start = toMin(time);
    if (start + duration > HOURS.end * 60) return false;
    return !entries.some((e) =>
      e.barberId === barberId && e.date === date &&
      toMin(e.time) < start + duration && start < toMin(e.time) + e.duration);
  }

  // Прошло ли уже это время (для сегодняшнего дня)
  function isPast(date, time) {
    const now = new Date();
    if (date < localISO(now)) return true;
    if (date > localISO(now)) return false;
    return toMin(time) <= now.getHours() * 60 + now.getMinutes();
  }

  const canEdit = (s, barberId) => s.role === "owner" || s.barberId === barberId;

  const listeners = [];
  const notify = () => listeners.forEach((cb) => { try { cb(); } catch (e) { /* ошибка в обработчике */ } });

  // Цена и длительность для показа: 120 → «120 сомони», пусто → «уточнить»; 90 → «1 ч 30 мин»
  function formatPrice(v) {
    if (v === null || v === undefined || v === "") return "уточнить";
    return Number(v).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " сомони";
  }
  function formatDuration(min) {
    const h = Math.floor(min / 60), m = min % 60;
    if (!h) return m + " мин";
    const hours = h === 1 ? "1 час" : h < 5 ? h + " часа" : h + " часов";
    return m ? h + " ч " + m + " мин" : hours;
  }
  // Заменить список услуг (из базы), не меняя сам массив — на него ссылаются другие файлы
  // Две цены у услуги: PRO Barber (price) и TOP Barber (price_top)
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  function priceRange(pro, top) {
    if (pro == null && top == null) return "уточнить";
    if (top == null || pro === top) return formatPrice(pro != null ? pro : top);
    return Number(pro).toLocaleString("ru-RU") + " / " + Number(top).toLocaleString("ru-RU") + " сомони";
  }
  function applyServices(rows) {
    const list = rows.filter((r) => r.active !== false).map((r) => {
      const pro = num(r.price), top = num(r.price_top);
      return {
        id: r.id, name: r.name, category: r.category || "",
        photo: r.photo || "", description: r.description || "",
        card: r.card === undefined ? undefined : Boolean(r.card), cardSort: r.card_sort || 0,
        priceValue: pro, priceTop: top == null ? pro : top,
        price: priceRange(pro, top == null ? pro : top),
        duration: r.duration || SLOT_STEP
      };
    });
    if (!list.length) return;
    SERVICES.splice(0, SERVICES.length, ...list);
  }
  applyServices(PRICE_LIST.map(([name, price, price_top, duration, category]) => ({ name, price, price_top, duration, category })));

  // Цена услуги у мастера: TOP Barber — цена TOP, остальные — PRO.
  // barberId "any" или пусто — диапазон «90 / 120 сомони».
  function servicePrice(name, barberId) {
    const parts = serviceParts(name);
    if (!parts.length || parts.some((s) => !s)) return null;
    const b = BARBERS.find((x) => x.id === barberId);
    if (!b) return null;
    const top = /^top/i.test(b.position || "");
    const vals = parts.map((s) => (top ? s.priceTop : s.priceValue));
    return vals.some((v) => v == null) ? null : vals.reduce((a, v) => a + Number(v), 0);
  }
  // Сумма для «любого мастера»: PRO и TOP отдельно
  function serviceTotals(name) {
    const parts = serviceParts(name);
    if (!parts.length || parts.some((s) => !s)) return null;
    const sum = (k) => (parts.some((s) => s[k] == null) ? null : parts.reduce((a, s) => a + Number(s[k]), 0));
    return { pro: sum("priceValue"), top: sum("priceTop") };
  }
  function servicePriceText(name, barberId) {
    const t = serviceTotals(name);
    if (!t) return "";
    const v = servicePrice(name, barberId);
    return v == null ? priceRange(t.pro, t.top) : formatPrice(v);
  }

  const common = {
    BARBERS, SERVICES, HOURS, SLOT_STEP, applyBarbers,
    toMin, toTime, localISO, slotTimes, barberName, barberPosition, serviceDuration, isSlotFree, isPast, serviceTotals, SERVICE_SEP,
    formatPrice, formatDuration, servicePrice, servicePriceText,
    /* Подписка на изменения (новые записи, отметки «занято») */
    subscribe(cb) { listeners.push(cb); startWatching(); }
  };
  let startWatching = () => {};

  /* =========================================================
     ОБЩАЯ БАЗА — Supabase
     ========================================================= */
  function createCloud(cfg) {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "skil-auth" }
    });
    let current = null;   // { login, role, barberId } вошедшего сотрудника
    let channel = null;   // живое обновление для кабинета
    let lastVersion = null;
    let watching = false;

    const fromRow = (r) => ({
      id: r.id,
      type: r.type,
      barberId: r.barber_id,
      date: r.day,
      time: String(r.start_time).slice(0, 5),
      duration: r.duration,
      service: r.service || "",
      name: r.client_name || "",
      phone: r.client_phone || "",
      note: r.note || "",
      status: r.status || "booked",
      price: r.price === null || r.price === undefined ? null : Number(r.price),
      discount: r.discount || 0,
      payMethod: r.pay_method || null,
      source: r.source || "site",
      createdAt: Date.parse(r.created_at) || 0
    });

    // Поля записи из админки → столбцы базы
    function toRow(e) {
      const map = {
        type: "type", barberId: "barber_id", date: "day", time: "start_time", duration: "duration",
        service: "service", name: "client_name", phone: "client_phone", note: "note", status: "status", price: "price",
        discount: "discount", payMethod: "pay_method"
      };
      const row = {};
      Object.keys(map).forEach((k) => { if (e[k] !== undefined) row[map[k]] = e[k]; });
      return row;
    }

    // Перевод ошибок базы в понятные коды: taken / limit / invalid / forbidden / network
    function fail(error) {
      const msg = String((error && error.message) || "");
      if ((error && error.code === "23P01") || /\btaken\b/.test(msg)) throw new Error("taken");
      if (/\blimit\b/.test(msg)) throw new Error("limit");
      if (/\binvalid\b/.test(msg)) throw new Error("invalid");
      if (error && error.code === "42501") throw new Error("forbidden");
      throw new Error("network");
    }

    function requireSession() {
      if (!current) throw new Error("auth");
      return current;
    }

    async function loadProfile(user) {
      const { data, error } = await sb.from("staff").select("role, barber_id").eq("user_id", user.id).maybeSingle();
      if (error || !data) return null;
      return { login: String(user.email || "").split("@")[0], role: data.role, barberId: data.barber_id };
    }

    // Узнаём о новых записях: метка изменений + мгновенный сигнал для кабинета
    async function checkVersion() {
      const { data, error } = await sb.rpc("get_version");
      if (error) return;
      const changed = lastVersion !== null && data !== lastVersion;
      lastVersion = data;
      if (changed) notify();
    }
    function startRealtime() {
      if (channel || !current) return;
      channel = sb.channel("skil-entries")
        .on("postgres_changes", { event: "*", schema: "public", table: "entries" }, () => checkVersion())
        .subscribe();
    }
    function stopRealtime() {
      if (channel) { sb.removeChannel(channel); channel = null; }
    }
    startWatching = () => {
      if (watching) return;
      watching = true;
      checkVersion();
      setInterval(() => { if (!document.hidden) checkVersion(); }, 15000);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
      window.addEventListener("online", checkVersion);
    };

    const ready = (async () => {
      try {
        const { data } = await sb.auth.getSession();
        if (data && data.session) {
          current = await loadProfile(data.session.user);
          if (current) startRealtime();
        }
      } catch (e) { /* нет сети — покажем форму входа */ }
      sb.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") { current = null; stopRealtime(); }
      });
    })();

    // Услуги и цены из базы (админ меняет их в админке). Нет таблицы или сети — остаются из этого файла.
    const servicesReady = (async () => {
      try {
        const { data, error } = await sb.from("services").select("*").order("sort");
        if (!error && data) applyServices(data);
        // Мастера (имя, должность, кто работает) тоже меняются в админке
        let res = await sb.from("barbers").select("id, name, position, active, sort, photo");
        if (res.error) res = await sb.from("barbers").select("id, name, position, active, sort"); // до SQL 12
        if (!res.error && res.data) applyBarbers(res.data);
      } catch (e) { /* остаются услуги по умолчанию */ }
    })();

    return {
      mode: "cloud",
      ready,
      servicesReady,

      async getDay(date) {
        const { data, error } = await sb.rpc("get_day", { p_day: date });
        if (error) fail(error);
        return (data || []).map((r) => ({ barberId: r.barber_id, date, time: r.start_time, duration: r.duration }));
      },

      async createBooking({ barberId, date, time, service, name, phone }) {
        const { data, error } = await sb.rpc("create_booking", {
          p_barber: barberId, p_day: date, p_time: time, p_service: service, p_name: name, p_phone: phone
        });
        if (error) fail(error);
        const row = Array.isArray(data) ? data[0] : data;
        if (!row) throw new Error("taken");
        checkVersion();
        return {
          id: row.id, type: "booking", barberId: row.barber_id, date, time: row.start_time,
          duration: row.duration, service, name, phone, createdAt: Date.now()
        };
      },

      /* ---------- Вход барбера / владельца ---------- */
      async login(login, password) {
        let name = login.trim().toLowerCase();
        if (name === "admin") name = "owner"; // вход в админку: admin + код владельца
        const email = name.includes("@") ? name
          : cfg.loginEmail ? cfg.loginEmail.replace("{login}", name)
          : name + "@" + (cfg.loginDomain || "skil-barbers.local");
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
          throw new Error(!error.status || error.name === "AuthRetryableFetchError" ? "network" : "bad-credentials");
        }
        const profile = await loadProfile(data.user);
        if (!profile) {
          await sb.auth.signOut({ scope: "local" });
          throw new Error("no-profile");
        }
        current = profile;
        startRealtime();
        return profile;
      },
      session() { return current; },
      logout() {
        current = null;
        stopRealtime();
        sb.auth.signOut({ scope: "local" }).catch(() => {});
      },

      /* ---------- Кабинет: полное расписание (с данными клиентов) ---------- */
      async getSchedule(date, barberId) {
        const s = requireSession();
        const id = s.role === "owner" ? barberId : s.barberId;
        let q = sb.from("entries").select("*").eq("day", date);
        if (id) q = q.eq("barber_id", id);
        const { data, error } = await q.order("start_time");
        if (error) fail(error);
        return (data || []).map(fromRow);
      },

      // Будущие записи, видимые этому пользователю (для уведомлений о новых)
      async getVisibleBookings() {
        const s = requireSession();
        let q = sb.from("entries").select("*").eq("type", "booking").gte("day", localISO());
        if (s.role !== "owner") q = q.eq("barber_id", s.barberId);
        const { data, error } = await q;
        if (error) fail(error);
        return (data || []).map(fromRow);
      },

      /* Барбер сам отмечает время как занятое */
      async blockSlot(barberId, date, time, note) {
        const s = requireSession();
        if (!canEdit(s, barberId)) throw new Error("forbidden");
        const { error } = await sb.from("entries").insert({
          type: "block", barber_id: barberId, day: date, start_time: time, duration: SLOT_STEP, note: note || ""
        });
        if (error) fail(error);
        checkVersion();
      },

      /* Освободить время или отменить запись */
      async removeEntry(id) {
        requireSession();
        const { error } = await sb.from("entries").delete().eq("id", id);
        if (error) fail(error);
        checkVersion();
      },

      /* ---------- Push-уведомления на этот телефон ---------- */
      vapidPublicKey: cfg.vapidPublicKey || "",
      async savePush(sub) {
        requireSession();
        const j = sub.toJSON ? sub.toJSON() : sub;
        const { error } = await sb.rpc("save_push_subscription", {
          p_endpoint: j.endpoint, p_p256dh: j.keys && j.keys.p256dh, p_auth: j.keys && j.keys.auth
        });
        if (error) fail(error);
      },
      /* ---------- Отзывы (для сайта и страницы отзыва) ---------- */
      async getReviews() {
        const { data, error } = await sb.rpc("get_reviews");
        if (error) fail(error);
        return data || [];
      },
      async getRating() {
        const { data, error } = await sb.rpc("get_rating");
        if (error) fail(error);
        const row = Array.isArray(data) ? data[0] : data;
        return { avg: row && row.avg_rating != null ? Number(row.avg_rating) : null, total: row ? row.total || 0 : 0 };
      },
      async getReviewForm(entryId) {
        const { data, error } = await sb.rpc("get_review_form", { p_entry: entryId });
        if (error) fail(error);
        return (data || [])[0] || null;
      },
      async submitReview(entryId, rating, text) {
        const { error } = await sb.rpc("submit_review", { p_entry: entryId, p_rating: rating, p_text: text });
        if (error) fail(error);
      },

      async removePush(endpoint) {
        if (!current) return;
        const { error } = await sb.rpc("delete_push_subscription", { p_endpoint: endpoint });
        if (error) fail(error);
      },

      /* =========== АДМИН-ПАНЕЛЬ (только владелец) =========== */

      // Все записи и отметки за период (включительно)
      async listEntries(from, to) {
        requireSession();
        const { data, error } = await sb.from("entries").select("*")
          .gte("day", from).lte("day", to).order("day").order("start_time");
        if (error) fail(error);
        return (data || []).map(fromRow);
      },
      async addEntry(e) {
        requireSession();
        const row = Object.assign(toRow(e), { source: "admin" });
        const { error } = await sb.from("entries").insert(row);
        if (error) fail(error);
        checkVersion();
      },
      async updateEntry(id, patch) {
        requireSession();
        const { error } = await sb.from("entries").update(toRow(patch)).eq("id", id);
        if (error) fail(error);
        checkVersion();
      },

      // Услуги: all=true — вместе с выключенными
      async getServices(all) {
        let q = sb.from("services").select("*").order("sort").order("id");
        if (!all) q = q.eq("active", true);
        const { data, error } = await q;
        if (error) fail(error);
        return data || [];
      },
      async saveService(s) {
        requireSession();
        const row = { name: s.name, price: s.price, duration: s.duration, sort: s.sort, active: s.active };
        if (s.category) row.category = s.category;
        if (s.priceTop !== undefined) row.price_top = s.priceTop;
        const { error } = s.id
          ? await sb.from("services").update(row).eq("id", s.id)
          : await sb.from("services").insert(row);
        if (error) fail(error.code === "23505" ? { message: "invalid" } : error);
        const fresh = await sb.from("services").select("*").order("sort");
        if (!fresh.error && fresh.data) applyServices(fresh.data);
      },
      // Фото мастера или услуги: уменьшаем до 1200 px и кладём в хранилище «photos»
      async uploadPhoto(file, folder) {
        requireSession();
        if (!file || !/^image\//.test(file.type)) throw Object.assign(new Error("user"), { userText: "Выберите фото (JPG или PNG)." });
        const blob = await shrinkImage(file, 1200);
        const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) fail(error);
        return sb.storage.from("photos").getPublicUrl(path).data.publicUrl;
      },
      async deleteService(id) {
        requireSession();
        const { error } = await sb.from("services").delete().eq("id", id);
        if (error) fail(error);
      },

      // Заметки о клиентах (ключ — цифры телефона)
      async getClientNotes() {
        requireSession();
        const { data, error } = await sb.from("client_notes").select("phone, note");
        if (error) fail(error);
        const out = {};
        (data || []).forEach((r) => { out[r.phone] = r.note; });
        return out;
      },
      /* Таблицы админ-системы (склад, финансы, лояльность, графики, настройки).
         Доступ только у владельца — это проверяет сама база. */
      db: {
        async select(table, build) {
          requireSession();
          let q = sb.from(table).select("*");
          if (build) q = build(q);
          const { data, error } = await q;
          if (error) fail(error);
          return data || [];
        },
        async insert(table, row) {
          requireSession();
          const { error } = await sb.from(table).insert(row);
          if (error) fail(error.code === "23505" ? { message: "invalid" } : error);
        },
        async update(table, match, patch) {
          requireSession();
          let q = sb.from(table).update(patch);
          Object.keys(match).forEach((k) => { q = q.eq(k, match[k]); });
          const { error } = await q;
          if (error) fail(error);
        },
        async upsert(table, row, onConflict) {
          requireSession();
          const { error } = await sb.from(table).upsert(row, { onConflict });
          if (error) fail(error);
        },
        async remove(table, match) {
          requireSession();
          let q = sb.from(table).delete();
          Object.keys(match).forEach((k) => { q = q.eq(k, match[k]); });
          const { error } = await q;
          if (error) fail(error);
        }
      },

      async saveClientNote(phone, note) {
        requireSession();
        const { error } = await sb.from("client_notes")
          .upsert({ phone, note, updated_at: new Date().toISOString() }, { onConflict: "phone" });
        if (error) fail(error);
      }
    };
  }

  /* =========================================================
     ДЕМО — localStorage этого браузера
     ========================================================= */
  function createDemo() {
    const STORE_KEY = "skil-demo-v1";
    const SESSION_KEY = "skil-session";
    // Демо-доступы работают ТОЛЬКО в демо-режиме. С общей базой
    // вход идёт по настоящим паролям из Supabase, эти не действуют.
    const DEMO_ACCOUNTS = [
      { login: "aslan", password: "aslan123", role: "barber", barberId: "aslan" },
      { login: "iskandar", password: "iskandar123", role: "barber", barberId: "iskandar" },
      { login: "akbar", password: "akbar123", role: "barber", barberId: "akbar" },
      { login: "salim", password: "salim123", role: "barber", barberId: "salim" },
      { login: "owner", password: "owner123", role: "owner", barberId: null }
    ];
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    let memoryStore = [];
    let memorySession = null;

    function load() {
      try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
      catch (e) { return memoryStore; }
    }
    function save(list) {
      memoryStore = list;
      try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch (e) { /* хранилище недоступно */ }
      notify();
    }
    window.addEventListener("storage", (e) => { if (e.key === STORE_KEY) notify(); });

    const api = {
      mode: "demo",
      ready: Promise.resolve(),
      servicesReady: Promise.resolve(),
      // Отзывы есть только с общей базой
      async getReviews() { return []; },
      async getRating() { return { avg: null, total: 0 }; },
      async getReviewForm() { return null; },
      async submitReview() { throw new Error("network"); },

      async getDay(date) {
        return load()
          .filter((e) => e.date === date)
          .map(({ barberId, date: d, time, duration }) => ({ barberId, date: d, time, duration }));
      },

      async createBooking({ barberId, date, time, service, name, phone }) {
        const list = load();
        const duration = serviceDuration(service);
        if (isPast(date, time)) throw new Error("taken");
        let id = barberId;
        if (barberId === "any") {
          const free = BARBERS.find((b) => isSlotFree(list, b.id, date, time, duration));
          if (!free) throw new Error("taken");
          id = free.id;
        } else if (!isSlotFree(list, id, date, time, duration)) {
          throw new Error("taken");
        }
        const entry = { id: uid(), type: "booking", barberId: id, date, time, duration, service, name, phone, createdAt: Date.now() };
        list.push(entry);
        save(list);
        return entry;
      },

      async login(login, password) {
        const acc = DEMO_ACCOUNTS.find((a) => a.login === login.trim().toLowerCase() && a.password === password);
        if (!acc) throw new Error("bad-credentials");
        const s = { login: acc.login, role: acc.role, barberId: acc.barberId };
        memorySession = s;
        try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* только в памяти */ }
        return s;
      },
      session() {
        try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || memorySession; }
        catch (e) { return memorySession; }
      },
      logout() {
        memorySession = null;
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ничего */ }
      },

      async getSchedule(date, barberId) {
        const s = requireSession();
        return load().filter((e) =>
          e.date === date &&
          (s.role === "owner" ? (!barberId || e.barberId === barberId) : e.barberId === s.barberId));
      },

      async getVisibleBookings() {
        const s = requireSession();
        return load().filter((e) => e.type === "booking" && (s.role === "owner" || e.barberId === s.barberId));
      },

      async blockSlot(barberId, date, time, note) {
        const s = requireSession();
        if (!canEdit(s, barberId)) throw new Error("forbidden");
        const list = load();
        if (!isSlotFree(list, barberId, date, time, SLOT_STEP)) throw new Error("taken");
        list.push({ id: uid(), type: "block", barberId, date, time, duration: SLOT_STEP, note: note || "", createdAt: Date.now() });
        save(list);
      },

      async removeEntry(id) {
        const s = requireSession();
        const list = load();
        const entry = list.find((e) => e.id === id);
        if (!entry) return;
        if (!canEdit(s, entry.barberId)) throw new Error("forbidden");
        save(list.filter((e) => e.id !== id));
      }
    };
    function requireSession() {
      const s = api.session();
      if (!s) throw new Error("auth");
      return s;
    }
    return api;
  }

  /* ---------- Выбор режима ---------- */
  const cfg = window.SKIL_CONFIG || {};
  const key = String(cfg.supabaseKey || "").trim();
  let backend;

  if (cfg.supabaseUrl && key) {
    if (/^sb_secret_/.test(key) || /service_role/.test(atobSafe(key.split(".")[1]))) {
      // Секретный ключ в коде сайта = полный доступ к базе для любого посетителя
      console.error("SKILL BARBERS: в config.js вставлен СЕКРЕТНЫЙ ключ. Замените его на Publishable / anon ключ.");
      warnBanner("Ошибка настройки: в config.js вставлен секретный ключ Supabase. Замените его на Publishable (anon) ключ.");
      backend = createOffline();
    } else if (!window.supabase || !window.supabase.createClient) {
      console.error("SKILL BARBERS: не загрузилась библиотека Supabase.");
      backend = createOffline();
    } else {
      backend = createCloud({
        supabaseUrl: String(cfg.supabaseUrl).trim(), supabaseKey: key,
        loginDomain: cfg.loginDomain, loginEmail: cfg.loginEmail, vapidPublicKey: cfg.vapidPublicKey
      });
    }
  } else {
    backend = createDemo();
  }

  // База настроена, но недоступна: ничего не сохраняем молча на устройстве,
  // а честно показываем ошибку — клиент позвонит или попробует позже
  function createOffline() {
    const off = async () => { throw new Error("network"); };
    return Object.assign(createDemo(), { mode: "offline", getDay: off, createBooking: off, login: off });
  }

  function atobSafe(s) {
    try { return atob(String(s || "").replace(/-/g, "+").replace(/_/g, "/")); } catch (e) { return ""; }
  }
  function warnBanner(text) {
    const show = () => {
      const bar = document.createElement("div");
      bar.textContent = text;
      bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:12px 16px;background:#b4553f;color:#fff;font:600 14px/1.4 sans-serif;text-align:center";
      document.body.appendChild(bar);
    };
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
  }

  window.SkilData = Object.assign({}, common, backend);
})();
