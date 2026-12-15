/* =========================================================
   SKILL BARBERSHOP — кабинет барбера и владельца
   Работает через window.SkilData (data.js).
   ========================================================= */
(function () {
  "use strict";

  const D = window.SkilData;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ALL = "all";
  const DAYS_AHEAD = 14;

  // Любой текст от клиентов выводим только экранированным
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const telHref = (phone) => "tel:" + String(phone).replace(/[^\d+]/g, "");

  const loginView = $("#loginView");
  const dashView = $("#dashView");
  const logoutBtn = $("#logoutBtn");
  const loginForm = $("#loginForm");
  const loginError = $("#loginError");
  const tabsBox = $("#barberTabs");
  const daysBox = $("#days");
  const statsBox = $("#stats");
  const scheduleBox = $("#schedule");
  const toastsBox = $("#toasts");

  const view = { date: D.localISO(), barber: null };
  let seen = new Set(); // id записей, о которых уже показали уведомление

  /* ---------- Даты ---------- */
  const parseISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  const dayLong = (iso) => parseISO(iso).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  const endTime = (e) => D.toTime(D.toMin(e.time) + e.duration);

  /* ---------- Вход ---------- */
  function fieldError(input, msg) {
    const el = input.closest(".field").querySelector(".field-error");
    el.textContent = msg;
    input.classList.toggle("is-invalid", Boolean(msg));
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  }

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.textContent = "";
    const login = $("#loginName");
    const pass = $("#loginPass");
    const ok = [
      fieldError(login, login.value.trim() ? "" : "Введите логин"),
      fieldError(pass, pass.value ? "" : "Введите пароль")
    ].every(Boolean);
    if (!ok) { (login.value.trim() ? pass : login).focus(); return; }
    try {
      await D.login(login.value, pass.value);
      loginForm.reset();
      await showDash();
    } catch (err) {
      loginError.textContent = err.message === "network"
        ? "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз."
        : err.message === "no-profile"
          ? "Аккаунт не привязан к мастеру. Обратитесь к владельцу барбершопа."
          : "Неверный логин или пароль.";
      pass.value = "";
      pass.focus();
    }
  });
  $$("input", loginForm).forEach((i) => i.addEventListener("input", () => {
    if (i.classList.contains("is-invalid")) fieldError(i, "");
    loginError.textContent = "";
  }));

  logoutBtn.addEventListener("click", async () => {
    await disablePush(false); // этот телефон больше не получает уведомления этого мастера
    D.logout();
    view.barber = null;
    view.date = D.localISO();
    showDash();
    $("#loginName").focus();
  });

  /* ---------- Кабинет ---------- */
  async function showDash() {
    const s = D.session();
    loginView.hidden = Boolean(s);
    dashView.hidden = !s;
    logoutBtn.hidden = !s;
    // Владельцу — быстрый переход в админ-панель (там он уже будет вошедшим)
    document.getElementById("adminLink").hidden = !s || s.role !== "owner";
    if (!s) return;

    if (s.role === "owner") {
      $("#dashRole").textContent = "Кабинет владельца";
      view.barber = view.barber || ALL;
      tabsBox.hidden = false;
    } else {
      $("#dashRole").textContent = "Кабинет барбера";
      view.barber = s.barberId;
      tabsBox.hidden = true;
    }
    renderNotify();
    if (notifyOn()) enablePush(); // привязать уведомления телефона к вошедшему мастеру

    seen = new Set((await D.getVisibleBookings().catch(() => [])).map((e) => e.id));
    await render();
  }

  async function render() {
    const s = D.session();
    if (!s) return;
    $("#dashTitle").textContent = view.barber === ALL ? "Все мастера" : D.barberName(view.barber);
    if (s.role === "owner") renderTabs();
    try {
      await renderDays();
      if (view.barber === ALL) await renderOverview();
      else await renderBarberDay();
    } catch (err) {
      if (err.message === "auth") { showDash(); return; }
      scheduleBox.innerHTML = '<p class="schedule__empty">Нет связи с сервером. Расписание обновится, когда появится интернет.</p>';
    }
  }

  function renderTabs() {
    const items = [{ id: ALL, name: "Все мастера" }].concat(D.BARBERS);
    tabsBox.innerHTML = items.map((b) =>
      `<button type="button" role="tab" class="dash__tab${b.id === view.barber ? " is-active" : ""}"
        aria-selected="${b.id === view.barber}" data-barber="${b.id}">${esc(b.name)}</button>`).join("");
  }
  tabsBox.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-barber]");
    if (!btn) return;
    view.barber = btn.dataset.barber;
    render();
  });

  async function renderDays() {
    const today = new Date();
    const chips = [];
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      const iso = D.localISO(d);
      const entries = await D.getSchedule(iso, view.barber === ALL ? null : view.barber);
      const bookings = entries.filter((x) => x.type === "booking").length;
      const wd = i === 0 ? "Сегодня" : i === 1 ? "Завтра" : d.toLocaleDateString("ru-RU", { weekday: "short" });
      chips.push(`<button type="button" role="tab" class="day${iso === view.date ? " is-active" : ""}"
          aria-selected="${iso === view.date}" data-date="${iso}">
          <span class="day__wd">${wd}</span>
          <span class="day__num">${d.getDate()}</span>
          <span class="day__mon">${d.toLocaleDateString("ru-RU", { month: "short" })}</span>
          ${bookings ? `<span class="day__count" aria-label="записей: ${bookings}">${bookings}</span>` : ""}
        </button>`);
    }
    daysBox.innerHTML = chips.join("");
  }
  daysBox.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-date]");
    if (!btn) return;
    view.date = btn.dataset.date;
    render();
  });

  /* Расписание одного мастера на день */
  async function renderBarberDay() {
    const entries = await D.getSchedule(view.date, view.barber);
    const bookings = entries.filter((e) => e.type === "booking").length;
    const blocks = entries.filter((e) => e.type === "block").length;
    let free = 0;

    const rows = D.slotTimes().map((time) => {
      const t = D.toMin(time);
      const end = D.toTime(t + D.SLOT_STEP);
      const entry = entries.find((e) => D.toMin(e.time) <= t && t < D.toMin(e.time) + e.duration);
      const past = D.isPast(view.date, time);
      const timeCell = `<div class="srow__time">${time}<span>–${end}</span></div>`;

      if (entry && entry.type === "booking") {
        return `<div class="srow srow--booking${past ? " srow--past" : ""}">
          ${timeCell}
          <div class="srow__info">
            <span class="srow__tag">Запись</span>
            <strong>${esc(entry.name)}</strong>
            <a href="${telHref(entry.phone)}" class="srow__phone">${esc(entry.phone)}</a>
            <span class="srow__meta">${esc(entry.service)} · ${entry.time}–${endTime(entry)}</span>
          </div>
          <div class="srow__actions">
            ${past ? "" : `<button type="button" class="sbtn sbtn--danger" data-action="cancel" data-id="${entry.id}">Отменить запись</button>`}
          </div>
        </div>`;
      }
      if (entry && entry.type === "block") {
        return `<div class="srow srow--block${past ? " srow--past" : ""}">
          ${timeCell}
          <div class="srow__info">
            <span class="srow__tag">Занято</span>
            <strong>${entry.note ? esc(entry.note) : "Отмечено мастером"}</strong>
            <span class="srow__meta">Клиенты на сайте видят это время как занятое</span>
          </div>
          <div class="srow__actions">
            ${past ? "" : `<button type="button" class="sbtn" data-action="remove" data-id="${entry.id}">Освободить</button>`}
          </div>
        </div>`;
      }
      if (past) {
        return `<div class="srow srow--past">${timeCell}<div class="srow__info"><span class="srow__muted">Время прошло</span></div><div class="srow__actions"></div></div>`;
      }
      free++;
      return `<div class="srow srow--free" data-time="${time}">
        ${timeCell}
        <div class="srow__info"><span class="srow__muted">Свободно</span></div>
        <div class="srow__actions">
          <button type="button" class="sbtn sbtn--primary" data-action="block-open" data-time="${time}">Отметить занятым</button>
        </div>
      </div>`;
    });

    statsBox.innerHTML = `
      <p class="dash__date">${esc(dayLong(view.date))}</p>
      <ul class="stats">
        <li><strong>${bookings}</strong> ${plural(bookings, "запись", "записи", "записей")}</li>
        <li><strong>${blocks}</strong> отмечено занятым</li>
        <li><strong>${free}</strong> свободно</li>
      </ul>`;
    scheduleBox.innerHTML = `<div class="srows">${rows.join("")}</div>`;
  }

  /* Обзор всех мастеров (владелец) */
  async function renderOverview() {
    const entries = await D.getSchedule(view.date, null);
    const bookings = entries.filter((e) => e.type === "booking").length;
    statsBox.innerHTML = `
      <p class="dash__date">${esc(dayLong(view.date))}</p>
      <ul class="stats">
        <li><strong>${bookings}</strong> ${plural(bookings, "запись", "записи", "записей")} у всех мастеров</li>
        <li><strong>${entries.length - bookings}</strong> отмечено занятым</li>
      </ul>`;

    const head = D.BARBERS.map((b) =>
      `<th scope="col"><button type="button" class="overview__barber" data-barber="${b.id}">${esc(b.name)}</button></th>`).join("");
    const body = D.slotTimes().map((time) => {
      const t = D.toMin(time);
      const cells = D.BARBERS.map((b) => {
        const e = entries.find((x) => x.barberId === b.id && D.toMin(x.time) <= t && t < D.toMin(x.time) + x.duration);
        if (e && e.type === "booking") {
          return `<td class="cell cell--booking"><strong>${esc(e.name)}</strong><span>${esc(e.service)}</span></td>`;
        }
        if (e) return `<td class="cell cell--block"><strong>Занято</strong><span>${esc(e.note || "отмечено мастером")}</span></td>`;
        return `<td class="cell${D.isPast(view.date, time) ? " cell--past" : ""}">${D.isPast(view.date, time) ? "—" : "свободно"}</td>`;
      }).join("");
      return `<tr><th scope="row">${time}</th>${cells}</tr>`;
    }).join("");

    scheduleBox.innerHTML = `
      <div class="overview-wrap">
        <table class="overview">
          <thead><tr><th scope="col">Время</th>${head}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <p class="dash__note">Нажмите на имя мастера, чтобы отметить время или отменить запись.</p>`;
  }
  scheduleBox.addEventListener("click", (e) => {
    const b = e.target.closest(".overview__barber");
    if (b) { view.barber = b.dataset.barber; render(); }
  });

  /* ---------- Действия в расписании ---------- */
  scheduleBox.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "block-open") {
      const row = btn.closest(".srow");
      const time = btn.dataset.time;
      row.querySelector(".srow__actions").innerHTML = `
        <form class="block-form" data-time="${time}">
          <label class="visually-hidden" for="note-${time}">Причина (необязательно)</label>
          <input class="field__input block-form__input" id="note-${time}" maxlength="60" placeholder="Причина, необязательно">
          <button type="submit" class="sbtn sbtn--primary">Сохранить</button>
          <button type="button" class="sbtn" data-action="block-cancel">Отмена</button>
        </form>`;
      row.querySelector("input").focus();
      return;
    }
    if (action === "block-cancel") { render(); return; }

    if (action === "remove") {
      await safely(() => D.removeEntry(btn.dataset.id));
      return;
    }

    // Отмена записи клиента — в два нажатия, чтобы не отменить случайно
    if (action === "cancel") {
      if (btn.dataset.confirm !== "1") {
        btn.dataset.confirm = "1";
        btn.textContent = "Точно отменить?";
        btn.classList.add("is-confirm");
        setTimeout(() => {
          if (btn.isConnected) { btn.dataset.confirm = ""; btn.textContent = "Отменить запись"; btn.classList.remove("is-confirm"); }
        }, 4000);
        return;
      }
      await safely(() => D.removeEntry(btn.dataset.id));
    }
  });

  scheduleBox.addEventListener("submit", async (e) => {
    const form = e.target.closest(".block-form");
    if (!form) return;
    e.preventDefault();
    const note = form.querySelector("input").value.trim();
    await safely(() => D.blockSlot(view.barber, view.date, form.dataset.time, note));
  });

  async function safely(fn) {
    try {
      await fn();
    } catch (err) {
      showToast({ title: "Не получилось", text: err.message === "taken" ? "Это время уже занято." : err.message === "network" ? "Нет связи с сервером. Проверьте интернет." : "Попробуйте ещё раз." });
    }
    await render();
  }

  /* ---------- Уведомления: звук + на экране устройства ----------
     — уведомление в углу кабинета (всегда, пока кабинет открыт);
     — звуковой сигнал (после нажатия «Включить уведомления»);
     — системное уведомление на экране телефона/компьютера.
       На iPhone — только если кабинет добавлен на экран «Домой».
     Когда кабинет закрыт — push (см. ниже). */
  const NOTIFY_KEY = "skil-notify";
  const notifyBtn = $("#notifyBtn");
  const notifyStatus = $("#notifyStatus");
  const soundTestBtn = $("#soundTestBtn");
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isTouch = window.matchMedia("(hover: none)").matches;
  const hasSystemNotify = "Notification" in window;
  let swReg = null;
  let audioCtx = null;

  // Service worker работает только на https (Netlify) или localhost
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").then((reg) => { swReg = reg; }).catch(() => {});
  }

  const notifyOn = () => { try { return localStorage.getItem(NOTIFY_KEY) === "on"; } catch (e) { return false; } };
  const setNotify = (on) => { try { localStorage.setItem(NOTIFY_KEY, on ? "on" : "off"); } catch (e) { /* ничего */ } };
  const audioReady = () => Boolean(audioCtx) && audioCtx.state === "running";

  // Браузеры разрешают звук только после касания — включаем его по первому нажатию
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume().then(renderNotify);
    } catch (e) { /* звук недоступен */ }
  }
  ["pointerdown", "keydown"].forEach((type) =>
    document.addEventListener(type, () => { if (notifyOn() && !audioReady()) unlockAudio(); }, { passive: true }));

  // Мягкий двухтональный сигнал, без звуковых файлов
  function chime() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    [[880, 0], [1318.5, 0.18]].forEach(([freq, delay]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.3, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.9);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 1);
    });
  }

  /* ---------- Push: уведомления, когда кабинет закрыт ----------
     Телефон подписывается на push, подписка хранится в Supabase.
     При новой записи сервер (Edge Function notify-booking) шлёт push
     мастеру и владельцу. На iPhone — только с экрана «Домой», iOS 16.4+. */
  const swAllowed = location.protocol === "https:" || location.hostname === "localhost";
  const canPush = () => D.mode === "cloud" && Boolean(D.vapidPublicKey) && swAllowed &&
    "serviceWorker" in navigator && "PushManager" in window && hasSystemNotify;
  let pushActive = false;

  function keyBytes(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  async function enablePush() {
    if (!canPush() || Notification.permission !== "granted" || !D.session()) return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(D.vapidPublicKey) });
      }
      await D.savePush(sub);
      pushActive = true;
    } catch (e) {
      pushActive = false;
      console.warn("SKILL BARBERSHOP: push не подключился", e);
    }
    renderNotify();
    return pushActive;
  }

  async function disablePush(unsubscribe) {
    pushActive = false;
    if (!canPush()) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      if (!sub) return;
      await D.removePush(sub.endpoint).catch(() => {});
      if (unsubscribe) await sub.unsubscribe();
    } catch (e) { /* ничего */ }
  }

  async function systemNotify(title, body) {
    if (!hasSystemNotify || Notification.permission !== "granted") return;
    const options = { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "skil-" + Date.now() };
    try {
      const reg = swReg || ("serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null);
      if (reg) await reg.showNotification(title, options);
      else new Notification(title, options);
    } catch (e) { /* устройство не показало уведомление */ }
  }

  function renderNotify() {
    const on = notifyOn();
    notifyBtn.textContent = on ? "Выключить уведомления" : "Включить уведомления";
    notifyBtn.classList.toggle("btn--primary", !on);
    notifyBtn.classList.toggle("btn--line-dark", on);
    let text;
    if (!on) {
      text = "Выключено. Нажмите кнопку, чтобы слышать сигнал и видеть уведомления о новых записях.";
    } else if (pushActive) {
      text = "Включено. Уведомления о новых записях приходят на этот телефон, даже когда кабинет закрыт. Пока кабинет открыт — ещё и звук с уведомлением в углу.";
    } else if (hasSystemNotify && Notification.permission === "granted") {
      text = "Включено: звуковой сигнал, уведомление в углу кабинета и на экране устройства, пока кабинет открыт или свёрнут.";
      if (canPush()) text += " Уведомления при закрытом кабинете подключаются… Если эта надпись не меняется, нажмите «Выключить» и снова «Включить».";
    } else if (hasSystemNotify && Notification.permission === "denied") {
      text = "Звук и уведомления в кабинете включены. Уведомления на экране запрещены — разрешите их для этого сайта в настройках браузера.";
    } else if (isIOS && !isStandalone) {
      text = "Звук и уведомления в кабинете включены. Чтобы уведомления появлялись и на экране iPhone: в Safari нажмите «Поделиться» → «На экран „Домой“», откройте кабинет со значка Skill Barbershop и нажмите эту кнопку ещё раз.";
    } else if (!hasSystemNotify) {
      text = "Звук и уведомления в кабинете включены. Этот браузер не умеет показывать уведомления на экране устройства.";
    } else {
      text = "Звук и уведомления в кабинете включены. Чтобы видеть их и на экране устройства, нажмите «Выключить» и снова «Включить», затем «Разрешить».";
    }
    if (on && !audioReady()) text += " Коснитесь экрана один раз, чтобы включить звук.";
    if (on && D.mode !== "cloud") text += " Демо-режим: видны только записи с этого устройства.";
    notifyStatus.textContent = text;
  }

  notifyBtn.addEventListener("click", async () => {
    if (notifyOn()) {
      setNotify(false);
      await disablePush(true);
      renderNotify();
      return;
    }
    unlockAudio();
    setNotify(true);
    if (hasSystemNotify && Notification.permission === "default") {
      try { await Notification.requestPermission(); } catch (e) { /* отказ */ }
    }
    chime();
    showToast({ title: "Уведомления включены", text: "Так будет выглядеть уведомление о новой записи." });
    systemNotify("Уведомления включены", "Так будут выглядеть уведомления о новых записях SKILL BARBERSHOP.");
    renderNotify();
    await enablePush();
  });

  soundTestBtn.addEventListener("click", () => {
    unlockAudio();
    setTimeout(chime, 50);
    setTimeout(renderNotify, 100);
  });

  /* ---------- Уведомление в углу кабинета ---------- */
  function showToast({ title, text, sub }) {
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.innerHTML = `
      <button type="button" class="toast__close" aria-label="Закрыть уведомление"></button>
      <strong class="toast__title">${esc(title)}</strong>
      <p class="toast__text">${text}</p>
      ${sub ? `<p class="toast__sub">${esc(sub)}</p>` : ""}`;
    el.querySelector(".toast__close").addEventListener("click", () => el.remove());
    toastsBox.prepend(el);
    setTimeout(() => el.remove(), 15000);
  }

  D.subscribe(async () => {
    const s = D.session();
    if (!s) return;
    const list = await D.getVisibleBookings().catch(() => []);
    list.filter((e) => !seen.has(e.id)).forEach((e) => {
      seen.add(e.id);
      showToast({
        title: "Новая запись",
        text: `${esc(dayLong(e.date))}, ${e.time}–${endTime(e)}` +
          (s.role === "owner" ? ` · ${esc(D.barberName(e.barberId))}` : "") +
          `<br>${esc(e.service)}<br>${esc(e.name)}, <a href="${telHref(e.phone)}">${esc(e.phone)}</a>`,
      });
      if (notifyOn()) {
        chime();
        // На экране устройства: на телефоне всегда, на компьютере — если вкладка свёрнута.
        // Если подключён push, системное уведомление пришлёт сервер — второе не показываем.
        if (!pushActive && (isTouch || document.hidden)) {
          systemNotify("Новая запись — " + D.barberName(e.barberId),
            `${dayLong(e.date)}, ${e.time}–${endTime(e)}\n${e.service}\n${e.name}, ${e.phone}`);
        }
      }
    });
    render();
  });

  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  D.ready.then(showDash);
})();
