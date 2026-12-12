/* =========================================================
   SKIL BARBERS — слой данных (записи, занятость, вход барберов)

   СЕЙЧАС: ДЕМО-РЕЖИМ. Всё хранится в localStorage этого браузера.
   Можно проверить всю систему на одном компьютере: открыть сайт
   и кабинет барбера в двух вкладках — изменения видны сразу.

   ШАГ 2: здесь же подключается Supabase (общая база для всех
   клиентов и барберов) и уведомления в Telegram. Остальные файлы
   при этом менять почти не придётся — они работают только через
   объект window.SkilData.
   ========================================================= */
(function () {
  "use strict";

  const STORE_KEY = "skil-demo-v1";
  const SESSION_KEY = "skil-session";

  /* ИЗМЕНИТЕ ЗДЕСЬ: барберы */
  const BARBERS = [
    { id: "aslan", name: "Аслан" },
    { id: "iskandar", name: "Искандар" },
    { id: "akbar", name: "Акбар" },
    { id: "salim", name: "Салим" }
  ];

  /* ИЗМЕНИТЕ ЗДЕСЬ: услуги, цены и длительность (в минутах) */
  const SERVICES = [
    { name: "Классическая стрижка", price: "120 сомони", duration: 60 },
    { name: "Стрижка ножницами", price: "уточнить", duration: 60 },
    { name: "Fade / skin fade", price: "уточнить", duration: 60 },
    { name: "Стрижка машинкой", price: "уточнить", duration: 60 },
    { name: "Моделирование и уход за бородой", price: "уточнить", duration: 60 },
    { name: "Чистка лица", price: "уточнить", duration: 60 },
    { name: "Комплекс «стрижка + борода»", price: "уточнить", duration: 60 }
  ];

  /* ИЗМЕНИТЕ ЗДЕСЬ: часы работы (Пн–Вс, 10:00–22:00) и шаг сетки */
  const HOURS = { start: 10, end: 22 };
  const SLOT_STEP = 60;

  /* Демо-доступы — только для проверки на этом компьютере.
     В рабочей версии логины и пароли хранятся в Supabase,
     а не в коде сайта. */
  const DEMO_ACCOUNTS = [
    { login: "aslan", password: "aslan123", role: "barber", barberId: "aslan" },
    { login: "iskandar", password: "iskandar123", role: "barber", barberId: "iskandar" },
    { login: "akbar", password: "akbar123", role: "barber", barberId: "akbar" },
    { login: "salim", password: "salim123", role: "barber", barberId: "salim" },
    { login: "owner", password: "owner123", role: "owner", barberId: null }
  ];

  /* ---------- Вспомогательное ---------- */
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const toTime = (min) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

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
    return b ? b.name : "";
  }

  function serviceDuration(name) {
    const s = SERVICES.find((x) => x.name === name);
    return s ? s.duration : SLOT_STEP;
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

  /* ---------- Хранилище (демо: localStorage) ---------- */
  let memoryStore = [];
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
    catch (e) { return memoryStore; }
  }
  function save(list) {
    memoryStore = list;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch (e) { /* хранилище недоступно */ }
    listeners.forEach((cb) => cb());
  }

  const listeners = [];
  window.addEventListener("storage", (e) => {
    if (e.key === STORE_KEY) listeners.forEach((cb) => cb());
  });

  function requireSession() {
    const s = api.session();
    if (!s) throw new Error("auth");
    return s;
  }
  function canEdit(s, barberId) {
    return s.role === "owner" || s.barberId === barberId;
  }

  /* ---------- Публичный интерфейс ---------- */
  const api = {
    mode: "demo",
    BARBERS, SERVICES, HOURS, SLOT_STEP, DEMO_ACCOUNTS,
    toMin, toTime, localISO, slotTimes, barberName, serviceDuration, isSlotFree, isPast,

    /* Для сайта: занятость на день БЕЗ личных данных клиентов */
    async getDay(date) {
      return load()
        .filter((e) => e.date === date)
        .map(({ barberId, date: d, time, duration }) => ({ barberId, date: d, time, duration }));
    },

    /* Для сайта: создать запись. barberId может быть "any" — тогда
       назначается первый свободный барбер. Ошибка "taken" — время уже занято. */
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
      const entry = {
        id: uid(), type: "booking", barberId: id, date, time, duration,
        service, name, phone, createdAt: Date.now()
      };
      list.push(entry);
      save(list);
      // ШАГ 2: здесь сервер отправит барберу сообщение в Telegram.
      return entry;
    },

    /* ---------- Вход барбера / владельца ---------- */
    async login(login, password) {
      const acc = DEMO_ACCOUNTS.find((a) => a.login === login.trim().toLowerCase() && a.password === password);
      if (!acc) throw new Error("bad-credentials");
      const s = { login: acc.login, role: acc.role, barberId: acc.barberId };
      try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { api._session = s; }
      return s;
    },
    session() {
      try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || api._session || null; }
      catch (e) { return api._session || null; }
    },
    logout() {
      api._session = null;
      try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ничего */ }
    },

    /* ---------- Кабинет: полное расписание (с данными клиентов) ---------- */
    async getSchedule(date, barberId) {
      const s = requireSession();
      return load().filter((e) =>
        e.date === date &&
        (s.role === "owner" ? (!barberId || e.barberId === barberId) : e.barberId === s.barberId));
    },

    // Все записи, видимые этому пользователю (для уведомлений о новых)
    async getVisibleBookings() {
      const s = requireSession();
      return load().filter((e) => e.type === "booking" && (s.role === "owner" || e.barberId === s.barberId));
    },

    /* Барбер сам отмечает время как занятое */
    async blockSlot(barberId, date, time, note) {
      const s = requireSession();
      if (!canEdit(s, barberId)) throw new Error("forbidden");
      const list = load();
      if (!isSlotFree(list, barberId, date, time, SLOT_STEP)) throw new Error("taken");
      list.push({ id: uid(), type: "block", barberId, date, time, duration: SLOT_STEP, note: note || "", createdAt: Date.now() });
      save(list);
    },

    /* Освободить время или отменить запись */
    async removeEntry(id) {
      const s = requireSession();
      const list = load();
      const entry = list.find((e) => e.id === id);
      if (!entry) return;
      if (!canEdit(s, entry.barberId)) throw new Error("forbidden");
      save(list.filter((e) => e.id !== id));
    },

    /* Подписка на изменения (новые записи, отметки «занято») */
    subscribe(cb) { listeners.push(cb); }
  };

  window.SkilData = api;
})();
