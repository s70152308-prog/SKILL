/* =========================================================
   SKILL BARBERS — интерактивность
   Только обычный JavaScript, без библиотек.
   ========================================================= */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

  /* ---------- Данные ----------
     Барберы, услуги, цены, длительность и часы работы
     хранятся в data.js — меняйте их там. */
  const D = window.SkilData;
  const SERVICES = D.SERVICES;
  const ANY = "any";
  const masters = () => D.BARBERS.concat([{ id: ANY, name: "Любой свободный мастер" }]);
  const masterName = (id) => (id === ANY ? "Любой свободный мастер" : D.barberName(id));

  /* ---------- Год в подвале ---------- */
  const yearEl = $("#year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- Фолбэк для фотографий ---------- */
  $$(".media-img").forEach((img) => {
    const markBroken = () => {
      img.classList.add("is-broken");
      if (img.parentElement) img.parentElement.classList.add("media-fallback");
    };
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) markBroken();
    img.addEventListener("error", markBroken, { once: true });
  });

  /* ---------- Шапка и мобильное меню ---------- */
  const header = $("#header");
  const nav = $("#nav");
  const burger = $("#burger");

  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 40);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  function setMenu(open) {
    nav.classList.toggle("is-open", open);
    header.classList.toggle("menu-open", open);
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
    document.body.classList.toggle("is-locked", open || Boolean(openModalEl));
  }
  burger.addEventListener("click", () => setMenu(!nav.classList.contains("is-open")));
  nav.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) setMenu(false);
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 980 && nav.classList.contains("is-open")) setMenu(false);
  });

  /* Подсветка текущего раздела в навигации */
  const navLinks = $$(".nav__link");
  const sections = navLinks.map((a) => $(a.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window) {
    const navObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = "#" + entry.target.id;
        navLinks.forEach((a) => a.classList.toggle("is-current", a.getAttribute("href") === id));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => navObserver.observe(s));
  }

  /* ---------- Появление при прокрутке ---------- */
  const reveals = $$(".reveal");
  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    // Небольшая задержка для соседних элементов — мягкий «каскад»
    const groups = new Map();
    reveals.forEach((el) => {
      const parent = el.parentElement;
      const i = groups.get(parent) || 0;
      el.style.setProperty("--delay", Math.min(i * 0.08, 0.4) + "s");
      groups.set(parent, i + 1);
    });
    const revealObserver = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    reveals.forEach((el) => revealObserver.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  /* ---------- Карточки услуг ----------
     Эффект «как истории»: на телефоне карточка, на которой остановились,
     выходит вперёд, а фото медленно приближается; соседние — чуть меньше.
     На компьютере — мягкий подъём при наведении (см. style.css).
     Логика — в drawStories() ниже, у ленты услуг. */

  /* ---------- Лёгкий параллакс интерьерного фото ---------- */
  const ritualImg = $(".ritual__img");
  const ritual = $(".ritual");
  if (ritualImg && ritual && !prefersReducedMotion && finePointer.matches) {
    let ticking = false;
    const update = () => {
      const r = ritual.getBoundingClientRect();
      const progress = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
      ritualImg.style.transform = `translate3d(0, ${(progress * -40).toFixed(1)}px, 0)`;
      ticking = false;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) { requestAnimationFrame(update); ticking = true; }
    }, { passive: true });
    update();
  }

  /* ---------- Проверка телефона ----------
     Принимает +992 XX XXX XX XX, 992..., или 9 цифр местного номера.
     Для других стран — от 10 до 15 цифр с «+». */
  function validatePhone(value) {
    const raw = value.trim();
    if (!raw) return "Укажите номер телефона";
    if (/[^\d\s()+-]/.test(raw)) return "Номер может содержать только цифры, пробелы, скобки, «+» и «-»";
    const digits = raw.replace(/\D/g, "");
    if (digits.startsWith("992")) {
      if (digits.length !== 12) return "Номер +992 должен содержать 9 цифр после кода страны";
      return "";
    }
    if (!raw.startsWith("+") && digits.length === 9) return "";
    if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) return "";
    return "Введите номер в формате +992 XX XXX XX XX";
  }

  function setFieldError(input, message, errorEl) {
    const el = errorEl || input.closest(".field")?.querySelector(".field-error");
    input.classList.toggle("is-invalid", Boolean(message));
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (el) {
      if (!el.id) el.id = (input.id || "f") + "-error";
      el.textContent = message;
      if (message) input.setAttribute("aria-describedby", el.id);
      else input.removeAttribute("aria-describedby");
    }
    return !message;
  }

  /* ---------- Модальные окна (запись и вход) ---------- */
  let openModalEl = null;
  let lastFocused = null;

  function showModal(el, focusTarget) {
    if (openModalEl && openModalEl !== el) hideModal(false);
    if (!openModalEl) lastFocused = document.activeElement;
    el.hidden = false;
    openModalEl = el;
    document.body.classList.add("is-locked");
    setTimeout(() => { if (focusTarget) focusTarget.focus(); }, 60);
  }

  function hideModal(restoreFocus = true) {
    if (!openModalEl) return;
    openModalEl.hidden = true;
    openModalEl = null;
    if (!nav.classList.contains("is-open")) document.body.classList.remove("is-locked");
    if (restoreFocus && lastFocused && lastFocused.focus) lastFocused.focus();
  }

  $$("[data-close-modal]").forEach((el) => el.addEventListener("click", () => hideModal()));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (openModalEl) hideModal();
      else if (nav.classList.contains("is-open")) { setMenu(false); burger.focus(); }
    }
    // Удержание фокуса внутри открытого окна
    if (e.key === "Tab" && openModalEl) {
      const focusables = $$("button, input, select, [href]", openModalEl)
        .filter((el) => !el.closest("[hidden]") && !el.disabled && el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------- Онлайн-запись (в отдельном окне) ---------- */
  const form = $("#bookingForm");
  const confirmBox = $("#bookingConfirm");
  const stepsEls = $$(".booking-step", form);
  const indicators = $$("[data-step-indicator]");
  const prevBtn = $("#prevStep");
  const nextBtn = $("#nextStep");
  const submitBtn = $("#submitBooking");
  const dateInput = $("#bookingDate");
  const slotsBox = $("#timeSlots");
  const nameInput = $("#bookingName");
  const phoneInput = $("#bookingPhone");
  const summaryBox = $("#bookingSummary");
  const errorOf = (key) => $(`[data-error="${key}"]`, form);

  const state = { step: 1, service: "", master: "", date: "", time: "" };

  // Генерация карточек выбора
  const serviceChoices = $("#serviceChoices");
  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function renderServiceChoices() {
    serviceChoices.innerHTML = "";
    let lastCat = null;
    SERVICES.forEach((s, i) => {
      // Подзаголовки по категориям: «Стрижки», «Борода и бритьё», «Уход»…
      if (s.category && s.category !== lastCat) {
        lastCat = s.category;
        const h = document.createElement("p");
        h.className = "choice-group";
        h.textContent = s.category;
        serviceChoices.appendChild(h);
      }
      const label = document.createElement("label");
      label.className = "choice";
      label.innerHTML = `
        <input type="checkbox" name="service" value="${escHtml(s.name)}" id="svc-${i}">
        <span class="choice__name">${escHtml(s.name)}</span>
        <span class="choice__price">${priceBadge(s)}</span>`;
      if (pickedServices().includes(s.name)) label.querySelector("input").checked = true;
      serviceChoices.appendChild(label);
    });
    setServices(pickedServices().filter((n) => SERVICES.some((s) => s.name === n)));
  }

  // Выбранные услуги (можно несколько) хранятся строкой «Услуга 1 + Услуга 2»
  const MAX_SERVICES = 4;
  const pickedServices = () => (state.service ? state.service.split(D.SERVICE_SEP) : []);
  function setServices(list) {
    state.service = list.join(D.SERVICE_SEP);
    renderServiceTotal();
  }
  // Итог под списком услуг: сколько выбрано, общее время и сумма
  function renderServiceTotal() {
    const box = $("#svcTotal");
    if (!box) return;
    const list = pickedServices();
    box.hidden = !list.length;
    if (!list.length) { box.innerHTML = ""; return; }
    const t = D.serviceTotals(state.service);
    const exact = state.master && state.master !== ANY ? D.servicePrice(state.service, state.master) : null;
    let sum;
    if (exact != null) sum = `${exact.toLocaleString("ru-RU")} <small>сомони</small>`;
    else if (!t || (t.pro == null && t.top == null)) sum = "уточнить";
    else if (t.top == null || t.pro === t.top) sum = `${t.pro.toLocaleString("ru-RU")} <small>сомони</small>`;
    else sum = `<small>PRO</small> ${t.pro.toLocaleString("ru-RU")} · <small>TOP</small> ${t.top.toLocaleString("ru-RU")} <small>сомони</small>`;
    const n = list.length;
    box.innerHTML = `
      <span class="svc-total__info">Выбрано ${n} ${n === 1 ? "услуга" : n < 5 ? "услуги" : "услуг"} · ${D.formatDuration(D.serviceDuration(state.service))}</span>
      <span class="svc-total__sum"><span>Итого</span> <strong>${sum}</strong></span>`;
  }
  // «PRO 90 · TOP 120 сомони» или одна цена, если у всех мастеров одинаково
  function priceBadge(s) {
    if (s.priceValue == null && s.priceTop == null) return "уточнить";
    if (s.priceTop == null || s.priceTop === s.priceValue) return `${s.priceValue} <small>сомони</small>`;
    return `<small>PRO</small> ${s.priceValue} · <small>TOP</small> ${s.priceTop} <small>сомони</small>`;
  }
  // Полный прайс-лист под лентой услуг
  function renderPriceList() {
    const box = $("#priceList");
    if (!box) return;
    const cats = [];
    SERVICES.forEach((s) => { if (!cats.includes(s.category || "")) cats.push(s.category || ""); });
    box.innerHTML = `
      <div class="pricelist__head"><span>Услуга</span><span>PRO Barber</span><span>TOP Barber</span></div>
      ${cats.map((c) => `
        ${c ? `<p class="pricelist__cat">${escHtml(c)}</p>` : ""}
        ${SERVICES.filter((s) => (s.category || "") === c).map((s) => `
          <div class="pricelist__row">
            <span class="pricelist__name">${escHtml(s.name)}<small>${escHtml(D.formatDuration(s.duration))}</small></span>
            <span class="pricelist__price">${s.priceValue != null ? s.priceValue : "—"}</span>
            <span class="pricelist__price">${s.priceTop != null ? s.priceTop : "—"}</span>
          </div>`).join("")}`).join("")}
      <p class="pricelist__note">Цены в сомони. Стоимость зависит от мастера: PRO Barber или TOP Barber.</p>`;
  }
  renderServiceChoices();
  renderPriceList();

  // Цены и длительность из админки: обновляем карточки услуг и список в окне записи.
  // Выключенную в админке услугу на сайте не показываем.
  // Лента услуг из базы: карточки с галочкой «на главной» (админка), фото и описание
  function renderServiceCards() {
    if (!svcTrack) return;
    const fromDb = SERVICES.some((s) => s.card === true);
    $$(".service-card[data-service]", svcTrack).forEach((card) => {
      const s = SERVICES.find((x) => x.name === card.dataset.service);
      card.hidden = !s || (fromDb && !s.card);
      if (!s) return;
      const img = $(".service-card__media img", card);
      if (s.photo && img && img.getAttribute("src") !== s.photo) img.src = s.photo;
      const desc = $(".service-card__desc", card);
      if (s.description && desc) desc.textContent = s.description;
    });
    if (!fromDb) return;
    SERVICES.filter((s) => s.card && !$(`.service-card[data-service="${CSS.escape(s.name)}"]`, svcTrack)).forEach((s) => {
      const card = document.createElement("article");
      card.className = "service-card is-visible";
      card.dataset.service = s.name;
      card.innerHTML = `
        <div class="service-card__media">${s.photo
          ? `<img class="media-img" loading="lazy" src="${escHtml(s.photo)}" alt="${escHtml(s.name)}">`
          : `<div class="service-card__ph" aria-hidden="true"><span>${escHtml(s.name.charAt(0))}</span></div>`}</div>
        <div class="service-card__body">
          <span class="service-card__num"></span>
          <h3 class="service-card__title">${escHtml(s.name)}</h3>
          ${s.description ? `<p class="service-card__desc">${escHtml(s.description)}</p>` : ""}
          <div class="service-card__meta"><span class="service-card__time"></span><span class="service-card__price"></span></div>
          <button type="button" class="service-card__cta" data-book-service="${escHtml(s.name)}">Записаться</button>
        </div>`;
      svcTrack.appendChild(card);
    });
    // порядок — как в админке, номера 01, 02…
    const order = (card) => { const s = SERVICES.find((x) => x.name === card.dataset.service); return s ? (s.cardSort || 999) : 999; };
    $$(".service-card", svcTrack).sort((a, b) => order(a) - order(b)).forEach((c) => svcTrack.appendChild(c));
    $$(".service-card", svcTrack).filter((c) => !c.hidden).forEach((c, i) => {
      const n = $(".service-card__num", c);
      if (n) n.textContent = String(i + 1).padStart(2, "0");
    });
  }

  D.servicesReady.then(() => {
    renderServiceChoices();
    renderMasterChoices();
    renderMasterCards();
    renderServiceCards();
    // Должности мастеров из админки — на карточках и в окне записи
    $$("[data-position]").forEach((el) => { const p = D.barberPosition(el.dataset.position); if (p) el.textContent = p; });
    $$(".service-card[data-service]").forEach((card) => {
      const s = SERVICES.find((x) => x.name === card.dataset.service);
      if (!s) { card.hidden = true; return; }
      const priceEl = $(".service-card__price", card);
      const timeEl = $(".service-card__time", card);
      if (priceEl) {
        priceEl.classList.toggle("service-card__price--tbd", s.priceValue == null && s.priceTop == null);
        priceEl.innerHTML = priceBadge(s);
      }
      if (timeEl) timeEl.textContent = "Длительность: " + D.formatDuration(s.duration);
    });
    renderPriceList();
    drawStories();
  });

  /* ---------- Услуги: лента как истории (вправо/влево) ---------- */
  const svcTrack = $("#svcTrack");
  const svcProgress = $("#svcProgress");
  const svcPrev = $("#svcPrev");
  const svcNext = $("#svcNext");
  const storyCards = () => (svcTrack ? $$(".service-card", svcTrack).filter((c) => !c.hidden) : []);
  const storyStep = () => {
    const c = storyCards()[0];
    const gap = parseFloat(getComputedStyle(svcTrack).columnGap) || 18;
    return c ? c.getBoundingClientRect().width + gap : 300;
  };
  function drawStories() {
    if (!svcTrack || !svcProgress) return;
    const list = storyCards();
    const atEnd = svcTrack.scrollLeft + svcTrack.clientWidth >= svcTrack.scrollWidth - 4;
    const active = atEnd ? list.length - 1 : Math.min(list.length - 1, Math.round(svcTrack.scrollLeft / storyStep()));
    if (svcProgress.children.length !== list.length) {
      svcProgress.innerHTML = list.map((c, i) =>
        `<button type="button" class="stories-progress__seg" data-i="${i}" aria-label="${escHtml(c.dataset.service || "Услуга " + (i + 1))}"><i></i></button>`).join("");
    }
    $$(".stories-progress__seg", svcProgress).forEach((s, i) => {
      s.classList.toggle("is-done", i <= active);
      s.setAttribute("aria-current", i === active ? "true" : "false");
    });
    if (svcPrev) svcPrev.disabled = svcTrack.scrollLeft <= 2;
    if (svcNext) svcNext.disabled = atEnd;

    // Телефон: карточка ближе всех к центру ленты — «текущая история»
    const phone = phoneStrip.matches;
    const mid = svcTrack.getBoundingClientRect().left + svcTrack.clientWidth / 2;
    let current = null, best = Infinity;
    if (phone) list.forEach((c) => {
      const r = c.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - mid);
      if (d < best) { best = d; current = c; }
    });
    list.forEach((c) => {
      const isCur = phone && c === current;
      if (isCur && !c.classList.contains("is-current")) {
        // перезапуск медленного приближения фото при каждом новом показе
        c.classList.remove("is-current"); void c.offsetWidth;
      }
      c.classList.toggle("is-current", isCur);
      c.classList.toggle("is-side", phone && !isCur);
    });
  }
  const phoneStrip = window.matchMedia("(max-width: 680px)");
  if (svcTrack) {
    // В ленте карточки видны сразу: появление при прокрутке страницы им не нужно
    // (иначе карточки за краем ленты оставались бы прозрачными)
    $$(".service-card", svcTrack).forEach((c, i) => {
      c.classList.remove("reveal");
      c.classList.add("is-visible");
      c.style.setProperty("--i", Math.min(i, 6));
    });
    // Появление: когда лента доходит до экрана, карточки по очереди влетают справа
    if (!prefersReducedMotion) {
      svcTrack.classList.add("stories-enter");
      let entered = false;
      const enter = () => {
        if (entered) return;
        entered = true;
        window.removeEventListener("scroll", check);
        svcTrack.classList.add("is-in");
        // после появления — обычное поведение ленты (подъём, «текущая история»)
        setTimeout(() => svcTrack.classList.remove("stories-enter", "is-in"), 1800);
      };
      const check = () => { if (svcTrack.getBoundingClientRect().top < window.innerHeight * 0.85) enter(); };
      window.addEventListener("scroll", check, { passive: true });
      check();
      setTimeout(enter, 6000); // подстраховка: карточки появятся в любом случае
    }
    svcTrack.addEventListener("scroll", drawStories, { passive: true });
    if (phoneStrip.addEventListener) phoneStrip.addEventListener("change", drawStories);
    window.addEventListener("resize", drawStories);
    if (svcPrev) svcPrev.addEventListener("click", () => svcTrack.scrollBy({ left: -storyStep(), behavior: "smooth" }));
    if (svcNext) svcNext.addEventListener("click", () => svcTrack.scrollBy({ left: storyStep(), behavior: "smooth" }));
    svcProgress.addEventListener("click", (e) => {
      const seg = e.target.closest("[data-i]");
      if (seg) svcTrack.scrollTo({ left: Number(seg.dataset.i) * storyStep(), behavior: "smooth" });
    });
    drawStories();
  }

  const masterChoices = $("#masterChoices");
  function renderMasterChoices() {
    if (state.master && state.master !== ANY && !D.BARBERS.some((b) => b.id === state.master)) state.master = "";
    masterChoices.innerHTML = "";
    masters().forEach((m, i) => {
      const label = document.createElement("label");
      label.className = "choice choice--master";
      label.innerHTML = `
        <input type="radio" name="master" value="${escHtml(m.id)}" id="mst-${i}">
        <span class="choice__name">${escHtml(m.name)}</span>
        ${m.position ? `<span class="choice__pos" data-position="${escHtml(m.id)}">${escHtml(m.position)}</span>` : ""}`;
      if (m.id === ANY) {
        label.querySelector(".choice__name").style.cssText = "font-family:var(--font-sans);font-size:15px;";
      }
      if (m.id === state.master) label.querySelector("input").checked = true;
      masterChoices.appendChild(label);
    });
    syncCheckedClass(masterChoices);
  }
  renderMasterChoices();

  // Блок «Мастера» на сайте: уволенных скрываем, новых (добавленных в админке) показываем
  function renderMasterCards() {
    const grid = $(".masters__grid");
    if (!grid) return;
    $$(".master", grid).forEach((card) => {
      const btn = $("[data-book-master]", card);
      if (!btn) return;
      const b = D.BARBERS.find((x) => x.id === btn.dataset.bookMaster);
      card.hidden = !b;
      const img = $(".master__photo img", card);
      if (b && b.photo && img && img.getAttribute("src") !== b.photo) { img.src = b.photo; img.alt = "Мастер " + b.name; }
    });
    D.BARBERS.forEach((b) => {
      if ($(`[data-book-master="${CSS.escape(b.id)}"]`, grid)) return;
      const card = document.createElement("article");
      card.className = "master";
      card.innerHTML = `
        ${b.photo
          ? `<div class="master__photo"><img class="media-img" loading="lazy" src="${escHtml(b.photo)}" alt="Мастер ${escHtml(b.name)}"></div>`
          : `<div class="master__photo master__photo--empty" aria-hidden="true"><span>${escHtml(b.name.charAt(0))}</span></div>`}
        <h3 class="master__name">${escHtml(b.name)}</h3>
        <p class="master__pos" data-position="${escHtml(b.id)}">${escHtml(b.position || "Барбер")}</p>
        <button type="button" class="master__book" data-book-master="${escHtml(b.id)}">Записаться к мастеру</button>`;
      grid.appendChild(card);
    });
  }

  // Резерв для браузеров без :has()
  function syncCheckedClass(container) {
    $$(".choice", container).forEach((c) => c.classList.toggle("is-checked", c.querySelector("input").checked));
  }

  form.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "service") {
      const checked = $$('input[name="service"]:checked', serviceChoices).map((i) => i.value);
      if (checked.length > MAX_SERVICES) {
        t.checked = false;
        errorOf("service").textContent = `Можно выбрать до ${MAX_SERVICES} услуг за один визит.`;
        return;
      }
      setServices(checked);
      errorOf("service").textContent = "";
      syncCheckedClass(serviceChoices);
    }
    if (t.name === "master") {
      state.master = t.value;
      errorOf("master").textContent = "";
      syncCheckedClass(masterChoices);
      renderServiceTotal();
      if (state.date) renderSlots();
    }
    if (t === dateInput) {
      state.date = dateInput.value;
      state.time = "";
      errorOf("datetime").textContent = "";
      renderSlots();
    }
  });

  // Даты: с сегодняшнего дня на 30 дней вперёд
  dateInput.min = D.localISO();
  const maxDate = new Date();
  maxDate.setDate(maxDate.getDate() + 30);
  dateInput.max = D.localISO(maxDate);

  // Свободно ли время с учётом выбранного мастера («любой» — если свободен хоть кто-то)
  function slotStatus(entries, time) {
    const duration = D.serviceDuration(state.service);
    if (D.isPast(state.date, time)) return "past";
    const ids = state.master === ANY ? D.BARBERS.map((b) => b.id) : [state.master];
    return ids.some((id) => D.isSlotFree(entries, id, state.date, time, duration)) ? "free" : "busy";
  }

  /* Сетка времени строится по реальной занятости:
     записи клиентов и отметки «занято», которые барбер сделал в кабинете. */
  async function renderSlots() {
    if (!state.date) {
      slotsBox.innerHTML = '<p class="slots__empty">Сначала выберите дату.</p>';
      return;
    }
    let entries;
    try {
      entries = await D.getDay(state.date);
    } catch (err) {
      slotsBox.innerHTML = '<p class="slots__empty">Не удалось загрузить свободное время. Проверьте интернет и выберите дату ещё раз — или запишитесь по телефону +992 979 21 71 71.</p>';
      return;
    }
    // Мастер весь день не работает (выходной, отпуск, «мастера нет») — так и пишем, слоты не показываем
    const offAllDay = (id) => entries.some((e) => e.barberId === id &&
      D.toMin(e.time) <= D.HOURS.start * 60 && D.toMin(e.time) + e.duration >= D.HOURS.end * 60);
    if (state.master !== ANY && offAllDay(state.master)) {
      const working = D.BARBERS.filter((b) => !offAllDay(b.id));
      if (state.time) state.time = "";
      slotsBox.innerHTML = `<div class="slots__off">
        <p><strong>${escHtml(masterName(state.master))} в этот день не работает.</strong> Выберите другой день${working.length ? " или другого мастера:" : "."}</p>
        ${working.length ? `<div class="slots__alt">${working.map((b) => `<button type="button" class="slots__alt-btn" data-pick-master="${escHtml(b.id)}">${escHtml(b.name)}</button>`).join("")}</div>` : ""}
      </div>`;
      $$("[data-pick-master]", slotsBox).forEach((b) => b.addEventListener("click", () => selectRadio("master", b.dataset.pickMaster)));
      return;
    }
    const busyName = state.master === ANY ? "Все мастера заняты" : `${masterName(state.master)} занят`;
    slotsBox.innerHTML = "";
    let free = 0;
    D.slotTimes().forEach((time) => {
      const status = slotStatus(entries, time);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slot";
      btn.setAttribute("role", "radio");
      btn.innerHTML = `<span>${time}</span>`;
      if (status !== "free") {
        btn.disabled = true;
        btn.classList.add(status === "past" ? "slot--past" : "slot--busy");
        btn.insertAdjacentHTML("beforeend", `<small>${status === "past" ? "прошло" : "занято"}</small>`);
        btn.setAttribute("aria-label", status === "past" ? `${time} — время прошло` : `${time} — ${busyName}`);
        btn.title = status === "past" ? "Время прошло" : `${busyName} в ${time}`;
        if (state.time === time) state.time = "";
      } else {
        free++;
      }
      btn.setAttribute("aria-checked", String(state.time === time));
      btn.addEventListener("click", () => {
        state.time = time;
        errorOf("datetime").textContent = "";
        $$(".slot", slotsBox).forEach((s) => s.setAttribute("aria-checked", String(s === btn)));
      });
      slotsBox.appendChild(btn);
    });
    if (!free) {
      slotsBox.insertAdjacentHTML("afterbegin",
        '<p class="slots__empty">На эту дату свободного времени нет. Выберите другой день или другого мастера.</p>');
    }
  }

  const formatDate = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  };

  // Цена: у выбранного мастера (TOP или PRO), для «любого мастера» — обе цены
  function priceOf(serviceName, barberId) {
    return D.servicePriceText(serviceName, barberId || state.master);
  }

  function renderSummary() {
    summaryBox.innerHTML = `
      <span><strong>${pickedServices().length > 1 ? "Услуги" : "Услуга"}:</strong> ${escHtml(state.service)} — ${priceOf(state.service)}</span>
      <span><strong>Мастер:</strong> ${masterName(state.master)}${D.barberPosition(state.master) ? " · " + D.barberPosition(state.master) : ""}</span>
      <span><strong>Когда:</strong> ${formatDate(state.date)}, ${state.time}</span>`;
  }

  function validateStep(step) {
    if (step === 1 && !state.service) { errorOf("service").textContent = "Выберите хотя бы одну услугу"; return false; }
    if (step === 2 && !state.master) { errorOf("master").textContent = "Выберите мастера"; return false; }
    if (step === 3) {
      if (!state.date) { errorOf("datetime").textContent = "Выберите дату"; dateInput.classList.add("is-invalid"); return false; }
      dateInput.classList.remove("is-invalid");
      if (!state.time) { errorOf("datetime").textContent = "Выберите свободное время"; return false; }
    }
    if (step === 4) {
      const nameOk = setFieldError(nameInput, nameInput.value.trim().length < 2 ? "Укажите имя" : "", errorOf("name"));
      const phoneOk = setFieldError(phoneInput, validatePhone(phoneInput.value), errorOf("phone"));
      if (!nameOk) nameInput.focus(); else if (!phoneOk) phoneInput.focus();
      return nameOk && phoneOk;
    }
    return true;
  }

  function goToStep(step) {
    state.step = step;
    stepsEls.forEach((el) => el.classList.toggle("is-active", Number(el.dataset.step) === step));
    indicators.forEach((el) => {
      const n = Number(el.dataset.stepIndicator);
      el.classList.toggle("is-active", n === step);
      el.classList.toggle("is-done", n < step);
      if (n === step) el.setAttribute("aria-current", "step"); else el.removeAttribute("aria-current");
    });
    prevBtn.hidden = step === 1;
    nextBtn.hidden = step === 4;
    submitBtn.hidden = step !== 4;
    if (step === 3 && state.date) renderSlots(); // всегда свежая занятость
    if (step === 4) renderSummary();
    const dialog = $("#bookingModal .modal__dialog");
    if (dialog) dialog.scrollTop = 0;
  }

  nextBtn.addEventListener("click", () => {
    if (validateStep(state.step)) goToStep(state.step + 1);
  });
  prevBtn.addEventListener("click", () => goToStep(Math.max(1, state.step - 1)));

  [nameInput, phoneInput].forEach((input) => {
    input.addEventListener("input", () => {
      if (input.classList.contains("is-invalid")) {
        const msg = input === phoneInput ? validatePhone(input.value) : (input.value.trim().length < 2 ? "Укажите имя" : "");
        setFieldError(input, msg, errorOf(input === phoneInput ? "phone" : "name"));
      }
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!validateStep(4)) return;

    // Сохраняем запись: время сразу становится занятым для других клиентов
    let entry;
    submitBtn.disabled = true;
    try {
      entry = await D.createBooking({
        barberId: state.master,
        date: state.date,
        time: state.time,
        service: state.service,
        name: nameInput.value.trim(),
        phone: phoneInput.value.trim()
      });
    } catch (err) {
      if (err.message !== "taken") {
        // Сеть или данные — остаёмся на шаге с контактами
        errorOf("phone").textContent = err.message === "limit"
          ? "На этот номер уже есть 3 будущие записи. Чтобы изменить запись, позвоните: +992 979 21 71 71."
          : err.message === "invalid"
            ? "Проверьте имя и телефон и попробуйте ещё раз."
            : "Не удалось отправить запись. Проверьте интернет и попробуйте ещё раз — или позвоните: +992 979 21 71 71.";
        return;
      }
      // Время успели занять — возвращаем к выбору времени
      state.time = "";
      goToStep(3);
      await renderSlots();
      errorOf("datetime").textContent = "Это время только что заняли. Пожалуйста, выберите другое.";
      return;
    } finally {
      submitBtn.disabled = false;
    }

    const rows = [
      [pickedServices().length > 1 ? "Услуги" : "Услуга", state.service],
      ["Стоимость", priceOf(state.service, entry.barberId)],
      ["Мастер", D.barberName(entry.barberId) + (D.barberPosition(entry.barberId) ? " · " + D.barberPosition(entry.barberId) : "")],
      ["Дата", formatDate(state.date)],
      ["Время", `${entry.time}–${D.toTime(D.toMin(entry.time) + entry.duration)}`],
      ["Имя", nameInput.value.trim()],
      ["Телефон", phoneInput.value.trim()]
    ];
    const list = $("#confirmList");
    list.innerHTML = "";
    rows.forEach(([k, v]) => {
      const div = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = v;
      div.append(dt, dd);
      list.appendChild(div);
    });

    form.hidden = true;
    $(".steps").hidden = true;
    confirmBox.hidden = false;
    confirmBox.focus();
  });

  $("#newBooking").addEventListener("click", resetBooking);

  function resetBooking() {
    form.reset();
    Object.assign(state, { step: 1, service: "", master: "", date: "", time: "" });
    renderServiceTotal();
    $$(".is-invalid", form).forEach((el) => el.classList.remove("is-invalid"));
    $$(".field-error", form).forEach((el) => (el.textContent = ""));
    syncCheckedClass(serviceChoices);
    syncCheckedClass(masterChoices);
    renderSlots();
    confirmBox.hidden = true;
    form.hidden = false;
    $(".steps").hidden = false;
    goToStep(1);
  }

  const bookingModal = $("#bookingModal");
  function openBooking() {
    const activeStep = $(".booking-step.is-active", form);
    const focusTarget = !confirmBox.hidden
      ? confirmBox
      : (activeStep && $("input:checked, input", activeStep)) || nextBtn;
    showModal(bookingModal, focusTarget);
  }

  function selectRadio(name, value) {
    const input = $$(`input[name="${name}"]`, form).find((i) => i.value === value);
    if (!input) return;
    input.checked = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Кнопки «Записаться» в карточках услуг: услуга выбрана, сразу к выбору мастера
  // (через document — чтобы работали и карточки новых услуг)
  document.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-book-service]");
    if (!btn) return;
    if (!confirmBox.hidden) resetBooking();
    const name = btn.dataset.bookService;
    if (!pickedServices().includes(name)) selectRadio("service", name);
    goToStep(1);
    openBooking();
  });

  // Кнопки у мастеров: мастер выбран заранее
  // (через document — чтобы работали и карточки новых мастеров)
  document.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-book-master]");
    if (!btn) return;
    if (!confirmBox.hidden) resetBooking();
    selectRadio("master", btn.dataset.bookMaster);
    goToStep(state.service ? 3 : 1);
    openBooking();
  });

  // Общие кнопки «Записаться» — просто к форме
  $$("[data-open-booking]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      openBooking();
    });
  });

  goToStep(1);

  // Живое обновление: если барбер отметил время занятым или кто-то записался —
  // сетка времени у клиента обновляется без перезагрузки страницы
  D.subscribe(() => {
    if (state.date && openModalEl === bookingModal && state.step === 3) {
      const had = state.time;
      renderSlots().then(() => {
        if (had && !state.time) errorOf("datetime").textContent = "Выбранное время только что заняли. Выберите другое.";
      });
    }
  });

  /* ---------- Модальное окно входа / регистрации ---------- */
  const authModal = $("#authModal");
  const tabs = $$(".tabs__btn", authModal);
  const panels = { login: $("#panel-login"), register: $("#panel-register") };

  function switchTab(name) {
    tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    Object.entries(panels).forEach(([key, panel]) => (panel.hidden = key !== name));
  }

  function openAuth(tab = "login") {
    switchTab(tab);
    showModal(authModal, $("input", panels[tab]));
  }

  $$("[data-open-auth]").forEach((btn) => btn.addEventListener("click", () => openAuth(btn.dataset.openAuth)));

  tabs.forEach((t) => {
    t.addEventListener("click", () => switchTab(t.dataset.tab));
    t.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const next = tabs[(tabs.indexOf(t) + 1) % tabs.length];
        switchTab(next.dataset.tab);
        next.focus();
      }
    });
  });

  function validateAuthField(input) {
    let msg = "";
    const v = input.value.trim();
    if (input.type === "tel") msg = validatePhone(input.value);
    else if (input.type === "password") msg = !v ? "Введите пароль" : (v.length < 6 ? "Пароль — не меньше 6 символов" : "");
    else if (input.name === "name") msg = v.length < 2 ? "Укажите имя" : "";
    return setFieldError(input, msg);
  }

  Object.entries(panels).forEach(([key, panel]) => {
    const inputs = $$("input", panel);
    const result = $(".auth-form__result", panel);
    inputs.forEach((input) => {
      input.addEventListener("blur", () => { if (input.value) validateAuthField(input); });
      input.addEventListener("input", () => { if (input.classList.contains("is-invalid")) validateAuthField(input); });
    });
    panel.addEventListener("submit", (e) => {
      e.preventDefault();
      result.textContent = "";
      const ok = inputs.map(validateAuthField).every(Boolean);
      if (!ok) {
        inputs.find((i) => i.classList.contains("is-invalid"))?.focus();
        return;
      }
      // ДЕМО: настоящей авторизации нет. Подключите сервер здесь.
      result.textContent = key === "login"
        ? "Демо-режим: проверка пройдена, но вход не выполнен — сервера авторизации пока нет. Данные никуда не отправлены."
        : "Демо-режим: форма заполнена верно, но аккаунт не создан — сервера пока нет. Данные никуда не отправлены.";
      panel.reset();
    });
  });

  /* ---------- Отзывы и рейтинг (только настоящие, от клиентов после визита) ---------- */
  const starsText = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  const reviewWord = (n) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return "отзыв";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "отзыва";
    return "отзывов";
  };
  (async function loadReviews() {
    const ratingEl = $("#ratingValue");
    const track = $("#reviewsTrack");
    try {
      const [rating, list] = await Promise.all([D.getRating(), D.getReviews()]);
      if (ratingEl && rating.total) {
        ratingEl.innerHTML = `<span class="stars" aria-hidden="true">★</span> ${rating.avg.toLocaleString("ru-RU", { minimumFractionDigits: 1 })} · ${rating.total} ${reviewWord(rating.total)}`;
        ratingEl.setAttribute("aria-label", `Рейтинг ${rating.avg} из 5, ${rating.total} ${reviewWord(rating.total)}`);
      }
      if (track && list.length) {
        track.innerHTML = list.map((r) => `
          <article class="review-card">
            <span class="review-card__stars stars" aria-label="Оценка ${r.rating} из 5">${starsText(r.rating)}</span>
            ${r.text ? `<p class="review-card__text">${escHtml(r.text)}</p>` : ""}
            <p class="review-card__who"><strong>${escHtml(r.client_name || "Клиент")}</strong> · мастер ${escHtml(r.barber_name || "")} · ${new Date(r.created_at).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}</p>
          </article>`).join("");
      }
    } catch (e) { /* без сети отзывы просто не показываем */ }
  })();
})();
