/* =========================================================
   SKILL BARBERS — админ-система владельца
   Боковое меню: Отчёты · Журнал · Сотрудники · Клиенты · Услуги ·
   Товары · Финансы · Расчёт зарплат · Уведомления.
   Работает через window.SkilData (data.js), только с общей базой.
   ========================================================= */
(function () {
  "use strict";

  const D = window.SkilData;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const telHref = (phone) => "tel:" + String(phone).replace(/[^\d+]/g, "");
  const phoneKey = (p) => String(p || "").replace(/\D/g, "").slice(-9); // последние 9 цифр — без кода страны
  const phoneView = (key) => (key && key.length === 9 ? `+992 ${key.slice(0, 3)} ${key.slice(3, 5)} ${key.slice(5, 7)} ${key.slice(7)}` : key);
  const money = (n) => Number(n || 0).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  const num = (v) => (v === "" || v == null ? null : Number(v));
  const short = (v) => (v >= 1000 ? (v / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "K" : String(Math.round(v)));

  const OPEN = D.HOURS.start * 60;           // 10:00
  const CLOSE = D.HOURS.end * 60;            // 22:00
  const HALF = 30;
  const STATUS = { booked: "Записан", came: "Пришёл", no_show: "Не пришёл" };
  const METHODS = { cash: "Наличные", card: "Карта", transfer: "Перевод", certificate: "Сертификат", abonement: "Абонемент" };
  const MONEY_METHODS = ["cash", "card", "transfer"];
  const KASSAS = [
    { id: "cash", title: "Основная касса", sub: "Наличные на ресепшене", methods: ["cash"] },
    { id: "account", title: "Расчётный счёт", sub: "Карта и переводы", methods: ["card", "transfer"] }
  ];
  const WEEK = [["Пн", 1], ["Вт", 2], ["Ср", 3], ["Чт", 4], ["Пт", 5], ["Сб", 6], ["Вс", 0]];
  const EXPENSE_CATS = ["Аренда", "Расходники", "Коммунальные", "Реклама", "Зарплата", "Закупка товара", "Налоги", "Другое"];
  let expenseCats = EXPENSE_CATS.slice(); // меняются в «Настройках»
  // Цвета серий: первые три слота проверенной палитры (различимы и при нарушениях цветового зрения)
  const C1 = "#257de0", C2 = "#f47230", C3 = "#00b894";

  /* ---------- Даты ---------- */
  const parseISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return D.localISO(d); };
  const dayLong = (iso) => parseISO(iso).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  const dayShort = (iso) => parseISO(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  const dayFull = (iso) => parseISO(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  const wdShort = (iso) => ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"][parseISO(iso).getDay()];
  const endOf = (e) => D.toTime(D.toMin(e.time) + e.duration);
  const halfTimes = (from = OPEN, to = CLOSE - HALF) => { const out = []; for (let m = from; m <= to; m += HALF) out.push(D.toTime(m)); return out; };
  const today = () => D.localISO();
  const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
  const dayList = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
  const monthStart = (iso) => iso.slice(0, 8) + "01";

  /* ---------- Состояние ---------- */
  const view = {
    page: "journal", date: today(),
    from: addDays(today(), -29), to: today(),
    finFrom: monthStart(today()), finTo: today(), finKassa: "all",
    payPeriod: "month", loyaltyTab: "abonements", segment: "all", goodsCat: "", movesTab: "in"
  };
  let services = [];             // все услуги (вместе с выключенными)
  let hours = [];                // график работы мастеров
  let barberDays = [];           // особые дни: выходной или другое время на конкретную дату
  let barbersCfg = [];           // мастера из базы: должность, телефон, проценты
  let dayEntries = [];           // записи открытого дня
  let busy = false;
  const page = $("#page");

  /* ---------- Уведомления в углу ---------- */
  function toast(title, text, isError) {
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " toast--error" : "");
    el.setAttribute("role", "status");
    el.innerHTML = `<button type="button" class="toast__close" aria-label="Закрыть"></button>
      <strong class="toast__title">${esc(title)}</strong>${text ? `<p class="toast__text">${esc(text)}</p>` : ""}`;
    el.querySelector(".toast__close").addEventListener("click", () => el.remove());
    $("#toasts").prepend(el);
    setTimeout(() => el.remove(), 7000);
  }
  function errorText(err) {
    if (err && err.userText) return err.userText;
    return {
      taken: "Это время у мастера уже занято.",
      network: "Нет связи с сервером. Проверьте интернет.",
      forbidden: "Нет прав. Войдите как администратор.",
      invalid: "Проверьте данные: такое название или код уже есть, или поле заполнено неверно."
    }[err && err.message] || "Не получилось. Попробуйте ещё раз.";
  }
  const userError = (text) => Object.assign(new Error("user"), { userText: text });

  // Сохранить → (закрыть окно) → обновить страницу. Ошибку показать в errEl или в углу.
  async function save(fn, okText, errEl, opts = {}) {
    if (busy) return false;
    busy = true;
    try {
      await fn();
      if (okText) toast(okText);
      if (opts.goToDate && view.page === "journal") view.date = opts.goToDate;
      if (!opts.keepOpen) closeDialogs();
      await renderPage();
      if (opts.after) await opts.after();
      return true;
    } catch (err) {
      if (errEl) errEl.textContent = errorText(err);
      else toast("Не получилось", errorText(err), true);
      return false;
    } finally {
      busy = false;
    }
  }

  /* ---------- Общие кусочки разметки ---------- */
  const barberOptions = (sel, withEmpty) => (withEmpty ? `<option value="">— без мастера —</option>` : "") +
    D.BARBERS.map((b) => `<option value="${b.id}"${b.id === sel ? " selected" : ""}>${esc(b.name)}</option>`).join("");
  const timeOptions = (sel, from, to) => halfTimes(from, to).map((t) => `<option${t === sel ? " selected" : ""}>${t}</option>`).join("");
  const durationOptions = (sel) => [15, 30, 45, 60, 75, 90, 120, 150, 180, 240]
    .map((m) => `<option value="${m}"${m === sel ? " selected" : ""}>${D.formatDuration(m)}</option>`).join("");
  // Длительность визита: шаг 15 минут, до 4 часов (и текущая, если она нестандартная)
  const visitDurations = (sel) => [...new Set([15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 210, 240, sel])].sort((a, b) => a - b)
    .map((m) => `<option value="${m}"${m === sel ? " selected" : ""}>${D.formatDuration(m)}</option>`).join("");
  const methodOptions = (sel, list = MONEY_METHODS) => list.map((m) => `<option value="${m}"${m === sel ? " selected" : ""}>${METHODS[m]}</option>`).join("");
  const seg = (id, items, sel, attr = "data-v") => `<div class="seg" id="${id}" role="radiogroup">
      ${items.map(([k, l]) => `<button type="button" class="seg__btn${k === sel ? " is-active" : ""}" ${attr}="${k}" role="radio" aria-checked="${k === sel}">${l}</button>`).join("")}
    </div>`;
  const empty = (text) => `<div class="adm-emptybox">${text}</div>`;
  const kpi = (label, value, sub, extra = "") => `<div class="kpi${extra}"><span class="kpi__label">${label}</span><strong class="kpi__value">${value}</strong><span class="kpi__sub">${sub || ""}</span></div>`;

  // Период «с — по» с быстрыми кнопками
  function rangeBar(idPrefix, from, to) {
    return `<div class="range" id="${idPrefix}">
      <label class="field"><span class="field__label">Период</span>
        <span class="range__inputs"><input class="field__input" type="date" name="from" value="${from}"><span>—</span><input class="field__input" type="date" name="to" value="${to}"></span></label>
      <div class="range__quick">
        <button type="button" class="sbtn" data-q="today">Сегодня</button>
        <button type="button" class="sbtn" data-q="7">7 дней</button>
        <button type="button" class="sbtn" data-q="30">30 дней</button>
        <button type="button" class="sbtn" data-q="month">Этот месяц</button>
        <button type="button" class="sbtn" data-q="prev">Прошлый месяц</button>
      </div>
      <span class="adm-muted">Выбрано ${daysBetween(from, to) + 1} ${plural(daysBetween(from, to) + 1, "день", "дня", "дней")}</span>
    </div>`;
  }
  function bindRange(id, apply) {
    const box = $("#" + id);
    const t = today();
    const d = parseISO(t);
    box.addEventListener("change", () => {
      const f = $("[name=from]", box).value, to = $("[name=to]", box).value;
      if (f && to && f <= to) apply(f, to);
    });
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-q]");
      if (!b) return;
      const q = b.dataset.q;
      if (q === "today") apply(t, t);
      if (q === "7") apply(addDays(t, -6), t);
      if (q === "30") apply(addDays(t, -29), t);
      if (q === "month") apply(monthStart(t), t);
      if (q === "prev") apply(D.localISO(new Date(d.getFullYear(), d.getMonth() - 1, 1)), D.localISO(new Date(d.getFullYear(), d.getMonth(), 0)));
    });
  }

  /* =========================================================
     ГРАФИКИ (SVG): линии/области с подсказкой, кольцо, полосы
     ========================================================= */
  const charts = new Map();
  let chartSeq = 0;
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v);
  }
  // days: ['2026-12-01', ...]; series: [{ name, color, values: [...] }]
  function lineChart(days, series, { area = false, height = 250, unit = "с.", width = 760 } = {}) {
    const id = "chart" + (++chartSeq);
    const W = width, H = height, L = 48, R = 14, T = 14, B = 30;
    const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
    const n = days.length;
    const x = (i) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
    const y = (v) => T + (H - T - B) * (1 - v / max);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((k) => `<line class="chart__grid" x1="${L}" x2="${W - R}" y1="${y(max * k)}" y2="${y(max * k)}"/>
      <text class="chart__ylab" x="${L - 8}" y="${y(max * k) + 4}">${short(max * k)}</text>`).join("");
    const ticks = Math.min(6, n);
    const xl = [];
    for (let k = 0; k < ticks; k++) {
      const i = ticks === 1 ? 0 : Math.round((k * (n - 1)) / (ticks - 1));
      const anchor = ticks > 1 && k === 0 ? "start" : ticks > 1 && k === ticks - 1 ? "end" : "middle";
      xl.push(`<text class="chart__xlab" x="${x(i)}" y="${H - 8}" text-anchor="${anchor}">${esc(dayShort(days[i]))}</text>`);
    }
    const paths = series.map((s) => {
      const d = s.values.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1)).join("");
      const fill = area ? `<path d="${d}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z" fill="${s.color}" fill-opacity="0.14"/>` : "";
      return `${fill}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    }).join("");
    charts.set(id, { days, series, x, W, L, R, unit });
    return `<div class="chart" data-chart="${id}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.name).join(", "))} по дням">
        ${grid}${xl.join("")}${paths}
        <line class="chart__cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
      </svg>
      ${series.length > 1 ? `<ul class="chart__legend">${series.map((s) => `<li><i style="background:${s.color}"></i>${esc(s.name)}</li>`).join("")}</ul>` : ""}
    </div>`;
  }
  function bindCharts(root) {
    const tip = $("#chartTip");
    $$(".chart[data-chart]", root).forEach((el) => {
      const c = charts.get(el.dataset.chart);
      const svg = $("svg", el);
      const cursor = $(".chart__cursor", el);
      const move = (e) => {
        const r = svg.getBoundingClientRect();
        const vx = ((e.clientX - r.left) / r.width) * c.W;
        const n = c.days.length;
        const step = n > 1 ? (c.W - c.L - c.R) / (n - 1) : 1;
        const i = Math.max(0, Math.min(n - 1, Math.round((vx - c.L) / step)));
        cursor.setAttribute("x1", c.x(i)); cursor.setAttribute("x2", c.x(i)); cursor.setAttribute("visibility", "visible");
        tip.innerHTML = `<strong>${esc(dayFull(c.days[i]))}</strong>` +
          c.series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}<b>${money(s.values[i])} ${c.unit}</b></span>`).join("");
        tip.hidden = false;
        const tw = tip.offsetWidth;
        tip.style.left = Math.min(window.innerWidth - tw - 8, Math.max(8, e.clientX + 14)) + "px";
        tip.style.top = (e.clientY + 14) + "px";
      };
      const leave = () => { tip.hidden = true; cursor.setAttribute("visibility", "hidden"); };
      svg.addEventListener("pointermove", move);
      svg.addEventListener("pointerdown", move);
      svg.addEventListener("pointerleave", leave);
    });
  }
  // Кольцо «доля целого»: parts = [{ label, value, color }]
  function donut(parts) {
    const total = parts.reduce((s, p) => s + p.value, 0);
    if (!total) return `<p class="adm-muted">Пока нет данных</p>`;
    const r = 42, C = 2 * Math.PI * r;
    let off = 0;
    const shown = parts.filter((p) => p.value > 0);
    const segs = shown.map((p) => {
      const len = (p.value / total) * C;
      const gap = shown.length > 1 ? 2 : 0;
      const s = `<circle r="${r}" cx="60" cy="60" fill="none" stroke="${p.color}" stroke-width="18"
        stroke-dasharray="${Math.max(0.5, len - gap)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"><title>${esc(p.label)}: ${money(p.value)} с.</title></circle>`;
      off += len;
      return s;
    }).join("");
    return `<div class="donut"><svg viewBox="0 0 120 120" role="img" aria-label="${esc(parts.map((p) => p.label + " " + money(p.value)).join(", "))}">${segs}</svg>
      <ul class="donut__legend">${parts.map((p) => `<li><i style="background:${p.color}"></i>${esc(p.label)}<b>${money(p.value)} с.</b><span>${Math.round((p.value / total) * 100)}%</span></li>`).join("")}</ul></div>`;
  }
  // Горизонтальные полосы: одна серия, один цвет, значение у конца полосы
  function hbars(items, emptyText) {
    const max = Math.max(0, ...items.map((i) => i.value));
    if (!items.length || !max) return `<p class="adm-muted">${emptyText}</p>`;
    return `<ul class="hbars">${items.map((i) => `
      <li class="hbars__row" title="${esc(i.label)}: ${esc(i.text)}">
        <span class="hbars__label">${esc(i.label)}</span>
        <span class="hbars__track"><span class="hbars__bar" style="width:${(i.value / max) * 100}%"></span></span>
        <span class="hbars__value">${esc(i.text)}</span>
      </li>`).join("")}</ul>`;
  }
  const delta = (cur, prev) => {
    if (!prev) return cur ? `<span class="delta delta--up">новое</span>` : "";
    const p = Math.round(((cur - prev) / prev) * 100);
    return `<span class="delta ${p >= 0 ? "delta--up" : "delta--down"}" title="к предыдущему периоду">${p >= 0 ? "↑" : "↓"} ${Math.abs(p)}%</span>`;
  };

  /* =========================================================
     МЕНЮ И СТРАНИЦЫ
     ========================================================= */
  const ICONS = {
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    users: '<circle cx="9" cy="9" r="3.5"/><circle cx="17" cy="10" r="2.5"/><path d="M2.5 19c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5M15 14.5c2.5 0 4.5 1.5 5.5 4.5"/>',
    scissors: '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8 8.5 20 17M8 15.5 20 7"/>',
    box: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
    money: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.2-.6-2.6-1.6M12 6v1.5M12 16.5V18"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };
  const MENU = [
    { id: "reports", label: "Отчёты", icon: "chart", items: [["reports/main", "Основные показатели"], ["reports/visits", "Записи"]] },
    { id: "journal", label: "Журнал записи", icon: "calendar", page: "journal" },
    { id: "staff", label: "Сотрудники", icon: "user", items: [["staff/list", "Список сотрудников"], ["staff/hours", "График работы"], ["staff/offs", "Выходные и перерывы"], ["staff/positions", "Должности"]] },
    { id: "clients", label: "Клиенты", icon: "users", items: [["clients/base", "Клиентская база"], ["clients/reviews", "Отзывы"], ["clients/loyalty", "Программа лояльности"]] },
    { id: "services", label: "Услуги", icon: "scissors", page: "services" },
    { id: "goods", label: "Товары", icon: "box", items: [["goods/list", "Все товары"], ["goods/moves", "Складские операции"]] },
    { id: "finance", label: "Финансы", icon: "money", items: [["finance/accounts", "Счета и кассы"], ["finance/ops", "Финансовые операции"], ["finance/expenses", "Расходы"]] },
    { id: "payroll", label: "Расчёт зарплат", icon: "wallet", page: "payroll" },
    { id: "notify", label: "Уведомления", icon: "bell", page: "notify" },
    { id: "settings", label: "Настройки", icon: "gear", page: "settings" }
  ];
  const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
  const titleOf = (p) => {
    for (const g of MENU) {
      if (g.page === p) return [g.label, ""];
      const it = (g.items || []).find(([k]) => k === p);
      if (it) return [it[1], g.label];
    }
    return ["", ""];
  };

  function renderSide() {
    const group = (p) => MENU.find((g) => g.page === p || (g.items || []).some(([k]) => k === p));
    const openId = (group(view.page) || {}).id;
    $("#sideNav").innerHTML = MENU.map((g) => g.page
      ? `<button type="button" class="side__item${g.page === view.page ? " is-active" : ""}" data-page="${g.page}">${icon(g.icon)}<span>${g.label}</span></button>`
      : `<div class="side__group${g.id === openId ? " is-open" : ""}">
          <button type="button" class="side__item${g.id === openId ? " is-active" : ""}" data-toggle="${g.id}" aria-expanded="${g.id === openId}">${icon(g.icon)}<span>${g.label}</span><svg class="side__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>
          <div class="side__sub">${g.items.map(([k, l]) => `<button type="button" class="side__link${k === view.page ? " is-active" : ""}" data-page="${k}">${l}</button>`).join("")}</div>
        </div>`).join("");
  }
  $("#sideNav").addEventListener("click", (e) => {
    const t = e.target.closest("[data-toggle]");
    if (t) { const g = t.closest(".side__group"); g.classList.toggle("is-open"); t.setAttribute("aria-expanded", g.classList.contains("is-open")); return; }
    const p = e.target.closest("[data-page]");
    if (p) go(p.dataset.page);
  });
  $(".side__journal").addEventListener("click", () => go("journal"));

  // Меню на телефоне — выезжает слева
  const setSide = (open) => { document.body.classList.toggle("side-open", open); $("#burger").setAttribute("aria-expanded", String(open)); };
  $("#burger").addEventListener("click", () => setSide(!document.body.classList.contains("side-open")));
  $("#sideBackdrop").addEventListener("click", () => setSide(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setSide(false); });

  function go(p) {
    if (location.hash !== "#" + p) location.hash = p;
    else renderPage();
  }
  window.addEventListener("hashchange", () => { if (!$("#appView").hidden) renderPage(); });

  function setHead(actions = "") {
    const [t, crumb] = titleOf(view.page);
    $("#pageTitle").textContent = t;
    $("#pageCrumb").textContent = crumb;
    $("#pageActions").innerHTML = actions;
    document.title = t + " — админ-панель SKILL BARBERS";
  }

  const PAGES = {};
  async function renderPage() {
    const p = location.hash.slice(1);
    view.page = PAGES[p] ? p : "journal";
    setSide(false);
    renderSide();
    setHead();
    try {
      await PAGES[view.page]();
      bindCharts(page);
    } catch (err) {
      if (err.message === "auth") { showLogin(); return; }
      page.innerHTML = empty("Не удалось загрузить: " + esc(errorText(err)));
    }
  }

  // Новые записи с сайта и правки с других устройств — обновляем открытую страницу
  D.subscribe(() => {
    if ($("#appView").hidden || busy || $("#entryDialog").open || $("#clientDialog").open) return;
    if (["journal", "reports/main", "reports/visits", "clients/base", "finance/accounts", "finance/ops"].includes(view.page)) renderPage();
  });

  /* =========================================================
     ВХОД
     ========================================================= */
  const loginForm = $("#loginForm");
  const loginError = $("#loginError");
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.textContent = "";
    const name = $("#loginName").value.trim();
    const pass = $("#loginPass").value;
    if (!name || !pass) { loginError.textContent = "Введите логин и код."; return; }
    try {
      await D.login(name, pass);
      $("#loginPass").value = "";
      await start();
    } catch (err) {
      loginError.textContent = err.message === "network" ? "Нет связи с сервером. Проверьте интернет."
        : err.message === "no-profile" ? "Этот аккаунт не привязан к барбершопу. Проверьте логин: для админки — admin."
        : "Неверный логин или код. Логин — admin, код — пароль владельца. Нажмите «Показать», чтобы проверить код.";
      $("#loginPass").focus();
    }
  });
  // Показать/скрыть код — на телефоне легко ошибиться в невидимом пароле
  $("#passEye").addEventListener("click", () => {
    const inp = $("#loginPass");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("#passEye").textContent = show ? "Скрыть" : "Показать";
    $("#passEye").setAttribute("aria-pressed", String(show));
  });
  $("#logoutBtn").addEventListener("click", () => { D.logout(); showLogin(); });

  function showLogin(message) {
    $("#appView").hidden = true;
    $("#loginView").hidden = false;
    if (message) loginError.textContent = message;
  }

  async function start() {
    if (D.mode !== "cloud") {
      showLogin();
      loginForm.hidden = true;
      $("#loginHelp").textContent = "Админ-панель работает только с общей базой: заполните config.js.";
      return;
    }
    const s = D.session();
    if (!s) { showLogin(); return; }
    if (s.role !== "owner") {
      // На этом телефоне уже вошёл мастер (например, в кабинет). Его не выкидываем —
      // просто просим войти как администратор.
      showLogin(`Сейчас на этом устройстве вошёл мастер (${D.barberName(s.barberId) || s.login}). Чтобы открыть админку, введите логин admin и код владельца.`);
      $("#loginName").value = "admin";
      return;
    }
    $("#loginView").hidden = true;
    $("#appView").hidden = false;
    await Promise.all([loadServices(), loadHours(), loadBarbers(), loadExpenseCats()]);
    await renderPage();
  }

  async function loadServices() {
    try { services = await D.getServices(true); }
    catch (err) { services = D.SERVICES.map((s, i) => ({ id: null, name: s.name, price: s.priceValue ?? null, duration: s.duration, sort: i, active: true, category: "Основные услуги" })); }
  }
  async function loadExpenseCats() {
    try {
      const row = (await D.db.select("settings", (q) => q.eq("key", "expense_cats")))[0];
      const list = row ? JSON.parse(row.value) : null;
      if (Array.isArray(list) && list.length) expenseCats = list;
    } catch (e) { /* остаются статьи по умолчанию */ }
  }
  async function loadHours() { try { hours = await D.db.select("barber_hours"); } catch (err) { hours = []; } }
  async function loadBarberDays(from, to) {
    try { barberDays = await D.db.select("barber_days", (q) => q.gte("day", from).lte("day", to)); } catch (err) { barberDays = []; }
  }
  const dayOverride = (barberId, iso) => barberDays.find((d) => d.barber_id === barberId && d.day === iso);
  async function loadBarbers() {
    try { barbersCfg = await D.db.select("barbers", (q) => q.order("sort")); } catch (err) { barbersCfg = []; }
    if (D.applyBarbers && barbersCfg.length) D.applyBarbers(barbersCfg);
  }
  // id нового мастера латиницей из имени: «Фаррух» → farrukh
  const TRANSLIT = { а: "a", б: "b", в: "v", г: "g", ғ: "gh", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", ӣ: "i", й: "y", к: "k", қ: "q", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ӯ: "u", ф: "f", х: "kh", ҳ: "h", ц: "ts", ч: "ch", ҷ: "j", ш: "sh", щ: "sh", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
  function barberIdFrom(name) {
    const base = name.toLowerCase().split("").map((c) => (c in TRANSLIT ? TRANSLIT[c] : c)).join("")
      .replace(/[^a-z0-9]+/g, "").slice(0, 20) || "master";
    let id = base, n = 2;
    while (barbersCfg.some((b) => b.id === id)) id = base + n++;
    return id;
  }
  const cfgOf = (id) => barbersCfg.find((b) => b.id === id) || {};
  const activeServices = () => services.filter((s) => s.active);
  const serviceByName = (name) => services.find((s) => s.name === name);
  // Цена услуги у мастера: TOP Barber — цена TOP, остальные — PRO
  const isTop = (barberId) => /^top/i.test(cfgOf(barberId).position || D.barberPosition(barberId) || "");
  const priceFor = (svc, barberId) => {
    if (!svc) return null;
    const v = isTop(barberId) && svc.price_top != null ? svc.price_top : svc.price;
    return v == null ? null : Number(v);
  };

  // Нерабочие интервалы мастера в этот день по графику: [[начало, конец], ...] в минутах
  function offIntervals(barberId, iso) {
    const ov = dayOverride(barberId, iso);
    if (ov) {
      if (ov.off) return [[OPEN, CLOSE]];
      const s = D.toMin(ov.start_time), e = D.toMin(ov.end_time), out = [];
      if (s > OPEN) out.push([OPEN, s]);
      if (e < CLOSE) out.push([e, CLOSE]);
      return out;
    }
    const mine = hours.filter((h) => h.barber_id === barberId);
    if (!mine.length) return [];
    const row = mine.find((h) => h.weekday === parseISO(iso).getDay());
    if (!row) return [[OPEN, CLOSE]];
    const out = [];
    const s = D.toMin(row.start_time), e = D.toMin(row.end_time);
    if (s > OPEN) out.push([OPEN, s]);
    if (e < CLOSE) out.push([e, CLOSE]);
    return out;
  }
  function scheduleText(barberId) {
    const mine = hours.filter((h) => h.barber_id === barberId);
    if (!mine.length) return "каждый день 10:00–22:00";
    return WEEK.filter(([, wd]) => mine.some((h) => h.weekday === wd)).map(([l, wd]) => {
      const h = mine.find((x) => x.weekday === wd);
      return `${l} ${String(h.start_time).slice(0, 5)}–${String(h.end_time).slice(0, 5)}`;
    }).join(", ");
  }

  // Все денежные поступления: услуги, товары, абонементы, сертификаты
  async function loadMoney(from, to) {
    const inRange = (q) => q.gte("day", from).lte("day", to);
    const [entries, sales, expenses, abons, certs] = await Promise.all([
      D.listEntries(from, to),
      D.db.select("product_sales", inRange),
      D.db.select("expenses", (q) => inRange(q).order("day", { ascending: false })),
      D.db.select("abonements", (q) => q.gte("sold_day", from).lte("sold_day", to)),
      D.db.select("certificates", (q) => q.gte("sold_day", from).lte("sold_day", to))
    ]);
    const ops = [];
    entries.filter((e) => e.type === "booking" && e.status === "came" && e.price != null).forEach((e) => ops.push({
      day: e.date, kind: "Услуга", what: `${e.service} · ${e.name}`, method: e.payMethod || "cash", amount: e.price,
      cash: !["certificate", "abonement"].includes(e.payMethod), barberId: e.barberId
    }));
    sales.forEach((s) => ops.push({ day: s.day, kind: "Товар", what: `${s.name} ×${s.qty}`, method: s.pay_method || "cash", amount: Number(s.total), cash: true, qty: s.qty }));
    abons.forEach((a) => ops.push({ day: a.sold_day, kind: "Абонемент", what: `${a.title} · ${a.client_name || ""}`, method: a.pay_method || "cash", amount: Number(a.price), cash: true }));
    certs.forEach((c) => ops.push({ day: c.sold_day, kind: "Сертификат", what: `${c.code}${c.buyer ? " · " + c.buyer : ""}`, method: c.pay_method || "cash", amount: Number(c.amount), cash: true }));
    ops.sort((a, b) => b.day.localeCompare(a.day));
    return { entries, sales, expenses, ops };
  }

  /* =========================================================
     ОТЧЁТЫ → ОСНОВНЫЕ ПОКАЗАТЕЛИ
     ========================================================= */
  PAGES["reports/main"] = async () => {
    const { from, to } = view;
    const len = daysBetween(from, to) + 1;
    const pFrom = addDays(from, -len), pTo = addDays(from, -1);
    const [cur, prev] = await Promise.all([loadMoney(from, to), loadMoney(pFrom, pTo)]);
    const sum = (ops, kind) => ops.filter((o) => o.kind === kind).reduce((s, o) => s + o.amount, 0);
    const cnt = (ops, kind) => ops.filter((o) => o.kind === kind).length;
    const sCur = sum(cur.ops, "Услуга"), sPrev = sum(prev.ops, "Услуга");
    const gCur = sum(cur.ops, "Товар"), gPrev = sum(prev.ops, "Товар");
    const qty = cur.sales.reduce((s, x) => s + x.qty, 0);
    const visits = cnt(cur.ops, "Услуга"), visitsPrev = cnt(prev.ops, "Услуга");
    const days = dayList(from, to);
    const byDay = (kind) => days.map((d) => cur.ops.filter((o) => o.day === d && (kind ? o.kind === kind : (o.kind === "Услуга" || o.kind === "Товар"))).reduce((s, o) => s + o.amount, 0));

    const bookings = cur.entries.filter((e) => e.type === "booking");
    const came = bookings.filter((e) => e.status === "came");
    const noShow = bookings.filter((e) => e.status === "no_show");
    const perMaster = D.BARBERS.map((b) => {
      const mine = bookings.filter((e) => e.barberId === b.id);
      const blockedMin = cur.entries.filter((e) => e.type === "block" && e.barberId === b.id).reduce((s, e) => s + e.duration, 0);
      let offMin = 0;
      days.forEach((d) => offIntervals(b.id, d).forEach(([s, e]) => { offMin += e - s; }));
      const workMin = Math.max(1, len * (CLOSE - OPEN) - blockedMin - offMin);
      const bookedMin = mine.filter((e) => e.status !== "no_show").reduce((s, e) => s + e.duration, 0);
      return { name: b.name, count: mine.length, came: mine.filter((e) => e.status === "came").length, noShow: mine.filter((e) => e.status === "no_show").length,
        revenue: mine.filter((e) => e.status === "came").reduce((s, e) => s + (e.price || 0), 0), load: Math.min(100, Math.round((bookedMin / workMin) * 100)) };
    });
    const svcCount = {};
    bookings.forEach((e) => { svcCount[e.service] = (svcCount[e.service] || 0) + 1; });

    page.innerHTML = `
      ${rangeBar("repRange", from, to)}
      <section class="adm-card">
        <h2 class="adm-card__title">Продажи</h2>
        <div class="kpis kpis--3">
          ${kpi("Итого", money(sCur + gCur) + " с. " + delta(sCur + gCur, sPrev + gPrev), `${visits + cur.sales.length} операций`)}
          ${kpi("Услуги", money(sCur) + " с. " + delta(sCur, sPrev), `${visits} оказанных услуг`)}
          ${kpi("Товары", money(gCur) + " с. " + delta(gCur, gPrev), `${qty} проданных товаров`)}
        </div>
        ${lineChart(days, [{ name: "Всего продаж", color: C1, values: byDay("") }, { name: "Услуги", color: C2, values: byDay("Услуга") }, { name: "Товары", color: C3, values: byDay("Товар") }])}
        <div class="kpis kpis--3">
          ${kpi("Средняя стоимость визита", money(visits ? Math.round(((sCur + gCur) / visits) * 100) / 100 : 0) + " с. " + delta(visits ? (sCur + gCur) / visits : 0, visitsPrev ? (sPrev + gPrev) / visitsPrev : 0), `${visits} визитов`)}
          ${kpi("Средняя стоимость услуги", money(visits ? Math.round((sCur / visits) * 100) / 100 : 0) + " с.", `${visits} оказанных услуг`)}
          ${kpi("Средняя стоимость товара", money(qty ? Math.round((gCur / qty) * 100) / 100 : 0) + " с.", `${qty} проданных товаров`)}
        </div>
      </section>
      <section class="adm-card">
        <h2 class="adm-card__title">Записи</h2>
        <div class="kpis">
          ${kpi("Всего записей", bookings.length, "за период")}
          ${kpi("Пришли", came.length, "")}
          ${kpi("Не пришли", noShow.length, came.length + noShow.length ? Math.round((noShow.length / (came.length + noShow.length)) * 100) + "% от отмеченных" : "")}
          ${kpi("С сайта", bookings.filter((e) => e.source !== "admin").length, "онлайн-записи")}
        </div>
        <div class="charts">
          <div><h3 class="adm-sub">Выручка по мастерам, сомони</h3>${hbars(perMaster.map((m) => ({ label: m.name, value: m.revenue, text: money(m.revenue) })), "Пока нет оплаченных визитов")}</div>
          <div><h3 class="adm-sub">Популярные услуги, записей</h3>${hbars(Object.keys(svcCount).sort((a, b) => svcCount[b] - svcCount[a]).slice(0, 8).map((k) => ({ label: k, value: svcCount[k], text: String(svcCount[k]) })), "Пока нет записей")}</div>
        </div>
        <div class="adm-table-wrap"><table class="adm-table">
          <thead><tr><th>Мастер</th><th class="num">Записей</th><th class="num">Пришли</th><th class="num">Неявки</th><th class="num">Услуги, с.</th><th class="num">Загрузка</th></tr></thead>
          <tbody>${perMaster.map((m) => `<tr><td><strong>${esc(m.name)}</strong></td><td class="num">${m.count}</td><td class="num">${m.came}</td><td class="num">${m.noShow}</td><td class="num">${money(m.revenue)}</td><td class="num">${m.load}%</td></tr>`).join("")}</tbody>
        </table></div>
      </section>
      <p class="adm-hint">Продажи — оплаченные визиты и проданные товары (визиты по абонементу и сертификату считаются по их стоимости). Стрелки — сравнение с предыдущим периодом такой же длины. Загрузка — доля рабочего времени мастера, занятая записями.</p>`;
    bindRange("repRange", (f, t) => { view.from = f; view.to = t; renderPage(); });
  };

  /* ---------- Отчёты → Записи ---------- */
  PAGES["reports/visits"] = async () => {
    const { from, to } = view;
    const entries = (await D.listEntries(from, to)).filter((e) => e.type === "booking");
    const f = view.visitsFilter || { barber: "", status: "" };
    const list = entries.filter((e) => (!f.barber || e.barberId === f.barber) && (!f.status || e.status === f.status)).reverse();
    setHead(`<button type="button" class="btn btn--line-dark" id="csvVisits">Скачать для Excel</button>`);
    page.innerHTML = `
      ${rangeBar("visRange", from, to)}
      <div class="adm-bar adm-bar--start">
        <label class="field field--inline"><span class="field__label">Мастер</span><select class="field__input" id="visBarber">${barberOptions(f.barber, true).replace("— без мастера —", "Все мастера")}</select></label>
        <label class="field field--inline"><span class="field__label">Статус</span><select class="field__input" id="visStatus"><option value="">Все</option>${Object.keys(STATUS).map((k) => `<option value="${k}"${k === f.status ? " selected" : ""}>${STATUS[k]}</option>`).join("")}</select></label>
        <span class="adm-muted">Найдено: ${list.length}</span>
      </div>
      <div class="adm-table-wrap"><table class="adm-table">
        ${list.length ? `<thead><tr><th>Дата</th><th>Время</th><th>Клиент</th><th>Телефон</th><th>Услуга</th><th>Мастер</th><th>Статус</th><th>Источник</th><th class="num">Сумма, с.</th></tr></thead>
        <tbody>${list.map((e) => `<tr><td>${esc(dayShort(e.date))}</td><td>${e.time}</td><td><strong>${esc(e.name)}</strong></td><td><a href="${telHref(e.phone)}">${esc(e.phone)}</a></td>
          <td>${esc(e.service)}</td><td>${esc(D.barberName(e.barberId))}</td><td><span class="tag tag--${e.status}">${STATUS[e.status]}</span></td>
          <td>${e.source === "admin" ? "Администратор" : "Сайт"}</td><td class="num">${e.price != null ? money(e.price) : "—"}</td></tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">Записей за период нет.</td></tr></tbody>`}
      </table></div>`;
    bindRange("visRange", (a, b) => { view.from = a; view.to = b; renderPage(); });
    const apply = () => { view.visitsFilter = { barber: $("#visBarber").value, status: $("#visStatus").value }; renderPage(); };
    $("#visBarber").addEventListener("change", apply);
    $("#visStatus").addEventListener("change", apply);
    $("#csvVisits").addEventListener("click", () => downloadCSV(`записи_${from}_${to}.csv`,
      [["Дата", "Время", "Клиент", "Телефон", "Услуга", "Мастер", "Статус", "Источник", "Сумма"]].concat(list.map((e) =>
        [e.date, e.time, e.name, e.phone, e.service, D.barberName(e.barberId), STATUS[e.status], e.source === "admin" ? "Администратор" : "Сайт", e.price ?? ""]))));
  };

  function downloadCSV(name, rows) {
    const csv = "﻿" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* =========================================================
     ЖУРНАЛ ЗАПИСИ
     ========================================================= */
  function firstFreeTime() {
    const now = new Date();
    let t = OPEN;
    if (view.date === today()) t = Math.max(OPEN, Math.ceil((now.getHours() * 60 + now.getMinutes()) / HALF) * HALF);
    return D.toTime(Math.min(t, CLOSE - 60));
  }

  PAGES.journal = async () => {
    setHead();
    [dayEntries] = await Promise.all([D.listEntries(view.date, view.date), loadBarberDays(view.date, view.date)]);
    const bookings = dayEntries.filter((e) => e.type === "booking");
    const came = bookings.filter((e) => e.status === "came");
    const expected = bookings.filter((e) => e.status !== "no_show").reduce((s, e) => s + (e.price || 0), 0);
    const parts = [`<div class="jr__corner"></div>`];
    D.BARBERS.forEach((b, i) => {
      const n = bookings.filter((e) => e.barberId === b.id).length;
      const offs = offIntervals(b.id, view.date);
      const dayOff = (offs.length === 1 && offs[0][0] === OPEN && offs[0][1] === CLOSE) ||
        dayEntries.some((e) => e.type === "block" && e.barberId === b.id && e.duration >= CLOSE - OPEN);
      const ov = dayOverride(b.id, view.date);
      const sub = (ov && ov.off ? "мастера нет" : dayOff ? "выходной" : "") + (n ? (ov && ov.off || dayOff ? " · " : "") + n + " " + plural(n, "запись", "записи", "записей") : dayOff || (ov && ov.off) ? "" : "нет записей");
      const pos = cfgOf(b.id).position;
      const special = ov && !ov.off ? ` · ${ov.start_time.slice(0, 5)}–${ov.end_time.slice(0, 5)}` : "";
      parts.push(`<button type="button" class="jr__head${ov ? " is-special" : ""}" style="grid-column:${i + 2}" data-head="${esc(b.id)}" aria-haspopup="menu" title="Рабочее время, выходной, график">${esc(b.name)}<span>${pos ? esc(pos) + " · " : ""}${sub}${special}</span><i class="jr__head-more" aria-hidden="true">⋯</i></button>`);
    });
    for (let m = OPEN; m < CLOSE; m += 60) parts.push(`<div class="jr__time" style="grid-row:${(m - OPEN) / HALF + 2} / span 2">${D.toTime(m)}</div>`);
    D.BARBERS.forEach((b, i) => {
      for (let m = OPEN; m < CLOSE; m += HALF) {
        const past = D.isPast(view.date, D.toTime(m));
        parts.push(`<button type="button" class="jr__slot${past ? " is-past" : ""}${m % 60 ? " is-half" : ""}"
          style="grid-column:${i + 2};grid-row:${(m - OPEN) / HALF + 2}" data-barber="${b.id}" data-time="${D.toTime(m)}"
          aria-label="${esc(b.name)}, ${D.toTime(m)} — свободно"></button>`);
      }
      offIntervals(b.id, view.date).forEach(([s, e]) => {
        parts.push(`<div class="jr__off" style="grid-column:${i + 2};grid-row:${(s - OPEN) / HALF + 2} / span ${(e - s) / HALF}"><span>не работает</span></div>`);
      });
    });
    dayEntries.forEach((e) => {
      const col = D.BARBERS.findIndex((b) => b.id === e.barberId);
      if (col < 0) return;
      const start = Math.max(D.toMin(e.time), OPEN);
      const end = Math.min(D.toMin(e.time) + e.duration, CLOSE);
      if (end <= start) return;
      const place = `grid-column:${col + 2};grid-row:${Math.floor((start - OPEN) / HALF) + 2} / span ${Math.max(1, Math.ceil((end - start) / HALF))}`;
      if (e.type === "booking") {
        const paid = e.status === "came" && e.payMethod ? " · " + METHODS[e.payMethod].toLowerCase() : "";
        const priceTxt = e.price != null ? " · " + money(e.price) + " с." : "";
        const tip = `${e.time}–${endOf(e)} · ${STATUS[e.status]}\n${e.name}${e.phone ? ", " + e.phone : ""}\n${e.service}${priceTxt}${paid}`;
        const short = end - start <= HALF;
        // Цвет: онлайн-запись — фиолетовая, записал администратор — зелёная, оплачено — оранжевая
        const kind = paid ? "paid" : e.source === "admin" ? "admin" : "site";
        parts.push(short
          ? `<button type="button" class="jr__entry jr__entry--short jr__entry--${e.status} jr__entry--k-${kind}" style="${place}" data-id="${e.id}" title="${esc(tip)}">
          <span class="jr__line"><strong>${esc(e.name)}</strong>${e.phone ? ` <span class="jr__phone">${esc(e.phone)}</span>` : ""}</span>
          <span class="jr__line jr__svc">${e.time} · ${esc(e.service)}${priceTxt}${paid}</span>
        </button>`
          : `<button type="button" class="jr__entry jr__entry--${e.status} jr__entry--k-${kind}" style="${place}" data-id="${e.id}" title="${esc(tip)}">
          <span class="jr__when">${e.time}–${endOf(e)} · ${STATUS[e.status]}${e.source === "admin" ? " · админ" : ""}</span>
          <strong>${esc(e.name)}</strong>
          ${e.phone ? `<span class="jr__phone">${esc(e.phone)}</span>` : ""}
          <span class="jr__svc">${esc(e.service)}${priceTxt}${paid}</span>
        </button>`);
      } else {
        const whole = e.duration >= CLOSE - OPEN;
        parts.push(`<button type="button" class="jr__entry jr__entry--block" style="${place}" data-id="${e.id}">
          <span class="jr__when">${whole ? "Весь день" : e.time + "–" + endOf(e)}</span>
          <strong>${whole ? "Выходной" : "Перерыв"}</strong>
          ${e.note ? `<span>${esc(e.note)}</span>` : ""}
        </button>`);
      }
    });

    // Касса за день: деньги по способам оплаты (услуги, товары, абонементы, сертификаты)
    const dayMoney = await loadMoney(view.date, view.date);
    const byMethod = (m) => dayMoney.ops.filter((o) => o.cash && o.method === m).reduce((s, o) => s + o.amount, 0);
    const cash = byMethod("cash"), card = byMethod("card"), transfer = byMethod("transfer");

    // Дата — крупно вверху страницы, рядом переключение дней
    const isToday = view.date === today();
    const total = cash + card + transfer;
    $("#pageTitle").innerHTML = `<span>${esc(dayLong(view.date).replace(/^./, (c) => c.toUpperCase()))}</span>
      <span class="daycash">
        <button type="button" class="daycash__btn" id="dayCashBtn" aria-expanded="false" aria-controls="dayCashPop" title="Касса за день: нажмите, чтобы увидеть подробно">${isToday ? "Сегодня" : "За день"} <strong>${money(total)} с.</strong></button>
        <span class="daycash__pop" id="dayCashPop" role="dialog" aria-label="Касса за день" hidden>
          <span class="daycash__row"><span>Наличные</span><strong>${money(cash)} с.</strong></span>
          <span class="daycash__row"><span>Карта</span><strong>${money(card)} с.</strong></span>
          <span class="daycash__row"><span>Перевод</span><strong>${money(transfer)} с.</strong></span>
          <span class="daycash__row daycash__row--total"><span>${isToday ? "Заработали сегодня" : "Итого за день"}</span><strong>${money(total)} сомони</strong></span>
        </span>
      </span>`;
    $("#pageCrumb").textContent = "Журнал записи" + (isToday ? " · сегодня" : "");
    $("#pageActions").innerHTML = `
      <div class="adm-date adm-date--head">
        <button type="button" class="sbtn adm-date__arrow" id="dayPrev" aria-label="Предыдущий день">‹</button>
        <label class="sbtn adm-date__cal">Дата<input type="date" id="dayInput" value="${view.date}" aria-label="Выбрать дату"></label>
        <button type="button" class="sbtn adm-date__arrow" id="dayNext" aria-label="Следующий день">›</button>
        ${isToday ? "" : '<button type="button" class="sbtn" id="dayToday">Сегодня</button>'}
      </div>
      <button type="button" class="btn btn--primary" id="addEntryBtn">+ Запись</button>`;

    page.innerHTML = `
      <ul class="adm-sum">
        <li><strong>${bookings.length}</strong> ${plural(bookings.length, "запись", "записи", "записей")}</li>
        <li><strong>${came.length}</strong> пришли</li>
        <li><strong>${bookings.filter((e) => e.status === "no_show").length}</strong> не пришли</li>
        <li><strong>${money(came.reduce((s, e) => s + (e.price || 0), 0))}</strong> оплачено, сомони</li>
        <li><strong>${money(expected)}</strong> ожидается, сомони</li>
      </ul>
      <ul class="jr-legend" aria-label="Цвета записей">
        <li><i class="jr-legend__dot jr-legend__dot--site"></i>Онлайн-запись</li>
        <li><i class="jr-legend__dot jr-legend__dot--admin"></i>Записал администратор</li>
        <li><i class="jr-legend__dot jr-legend__dot--paid"></i>Оплачено</li>
        <li><i class="jr-legend__dot jr-legend__dot--no"></i>Не пришёл</li>
      </ul>
      <div class="jr-wrap"><div class="jr" id="jrGrid" style="--cols:${D.BARBERS.length};--rows:${(CLOSE - OPEN) / HALF}">${parts.join("")}</div></div>
      <p class="adm-hint">Нажмите на свободное время, чтобы записать клиента или поставить перерыв. Нажмите на запись, чтобы отметить визит, провести оплату, перенести или отменить.</p>`;

    const pop = $("#dayCashPop"), popBtn = $("#dayCashBtn");
    const togglePop = (open) => { pop.hidden = !open; popBtn.setAttribute("aria-expanded", String(open)); };
    popBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(pop.hidden); });
    document.addEventListener("click", (e) => { if (!pop.hidden && !e.target.closest(".daycash")) togglePop(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) togglePop(false); });
    $("#dayPrev").addEventListener("click", () => { view.date = addDays(view.date, -1); renderPage(); });
    $("#dayNext").addEventListener("click", () => { view.date = addDays(view.date, 1); renderPage(); });
    if ($("#dayToday")) $("#dayToday").addEventListener("click", () => { view.date = today(); renderPage(); });
    $("#dayInput").addEventListener("change", (e) => { if (e.target.value) { view.date = e.target.value; renderPage(); } });
    $("#addEntryBtn").addEventListener("click", () => openNewEntry({ barberId: D.BARBERS[0].id, date: view.date, time: firstFreeTime() }));
    $$("[data-head]", page).forEach((h) => h.addEventListener("click", (ev) => { ev.stopPropagation(); openBarberMenu(h.dataset.head, h); }));
    $("#jrGrid").addEventListener("click", (e) => {
      const entryBtn = e.target.closest(".jr__entry");
      if (entryBtn) { const entry = dayEntries.find((x) => x.id === entryBtn.dataset.id); if (entry) openEntry(entry); return; }
      const slot = e.target.closest(".jr__slot");
      if (slot) openNewEntry({ barberId: slot.dataset.barber, date: view.date, time: slot.dataset.time });
    });
  };

  /* ---------- Окно: новая запись / перерыв ---------- */
  const entryDialog = $("#entryDialog");
  const entryBody = $("#entryDialogBody");
  const serviceOptions = (sel) => services.map((s) => `<option${s.name === sel ? " selected" : ""}>${esc(s.name)}</option>`).join("");

  function openNewEntry({ barberId, date, time, name = "", phone = "", kind = "booking" }) {
    const first = activeServices()[0] || services[0];
    entryBody.dataset.id = "";
    entryBody.innerHTML = `
      <h2 class="adm-dialog__title" id="entryDialogTitle">Новая запись</h2>
      <div class="seg seg--full" role="radiogroup" aria-label="Тип">
        <button type="button" class="seg__btn${kind === "booking" ? " is-active" : ""}" data-kind="booking">Запись клиента</button>
        <button type="button" class="seg__btn${kind === "block" ? " is-active" : ""}" data-kind="block">Перерыв</button>
      </div>
      <form id="newEntryForm" novalidate>
        <div class="adm-grid">
          <label class="field"><span class="field__label">Мастер</span><select class="field__input" name="barberId">${barberOptions(barberId)}</select></label>
          <label class="field"><span class="field__label">Дата</span><input class="field__input" type="date" name="date" value="${date}" required></label>
          <label class="field"><span class="field__label">Начало</span><select class="field__input" name="time">${timeOptions(time)}</select></label>
          <label class="field"><span class="field__label">Длительность</span><select class="field__input" name="duration">${durationOptions(first ? first.duration : 60)}</select></label>
          <label class="field adm-grid__wide k-booking"><span class="field__label">Услуга</span><select class="field__input" name="service">${serviceOptions(first && first.name)}</select></label>
          <label class="field k-booking"><span class="field__label">Имя клиента</span><input class="field__input" name="name" maxlength="60" value="${esc(name)}" autocomplete="off"></label>
          <label class="field k-booking"><span class="field__label">Телефон</span><input class="field__input" name="phone" type="tel" maxlength="30" value="${esc(phone)}" placeholder="+992 ..." autocomplete="off"></label>
          <label class="field k-booking"><span class="field__label">Цена, сомони</span><input class="field__input" name="price" type="number" min="0" step="1" value="${priceFor(first, barberId) ?? ""}" placeholder="уточнить"></label>
          <label class="field adm-grid__wide k-block" hidden><span class="field__label">Комментарий</span><input class="field__input" name="note" maxlength="60" placeholder="Например: обед"></label>
        </div>
        <p class="field-error" id="newEntryError" aria-live="polite"></p>
        <div class="adm-dialog__actions">
          <button type="submit" class="btn btn--primary">Сохранить</button>
          <button type="button" class="btn btn--line-dark" data-close>Отмена</button>
        </div>
      </form>`;
    const form = $("#newEntryForm", entryBody);
    let currentKind = kind;
    const setKind = (k) => {
      currentKind = k;
      $$(".seg__btn", entryBody).forEach((b) => b.classList.toggle("is-active", b.dataset.kind === k));
      $$(".k-booking", form).forEach((el) => { el.hidden = k !== "booking"; });
      $$(".k-block", form).forEach((el) => { el.hidden = k !== "block"; });
      $("#entryDialogTitle").textContent = k === "booking" ? "Новая запись" : "Перерыв";
    };
    setKind(kind);
    $(".seg", entryBody).addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) setKind(b.dataset.kind); });
    form.service.addEventListener("change", () => {
      const s = serviceByName(form.service.value);
      if (!s) return;
      form.duration.value = String(s.duration);
      form.price.value = priceFor(s, form.barberId.value) ?? "";
    });
    form.barberId.addEventListener("change", () => { form.price.value = priceFor(serviceByName(form.service.value), form.barberId.value) ?? ""; });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $("#newEntryError", form);
      const duration = Number(form.duration.value);
      if (D.toMin(form.time.value) + duration > CLOSE) { err.textContent = "Запись выходит за 22:00. Выберите время раньше или короче."; return; }
      if (!form.date.value) { err.textContent = "Выберите дату."; return; }
      const entry = { type: currentKind, barberId: form.barberId.value, date: form.date.value, time: form.time.value, duration };
      if (currentKind === "booking") {
        const nm = form.name.value.trim();
        if (nm.length < 2) { err.textContent = "Укажите имя клиента."; form.name.focus(); return; }
        if (form.phone.value.replace(/\D/g, "").length < 9) { err.textContent = "Укажите телефон клиента."; form.phone.focus(); return; }
        Object.assign(entry, { service: form.service.value, name: nm, phone: form.phone.value.trim(), price: num(form.price.value), status: "booked" });
      } else {
        entry.note = form.note.value.trim();
      }
      if (view.page !== "journal") { view.date = entry.date; history.replaceState(null, "", "#journal"); }
      await save(() => D.addEntry(entry), currentKind === "booking" ? "Запись добавлена" : "Перерыв добавлен", err, { goToDate: entry.date });
    });
    openDialog(entryDialog, form.name.value ? form.querySelector("select") : form.name);
  }

  /* ---------- Окно: существующая запись (визит, оплата, перенос) ---------- */
  async function openEntry(e) {
    entryBody.dataset.id = e.id;
    if (e.type === "block") {
      entryBody.innerHTML = `
        <h2 class="adm-dialog__title" id="entryDialogTitle">${e.duration >= CLOSE - OPEN ? "Выходной" : "Перерыв"} — ${esc(D.barberName(e.barberId))}</h2>
        <p class="adm-dialog__lead">${esc(dayLong(e.date))}, ${e.time}–${endOf(e)}${e.note ? "<br>" + esc(e.note) : ""}</p>
        <div class="adm-dialog__actions">
          <button type="button" class="btn btn--primary" data-remove>Удалить и освободить время</button>
          <button type="button" class="btn btn--line-dark" data-close>Закрыть</button>
        </div>`;
      $("[data-remove]", entryBody).addEventListener("click", () => save(() => D.removeEntry(e.id), "Время освобождено"));
      openDialog(entryDialog);
      return;
    }
    const key = phoneKey(e.phone);
    const [products, profiles, abons, sold] = await Promise.all([
      D.db.select("products", (q) => q.eq("active", true).order("name")).catch(() => []),
      D.db.select("client_notes", (q) => q.eq("phone", key)).catch(() => []),
      D.db.select("abonements", (q) => q.eq("client_phone", key)).catch(() => []),
      D.db.select("product_sales", (q) => q.eq("entry_id", e.id)).catch(() => [])
    ]);
    const profile = profiles[0] || {};
    const activeAbons = abons.filter((a) => a.visits_used < a.visits_total && (!a.expires || a.expires >= e.date));
    const svc = serviceByName(e.service);
    const basePrice = priceFor(svc, e.barberId) ?? (e.price != null ? e.price : "");
    const paid = e.status === "came" && e.payMethod;
    // «Закончил сейчас»: только сегодня, пока визит идёт; время округляем вверх до 15 минут
    const nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes();
    const startMin = D.toMin(e.time);
    const finishAt = e.date === today() && nowMin > startMin && nowMin < startMin + e.duration
      ? (() => { const dur = Math.max(15, Math.ceil((nowMin - startMin) / 15) * 15); return dur < e.duration ? { dur, end: D.toTime(startMin + dur) } : null; })()
      : null;

    entryBody.innerHTML = `
      <h2 class="adm-dialog__title" id="entryDialogTitle">${esc(e.name)}</h2>
      <p class="adm-dialog__lead">
        <a href="${telHref(e.phone)}">${esc(e.phone)}</a>${profile.discount ? ` · <span class="adm-badge">скидка ${profile.discount}%</span>` : ""}<br>
        ${esc(e.service)} · ${esc(D.barberName(e.barberId))}<br>
        ${esc(dayLong(e.date))}, ${e.time}–${endOf(e)}
        <span class="adm-muted"> · ${e.source === "admin" ? "записан администратором" : "запись с сайта"}</span>
        ${profile.note ? `<span class="adm-note-view">${esc(profile.note)}</span>` : ""}
      </p>
      <h3 class="adm-dialog__sub">Визит</h3>
      <div class="seg seg--full" id="statusSeg" role="radiogroup" aria-label="Статус визита">
        ${Object.keys(STATUS).map((k) => `<button type="button" class="seg__btn seg__btn--${k}${e.status === k ? " is-active" : ""}" data-status="${k}" role="radio" aria-checked="${e.status === k}">${STATUS[k]}</button>`).join("")}
      </div>
      <h3 class="adm-dialog__sub">Оплата</h3>
      ${paid ? `
        <div class="paid-box">
          <span>Услуга: <strong>${money(e.price)} с.</strong> · ${METHODS[e.payMethod]}${e.discount ? ` · скидка ${e.discount}%` : ""}</span>
          ${sold.length ? `<span>Товары: ${sold.map((s) => esc(s.name) + " ×" + s.qty + " = " + money(s.total) + " с.").join(", ")}</span>` : ""}
          <span class="paid-box__total">Итого за визит: <strong>${money((e.price || 0) + sold.reduce((s, x) => s + Number(x.total), 0))} сомони</strong></span>
          <button type="button" class="sbtn" id="unpayBtn">Отменить оплату</button>
        </div>
        <form class="pay-products pay-products--after" id="addSaleForm" novalidate>
          <span class="field__label">Клиент дополнительно покупает товар</span>
          ${products.length ? `<div class="adm-inline">
            <input class="field__input pay-barcode" name="barcode" inputmode="numeric" autocomplete="off" placeholder="Штрихкод" aria-label="Штрихкод товара">
            <select class="field__input" name="product">${products.map((p) => `<option value="${p.id}" data-barcode="${esc(p.barcode || "")}">${esc(p.name)} — ${money(p.price)} с. (ост. ${p.stock})</option>`).join("")}</select>
            <input class="field__input pay-qty" name="qty" type="number" min="1" step="1" value="1" aria-label="Количество">
            <select class="field__input pay-qty" name="method" aria-label="Оплата">${methodOptions(MONEY_METHODS.includes(e.payMethod) ? e.payMethod : "cash")}</select>
            <button type="submit" class="btn btn--line-dark">Продать</button>
          </div>` : `<p class="adm-muted">Товаров пока нет — добавьте их в «Товары → Все товары».</p>`}
        </form>` : ""}
      ${e.status === "came" ? `
        <a class="btn btn--line-dark btn--block review-ask" target="_blank" rel="noopener"
           href="${waLink(e.phone, fill(TPL.tpl_review, { "имя": e.name.split(" ")[0], "мастер": D.barberName(e.barberId), "ссылка": reviewLink(e.id) }))}">Попросить отзыв в WhatsApp</a>` : ""}
      ${paid ? "" : `
      <form id="payForm" novalidate>
        <div class="adm-grid adm-grid--3">
          <label class="field"><span class="field__label">Цена услуги</span><input class="field__input" name="base" type="number" min="0" step="1" value="${basePrice}" placeholder="введите цену"></label>
          <label class="field"><span class="field__label">Скидка, %</span><input class="field__input" name="discount" type="number" min="0" max="100" step="1" value="${profile.discount || 0}"></label>
          <div class="field"><span class="field__label">К оплате</span><output class="pay-total" id="payTotal">—</output></div>
        </div>
        <div class="seg seg--full seg--wrap" id="payMethod" role="radiogroup" aria-label="Способ оплаты">
          ${Object.keys(METHODS).map((m, i) => `<button type="button" class="seg__btn${i === 0 ? " is-active" : ""}" data-method="${m}" role="radio" aria-checked="${i === 0}">${METHODS[m]}</button>`).join("")}
        </div>
        <label class="field pay-extra" data-for="certificate" hidden><span class="field__label">Код сертификата</span><input class="field__input" name="code" maxlength="30" autocapitalize="characters"></label>
        <label class="field pay-extra" data-for="abonement" hidden><span class="field__label">Абонемент клиента</span>
          <select class="field__input" name="abon">${activeAbons.length
            ? activeAbons.map((a) => `<option value="${a.id}">${esc(a.title)} — осталось ${a.visits_total - a.visits_used} из ${a.visits_total}</option>`).join("")
            : `<option value="">У клиента нет активных абонементов</option>`}</select></label>
        <div class="pay-products">
          <span class="field__label">Клиент дополнительно покупает товар</span>
          ${products.length ? `<div class="adm-inline">
            <input class="field__input pay-barcode" name="barcode" inputmode="numeric" autocomplete="off" placeholder="Штрихкод" aria-label="Штрихкод товара">
            <select class="field__input" name="product">${products.map((p) => `<option value="${p.id}" data-barcode="${esc(p.barcode || "")}">${esc(p.name)} — ${money(p.price)} с. (ост. ${p.stock})</option>`).join("")}</select>
            <input class="field__input pay-qty" name="qty" type="number" min="1" step="1" value="1" aria-label="Количество">
            <button type="button" class="btn btn--line-dark" id="addProduct">Добавить</button>
          </div>
          <ul class="pay-list" id="payList"></ul>` : `<p class="adm-muted">Товаров пока нет — добавьте их в «Товары → Все товары», и здесь можно будет продать их вместе со стрижкой.</p>`}
        </div>
        <div class="pay-sum" id="paySum"></div>
        <button type="submit" class="btn btn--primary btn--block">Провести оплату</button>
      </form>`}
      <h3 class="adm-dialog__sub">Время визита</h3>
      <form class="dur-box" id="durForm" novalidate>
        <p class="dur-box__now">Сейчас: <strong>${e.time}–${endOf(e)}</strong> (${esc(D.formatDuration(e.duration))})</p>
        ${finishAt ? `<button type="button" class="btn btn--primary" id="finishNow">Закончил сейчас — освободить с ${finishAt.end}</button>` : ""}
        <div class="dur-box__row">
          <label class="field"><span class="field__label">Длительность</span><select class="field__input" name="duration">${visitDurations(e.duration)}</select></label>
          <button type="submit" class="btn btn--line-dark">Сохранить время</button>
        </div>
        <p class="adm-muted dur-box__hint">Мастер закончил раньше — сократите время: на сайте оно сразу станет свободным для других клиентов.</p>
      </form>
      <h3 class="adm-dialog__sub">Перенести</h3>
      <form class="adm-grid adm-grid--3" id="moveForm" novalidate>
        <label class="field"><span class="field__label">Мастер</span><select class="field__input" name="barberId">${barberOptions(e.barberId)}</select></label>
        <label class="field"><span class="field__label">Дата</span><input class="field__input" type="date" name="date" value="${e.date}"></label>
        <label class="field"><span class="field__label">Время</span><select class="field__input" name="time">${timeOptions(e.time)}</select></label>
        <button type="submit" class="btn btn--line-dark adm-grid__wide">Перенести запись</button>
      </form>
      <p class="field-error" id="entryError" aria-live="polite"></p>
      <div class="adm-dialog__actions adm-dialog__actions--split">
        <button type="button" class="btn btn--line-dark adm-danger" data-cancel>Отменить запись</button>
        <button type="button" class="btn btn--line-dark" data-close>Закрыть</button>
      </div>`;
    const err = $("#entryError", entryBody);
    const reopen = async () => { const fresh = dayEntries.find((x) => x.id === e.id); if (fresh && entryDialog.open) await openEntry(fresh); };

    $("#statusSeg", entryBody).addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-status]");
      if (!b || b.dataset.status === e.status) return;
      save(() => D.updateEntry(e.id, { status: b.dataset.status }), "Статус: " + STATUS[b.dataset.status], err, { keepOpen: true, after: reopen });
    });

    const payForm = $("#payForm", entryBody);
    if (payForm) {
      let method = "cash";
      const cart = [];
      const total = () => {
        const base = Number(payForm.base.value || 0);
        const disc = Math.min(100, Math.max(0, Number(payForm.discount.value || 0)));
        return Math.round(base * (100 - disc)) / 100;
      };
      const draw = () => {
        const productsSum = cart.reduce((s, c) => s + c.total, 0);
        $("#payTotal", payForm).textContent = method === "abonement"
          ? "по абонементу" + (productsSum ? " + " + money(productsSum) + " с. товары" : "")
          : money(total() + productsSum) + " сомони";
        const list = $("#payList", payForm);
        if (list) list.innerHTML = cart.map((c, i) => `<li>${esc(c.name)} ×${c.qty} — ${money(c.total)} с. <button type="button" class="sbtn" data-rm="${i}">убрать</button></li>`).join("");
        // Итог визита: стрижка + товары
        const svcPart = method === "abonement" ? 0 : total();
        $("#paySum", payForm).innerHTML = `
          <span>${esc(e.service)}${method === "abonement" ? " (по абонементу)" : ""}</span><b>${money(svcPart)} с.</b>
          ${cart.length ? `<span>Товары</span><b>${money(productsSum)} с.</b>` : ""}
          <span class="pay-sum__total">Итого</span><b class="pay-sum__total">${money(svcPart + productsSum)} сомони</b>`;
      };
      payForm.addEventListener("input", draw);
      $("#payMethod", payForm).addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-method]");
        if (!b) return;
        method = b.dataset.method;
        $$("#payMethod .seg__btn", payForm).forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-checked", String(x === b)); });
        $$(".pay-extra", payForm).forEach((el) => { el.hidden = el.dataset.for !== method; });
        draw();
      });
      const addBtn = $("#addProduct", payForm);
      if (addBtn) addBtn.addEventListener("click", () => {
        const p = products.find((x) => String(x.id) === payForm.product.value);
        const qty = Math.max(1, Number(payForm.qty.value || 1));
        if (p) cart.push({ id: p.id, name: p.name, qty, price: Number(p.price), total: Number(p.price) * qty });
        draw();
      });
      payForm.addEventListener("click", (ev) => { const b = ev.target.closest("[data-rm]"); if (b) { cart.splice(Number(b.dataset.rm), 1); draw(); } });
      draw();

      payForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const discount = Math.min(100, Math.max(0, Number(payForm.discount.value || 0)));
        if (method !== "abonement" && payForm.base.value === "") { err.textContent = "Укажите цену услуги."; payForm.base.focus(); return; }
        save(async () => {
          let price = total();
          if (method === "certificate") {
            const code = payForm.code.value.trim().toUpperCase();
            const c = (await D.db.select("certificates", (q) => q.eq("code", code)))[0];
            if (!c) throw userError("Сертификат с таким кодом не найден.");
            if (c.expires && c.expires < e.date) throw userError("Срок действия сертификата истёк.");
            if (Number(c.balance) < price) throw userError(`На сертификате осталось ${money(c.balance)} с. — не хватает. Оплатите остаток другим способом.`);
            await D.db.update("certificates", { id: c.id }, { balance: Math.round((Number(c.balance) - price) * 100) / 100 });
          }
          if (method === "abonement") {
            const a = activeAbons.find((x) => String(x.id) === payForm.abon.value);
            if (!a) throw userError("У клиента нет активного абонемента.");
            await D.db.update("abonements", { id: a.id }, { visits_used: a.visits_used + 1 });
            price = Math.round((Number(a.price) / a.visits_total) * 100) / 100; // стоимость одного посещения
          }
          await D.updateEntry(e.id, { status: "came", price, discount, payMethod: method });
          for (const c of cart) {
            await D.db.insert("product_sales", {
              day: e.date, product_id: c.id, name: c.name, qty: c.qty, price: c.price, total: c.total,
              entry_id: e.id, barber_id: e.barberId, client_phone: key, pay_method: MONEY_METHODS.includes(method) ? method : "cash"
            });
          }
        }, "Оплата проведена", err, { keepOpen: true, after: reopen });
      });
    }
    // Товар после оплаты: клиент решил докупить
    const addSale = $("#addSaleForm", entryBody);
    if (addSale && addSale.product) addSale.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const p = products.find((x) => String(x.id) === addSale.product.value);
      const qty = Math.max(1, Number(addSale.qty.value || 1));
      if (!p) return;
      if (qty > p.stock) { err.textContent = `На складе только ${p.stock} шт.`; return; }
      save(() => D.db.insert("product_sales", {
        day: e.date, product_id: p.id, name: p.name, qty, price: Number(p.price), total: Number(p.price) * qty,
        entry_id: e.id, barber_id: e.barberId, client_phone: key, pay_method: addSale.method.value
      }), `Продано: ${p.name} ×${qty}`, err, { keepOpen: true, after: reopen });
    });
    const unpay = $("#unpayBtn", entryBody);
    if (unpay) unpay.addEventListener("click", () => {
      if (unpay.dataset.confirm !== "1") { unpay.dataset.confirm = "1"; unpay.textContent = "Точно отменить? Товары вернутся на склад"; return; }
      save(async () => {
        for (const s of sold) await D.db.remove("product_sales", { id: s.id });
        await D.updateEntry(e.id, { status: "booked", payMethod: null, discount: 0, price: priceFor(svc, e.barberId) ?? e.price });
      }, "Оплата отменена", err, { keepOpen: true, after: reopen });
    });
    // Время визита: сократить или удлинить
    const setDuration = (dur, text) => {
      if (startMin + dur > CLOSE) { err.textContent = "Визит выходит за 22:00."; return; }
      if (dur === e.duration) { err.textContent = "Длительность не изменилась."; return; }
      save(() => D.updateEntry(e.id, { duration: dur }), text, err, { keepOpen: true, after: reopen });
    };
    $("#durForm", entryBody).addEventListener("submit", (ev) => {
      ev.preventDefault();
      const dur = Number(ev.target.duration.value);
      setDuration(dur, dur < e.duration ? `Визит сокращён до ${D.formatDuration(dur)} — время освободилось` : `Визит продлён до ${D.formatDuration(dur)}`);
    });
    const finishBtn = $("#finishNow", entryBody);
    if (finishBtn) finishBtn.addEventListener("click", () => setDuration(finishAt.dur, `Готово: с ${finishAt.end} мастер свободен`));

    $("#moveForm", entryBody).addEventListener("submit", (ev) => {
      ev.preventDefault();
      const f = ev.target;
      if (D.toMin(f.time.value) + e.duration > CLOSE) { err.textContent = "Запись выходит за 22:00."; return; }
      save(() => D.updateEntry(e.id, { barberId: f.barberId.value, date: f.date.value, time: f.time.value }), "Запись перенесена", err, { goToDate: f.date.value });
    });
    const cancelBtn = $("[data-cancel]", entryBody);
    cancelBtn.addEventListener("click", () => {
      if (cancelBtn.dataset.confirm !== "1") { cancelBtn.dataset.confirm = "1"; cancelBtn.textContent = "Точно отменить?"; cancelBtn.classList.add("is-confirm"); return; }
      save(() => D.removeEntry(e.id), "Запись отменена");
    });
    openDialog(entryDialog);
  }

  /* ---------- Диалоги ---------- */
  function openDialog(dlg, focusEl) {
    if (!dlg.open) dlg.showModal();
    if (focusEl) setTimeout(() => focusEl.focus(), 30);
  }
  function closeDialogs() { [entryDialog, $("#clientDialog")].forEach((d) => { if (d.open) d.close(); }); }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDialogs(); });
  [entryDialog, $("#clientDialog")].forEach((dlg) => dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }));
  // Простое окно с формой: поля → onSubmit(form, errEl)
  // Поле «Фото»: превью + выбор файла (с телефона — камера или галерея) + «убрать фото»
  function photoField(url, label = "Фото") {
    return `<div class="field adm-grid__wide photo-field">
      <span class="field__label">${label}</span>
      <div class="photo-field__row">
        <div class="photo-field__preview${url ? "" : " is-empty"}">${url ? `<img src="${esc(url)}" alt="">` : "нет фото"}</div>
        <div class="photo-field__ctrl">
          <label class="btn btn--line-dark photo-field__pick">${url ? "Заменить фото" : "Загрузить фото"}<input type="file" name="photo" accept="image/*"></label>
          ${url ? '<label class="check"><input type="checkbox" name="photo_remove"> Убрать фото</label>' : ""}
          <small class="adm-muted">JPG или PNG. Лучше вертикальное фото, хорошо освещённое.</small>
        </div>
      </div>
    </div>`;
  }
  document.addEventListener("change", (e) => {
    const inp = e.target.closest('.photo-field input[type="file"]');
    if (!inp || !inp.files[0]) return;
    const box = inp.closest(".photo-field").querySelector(".photo-field__preview");
    box.classList.remove("is-empty");
    box.innerHTML = `<img src="${URL.createObjectURL(inp.files[0])}" alt="">`;
  });
  // Новое фото → загрузить; «убрать» → null; иначе — как было
  async function photoValue(f, old, folder) {
    const file = f.photo && f.photo.files[0];
    if (file) return D.uploadPhoto(file, folder);
    if (f.photo_remove && f.photo_remove.checked) return null;
    return old || null;
  }

  function formDialog(title, fieldsHtml, onSubmit, { submitText = "Сохранить", extra = "" } = {}) {
    entryBody.dataset.id = "";
    entryBody.innerHTML = `<h2 class="adm-dialog__title" id="entryDialogTitle">${esc(title)}</h2>
      <form id="dlgForm" novalidate><div class="adm-grid">${fieldsHtml}</div>
        <p class="field-error" id="dlgError" aria-live="polite"></p>
        <div class="adm-dialog__actions adm-dialog__actions--split">
          <span class="adm-dialog__actions adm-dialog__actions--flat"><button type="submit" class="btn btn--primary">${submitText}</button><button type="button" class="btn btn--line-dark" data-close>Отмена</button></span>${extra}
        </div></form>`;
    const f = $("#dlgForm", entryBody);
    f.addEventListener("submit", (e) => { e.preventDefault(); onSubmit(f, $("#dlgError", entryBody)); });
    openDialog(entryDialog, f.querySelector("input, select"));
    return f;
  }

  /* =========================================================
     СОТРУДНИКИ
     ========================================================= */
  PAGES["staff/list"] = async () => {
    await Promise.all([loadBarbers(), loadHours()]);
    const t = today();
    const upcoming = await D.listEntries(t, addDays(t, 6));
    const q = (view.staffQuery || "").toLowerCase();
    const list = D.BARBERS.filter((b) => !q || b.name.toLowerCase().includes(q));
    const positions = [...new Set(D.BARBERS.map((b) => cfgOf(b.id).position || "Без должности"))];
    page.innerHTML = `
      <div class="adm-bar adm-bar--start">
        <input class="field__input adm-search" type="search" id="staffSearch" placeholder="Поиск по имени" value="${esc(view.staffQuery || "")}" aria-label="Поиск сотрудника">
        <span class="adm-muted">Найдено: ${list.length}</span>
      </div>
      ${positions.map((pos) => {
        const members = list.filter((b) => (cfgOf(b.id).position || "Без должности") === pos);
        if (!members.length) return "";
        return `<details class="group" open>
          <summary class="group__head"><span><strong>${esc(pos)}</strong><small>Сотрудников: ${members.length}</small></span></summary>
          <div class="group__body">${members.map((b) => {
            const c = cfgOf(b.id);
            const next = upcoming.filter((e) => e.type === "booking" && e.barberId === b.id).length;
            return `<button type="button" class="staff-row" data-id="${b.id}">
              <span class="staff-row__ava">${esc(b.name[0])}</span>
              <span class="staff-row__main"><strong>${esc(b.name)}</strong><small>${esc(c.phone || "телефон не указан")}</small></span>
              <span class="staff-row__col"><small>График</small>${esc(scheduleText(b.id))}</span>
              <span class="staff-row__col"><small>Записей на 7 дней</small>${next}</span>
              <span class="staff-row__col"><small>Зарплата</small>${Number(c.pay_percent ?? 40)}% с услуг${Number(c.pay_fixed || 0) ? " + оклад" : ""}</span>
            </button>`;
          }).join("")}</div>
        </details>`;
      }).join("")}
      <p class="adm-hint">Нажмите на сотрудника, чтобы изменить должность, телефон и условия оплаты. Нового мастера (с фото и карточкой на сайте) добавляет разработчик сайта.</p>`;
    const s = $("#staffSearch");
    s.addEventListener("input", () => { view.staffQuery = s.value; clearTimeout(s._t); s._t = setTimeout(() => renderPage().then(() => { const n = $("#staffSearch"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }), 250); });
    $$(".staff-row", page).forEach((row) => row.addEventListener("click", () => openStaff(row.dataset.id)));
  };
  function openStaff(id) {
    const c = cfgOf(id);
    const positions = [...new Set(barbersCfg.map((b) => b.position).filter(Boolean).concat(["TOP Barber", "PRO Barber", "Барбер"]))];
    formDialog(D.barberName(id), `
      <label class="field"><span class="field__label">Имя (видно на сайте)</span><input class="field__input" name="name" value="${esc(c.name || D.barberName(id))}" maxlength="40" required></label>
      <label class="field"><span class="field__label">Должность</span><input class="field__input" name="position" list="posList" value="${esc(c.position || "")}" maxlength="40">
        <datalist id="posList">${positions.map((p) => `<option value="${esc(p)}">`).join("")}</datalist></label>
      <label class="field"><span class="field__label">Телефон</span><input class="field__input" name="phone" type="tel" value="${esc(c.phone || "")}" maxlength="30"></label>
      <label class="field"><span class="field__label">% с услуг</span><input class="field__input" name="pp" type="number" min="0" max="100" value="${Number(c.pay_percent ?? 40)}"></label>
      <label class="field"><span class="field__label">% с товаров</span><input class="field__input" name="pr" type="number" min="0" max="100" value="${Number(c.product_percent ?? 10)}"></label>
      <label class="field"><span class="field__label">Оклад в месяц, с.</span><input class="field__input" name="fixed" type="number" min="0" value="${Number(c.pay_fixed || 0)}"></label>
      ${photoField(c.photo, "Фото мастера (на сайте, в блоке «Мастера»)")}
      <p class="adm-grid__wide adm-muted">График: ${esc(scheduleText(id))}. Изменить — «Сотрудники → График работы».</p>`,
    (f, err) => save(async () => {
      const name = f.name.value.trim();
      if (name.length < 2) throw userError("Укажите имя мастера.");
      const photo = await photoValue(f, c.photo, "barbers");
      await D.db.update("barbers", { id }, {
        name, photo, position: f.position.value.trim() || "Барбер", phone: f.phone.value.trim() || null,
        pay_percent: Math.min(100, Number(f.pp.value || 0)), product_percent: Math.min(100, Number(f.pr.value || 0)), pay_fixed: Math.max(0, Number(f.fixed.value || 0))
      });
      await loadBarbers();
    }, "Сотрудник сохранён", err));
  }

  PAGES["staff/positions"] = async () => {
    await loadBarbers();
    const map = {};
    D.BARBERS.forEach((b) => { const p = cfgOf(b.id).position || "Без должности"; (map[p] = map[p] || []).push(b.name); });
    page.innerHTML = `
      <div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Должность</th><th>Сотрудники</th><th class="num">Кол-во</th><th></th></tr></thead>
        <tbody>${Object.keys(map).map((p) => `<tr><td><strong>${esc(p)}</strong></td><td>${esc(map[p].join(", "))}</td><td class="num">${map[p].length}</td>
          <td><button type="button" class="sbtn" data-rename="${esc(p)}">Переименовать</button></td></tr>`).join("")}</tbody>
      </table></div>
      <p class="adm-hint">Должность назначается в карточке сотрудника: «Сотрудники → Список сотрудников» → нажмите на мастера.</p>`;
    $$("[data-rename]", page).forEach((b) => b.addEventListener("click", () => {
      const old = b.dataset.rename;
      formDialog("Переименовать должность", `<label class="field adm-grid__wide"><span class="field__label">Название</span><input class="field__input" name="name" value="${esc(old)}" maxlength="40"></label>`,
        (f, err) => {
          const nv = f.name.value.trim();
          if (!nv) { err.textContent = "Введите название."; return; }
          save(async () => {
            for (const bb of D.BARBERS) if ((cfgOf(bb.id).position || "Без должности") === old) await D.db.update("barbers", { id: bb.id }, { position: nv });
            await loadBarbers();
          }, "Должность переименована", err);
        });
    }));
  };

  PAGES["staff/hours"] = async () => {
    await loadHours();
    page.innerHTML = `
      <p class="adm-hint adm-hint--block">Отметьте дни, когда мастер работает, и часы. В остальное время клиенты на сайте не смогут к нему записаться. Если не задать график, мастер работает каждый день 10:00–22:00.</p>
      <div class="masters-list">${D.BARBERS.map((b) => {
        const mine = hours.filter((h) => h.barber_id === b.id);
        return `<form class="adm-card hours-card" data-barber="${b.id}" novalidate>
          <h2 class="adm-card__title">${esc(b.name)}</h2>
          <p class="adm-muted">${mine.length ? "Свой график" : "График не задан — работает каждый день"}</p>
          <ul class="hours">${WEEK.map(([label, wd]) => {
            const row = mine.find((h) => h.weekday === wd);
            const on = mine.length ? Boolean(row) : true;
            const s = row ? String(row.start_time).slice(0, 5) : "10:00";
            const en = row ? String(row.end_time).slice(0, 5) : "22:00";
            return `<li class="hours__row">
              <label class="svc-check"><input type="checkbox" name="on${wd}"${on ? " checked" : ""}> <span>${label}</span></label>
              <select class="field__input" name="from${wd}" aria-label="${label}: с">${timeOptions(s, OPEN, CLOSE - HALF)}</select>
              <select class="field__input" name="to${wd}" aria-label="${label}: до">${timeOptions(en, OPEN + HALF, CLOSE)}</select>
            </li>`;
          }).join("")}</ul>
          <p class="field-error" aria-live="polite"></p>
          <div class="adm-dialog__actions">
            <button type="submit" class="btn btn--primary">Сохранить график</button>
            ${mine.length ? '<button type="button" class="btn btn--line-dark" data-reset>Сбросить</button>' : ""}
          </div>
        </form>`;
      }).join("")}</div>`;
    $$(".hours-card", page).forEach((form) => {
      const barberId = form.dataset.barber;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const err = $(".field-error", form);
        const rows = [];
        for (const [label, wd] of WEEK) {
          if (!form[`on${wd}`].checked) continue;
          const from = form[`from${wd}`].value, to = form[`to${wd}`].value;
          if (D.toMin(to) <= D.toMin(from)) { err.textContent = `${label}: время «до» должно быть позже, чем «с».`; return; }
          rows.push({ barber_id: barberId, weekday: wd, start_time: from, end_time: to });
        }
        if (!rows.length) { err.textContent = "Отметьте хотя бы один рабочий день."; return; }
        save(async () => {
          await D.db.remove("barber_hours", { barber_id: barberId });
          for (const r of rows) await D.db.insert("barber_hours", r);
          await loadHours();
        }, `График: ${D.barberName(barberId)} — сохранён`, err);
      });
      const reset = $("[data-reset]", form);
      if (reset) reset.addEventListener("click", () => save(async () => { await D.db.remove("barber_hours", { barber_id: barberId }); await loadHours(); }, "График сброшен: работает каждый день"));
    });
  };

  PAGES["staff/offs"] = async () => {
    const t = today();
    const entries = await D.listEntries(t, addDays(t, 120));
    page.innerHTML = `
      <form class="adm-card off-form" id="offForm" novalidate>
        <h2 class="adm-card__title">Выходной или перерыв</h2>
        <div class="adm-grid">
          <label class="field"><span class="field__label">Мастер</span><select class="field__input" id="offBarber">${barberOptions(D.BARBERS[0].id)}</select></label>
          <label class="field"><span class="field__label">Что</span><select class="field__input" id="offKind"><option value="day">Выходной (весь день)</option><option value="break">Перерыв (часть дня)</option></select></label>
          <label class="field"><span class="field__label">Дата</span><input class="field__input" type="date" id="offDate" value="${t}" min="${t}" required></label>
          <label class="field off-time" hidden><span class="field__label">С</span><select class="field__input" id="offFrom">${timeOptions("13:00", OPEN, CLOSE - HALF)}</select></label>
          <label class="field off-time" hidden><span class="field__label">До</span><select class="field__input" id="offTo">${timeOptions("14:00", OPEN + HALF, CLOSE)}</select></label>
          <label class="field"><span class="field__label">Повторять</span><select class="field__input" id="offRepeat">
            <option value="1">Только этот день</option><option value="4">Каждую неделю, 4 недели</option><option value="8">Каждую неделю, 8 недель</option><option value="12">Каждую неделю, 12 недель</option></select></label>
          <label class="field adm-grid__wide"><span class="field__label">Комментарий</span><input class="field__input" id="offNote" maxlength="60" placeholder="Например: отпуск, обед"></label>
        </div>
        <p class="field-error" id="offError" aria-live="polite"></p>
        <button type="submit" class="btn btn--primary">Сохранить</button>
      </form>
      <div class="masters-list">${D.BARBERS.map((b) => {
        const blocks = entries.filter((e) => e.barberId === b.id && e.type === "block");
        const nextBookings = entries.filter((e) => e.barberId === b.id && e.type === "booking").length;
        return `<section class="adm-card master-card">
          <h2 class="adm-card__title">${esc(b.name)}</h2>
          <p class="adm-muted">${nextBookings} ${plural(nextBookings, "запись", "записи", "записей")} впереди</p>
          <ul class="off-list">${blocks.map((e) => `<li><span><strong>${esc(dayShort(e.date))}</strong> ${e.duration >= CLOSE - OPEN ? "весь день" : e.time + "–" + endOf(e)}${e.note ? " · " + esc(e.note) : ""}</span>
            <button type="button" class="sbtn" data-del="${e.id}">Удалить</button></li>`).join("") || '<li class="adm-muted">Нет выходных и перерывов.</li>'}</ul>
        </section>`;
      }).join("")}</div>`;
    const form = $("#offForm");
    $("#offKind").addEventListener("change", () => { $$(".off-time", form).forEach((el) => { el.hidden = $("#offKind").value !== "break"; }); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $("#offError");
      err.textContent = "";
      const isDay = $("#offKind").value === "day";
      const from = isDay ? OPEN : D.toMin($("#offFrom").value);
      const to = isDay ? CLOSE : D.toMin($("#offTo").value);
      if (!$("#offDate").value) { err.textContent = "Выберите дату."; return; }
      if (to <= from) { err.textContent = "Время «до» должно быть позже, чем «с»."; return; }
      if (busy) return;
      busy = true;
      const barberId = $("#offBarber").value;
      const note = $("#offNote").value.trim() || (isDay ? "Выходной" : "");
      const failed = [];
      let ok = 0;
      for (let i = 0; i < Number($("#offRepeat").value); i++) {
        const date = addDays($("#offDate").value, i * 7);
        try { await D.addEntry({ type: "block", barberId, date, time: D.toTime(from), duration: to - from, note }); ok++; }
        catch (ex) { failed.push(dayShort(date) + (ex.message === "taken" ? " (есть записи)" : "")); }
      }
      busy = false;
      if (ok) toast(isDay ? "Выходной сохранён" : "Перерыв сохранён", `${D.barberName(barberId)}: ${ok} ${plural(ok, "день", "дня", "дней")}`);
      await renderPage();
      if (failed.length) $("#offError").textContent = "Не сохранено на: " + failed.join(", ") + ". Сначала перенесите или отмените записи клиентов в эти часы.";
    });
    $$("[data-del]", page).forEach((b) => b.addEventListener("click", () => save(() => D.removeEntry(b.dataset.del), "Удалено")));
  };

  /* =========================================================
     КЛИЕНТЫ
     ========================================================= */
  let clients = [];
  async function loadClients() {
    const [entries, rows, abons] = await Promise.all([
      D.listEntries("2000-01-01", addDays(today(), 90)), D.db.select("client_notes"), D.db.select("abonements").catch(() => [])
    ]);
    const profiles = {};
    rows.forEach((r) => { profiles[r.phone] = r; });
    const map = new Map();
    entries.filter((e) => e.type === "booking").forEach((e) => {
      const key = phoneKey(e.phone);
      if (!key) return;
      if (!map.has(key)) map.set(key, { key, name: e.name, phone: e.phone, visits: [] });
      const c = map.get(key);
      c.visits.push(e);
      c.name = e.name; c.phone = e.phone;
    });
    // Клиенты, добавленные вручную, ещё без визитов
    rows.forEach((r) => { if (!map.has(r.phone)) map.set(r.phone, { key: r.phone, name: r.name || "Без имени", phone: phoneView(r.phone), visits: [] }); });
    const t = today();
    clients = Array.from(map.values()).map((c) => {
      const came = c.visits.filter((v) => v.status === "came");
      const past = c.visits.filter((v) => v.status === "came" || (v.date < t && v.status !== "no_show"));
      const masters = {};
      c.visits.forEach((v) => { masters[v.barberId] = (masters[v.barberId] || 0) + 1; });
      const p = profiles[c.key] || {};
      const myAbons = abons.filter((a) => a.client_phone === c.key);
      return Object.assign(c, {
        came: came.length,
        noShow: c.visits.filter((v) => v.status === "no_show").length,
        last: past.length ? past[past.length - 1].date : "",
        next: c.visits.find((v) => v.date >= t && v.status === "booked"),
        fav: Object.keys(masters).sort((a, b) => masters[b] - masters[a])[0],
        spent: came.reduce((s, v) => s + (v.price || 0), 0),
        discount: p.discount || 0, birthday: p.birthday || "", note: p.note || "",
        abonEnding: myAbons.some((a) => a.visits_used < a.visits_total &&
          (a.visits_total - a.visits_used <= 1 || (a.expires && a.expires >= t && daysBetween(t, a.expires) <= 14)))
      });
    }).sort((a, b) => (b.last || "").localeCompare(a.last || "") || a.name.localeCompare(b.name));
  }
  const SEGMENTS = [
    ["all", "Все", () => true],
    ["new", "Новые", (c) => c.came <= 1 && c.visits.length <= 1],
    ["repeat", "Повторные", (c) => c.came >= 2],
    ["lost", "Потерянные", (c) => c.last && daysBetween(c.last, today()) > 60 && !c.next],
    ["abon", "Заканчивается абонемент", (c) => c.abonEnding]
  ];

  PAGES["clients/base"] = async () => {
    await loadClients();
    setHead(`<button type="button" class="btn btn--line-dark" id="csvClients">Скачать для Excel</button><button type="button" class="btn btn--primary" id="addClientBtn">+ Добавить клиента</button>`);
    const segFn = (SEGMENTS.find(([k]) => k === view.segment) || SEGMENTS[0])[2];
    page.innerHTML = `
      <input class="field__input adm-search adm-search--wide" type="search" id="clientSearch" placeholder="Поиск по имени или телефону" aria-label="Поиск клиента">
      <div class="segments"><span>Сегменты:</span>${SEGMENTS.map(([k, l, fn]) => `<button type="button" class="segment${k === view.segment ? " is-active" : ""}" data-seg="${k}">${l} <small>${clients.filter(fn).length}</small></button>`).join("")}
        <span class="adm-muted" id="clientCount"></span></div>
      <div class="adm-table-wrap"><table class="adm-table" id="clientsTable"></table></div>`;
    const draw = () => {
      const q = $("#clientSearch").value.trim().toLowerCase();
      const qd = q.replace(/\D/g, "");
      const list = clients.filter(segFn).filter((c) => !q || c.name.toLowerCase().includes(q) || (qd.length >= 3 && c.phone.replace(/\D/g, "").includes(qd)));
      $("#clientCount").textContent = `Найдено: ${list.length}`;
      $("#clientsTable").innerHTML = list.length ? `
        <thead><tr><th>Имя</th><th>Телефон</th><th class="num">Продано</th><th class="num">Визиты</th><th class="num">Неявки</th><th>Последний визит</th><th>Мастер</th><th class="num">Скидка</th></tr></thead>
        <tbody>${list.map((c) => `
          <tr class="is-click" data-key="${c.key}" tabindex="0">
            <td><span class="link">${esc(c.name)}</span>${c.note ? ' <span class="adm-badge" title="Есть заметка">заметка</span>' : ""}${c.next ? `<br><span class="adm-muted">записан: ${esc(dayShort(c.next.date))}, ${c.next.time}</span>` : ""}</td>
            <td><a href="${telHref(c.phone)}">${esc(c.phone)}</a></td>
            <td class="num">${money(c.spent)} с.</td>
            <td class="num">${c.came}</td>
            <td class="num">${c.noShow || "—"}</td>
            <td>${c.last ? esc(dayShort(c.last)) : "—"}</td>
            <td>${esc(D.barberName(c.fav)) || "—"}</td>
            <td class="num">${c.discount ? c.discount + "%" : "—"}</td>
          </tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">${q || view.segment !== "all" ? "Никого не нашли." : "Клиенты появятся после первых записей."}</td></tr></tbody>`;
      return list;
    };
    let shown = draw();
    $("#clientSearch").addEventListener("input", () => { shown = draw(); });
    $$("[data-seg]", page).forEach((b) => b.addEventListener("click", () => { view.segment = b.dataset.seg; renderPage(); }));
    const table = $("#clientsTable");
    table.addEventListener("click", (e) => { if (e.target.closest("a")) return; const row = e.target.closest("[data-key]"); if (row) openClient(row.dataset.key); });
    table.addEventListener("keydown", (e) => { const row = e.target.closest("[data-key]"); if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openClient(row.dataset.key); } });
    $("#addClientBtn").addEventListener("click", () => formDialog("Новый клиент", `
        <label class="field"><span class="field__label">Имя</span><input class="field__input" name="name" maxlength="60"></label>
        <label class="field"><span class="field__label">Телефон</span><input class="field__input" name="phone" type="tel" placeholder="+992 ..."></label>
        <label class="field"><span class="field__label">День рождения</span><input class="field__input" name="birthday" type="date"></label>
        <label class="field"><span class="field__label">Скидка, %</span><input class="field__input" name="discount" type="number" min="0" max="100" value="0"></label>
        <label class="field adm-grid__wide"><span class="field__label">Заметка</span><textarea class="field__input adm-note" name="note" maxlength="2000"></textarea></label>`,
      (f, err) => {
        const key = phoneKey(f.phone.value);
        if (f.name.value.trim().length < 2) { err.textContent = "Укажите имя."; return; }
        if (key.length < 9) { err.textContent = "Укажите телефон."; return; }
        save(() => D.db.upsert("client_notes", { phone: key, name: f.name.value.trim(), note: f.note.value.trim(), birthday: f.birthday.value || null,
          discount: Math.min(100, Math.max(0, Number(f.discount.value || 0))), updated_at: new Date().toISOString() }, "phone"), "Клиент добавлен", err);
      }));
    $("#csvClients").addEventListener("click", () => downloadCSV("клиенты.csv",
      [["Имя", "Телефон", "Продано", "Визиты", "Неявки", "Последний визит", "Мастер", "Скидка %", "День рождения", "Заметка"]].concat(shown.map((c) =>
        [c.name, c.phone, c.spent, c.came, c.noShow, c.last, D.barberName(c.fav), c.discount, c.birthday, c.note]))));
  };

  async function openClient(key) {
    const c = clients.find((x) => x.key === key);
    if (!c) return;
    const abons = await D.db.select("abonements", (q) => q.eq("client_phone", key)).catch(() => []);
    const body = $("#clientDialogBody");
    body.innerHTML = `
      <h2 class="adm-dialog__title" id="clientDialogTitle">${esc(c.name)}</h2>
      <p class="adm-dialog__lead"><a href="${telHref(c.phone)}">${esc(c.phone)}</a></p>
      <ul class="adm-sum adm-sum--small">
        <li><strong>${c.came}</strong> ${plural(c.came, "визит", "визита", "визитов")}</li>
        <li><strong>${c.noShow}</strong> неявок</li>
        <li><strong>${money(c.spent)}</strong> оплачено, сомони</li>
        <li><strong>${esc(D.barberName(c.fav)) || "—"}</strong> чаще всего</li>
      </ul>
      <form id="profileForm" novalidate>
        <div class="adm-grid">
          <label class="field"><span class="field__label">Имя</span><input class="field__input" name="name" maxlength="60" value="${esc(c.name)}"></label>
          <label class="field"><span class="field__label">День рождения</span><input class="field__input" type="date" name="birthday" value="${c.birthday}"></label>
          <label class="field"><span class="field__label">Постоянная скидка, %</span><input class="field__input" type="number" name="discount" min="0" max="100" step="1" value="${c.discount}"></label>
          <label class="field adm-grid__wide"><span class="field__label">Заметка о клиенте</span>
            <textarea class="field__input adm-note" name="note" maxlength="2000" placeholder="Например: любит короткий fade, не опаздывать">${esc(c.note)}</textarea></label>
        </div>
        <p class="field-error" id="profileError" aria-live="polite"></p>
        <div class="adm-dialog__actions">
          <button type="submit" class="btn btn--primary">Сохранить</button>
          <button type="button" class="btn btn--line-dark" id="bookAgain">Записать</button>
        </div>
      </form>
      ${abons.length ? `<h3 class="adm-dialog__sub">Абонементы</h3><ul class="off-list">${abons.map((a) =>
        `<li><span><strong>${esc(a.title)}</strong> · использовано ${a.visits_used} из ${a.visits_total}${a.expires ? " · до " + esc(dayShort(a.expires)) : ""}</span></li>`).join("")}</ul>` : ""}
      <h3 class="adm-dialog__sub">История визитов</h3>
      ${c.visits.length ? `<ul class="hist">${c.visits.slice().reverse().map((v) => `
        <li class="hist__row"><span>${esc(dayShort(v.date))}, ${v.time}</span><span>${esc(v.service)}</span><span>${esc(D.barberName(v.barberId))}</span>
          <span class="tag tag--${v.status}">${STATUS[v.status]}</span><span class="num">${v.price != null ? money(v.price) + " с." : ""}</span></li>`).join("")}</ul>` : `<p class="adm-muted">Визитов пока не было.</p>`}`;
    $("#profileForm", body).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const discount = Math.min(100, Math.max(0, Number(f.discount.value || 0)));
      try {
        await D.db.upsert("client_notes", { phone: key, name: f.name.value.trim() || c.name, note: f.note.value.trim(), birthday: f.birthday.value || null, discount, updated_at: new Date().toISOString() }, "phone");
        Object.assign(c, { note: f.note.value.trim(), birthday: f.birthday.value, discount });
        toast("Клиент сохранён");
        if (view.page === "clients/base") { $("#clientDialog").close(); renderPage(); }
      } catch (err) { $("#profileError", body).textContent = errorText(err); }
    });
    $("#bookAgain", body).addEventListener("click", () => {
      $("#clientDialog").close();
      openNewEntry({ barberId: c.fav || D.BARBERS[0].id, date: today(), time: D.toTime(OPEN), name: c.name, phone: c.phone });
    });
    openDialog($("#clientDialog"));
  }

  /* ---------- Клиенты → Программа лояльности ---------- */
  PAGES["clients/loyalty"] = async () => {
    const t = today();
    const tabs = seg("loyTabs", [["abonements", "Абонементы"], ["certificates", "Сертификаты"], ["discounts", "Скидки клиентов"]], view.loyaltyTab);
    if (view.loyaltyTab === "abonements") {
      const list = await D.db.select("abonements", (q) => q.order("created_at", { ascending: false }));
      page.innerHTML = tabs + `
        <form class="adm-card off-form" id="abonForm" novalidate>
          <h2 class="adm-card__title">Продать абонемент</h2>
          <div class="adm-grid">
            <label class="field"><span class="field__label">Телефон клиента</span><input class="field__input" name="phone" type="tel" placeholder="+992 ..."></label>
            <label class="field"><span class="field__label">Имя клиента</span><input class="field__input" name="name" maxlength="60"></label>
            <label class="field"><span class="field__label">Название</span><input class="field__input" name="title" maxlength="80" placeholder="Например: 5 стрижек"></label>
            <label class="field"><span class="field__label">Посещений</span><input class="field__input" name="visits" type="number" min="1" max="100" step="1" value="5"></label>
            <label class="field"><span class="field__label">Цена, сомони</span><input class="field__input" name="price" type="number" min="0" step="1"></label>
            <label class="field"><span class="field__label">Оплата</span><select class="field__input" name="method">${methodOptions("cash")}</select></label>
            <label class="field"><span class="field__label">Действует до</span><input class="field__input" name="expires" type="date"></label>
          </div>
          <p class="field-error" aria-live="polite"></p>
          <button type="submit" class="btn btn--primary">Продать абонемент</button>
        </form>
        <div class="adm-table-wrap"><table class="adm-table" id="abonTable">
          ${list.length ? `<thead><tr><th>Клиент</th><th>Абонемент</th><th class="num">Использовано</th><th>Продан</th><th>Действует до</th><th class="num">Цена, с.</th><th></th></tr></thead>
          <tbody>${list.map((a) => {
            const done = a.visits_used >= a.visits_total || (a.expires && a.expires < t);
            return `<tr${done ? ' class="is-muted"' : ""}><td><strong>${esc(a.client_name || "—")}</strong><br><span class="adm-muted">${esc(phoneView(a.client_phone))}</span></td>
              <td>${esc(a.title)}</td><td class="num">${a.visits_used} из ${a.visits_total}</td><td>${esc(dayShort(a.sold_day))}</td>
              <td>${a.expires ? esc(dayShort(a.expires)) : "без срока"}</td><td class="num">${money(a.price)}</td>
              <td><button type="button" class="sbtn" data-del="${a.id}">Удалить</button></td></tr>`;
          }).join("")}</tbody>` : `<tbody><tr><td class="adm-empty">Абонементов пока нет.</td></tr></tbody>`}
        </table></div>
        <p class="adm-hint">Посещение по абонементу списывается в журнале: откройте визит → «Оплата» → «Абонемент».</p>`;
      const f = $("#abonForm");
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const err = $(".field-error", f);
        const key = phoneKey(f.phone.value);
        if (key.length < 9) { err.textContent = "Укажите телефон клиента."; return; }
        if (!f.title.value.trim()) { err.textContent = "Укажите название абонемента."; return; }
        save(() => D.db.insert("abonements", {
          client_phone: key, client_name: f.name.value.trim() || null, title: f.title.value.trim(),
          visits_total: Math.max(1, Number(f.visits.value || 1)), visits_used: 0, price: Number(f.price.value || 0),
          pay_method: f.method.value, sold_day: t, expires: f.expires.value || null
        }), "Абонемент продан", err);
      });
      bindDeletes("#abonTable", "abonements", "Абонемент удалён");
    }
    if (view.loyaltyTab === "certificates") {
      const list = await D.db.select("certificates", (q) => q.order("created_at", { ascending: false }));
      const code = "SKIL-" + Math.random().toString(36).slice(2, 6).toUpperCase();
      page.innerHTML = tabs + `
        <form class="adm-card off-form" id="certForm" novalidate>
          <h2 class="adm-card__title">Продать подарочный сертификат</h2>
          <div class="adm-grid">
            <label class="field"><span class="field__label">Код</span><input class="field__input" name="code" maxlength="30" value="${code}" autocapitalize="characters"></label>
            <label class="field"><span class="field__label">Сумма, сомони</span><input class="field__input" name="amount" type="number" min="1" step="1"></label>
            <label class="field"><span class="field__label">Покупатель</span><input class="field__input" name="buyer" maxlength="60"></label>
            <label class="field"><span class="field__label">Оплата</span><select class="field__input" name="method">${methodOptions("cash")}</select></label>
            <label class="field"><span class="field__label">Действует до</span><input class="field__input" name="expires" type="date"></label>
          </div>
          <p class="field-error" aria-live="polite"></p>
          <button type="submit" class="btn btn--primary">Продать сертификат</button>
        </form>
        <div class="adm-table-wrap"><table class="adm-table" id="certTable">
          ${list.length ? `<thead><tr><th>Код</th><th>Покупатель</th><th class="num">Номинал, с.</th><th class="num">Остаток, с.</th><th>Продан</th><th>Действует до</th><th></th></tr></thead>
          <tbody>${list.map((c) => `<tr${Number(c.balance) <= 0 || (c.expires && c.expires < t) ? ' class="is-muted"' : ""}>
            <td><strong>${esc(c.code)}</strong></td><td>${esc(c.buyer || "—")}</td><td class="num">${money(c.amount)}</td><td class="num">${money(c.balance)}</td>
            <td>${esc(dayShort(c.sold_day))}</td><td>${c.expires ? esc(dayShort(c.expires)) : "без срока"}</td>
            <td><button type="button" class="sbtn" data-del="${c.id}">Удалить</button></td></tr>`).join("")}</tbody>`
          : `<tbody><tr><td class="adm-empty">Сертификатов пока нет.</td></tr></tbody>`}
        </table></div>
        <p class="adm-hint">Оплата сертификатом — в журнале: откройте визит → «Оплата» → «Сертификат» и введите код. Сумма спишется с остатка.</p>`;
      const f = $("#certForm");
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const err = $(".field-error", f);
        const amount = Number(f.amount.value || 0);
        const c = f.code.value.trim().toUpperCase();
        if (c.length < 3) { err.textContent = "Укажите код сертификата."; return; }
        if (amount <= 0) { err.textContent = "Укажите сумму."; return; }
        save(() => D.db.insert("certificates", { code: c, amount, balance: amount, buyer: f.buyer.value.trim() || null, pay_method: f.method.value, sold_day: t, expires: f.expires.value || null }),
          `Сертификат ${c} продан`, err);
      });
      bindDeletes("#certTable", "certificates", "Сертификат удалён");
    }
    if (view.loyaltyTab === "discounts") {
      await loadClients();
      const list = clients.filter((c) => c.discount > 0).sort((a, b) => b.discount - a.discount);
      page.innerHTML = tabs + `
        <p class="adm-hint adm-hint--block">Постоянная скидка подставляется сама при оплате визита. Назначить скидку: «Клиенты → Клиентская база» → нажмите на клиента.</p>
        <div class="adm-table-wrap"><table class="adm-table">
          ${list.length ? `<thead><tr><th>Клиент</th><th>Телефон</th><th class="num">Скидка</th><th class="num">Визитов</th><th class="num">Оплачено, с.</th></tr></thead>
          <tbody>${list.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.phone)}</td><td class="num">${c.discount}%</td><td class="num">${c.came}</td><td class="num">${money(c.spent)}</td></tr>`).join("")}</tbody>`
          : `<tbody><tr><td class="adm-empty">Скидок пока нет.</td></tr></tbody>`}
        </table></div>`;
    }
    $("#loyTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { view.loyaltyTab = b.dataset.v; renderPage(); } });
  };
  /* ---------- Клиенты → Отзывы ---------- */
  PAGES["clients/reviews"] = async () => {
    const list = await D.db.select("reviews", (q) => q.order("created_at", { ascending: false }));
    const shown = list.filter((r) => r.visible);
    const avg = shown.length ? shown.reduce((s, r) => s + r.rating, 0) / shown.length : 0;
    const stars = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
    const perBarber = D.BARBERS.map((b) => {
      const mine = shown.filter((r) => r.barber_id === b.id);
      return { label: b.name, value: mine.length ? mine.reduce((s, r) => s + r.rating, 0) / mine.length : 0, n: mine.length };
    });
    page.innerHTML = `
      <div class="kpis">
        ${kpi("Рейтинг на сайте", shown.length ? avg.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " ★" : "—", "из 5")}
        ${kpi("Отзывов на сайте", shown.length, list.length - shown.length ? `ещё ${list.length - shown.length} скрыто` : "")}
        ${kpi("Плохих (1–3 ★)", list.filter((r) => r.rating <= 3).length, "стоит позвонить клиенту")}
      </div>
      <section class="adm-card"><h2 class="adm-card__title">Средняя оценка по мастерам</h2>
        ${hbars(perBarber.filter((p) => p.n).map((p) => ({ label: p.label, value: p.value, text: p.value.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " ★ · " + p.n })), "Пока нет отзывов")}</section>
      <div class="adm-table-wrap"><table class="adm-table" id="reviewsTable">
        ${list.length ? `<thead><tr><th>Дата</th><th>Оценка</th><th>Отзыв</th><th>Клиент</th><th>Мастер</th><th>На сайте</th><th></th></tr></thead>
        <tbody>${list.map((r) => `<tr${r.visible ? "" : ' class="is-muted"'}>
          <td>${esc(dayShort(String(r.created_at).slice(0, 10)))}</td>
          <td><span class="stars">${stars(r.rating)}</span></td>
          <td>${esc(r.text || "—")}</td><td>${esc(r.client_name || "")}</td><td>${esc(D.barberName(r.barber_id))}</td>
          <td><label class="switch"><input type="checkbox" data-vis="${r.id}"${r.visible ? " checked" : ""}><span class="switch__ui"></span><span class="switch__txt">${r.visible ? "показан" : "скрыт"}</span></label></td>
          <td><button type="button" class="sbtn" data-del="${r.id}">Удалить</button></td></tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">Отзывов пока нет. Попросить отзыв: «Уведомления» → «Попросить отзыв», или кнопка в окне визита после отметки «Пришёл».</td></tr></tbody>`}
      </table></div>
      <p class="adm-hint">Отзыв оставляют только клиенты, которые пришли на визит, по личной ссылке, один раз за визит. Скрытый отзыв не показывается на сайте и не учитывается в рейтинге.</p>`;
    $("#reviewsTable").addEventListener("change", (e) => {
      const cb = e.target.closest("[data-vis]");
      if (cb) save(() => D.db.update("reviews", { id: Number(cb.dataset.vis) }, { visible: cb.checked }), cb.checked ? "Отзыв показан на сайте" : "Отзыв скрыт с сайта");
    });
    bindDeletes("#reviewsTable", "reviews", "Отзыв удалён");
  };

  function bindDeletes(tableSel, table, okText) {
    $(tableSel).addEventListener("click", (e) => {
      const b = e.target.closest("[data-del]");
      if (!b) return;
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Точно удалить?"; return; }
      save(() => D.db.remove(table, { id: Number(b.dataset.del) }), okText);
    });
  }

  /* =========================================================
     УСЛУГИ (по категориям, переключатель «Онлайн-запись»)
     ========================================================= */
  PAGES.services = async () => {
    await loadServices();
    setHead(`<button type="button" class="btn btn--primary" id="addServiceBtn">+ Создать</button>`);
    const q = (view.svcQuery || "").toLowerCase();
    const list = services.filter((s) => !q || s.name.toLowerCase().includes(q));
    const cats = [...new Set(services.map((s) => s.category || "Основные услуги"))];
    page.innerHTML = `
      <input class="field__input adm-search adm-search--wide" type="search" id="svcSearch" placeholder="Введите название услуги" value="${esc(view.svcQuery || "")}" aria-label="Поиск услуги">
      <datalist id="svcCats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      ${cats.map((cat) => {
        const items = list.filter((s) => (s.category || "Основные услуги") === cat);
        if (!items.length && q) return "";
        return `<details class="group" open>
          <summary class="group__head"><span><strong>${esc(cat)}</strong><small>Содержит услуг: ${items.length}</small></span></summary>
          <div class="adm-table-wrap adm-table-wrap--flat"><table class="adm-table svc-table">
            <thead><tr><th>Название</th><th>Онлайн-запись</th><th>PRO, с.</th><th>TOP, с.</th><th>Длительность</th><th>Категория</th><th class="num">Порядок</th><th></th></tr></thead>
            <tbody>${items.map(serviceRow).join("")}</tbody>
          </table></div>
        </details>`;
      }).join("")}
      <p class="adm-hint">«Онлайн-запись: Вкл» — услуга видна клиентам на сайте. Цена и длительность сразу меняются на сайте; пустая цена — «уточнить». Карточки с фото на главной есть только у первых семи услуг, их названия лучше не менять.</p>`;
    const s = $("#svcSearch");
    s.addEventListener("input", () => { view.svcQuery = s.value; clearTimeout(s._t); s._t = setTimeout(() => renderPage().then(() => { const n = $("#svcSearch"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }), 250); });
    $("#addServiceBtn").addEventListener("click", () => {
      const body = $("tbody", page);
      if (!body) return;
      body.insertAdjacentHTML("afterbegin", serviceRow({ id: null, name: "", price: null, duration: 60, sort: services.length + 1, active: true, category: cats[0] || "Основные услуги" }));
      $("tr:first-child input[name=name]", body).focus();
    });
    $$(".svc-table", page).forEach((tb) => tb.addEventListener("click", onServiceClick));
  };
  function serviceRow(s) {
    return `<tr data-id="${s.id || ""}">
      <td><input class="field__input" name="name" maxlength="80" value="${esc(s.name)}" aria-label="Название" placeholder="Название услуги"></td>
      <td><label class="switch"><input type="checkbox" name="active"${s.active ? " checked" : ""}><span class="switch__ui"></span><span class="switch__txt">${s.active ? "Вкл" : "Выкл"}</span></label></td>
      <td><input class="field__input svc-price" name="price" type="number" min="0" step="1" value="${s.price != null ? Number(s.price) : ""}" placeholder="уточнить" aria-label="Цена PRO Barber"></td>
      <td><input class="field__input svc-price" name="price_top" type="number" min="0" step="1" value="${s.price_top != null ? Number(s.price_top) : ""}" placeholder="как PRO" aria-label="Цена TOP Barber"></td>
      <td><select class="field__input" name="duration" aria-label="Длительность">${durationOptions(s.duration)}</select></td>
      <td><input class="field__input svc-cat" name="category" list="svcCats" value="${esc(s.category || "Основные услуги")}" maxlength="40" aria-label="Категория"></td>
      <td class="num"><input class="field__input svc-sort" name="sort" type="number" step="1" value="${s.sort || 0}" aria-label="Порядок"></td>
      <td class="svc-actions"><button type="button" class="sbtn sbtn--primary" data-save>Сохранить</button>
        ${s.id ? `<button type="button" class="sbtn${s.card ? " sbtn--on" : ""}" data-card title="Фото, описание и показ на главной странице">${s.card ? "★ Карточка" : "Карточка"}</button>` : ""}
        ${s.id ? '<button type="button" class="sbtn sbtn--danger" data-delete>Удалить</button>' : ""}</td>
    </tr>`;
  }
  async function onServiceClick(e) {
    const row = e.target.closest("tr[data-id]");
    if (!row) return;
    const get = (n) => row.querySelector(`[name=${n}]`);
    const sw = e.target.closest(".switch");
    if (sw) setTimeout(() => { $(".switch__txt", sw).textContent = get("active").checked ? "Вкл" : "Выкл"; }, 0);
    if (e.target.closest("[data-save]")) {
      const name = get("name").value.trim();
      if (!name) { toast("Укажите название услуги", "", true); get("name").focus(); return; }
      await save(() => D.saveService({
        id: row.dataset.id ? Number(row.dataset.id) : null, name, price: num(get("price").value), priceTop: num(get("price_top").value), duration: Number(get("duration").value),
        sort: Number(get("sort").value) || 0, active: get("active").checked, category: get("category").value.trim() || "Основные услуги"
      }), "Услуга сохранена — на сайте уже обновилось");
    }
    if (e.target.closest("[data-card]")) { const s = services.find((x) => String(x.id) === row.dataset.id); if (s) openServiceCard(s); return; }
    const del = e.target.closest("[data-delete]");
    if (del) {
      if (del.dataset.confirm !== "1") { del.dataset.confirm = "1"; del.textContent = "Точно удалить?"; del.classList.add("is-confirm"); return; }
      await save(() => D.deleteService(Number(row.dataset.id)), "Услуга удалена");
    }
  }

  // Карточка услуги на главной странице сайта: фото, описание, показывать или нет
  function openServiceCard(s) {
    formDialog("Карточка: " + s.name, `
      <label class="check adm-grid__wide check--big"><input type="checkbox" name="card"${s.card ? " checked" : ""}> Показывать карточку на главной странице (в ленте услуг)</label>
      ${photoField(s.photo, "Фото услуги")}
      <label class="field adm-grid__wide"><span class="field__label">Описание (1–2 предложения)</span><textarea class="field__input adm-note" name="description" maxlength="220" rows="3" placeholder="Например: Стрижка для детей до 12 лет — аккуратно и быстро.">${esc(s.description || "")}</textarea></label>
      <label class="field"><span class="field__label">Место в ленте</span><input class="field__input" name="card_sort" type="number" min="1" step="1" value="${s.card_sort || ""}" placeholder="в конец"></label>
      <p class="adm-grid__wide adm-muted">Цена и длительность на карточке берутся из таблицы услуг.</p>`,
    (f, err) => save(async () => {
      const photo = await photoValue(f, s.photo, "services");
      const maxSort = Math.max(0, ...services.filter((x) => x.card).map((x) => x.card_sort || 0));
      await D.db.update("services", { id: s.id }, {
        card: f.card.checked, photo, description: f.description.value.trim() || null,
        card_sort: Number(f.card_sort.value) || s.card_sort || maxSort + 1
      });
      await loadServices();
    }, f.card.checked ? "Карточка сохранена — на сайте обновилось" : "Карточка скрыта с главной", err));
  }

  /* =========================================================
     ТОВАРЫ
     ========================================================= */
  PAGES["goods/list"] = async () => {
    const products = await D.db.select("products", (q) => q.order("name"));
    setHead(`<button type="button" class="btn btn--primary" id="addProductBtn">+ Товар</button>`);
    const cats = [...new Set(products.map((p) => p.category || "Основные товары"))].sort();
    const q = (view.goodsQuery || "").toLowerCase();
    const list = products.filter((p) => (!view.goodsCat || (p.category || "Основные товары") === view.goodsCat) && (!q || p.name.toLowerCase().includes(q) || String(p.barcode || "").includes(q)));
    const stockValue = products.reduce((s, p) => s + Math.max(0, p.stock) * Number(p.cost || 0), 0);
    page.innerHTML = `
      <div class="kpis">
        ${kpi("Товаров", products.filter((p) => p.active).length, "в продаже")}
        ${kpi("Заканчиваются", products.filter((p) => p.active && p.stock <= 3).length, "осталось 3 и меньше")}
        ${kpi("Склад по закупке", money(stockValue), "сомони")}
      </div>
      <div class="goods">
        <aside class="adm-card goods__cats">
          <h2 class="adm-card__title">Категории товаров</h2>
          <button type="button" class="cat${!view.goodsCat ? " is-active" : ""}" data-cat="">Все товары <small>${products.length}</small></button>
          ${cats.map((c) => `<button type="button" class="cat${view.goodsCat === c ? " is-active" : ""}" data-cat="${esc(c)}">${esc(c)} <small>${products.filter((p) => (p.category || "Основные товары") === c).length}</small></button>`).join("")}
          <p class="adm-hint">Категория задаётся в карточке товара.</p>
        </aside>
        <div>
          <div class="adm-bar adm-bar--start"><input class="field__input adm-search" type="search" id="goodsSearch" placeholder="Поиск товара" value="${esc(view.goodsQuery || "")}" aria-label="Поиск товара"><span class="adm-muted">Найдено: ${list.length}</span></div>
          <div class="adm-table-wrap"><table class="adm-table">
            ${list.length ? `<thead><tr><th>Название</th><th class="num">Цена продажи</th><th>Ед. изм.</th><th class="num">Остаток</th><th>Штрихкод</th><th>Комментарий</th><th></th></tr></thead>
            <tbody>${list.map((p) => `<tr class="is-click${p.active ? "" : " is-muted"}" data-id="${p.id}" tabindex="0">
              <td><span class="link">${esc(p.name)}</span>${p.active ? "" : ' <span class="adm-badge">архив</span>'}</td><td class="num">${money(p.price)} с.</td><td>${esc(p.unit || "шт.")}</td>
              <td class="num"><strong class="${p.stock <= 3 ? "stock-low" : ""}">${p.stock}</strong></td><td class="barcode">${esc(p.barcode || "—")}</td><td>${esc(p.comment || "")}</td>
              <td><span class="sbtn sbtn--icon" aria-hidden="true">✎</span></td></tr>`).join("")}</tbody>`
            : `<tbody><tr><td class="adm-empty">Товаров нет. Нажмите «+ Товар».</td></tr></tbody>`}
          </table></div>
        </div>
      </div>`;
    $$("[data-cat]", page).forEach((b) => b.addEventListener("click", () => { view.goodsCat = b.dataset.cat; renderPage(); }));
    const s = $("#goodsSearch");
    s.addEventListener("input", () => { view.goodsQuery = s.value; clearTimeout(s._t); s._t = setTimeout(() => renderPage().then(() => { const n = $("#goodsSearch"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }), 250); });
    $$("tr[data-id]", page).forEach((tr) => {
      const open = () => openProduct(products.find((p) => String(p.id) === tr.dataset.id), cats);
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    });
    $("#addProductBtn").addEventListener("click", () => openProduct(null, cats));
  };
  function openProduct(p, cats) {
    const isNew = !p;
    p = p || { name: "", category: view.goodsCat || "Основные товары", price: 0, cost: null, unit: "шт.", comment: "", active: true, stock: 0 };
    formDialog(isNew ? "Новый товар" : p.name, `
      <label class="field adm-grid__wide"><span class="field__label">Название</span><input class="field__input" name="name" maxlength="80" value="${esc(p.name)}" placeholder="Например: Воск для укладки 100 ml"></label>
      <label class="field"><span class="field__label">Категория</span><input class="field__input" name="category" list="goodsCats" value="${esc(p.category || "Основные товары")}" maxlength="40">
        <datalist id="goodsCats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label>
      <label class="field"><span class="field__label">Ед. изм.</span><select class="field__input" name="unit">${["шт.", "мл", "г", "уп."].map((u) => `<option${u === p.unit ? " selected" : ""}>${u}</option>`).join("")}</select></label>
      <label class="field"><span class="field__label">Цена продажи, с.</span><input class="field__input" name="price" type="number" min="0" step="1" value="${Number(p.price || 0)}"></label>
      <label class="field"><span class="field__label">Закупочная цена, с.</span><input class="field__input" name="cost" type="number" min="0" step="1" value="${p.cost != null ? Number(p.cost) : ""}"></label>
      ${isNew ? `<label class="field"><span class="field__label">Начальный остаток</span><input class="field__input" name="stock" type="number" min="0" step="1" value="0"></label>` : `<div class="field"><span class="field__label">Остаток</span><strong class="pay-total">${p.stock} ${esc(p.unit || "шт.")}</strong></div>`}
      <div class="field"><span class="field__label">В продаже</span><label class="switch"><input type="checkbox" name="active"${p.active ? " checked" : ""}><span class="switch__ui"></span><span class="switch__txt">да</span></label></div>
      <label class="field adm-grid__wide"><span class="field__label">Штрихкод</span><input class="field__input" name="barcode" inputmode="numeric" autocomplete="off" maxlength="40" value="${esc(p.barcode || "")}" placeholder="Отсканируйте или введите цифры с упаковки"></label>
      <label class="field adm-grid__wide"><span class="field__label">Комментарий</span><input class="field__input" name="comment" maxlength="200" value="${esc(p.comment || "")}"></label>
      ${isNew ? "" : `<p class="adm-grid__wide adm-muted">Приход и списание — «Товары → Складские операции».</p>`}`,
    (form, err) => {
      const name = form.name.value.trim();
      if (!name) { err.textContent = "Укажите название."; return; }
      const data = { name, category: form.category.value.trim() || "Основные товары", unit: form.unit.value, price: Number(form.price.value || 0),
        cost: num(form.cost.value), comment: form.comment.value.trim() || null, active: form.active.checked,
        barcode: form.barcode.value.replace(/\s+/g, "") || null };
      save(async () => {
        if (!isNew) { await D.db.update("products", { id: p.id }, data); return; }
        await D.db.insert("products", data);
        const start = Number(form.stock.value || 0);
        if (start > 0) {
          const created = (await D.db.select("products", (qq) => qq.eq("name", name)))[0];
          if (created) await D.db.insert("stock_moves", { day: today(), product_id: created.id, name, qty: start, kind: "in", cost: data.cost, note: "Начальный остаток" });
        }
      }, "Товар сохранён", err);
    }, { extra: isNew ? "" : `<button type="button" class="btn btn--line-dark adm-danger" id="delProduct">Удалить</button>` });
    const del = $("#delProduct", entryBody);
    if (del) del.addEventListener("click", () => {
      if (del.dataset.confirm !== "1") { del.dataset.confirm = "1"; del.textContent = "Точно удалить?"; del.classList.add("is-confirm"); return; }
      save(() => D.db.remove("products", { id: p.id }), "Товар удалён", $("#dlgError", entryBody));
    });
  }

  PAGES["goods/moves"] = async () => {
    const t = today();
    const [products, moves, sales] = await Promise.all([
      D.db.select("products", (q) => q.order("name")),
      D.db.select("stock_moves", (q) => q.gte("day", addDays(t, -60)).order("created_at", { ascending: false })),
      D.db.select("product_sales", (q) => q.gte("day", addDays(t, -60)).order("created_at", { ascending: false }))
    ]);
    const active = products.filter((p) => p.active);
    const tab = view.movesTab;
    const hist = moves.map((m) => ({ id: m.id, table: "stock_moves", day: m.day, at: m.created_at, kind: m.kind === "in" ? "Приход" : "Списание", name: m.name, qty: m.qty, sum: m.cost != null ? Math.abs(m.qty) * Number(m.cost) : null, note: m.note || "" }))
      .concat(sales.map((s) => ({ id: s.id, table: "product_sales", day: s.day, at: s.created_at, kind: "Продажа", name: s.name, qty: -s.qty, sum: Number(s.total), note: (METHODS[s.pay_method] || "") + (s.barber_id ? " · " + D.barberName(s.barber_id) : "") + (s.entry_id ? " · к визиту" : "") })))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    page.innerHTML = `
      ${seg("moveTabs", [["in", "Приход"], ["writeoff", "Списание"], ["sale", "Продажа"]], tab)}
      <form class="adm-card off-form" id="moveForm" novalidate>
        <h2 class="adm-card__title">${{ in: "Приход товара на склад", writeoff: "Списание (брак, использовано в работе)", sale: "Продажа товара" }[tab]}</h2>
        ${active.length ? `<div class="adm-grid">
          <label class="field adm-grid__wide"><span class="field__label">Штрихкод (можно отсканировать)</span><input class="field__input pay-barcode" name="barcode" inputmode="numeric" autocomplete="off" placeholder="Сканируйте или введите — товар выберется сам"></label>
          <label class="field adm-grid__wide"><span class="field__label">Товар</span><select class="field__input" name="product">${active.map((p) => `<option value="${p.id}" data-barcode="${esc(p.barcode || "")}">${esc(p.name)} — ост. ${p.stock} ${esc(p.unit || "шт.")}</option>`).join("")}</select></label>
          <label class="field"><span class="field__label">Количество</span><input class="field__input" name="qty" type="number" min="1" step="1" value="1"></label>
          ${tab === "in" ? `<label class="field"><span class="field__label">Закупочная цена за шт., с.</span><input class="field__input" name="cost" type="number" min="0" step="1"></label>` : ""}
          ${tab === "sale" ? `<label class="field"><span class="field__label">Оплата</span><select class="field__input" name="method">${methodOptions("cash")}</select></label>
            <label class="field"><span class="field__label">Продал мастер</span><select class="field__input" name="barber">${barberOptions("", true)}</select></label>` : ""}
          <label class="field"><span class="field__label">Дата</span><input class="field__input" type="date" name="day" value="${t}"></label>
          ${tab !== "sale" ? `<label class="field adm-grid__wide"><span class="field__label">Комментарий</span><input class="field__input" name="note" maxlength="200" placeholder="${tab === "in" ? "Например: поставщик, накладная" : "Например: брак"}"></label>` : ""}
        </div>
        <p class="field-error" aria-live="polite"></p>
        <button type="submit" class="btn btn--primary">${{ in: "Принять на склад", writeoff: "Списать", sale: "Продать" }[tab]}</button>` : `<p class="adm-muted">Сначала добавьте товары: «Товары → Все товары».</p>`}
      </form>
      <h2 class="adm-section-title">Операции за 60 дней</h2>
      <div class="adm-table-wrap"><table class="adm-table" id="movesTable">
        ${hist.length ? `<thead><tr><th>Дата</th><th>Операция</th><th>Товар</th><th class="num">Кол-во</th><th class="num">Сумма, с.</th><th>Комментарий</th><th></th></tr></thead>
        <tbody>${hist.map((h) => `<tr><td>${esc(dayShort(h.day))}</td><td><span class="tag tag--${h.kind === "Приход" ? "came" : h.kind === "Списание" ? "no_show" : "booked"}">${h.kind}</span></td>
          <td>${esc(h.name)}</td><td class="num">${h.qty > 0 ? "+" : ""}${h.qty}</td><td class="num">${h.sum != null ? money(h.sum) : "—"}</td><td>${esc(h.note)}</td>
          <td><button type="button" class="sbtn" data-undo="${h.table}:${h.id}">Отменить</button></td></tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">Операций пока нет.</td></tr></tbody>`}
      </table></div>`;
    $("#moveTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { view.movesTab = b.dataset.v; renderPage(); } });
    const f = $("#moveForm");
    if (f.product) f.addEventListener("submit", (e) => {
      e.preventDefault();
      const p = active.find((x) => String(x.id) === f.product.value);
      const qty = Math.max(1, Number(f.qty.value || 1));
      const err = $(".field-error", f);
      if (!p) return;
      if (tab !== "in" && qty > p.stock) { err.textContent = `На складе только ${p.stock} ${p.unit || "шт."}.`; return; }
      if (tab === "sale") {
        save(() => D.db.insert("product_sales", { day: f.day.value || t, product_id: p.id, name: p.name, qty, price: Number(p.price), total: Number(p.price) * qty, barber_id: f.barber.value || null, pay_method: f.method.value }),
          `Продано: ${p.name} ×${qty}`, err);
      } else {
        save(() => D.db.insert("stock_moves", { day: f.day.value || t, product_id: p.id, name: p.name, qty: tab === "in" ? qty : -qty, kind: tab, cost: tab === "in" ? num(f.cost.value) : null, note: f.note.value.trim() || null }),
          tab === "in" ? `Приход: ${p.name} +${qty}` : `Списано: ${p.name} −${qty}`, err);
      }
    });
    $("#movesTable").addEventListener("click", (e) => {
      const b = e.target.closest("[data-undo]");
      if (!b) return;
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Точно отменить?"; return; }
      const [table, id] = b.dataset.undo.split(":");
      save(() => D.db.remove(table, { id: Number(id) }), "Операция отменена, остаток пересчитан");
    });
  };

  /* =========================================================
     ФИНАНСЫ
     ========================================================= */
  PAGES["finance/accounts"] = async () => {
    const t = today();
    const all = await loadMoney("2000-01-01", t);
    const mFrom = monthStart(t);
    const days = dayList(addDays(t, -29), t);
    setHead(`<button type="button" class="btn btn--primary" id="addExpenseTop">+ Расход</button>`);
    const cards = KASSAS.map((k) => {
      const inc = all.ops.filter((o) => o.cash && k.methods.includes(o.method));
      const out = all.expenses.filter((x) => k.methods.includes(x.pay_method || "cash"));
      const sumIn = (fn) => inc.filter(fn).reduce((s, o) => s + o.amount, 0);
      const sumOut = (fn) => out.filter(fn).reduce((s, x) => s + Number(x.amount), 0);
      const balance = sumIn(() => true) - sumOut(() => true);
      const mIn = sumIn((o) => o.day >= mFrom), mOut = sumOut((x) => x.day >= mFrom);
      const last5 = [0, 1, 2, 3, 4].map((i) => addDays(t, -i));
      return `<section class="adm-card kassa">
        <div class="kassa__head"><h2 class="kassa__title">${k.title}</h2><p class="adm-muted">${k.sub}</p></div>
        <div class="kassa__body">
          <ul class="kassa__days">${last5.map((d) => `<li><span class="wd">${wdShort(d)}</span><span>${esc(dayFull(d))}</span><b>${money(sumIn((o) => o.day === d))} с.</b></li>`).join("")}
            <li class="kassa__btn"><button type="button" class="btn btn--line-dark btn--block" data-expense="${k.methods[0]}">Добавить расход</button></li></ul>
          <div class="kassa__chart">
            ${lineChart(days, [{ name: "Доходы", color: C1, values: days.map((d) => sumIn((o) => o.day === d)) }, { name: "Расходы", color: C2, values: days.map((d) => sumOut((x) => x.day === d)) }], { area: true, height: 240, width: 480 })}
            <div class="kassa__totals">
              <div><strong>${money(balance)} с.</strong><span>Сейчас в кассе</span></div>
              <div><strong>${money(mIn)} с.</strong><span>Доходов за месяц</span></div>
              <div><strong>${money(mOut)} с.</strong><span>Расходов за месяц</span></div>
            </div>
          </div>
          <div class="kassa__pie"><h3 class="adm-sub">Доходы и расходы за месяц</h3>${donut([{ label: "Доходы", value: mIn, color: C1 }, { label: "Расходы", value: mOut, color: C2 }])}</div>
        </div>
      </section>`;
    }).join("");
    page.innerHTML = cards + `<p class="adm-hint">Основная касса — оплаты наличными; расчётный счёт — картой и переводом. «Сейчас в кассе» — все поступления минус все расходы из этой кассы.</p>`;
    $$("[data-expense]", page).forEach((b) => b.addEventListener("click", () => openExpense(b.dataset.expense)));
    $("#addExpenseTop").addEventListener("click", () => openExpense("cash"));
  };
  function openExpense(method) {
    formDialog("Новый расход", `
      <label class="field"><span class="field__label">Дата</span><input class="field__input" type="date" name="day" value="${today()}"></label>
      <label class="field"><span class="field__label">Касса</span><select class="field__input" name="method">
        <option value="cash"${method === "cash" ? " selected" : ""}>Основная касса (наличные)</option>
        <option value="card"${method === "card" ? " selected" : ""}>Расчётный счёт (карта)</option>
        <option value="transfer"${method === "transfer" ? " selected" : ""}>Расчётный счёт (перевод)</option></select></label>
      <label class="field"><span class="field__label">Статья расхода</span><select class="field__input" name="category">${expenseCats.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
      <label class="field"><span class="field__label">Сумма, сомони</span><input class="field__input" type="number" name="amount" min="1" step="1"></label>
      <label class="field adm-grid__wide"><span class="field__label">Комментарий</span><input class="field__input" name="note" maxlength="200"></label>`,
    (f, err) => {
      const amount = Number(f.amount.value || 0);
      if (amount <= 0) { err.textContent = "Укажите сумму расхода."; f.amount.focus(); return; }
      save(() => D.db.insert("expenses", { day: f.day.value || today(), category: f.category.value, amount, note: f.note.value.trim() || null, pay_method: f.method.value }), "Расход добавлен", err);
    }, { submitText: "Добавить расход" });
  }

  PAGES["finance/ops"] = async () => {
    const { finFrom: from, finTo: to, finKassa } = view;
    const m = await loadMoney(from, to);
    const k = KASSAS.find((x) => x.id === finKassa);
    const rows = m.ops.map((o) => ({ day: o.day, kind: o.kind, what: o.what, method: o.method, amount: o.amount, cash: o.cash }))
      .concat(m.expenses.map((x) => ({ day: x.day, kind: "Расход", what: x.category + (x.note ? " · " + x.note : ""), method: x.pay_method || "cash", amount: -Number(x.amount), cash: true })))
      .filter((r) => !k || (r.cash && k.methods.includes(r.method)))
      .sort((a, b) => b.day.localeCompare(a.day));
    const inc = rows.filter((r) => r.amount > 0 && r.cash).reduce((s, r) => s + r.amount, 0);
    const out = -rows.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0);
    setHead(`<button type="button" class="btn btn--line-dark" id="csvOps">Скачать для Excel</button>`);
    page.innerHTML = `
      ${rangeBar("opsRange", from, to)}
      <div class="adm-bar adm-bar--start">${seg("opsKassa", [["all", "Все кассы"]].concat(KASSAS.map((x) => [x.id, x.title])), finKassa)}</div>
      <div class="kpis">${kpi("Поступления", money(inc), "сомони")}${kpi("Расходы", money(out), "сомони")}${kpi("Итого", money(inc - out), "сомони", " kpi--accent")}</div>
      <div class="adm-table-wrap"><table class="adm-table">
        ${rows.length ? `<thead><tr><th>Дата</th><th>Операция</th><th>Описание</th><th>Оплата</th><th class="num">Сумма, с.</th></tr></thead>
        <tbody>${rows.slice(0, 500).map((r) => `<tr${r.cash ? "" : ' class="is-muted"'}><td>${esc(dayShort(r.day))}</td><td>${r.kind}</td><td>${esc(r.what)}</td>
          <td>${esc(METHODS[r.method] || "—")}</td><td class="num"><span class="${r.amount < 0 ? "minus" : ""}">${r.amount < 0 ? "−" : ""}${money(Math.abs(r.amount))}</span></td></tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">Операций за период нет.</td></tr></tbody>`}
      </table></div>
      <p class="adm-hint">Серым — визиты, оплаченные сертификатом или абонементом: деньги за них пришли раньше, при продаже.</p>`;
    bindRange("opsRange", (a, b) => { view.finFrom = a; view.finTo = b; renderPage(); });
    $("#opsKassa").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { view.finKassa = b.dataset.v; renderPage(); } });
    $("#csvOps").addEventListener("click", () => downloadCSV(`операции_${from}_${to}.csv`,
      [["Дата", "Операция", "Описание", "Оплата", "Сумма"]].concat(rows.map((r) => [r.day, r.kind, r.what, METHODS[r.method] || "", r.amount]))));
  };

  PAGES["finance/expenses"] = async () => {
    const { finFrom: from, finTo: to } = view;
    const expenses = await D.db.select("expenses", (q) => q.gte("day", from).lte("day", to).order("day", { ascending: false }));
    setHead(`<button type="button" class="btn btn--primary" id="addExpenseTop">+ Расход</button>`);
    const byCat = {};
    expenses.forEach((x) => { byCat[x.category] = (byCat[x.category] || 0) + Number(x.amount); });
    page.innerHTML = `
      ${rangeBar("expRange", from, to)}
      <div class="charts">
        <section class="adm-card"><h2 class="adm-card__title">По статьям, сомони</h2>${hbars(Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).map((k) => ({ label: k, value: byCat[k], text: money(byCat[k]) })), "Расходов за период нет")}</section>
        <div class="kpis kpis--col">${kpi("Всего расходов", money(expenses.reduce((s, x) => s + Number(x.amount), 0)), "сомони за период")}</div>
      </div>
      <div class="adm-table-wrap"><table class="adm-table" id="expensesTable">
        ${expenses.length ? `<thead><tr><th>Дата</th><th>Статья</th><th>Касса</th><th>Комментарий</th><th class="num">Сумма, с.</th><th></th></tr></thead>
        <tbody>${expenses.map((x) => `<tr><td>${esc(dayShort(x.day))}</td><td>${esc(x.category)}</td><td>${(x.pay_method || "cash") === "cash" ? "Основная касса" : "Расчётный счёт"}</td><td>${esc(x.note || "")}</td>
          <td class="num">${money(x.amount)}</td><td><button type="button" class="sbtn" data-del="${x.id}">Удалить</button></td></tr>`).join("")}</tbody>`
        : `<tbody><tr><td class="adm-empty">Расходов за период нет.</td></tr></tbody>`}
      </table></div>`;
    bindRange("expRange", (a, b) => { view.finFrom = a; view.finTo = b; renderPage(); });
    $("#addExpenseTop").addEventListener("click", () => openExpense("cash"));
    bindDeletes("#expensesTable", "expenses", "Расход удалён");
  };

  /* =========================================================
     РАСЧЁТ ЗАРПЛАТ
     ========================================================= */
  PAGES.payroll = async () => {
    const t = today();
    const d = parseISO(t);
    const ranges = {
      month: [monthStart(t), t],
      prev: [D.localISO(new Date(d.getFullYear(), d.getMonth() - 1, 1)), D.localISO(new Date(d.getFullYear(), d.getMonth(), 0))],
      "7": [addDays(t, -6), t], "30": [addDays(t, -29), t]
    };
    const [from, to] = ranges[view.payPeriod] || ranges.month;
    const [entries, sales] = await Promise.all([D.listEntries(from, to), D.db.select("product_sales", (q) => q.gte("day", from).lte("day", to)), loadBarbers()]);
    const days = daysBetween(from, to) + 1;
    const rows = D.BARBERS.map((b) => {
      const c = cfgOf(b.id);
      const pp = Number(c.pay_percent ?? 40), pr = Number(c.product_percent ?? 10), fixed = Number(c.pay_fixed ?? 0);
      const visits = entries.filter((e) => e.type === "booking" && e.barberId === b.id && e.status === "came");
      const servicesSum = visits.reduce((s, e) => s + (e.price || 0), 0);
      const productsSum = sales.filter((s) => s.barber_id === b.id).reduce((s, x) => s + Number(x.total), 0);
      const fixedPart = Math.round((fixed * days) / 30);
      return { b, pp, pr, visits: visits.length, servicesSum, productsSum, fixedPart, pay: Math.round(servicesSum * pp / 100 + productsSum * pr / 100 + fixedPart) };
    });
    page.innerHTML = `
      <div class="adm-bar">${seg("payPeriod", [["month", "Этот месяц"], ["prev", "Прошлый месяц"], ["7", "7 дней"], ["30", "30 дней"]], view.payPeriod)}<span class="adm-muted">${esc(dayShort(from))} — ${esc(dayShort(to))}</span></div>
      <div class="kpis">${kpi("К выплате всем мастерам", money(rows.reduce((s, r) => s + r.pay, 0)), "сомони за период", " kpi--accent")}</div>
      <div class="adm-table-wrap"><table class="adm-table">
        <thead><tr><th>Мастер</th><th>Должность</th><th class="num">Визитов</th><th class="num">Услуги, с.</th><th class="num">% с услуг</th><th class="num">Товары, с.</th><th class="num">% с товаров</th><th class="num">Оклад за период</th><th class="num">К выплате</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="is-click" data-id="${r.b.id}" tabindex="0">
          <td><span class="link">${esc(r.b.name)}</span></td><td>${esc(cfgOf(r.b.id).position || "")}</td><td class="num">${r.visits}</td><td class="num">${money(r.servicesSum)}</td>
          <td class="num">${r.pp}%</td><td class="num">${money(r.productsSum)}</td><td class="num">${r.pr}%</td><td class="num">${money(r.fixedPart)}</td><td class="num"><strong>${money(r.pay)}</strong></td></tr>`).join("")}</tbody>
      </table></div>
      <p class="adm-hint">Нажмите на мастера, чтобы изменить процент и оклад. Услуги — визиты со статусом «Пришёл» (по абонементу — цена одного посещения). Товары — продажи, где указан мастер. Оклад делится по дням периода (месяц = 30 дней).</p>`;
    $("#payPeriod").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { view.payPeriod = b.dataset.v; renderPage(); } });
    $$("tr[data-id]", page).forEach((tr) => tr.addEventListener("click", () => openStaff(tr.dataset.id)));
  };

  /* =========================================================
     УВЕДОМЛЕНИЯ (рассылки через WhatsApp)
     ========================================================= */
  const TPL = {
    tpl_reminder: "Здравствуйте, {имя}! Напоминаем: завтра, {дата}, в {время} вас ждёт мастер {мастер} в SKILL BARBERS (г. Душанбе, ул. Айни, 71/48). Если планы изменились — позвоните: +992 979 21 71 71.",
    tpl_birthday: "{имя}, с днём рождения! Команда SKILL BARBERS дарит вам скидку на следующую стрижку. Ждём вас: +992 979 21 71 71.",
    tpl_comeback: "{имя}, давно вас не видели в SKILL BARBERS! Запишитесь онлайн или по телефону +992 979 21 71 71 — мастер {мастер} будет рад.",
    tpl_review: "{имя}, спасибо, что были в SKILL BARBERS! Оцените, пожалуйста, визит к мастеру {мастер} — это займёт минуту: {ссылка}"
  };
  const sentKey = (id) => "skil-sent-" + id;
  const wasSent = (id) => { try { return localStorage.getItem(sentKey(id)) === "1"; } catch (e) { return false; } };
  const markSent = (id) => { try { localStorage.setItem(sentKey(id), "1"); } catch (e) { /* ничего */ } };
  const waLink = (phone, text) => {
    let digits = String(phone).replace(/\D/g, "");
    if (digits.length === 9) digits = "992" + digits;
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  };
  const fill = (tpl, vars) => tpl.replace(/{(имя|дата|время|мастер|ссылка)}/g, (m, k) => vars[k] || "");
  // Личная ссылка на отзыв об этом визите (работает только после отметки «Пришёл»)
  const reviewLink = (entryId) => location.origin + location.pathname.replace(/[^/]*$/, "") + "review.html?v=" + entryId;

  PAGES.notify = async () => {
    const t = today();
    const tomorrow = addDays(t, 1);
    const [settings, tomorrowEntries, recent, reviewed] = await Promise.all([D.db.select("settings"), D.listEntries(tomorrow, tomorrow),
      D.listEntries(addDays(t, -3), t), D.db.select("reviews").catch(() => []), loadClients()]);
    const reviewedIds = new Set(reviewed.map((r) => r.entry_id));
    // Кто был за последние 3 дня и ещё не оставил отзыв
    const askReview = recent.filter((e) => e.type === "booking" && e.status === "came" && !reviewedIds.has(e.id));
    const tpl = Object.assign({}, TPL);
    settings.forEach((s) => { if (tpl[s.key] !== undefined && s.value) tpl[s.key] = s.value; });
    const reminders = tomorrowEntries.filter((e) => e.type === "booking" && e.status === "booked");
    const soon = clients.filter((c) => {
      if (!c.birthday) return false;
      const b = parseISO(c.birthday);
      for (let i = 0; i < 8; i++) { const dd = parseISO(addDays(t, i)); if (dd.getDate() === b.getDate() && dd.getMonth() === b.getMonth()) return true; }
      return false;
    });
    const lost = clients.filter((c) => c.last && daysBetween(c.last, t) > 45 && !c.next);
    const row = (id, name, phone, info, text) => `<li class="mail-row${wasSent(id) ? " is-sent" : ""}">
        <span><strong>${esc(name)}</strong> · <a href="${telHref(phone)}">${esc(phone)}</a><br><span class="adm-muted">${info}</span></span>
        <a class="btn btn--primary mail-btn" href="${waLink(phone, text)}" target="_blank" rel="noopener" data-sent="${id}">${wasSent(id) ? "Отправлено ✓" : "WhatsApp"}</a>
      </li>`;
    page.innerHTML = `
      <p class="adm-hint adm-hint--block">Кнопка WhatsApp открывает чат с клиентом и готовым текстом — остаётся нажать «Отправить». Автоматическая отправка SMS и WhatsApp без нажатий требует платного сервиса рассылок, его можно подключить позже.</p>
      <div class="charts">
        <section class="adm-card"><h2 class="adm-card__title">Напоминания на завтра (${reminders.length})</h2>
          <ul class="mail-list">${reminders.map((e) => row("r" + e.id, e.name, e.phone, `${e.time} · ${esc(D.barberName(e.barberId))} · ${esc(e.service)}`,
            fill(tpl.tpl_reminder, { "имя": e.name, "дата": dayShort(e.date), "время": e.time, "мастер": D.barberName(e.barberId) }))).join("") || '<li class="adm-muted">На завтра записей нет.</li>'}</ul></section>
        <section class="adm-card"><h2 class="adm-card__title">Дни рождения на неделе (${soon.length})</h2>
          <ul class="mail-list">${soon.map((c) => row("b" + c.key + t.slice(0, 4), c.name, c.phone, "день рождения: " + esc(dayShort(c.birthday)),
            fill(tpl.tpl_birthday, { "имя": c.name, "мастер": D.barberName(c.fav) }))).join("") || '<li class="adm-muted">Ближайшую неделю дней рождения нет. Даты добавляются в карточке клиента.</li>'}</ul></section>
        <section class="adm-card adm-card--wide"><h2 class="adm-card__title">Попросить отзыв — были за 3 дня (${askReview.length})</h2>
          <ul class="mail-list mail-list--cols">${askReview.map((e) => row("v" + e.id, e.name, e.phone, esc(dayShort(e.date)) + ", " + e.time + " · " + esc(D.barberName(e.barberId)) + " · " + esc(e.service),
            fill(tpl.tpl_review, { "имя": e.name.split(" ")[0], "мастер": D.barberName(e.barberId), "ссылка": reviewLink(e.id) }))).join("") || '<li class="adm-muted">Нет новых визитов без отзыва. Ссылка на отзыв появляется после отметки «Пришёл».</li>'}</ul></section>
        <section class="adm-card adm-card--wide"><h2 class="adm-card__title">Давно не были — больше 45 дней (${lost.length})</h2>
          <ul class="mail-list mail-list--cols">${lost.map((c) => row("c" + c.key + c.last, c.name, c.phone, "последний визит: " + esc(dayShort(c.last)) + " · " + esc(D.barberName(c.fav)),
            fill(tpl.tpl_comeback, { "имя": c.name, "мастер": D.barberName(c.fav) }))).join("") || '<li class="adm-muted">Таких клиентов нет.</li>'}</ul></section>
      </div>
      <form class="adm-card" id="tplForm" novalidate>
        <h2 class="adm-card__title">Тексты сообщений</h2>
        <p class="adm-hint">Можно использовать: {имя}, {дата}, {время}, {мастер} — подставятся сами.</p>
        <label class="field"><span class="field__label">Напоминание о записи</span><textarea class="field__input adm-note" name="tpl_reminder">${esc(tpl.tpl_reminder)}</textarea></label>
        <label class="field"><span class="field__label">Поздравление с днём рождения</span><textarea class="field__input adm-note" name="tpl_birthday">${esc(tpl.tpl_birthday)}</textarea></label>
        <label class="field"><span class="field__label">«Давно не были»</span><textarea class="field__input adm-note" name="tpl_comeback">${esc(tpl.tpl_comeback)}</textarea></label>
        <label class="field"><span class="field__label">Просьба оставить отзыв ({ссылка} — личная ссылка на отзыв)</span><textarea class="field__input adm-note" name="tpl_review">${esc(tpl.tpl_review)}</textarea></label>
        <p class="field-error" aria-live="polite"></p>
        <button type="submit" class="btn btn--primary">Сохранить тексты</button>
      </form>`;
    $$("[data-sent]", page).forEach((a) => a.addEventListener("click", () => { markSent(a.dataset.sent); a.textContent = "Отправлено ✓"; a.closest(".mail-row").classList.add("is-sent"); }));
    const f = $("#tplForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      save(async () => { for (const k of Object.keys(TPL)) await D.db.upsert("settings", { key: k, value: f[k].value.trim() }, "key"); }, "Тексты сохранены", $(".field-error", f));
    });
  };

  /* ---------- Штрихкод: сканер или ввод цифр выбирает товар ---------- */
  function findByBarcode(inp) {
    const form = inp.closest("form");
    const sel = form && form.querySelector("select[name=product]");
    if (!sel) return null;
    const code = inp.value.replace(/\s+/g, "");
    const opt = code ? Array.from(sel.options).find((o) => o.dataset.barcode && o.dataset.barcode === code) : null;
    inp.classList.toggle("is-found", Boolean(opt));
    inp.classList.toggle("is-invalid", code.length >= 6 && !opt);
    if (opt) sel.value = opt.value;
    return opt;
  }
  document.addEventListener("input", (e) => { const inp = e.target.closest(".pay-barcode"); if (inp) findByBarcode(inp); });
  // Сканер в конце «нажимает» Enter: не отправляем форму, а добавляем товар (в оплате визита)
  document.addEventListener("keydown", (e) => {
    const inp = e.key === "Enter" && e.target.closest(".pay-barcode");
    if (!inp) return;
    e.preventDefault();
    const opt = findByBarcode(inp);
    const add = opt && inp.closest("form").querySelector("#addProduct");
    if (add) { add.click(); inp.value = ""; inp.classList.remove("is-found"); }
  });

  /* ---------- Меню мастера в журнале: рабочее время, выходной, график ---------- */
  const dayTimes = (sel, from = OPEN, to = CLOSE) => {
    const out = [];
    for (let m = from; m <= to; m += HALF) out.push(`<option value="${D.toTime(m)}"${D.toTime(m) === sel ? " selected" : ""}>${D.toTime(m)}</option>`);
    return out.join("");
  };
  const datesBetween = (from, to) => { const out = []; for (let d = from; d <= to && out.length < 93; d = addDays(d, 1)) out.push(d); return out; };
  function closeBarberMenu() { const m = $("#barberMenu"); if (m) m.remove(); }
  document.addEventListener("click", (e) => { if (!e.target.closest("#barberMenu")) closeBarberMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeBarberMenu(); });
  window.addEventListener("scroll", closeBarberMenu, { passive: true });
  function openBarberMenu(id, anchor) {
    closeBarberMenu();
    const name = D.barberName(id), d = view.date, ov = dayOverride(id, d);
    const when = d === today() ? "сегодня" : dayShort(d);
    const menu = document.createElement("div");
    menu.id = "barberMenu";
    menu.className = "jr-menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML = `
      <p class="jr-menu__title">${esc(name)} · ${esc(when)}</p>
      <button type="button" role="menuitem" data-act="hours"><b>◷</b>Изменить рабочее время</button>
      ${ov && ov.off ? "" : `<button type="button" role="menuitem" data-act="off"><b>✕</b>Отменить рабочий день (мастера нет)</button>`}
      ${ov ? `<button type="button" role="menuitem" data-act="reset"><b>↺</b>Вернуть обычный график на этот день</button>` : ""}
      <hr>
      <button type="button" role="menuitem" data-act="add"><b>+</b>Добавить рабочие дни</button>
      <button type="button" role="menuitem" data-act="remove"><b>−</b>Убрать рабочие дни (отпуск)</button>
      <button type="button" role="menuitem" data-act="schedule"><b>▦</b>Настроить график работы</button>`;
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.min(r.bottom + 6, window.innerHeight - menu.offsetHeight - 8) + "px";
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + "px";
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      closeBarberMenu();
      barberDayAction(b.dataset.act, id, d, ov);
    });
    const first = menu.querySelector("[data-act]");
    if (first) first.focus();
  }
  function barberDayAction(act, id, d, ov) {
    const name = D.barberName(id);
    const n = dayEntries.filter((e) => e.type === "booking" && e.barberId === id && e.date === d).length;
    const cur = offIntervals(id, d);
    const curStart = cur.find(([s]) => s === OPEN) ? D.toTime(cur.find(([s]) => s === OPEN)[1]) : D.toTime(OPEN);
    const curEndI = cur.find(([, e]) => e === CLOSE);
    const curEnd = curEndI && curEndI[0] !== OPEN ? D.toTime(curEndI[0]) : D.toTime(CLOSE);
    if (act === "schedule") { go("staff/hours"); return; }
    if (act === "reset") { save(() => D.db.remove("barber_days", { barber_id: id, day: d }), `${name}: обычный график на ${dayShort(d)}`); return; }
    if (act === "hours") {
      formDialog(`${name}: рабочее время на ${dayShort(d)}`, `
        <label class="field"><span class="field__label">Начало</span><select class="field__input" name="start">${dayTimes(curStart, OPEN, CLOSE - HALF)}</select></label>
        <label class="field"><span class="field__label">Конец</span><select class="field__input" name="end">${dayTimes(curEnd, OPEN + HALF, CLOSE)}</select></label>
        <p class="adm-grid__wide adm-muted">Только на этот день. На сайте клиенты смогут записаться к мастеру только в это время.</p>`,
      (f, err) => {
        if (D.toMin(f.end.value) <= D.toMin(f.start.value)) { err.textContent = "Конец должен быть позже начала."; return; }
        save(() => D.db.upsert("barber_days", { barber_id: id, day: d, off: false, start_time: f.start.value, end_time: f.end.value, note: null }, "barber_id,day"),
          `${name}: ${f.start.value}–${f.end.value} на ${dayShort(d)}`, err);
      });
      return;
    }
    if (act === "off") {
      formDialog(`${name}: мастера нет ${d === today() ? "сегодня" : dayShort(d)}`, `
        ${n ? `<p class="adm-grid__wide adm-warn">У мастера ${n} ${plural(n, "запись", "записи", "записей")} на этот день. Перенесите их другому мастеру или позвоните клиентам — записи сами не отменятся.</p>` : ""}
        <label class="field adm-grid__wide"><span class="field__label">Причина (для себя, необязательно)</span><input class="field__input" name="note" maxlength="80" placeholder="Например: заболел"></label>
        <p class="adm-grid__wide adm-muted">На сайте к ${esc(name)} нельзя будет записаться на этот день. В журнале колонка будет отмечена «мастера нет».</p>`,
      (f, err) => save(() => D.db.upsert("barber_days", { barber_id: id, day: d, off: true, start_time: null, end_time: null, note: f.note.value.trim() || null }, "barber_id,day"),
        `${name}: отмечено, что мастера нет`, err), { submitText: "Отменить рабочий день" });
      return;
    }
    const adding = act === "add";
    formDialog(`${name}: ${adding ? "добавить рабочие дни" : "убрать рабочие дни"}`, `
      <label class="field"><span class="field__label">С даты</span><input class="field__input" type="date" name="from" value="${d}"></label>
      <label class="field"><span class="field__label">По дату (включительно)</span><input class="field__input" type="date" name="to" value="${d}"></label>
      ${adding ? `<label class="field"><span class="field__label">Начало</span><select class="field__input" name="start">${dayTimes("10:00", OPEN, CLOSE - HALF)}</select></label>
      <label class="field"><span class="field__label">Конец</span><select class="field__input" name="end">${dayTimes("22:00", OPEN + HALF, CLOSE)}</select></label>
      <p class="adm-grid__wide adm-muted">Например, мастер выходит в свой выходной. На сайте эти дни станут доступны для записи.</p>`
      : `<label class="field adm-grid__wide"><span class="field__label">Причина (необязательно)</span><input class="field__input" name="note" maxlength="80" placeholder="Например: отпуск"></label>
      <p class="adm-grid__wide adm-muted">Например, отпуск. На сайте к мастеру нельзя будет записаться на эти дни.</p>`}`,
    (f, err) => {
      if (!f.from.value || !f.to.value || f.to.value < f.from.value) { err.textContent = "Проверьте даты: «по» не раньше «с»."; return; }
      if (adding && D.toMin(f.end.value) <= D.toMin(f.start.value)) { err.textContent = "Конец должен быть позже начала."; return; }
      const days = datesBetween(f.from.value, f.to.value);
      const rows = days.map((day) => adding
        ? { barber_id: id, day, off: false, start_time: f.start.value, end_time: f.end.value, note: null }
        : { barber_id: id, day, off: true, start_time: null, end_time: null, note: f.note.value.trim() || null });
      save(() => D.db.upsert("barber_days", rows, "barber_id,day"),
        `${name}: ${adding ? "добавлено" : "убрано"} ${days.length} ${plural(days.length, "день", "дня", "дней")}`, err);
    }, { submitText: adding ? "Добавить дни" : "Убрать дни" });
  }

  /* =========================================================
     НАСТРОЙКИ
     ========================================================= */
  PAGES.settings = async () => {
    await Promise.all([loadBarbers(), loadServices()]);
    const staffAll = barbersCfg.slice().sort((a, b) => (a.active === false) - (b.active === false) || (a.sort || 0) - (b.sort || 0));
    const svcCats = [...new Set(services.map((s) => s.category || "Основные услуги"))];
    // Должности: из мастеров + стандартные
    const positions = [...new Set(D.BARBERS.map((b) => cfgOf(b.id).position || "Барбер").concat(["TOP Barber", "PRO Barber"]))];
    const posRows = positions.map((p) => {
      const members = D.BARBERS.filter((b) => (cfgOf(b.id).position || "Барбер") === p);
      const c = members.length ? cfgOf(members[0].id) : {};
      return { p, members, pp: Number(c.pay_percent ?? 50), pr: Number(c.product_percent ?? 10), fixed: Number(c.pay_fixed ?? 0) };
    });
    page.innerHTML = `
      <section class="adm-card" id="setStaff">
        <h2 class="adm-card__title">Сотрудники</h2>
        <p class="adm-hint adm-hint--block">Новый мастер сразу появляется в журнале, в онлайн-записи и на сайте в блоке «Мастера». Уволенного мастера лучше «Скрыть»: история записей и зарплат сохранится.</p>
        <div class="adm-table-wrap"><table class="adm-table">
          <thead><tr><th>Имя</th><th>Должность</th><th>Телефон</th><th>% с услуг</th><th>На сайте</th><th></th></tr></thead>
          <tbody>${staffAll.map((b) => `<tr data-staff="${esc(b.id)}"${b.active === false ? ' class="is-off"' : ""}>
            <td><strong>${esc(b.name)}</strong></td>
            <td>${esc(b.position || "Барбер")}</td>
            <td>${esc(b.phone || "—")}</td>
            <td>${Number(b.pay_percent ?? 50)}%</td>
            <td>${b.active === false ? '<span class="adm-badge">скрыт</span>' : "работает"}</td>
            <td class="svc-actions"><button type="button" class="sbtn" data-edit-staff>Изменить</button>
              ${b.active === false ? '<button type="button" class="sbtn sbtn--primary" data-staff-on>Вернуть</button>' : '<button type="button" class="sbtn sbtn--danger" data-staff-off>Скрыть</button>'}</td>
          </tr>`).join("")}</tbody>
        </table></div>
        <form class="adm-grid adm-grid--3 set-add" id="staffAddForm" novalidate>
          <label class="field"><span class="field__label">Имя нового мастера</span><input class="field__input" name="name" maxlength="40" placeholder="Например: Фаррух"></label>
          <label class="field"><span class="field__label">Должность</span><select class="field__input" name="position"><option>PRO Barber</option><option>TOP Barber</option><option>Барбер</option></select></label>
          <label class="field"><span class="field__label">Телефон</span><input class="field__input" name="phone" type="tel" maxlength="30" placeholder="+992 ..."></label>
          ${photoField("", "Фото (можно добавить и потом)")}
          <button type="submit" class="btn btn--primary adm-grid__wide">+ Добавить сотрудника</button>
        </form>
        <p class="field-error" id="staffError" aria-live="polite"></p>
      </section>

      <section class="adm-card" id="setServices">
        <div class="set-head">
          <h2 class="adm-card__title">Услуги, цены и длительность</h2>
          <button type="button" class="btn btn--line-dark" id="setAddService">+ Добавить услугу</button>
        </div>
        <p class="adm-hint adm-hint--block">Измените цену или длительность и нажмите «Сохранить» — на сайте поменяется сразу. «Онлайн-запись: Выкл» — услуга не видна клиентам. Кнопка «Карточка» — фото, описание и показ услуги на главной странице сайта.</p>
        <datalist id="svcCats">${svcCats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
        <div class="adm-table-wrap"><table class="adm-table svc-table" id="setSvcTable">
          <thead><tr><th>Название</th><th>Онлайн-запись</th><th>PRO, с.</th><th>TOP, с.</th><th>Длительность</th><th>Категория</th><th class="num">Порядок</th><th></th></tr></thead>
          <tbody>${services.map(serviceRow).join("")}</tbody>
        </table></div>
      </section>

      <section class="adm-card">
        <h2 class="adm-card__title">Зарплата по должностям</h2>
        <p class="adm-hint adm-hint--block">Процент применяется сразу ко всем мастерам этой должности. Отдельному мастеру можно изменить в «Сотрудники → Список сотрудников».</p>
        <div class="adm-table-wrap"><table class="adm-table svc-table" id="posPay">
          <thead><tr><th>Должность</th><th>Мастера</th><th>% с услуг</th><th>% с товаров</th><th>Оклад в месяц, с.</th><th></th></tr></thead>
          <tbody>${posRows.map((r) => `<tr data-pos="${esc(r.p)}">
            <td><strong>${esc(r.p)}</strong></td>
            <td>${r.members.length ? esc(r.members.map((b) => b.name).join(", ")) : '<span class="adm-muted">нет мастеров</span>'}</td>
            <td><input class="field__input svc-sort" name="pp" type="number" min="0" max="100" step="1" value="${r.pp}" aria-label="Процент с услуг"></td>
            <td><input class="field__input svc-sort" name="pr" type="number" min="0" max="100" step="1" value="${r.pr}" aria-label="Процент с товаров"></td>
            <td><input class="field__input svc-price" name="fixed" type="number" min="0" step="1" value="${r.fixed}" aria-label="Оклад"></td>
            <td><button type="button" class="sbtn sbtn--primary" data-save${r.members.length ? "" : " disabled"}>Применить</button></td>
          </tr>`).join("")}</tbody>
        </table></div>
      </section>

      <section class="adm-card">
        <h2 class="adm-card__title">Статьи расходов</h2>
        <p class="adm-hint adm-hint--block">Эти статьи появляются при добавлении расхода в «Финансах».</p>
        <ul class="chips" id="catList">${expenseCats.map((c, i) => `<li class="chip">${esc(c)}<button type="button" data-rm-cat="${i}" aria-label="Удалить статью ${esc(c)}">×</button></li>`).join("")}</ul>
        <form class="adm-inline" id="catForm" novalidate>
          <label class="field"><span class="field__label">Новая статья</span><input class="field__input" name="cat" maxlength="40" placeholder="Например: Ремонт"></label>
          <button type="submit" class="btn btn--line-dark">Добавить</button>
        </form>
        <p class="field-error" id="catError" aria-live="polite"></p>
      </section>

      <section class="adm-card">
        <h2 class="adm-card__title">Другие настройки</h2>
        <div class="settings-links">
          <button type="button" class="settings-link" data-go="staff/hours"><strong>График работы</strong><span>Рабочие дни и часы мастеров</span></button>
          <button type="button" class="settings-link" data-go="staff/positions"><strong>Должности</strong><span>Переименовать должность</span></button>
          <button type="button" class="settings-link" data-go="goods/list"><strong>Товары</strong><span>Названия, цены, штрихкоды, категории</span></button>
          <button type="button" class="settings-link" data-go="notify"><strong>Тексты сообщений</strong><span>Напоминания, поздравления, просьба об отзыве</span></button>
        </div>
      </section>`;

    // Сотрудники
    $("#setStaff").addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-staff]");
      if (!row) return;
      const id = row.dataset.staff;
      if (e.target.closest("[data-edit-staff]")) openStaff(id);
      const off = e.target.closest("[data-staff-off]");
      if (off) {
        if (off.dataset.confirm !== "1") { off.dataset.confirm = "1"; off.textContent = "Точно скрыть?"; off.classList.add("is-confirm"); return; }
        save(async () => {
          const future = (await D.listEntries(today(), addDays(today(), 31))).filter((x) => x.type === "booking" && x.barberId === id);
          if (future.length) throw userError(`У мастера ${future.length} будущих записей. Сначала перенесите их другому мастеру.`);
          await D.db.update("barbers", { id }, { active: false });
          await loadBarbers();
        }, "Мастер скрыт с сайта и из журнала", $("#staffError"));
      }
      if (e.target.closest("[data-staff-on]")) save(async () => { await D.db.update("barbers", { id }, { active: true }); await loadBarbers(); }, "Мастер снова работает", $("#staffError"));
    });
    $("#staffAddForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = e.target, name = f.name.value.trim();
      if (name.length < 2) { $("#staffError").textContent = "Введите имя мастера."; f.name.focus(); return; }
      if (barbersCfg.some((b) => b.active !== false && b.name.toLowerCase() === name.toLowerCase())) { $("#staffError").textContent = "Мастер с таким именем уже есть."; return; }
      const position = f.position.value;
      const same = barbersCfg.find((b) => b.position === position);
      save(async () => {
        const newId = barberIdFrom(name);
        const photo = f.photo.files[0] ? await D.uploadPhoto(f.photo.files[0], "barbers") : null;
        await D.db.insert("barbers", {
          id: newId, name, position, phone: f.phone.value.trim() || null, active: true, ...(photo ? { photo } : {}),
          sort: Math.max(0, ...barbersCfg.filter((b) => b.active !== false).map((b) => b.sort || 0)) + 1,
          pay_percent: same ? Number(same.pay_percent) : 50, product_percent: same ? Number(same.product_percent) : 10
        });
        await loadBarbers();
      }, `Мастер ${name} добавлен`, $("#staffError"));
    });
    // Услуги
    $("#setSvcTable").addEventListener("click", onServiceClick);
    $("#setAddService").addEventListener("click", () => {
      const body = $("#setSvcTable tbody");
      body.insertAdjacentHTML("afterbegin", serviceRow({ id: null, name: "", price: null, price_top: null, duration: 30, sort: services.length + 1, active: true, category: svcCats[0] || "Основные услуги" }));
      $("tr:first-child input[name=name]", body).focus();
    });

    $("#posPay").addEventListener("click", (e) => {
      if (!e.target.closest("[data-save]")) return;
      const row = e.target.closest("tr");
      const v = (n) => Number(row.querySelector(`[name=${n}]`).value || 0);
      const pos = row.dataset.pos;
      save(async () => {
        for (const b of D.BARBERS) {
          if ((cfgOf(b.id).position || "Барбер") !== pos) continue;
          await D.db.update("barbers", { id: b.id }, { pay_percent: Math.min(100, v("pp")), product_percent: Math.min(100, v("pr")), pay_fixed: Math.max(0, v("fixed")) });
        }
        await loadBarbers();
      }, `Зарплата для ${pos} сохранена`);
    });
    const saveCats = (list, okText) => save(async () => {
      await D.db.upsert("settings", { key: "expense_cats", value: JSON.stringify(list) }, "key");
      expenseCats = list;
    }, okText, $("#catError"));
    $("#catForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const c = e.target.cat.value.trim();
      if (!c) { $("#catError").textContent = "Введите название статьи."; return; }
      if (expenseCats.some((x) => x.toLowerCase() === c.toLowerCase())) { $("#catError").textContent = "Такая статья уже есть."; return; }
      saveCats(expenseCats.concat([c]), "Статья добавлена");
    });
    $("#catList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-rm-cat]");
      if (!b) return;
      if (expenseCats.length <= 1) { $("#catError").textContent = "Должна остаться хотя бы одна статья."; return; }
      saveCats(expenseCats.filter((_, i) => i !== Number(b.dataset.rmCat)), "Статья удалена");
    });
    $$("[data-go]", page).forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));
  };

  /* ---------- Прочее ---------- */
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  D.ready.then(start);
})();
