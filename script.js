/* =========================================================
   SKIL BARBERS — интерактивность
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
  const MASTERS = D.BARBERS.concat([{ id: ANY, name: "Любой свободный мастер" }]);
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

  /* ---------- Жидкий эффект на карточках услуг ----------
     Градиент «растекается» из точки, где курсор вошёл в карточку,
     и мягко следует за ним. Фото и текст слегка смещаются (параллакс).
     На сенсорных экранах эффект отключён. */
  function initLiquidCards() {
    $$(".service-card").forEach((card) => {
      let rect = null;
      let target = { x: 50, y: 50 };
      let current = { x: 50, y: 50 };
      let raf = null;
      let active = false;

      const toPercent = (e) => ({
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100
      });

      const tick = () => {
        // Плавное «догоняющее» движение — без резких скачков
        current.x += (target.x - current.x) * 0.12;
        current.y += (target.y - current.y) * 0.12;
        card.style.setProperty("--mx", current.x.toFixed(2) + "%");
        card.style.setProperty("--my", current.y.toFixed(2) + "%");
        const k = active ? 1 : 0;
        card.style.setProperty("--tx", (((current.x - 50) / 50) * -8 * k).toFixed(2) + "px");
        card.style.setProperty("--ty", (((current.y - 50) / 50) * -6 * k).toFixed(2) + "px");
        const done = Math.abs(target.x - current.x) < 0.05 && Math.abs(target.y - current.y) < 0.05;
        raf = done && !active ? null : requestAnimationFrame(tick);
      };

      card.addEventListener("pointerenter", (e) => {
        if (!finePointer.matches || e.pointerType !== "mouse") return;
        rect = card.getBoundingClientRect();
        const p = toPercent(e);
        // Стартуем ровно из точки входа — заливка начинается под курсором
        target = { ...p };
        current = { ...p };
        card.style.setProperty("--mx", p.x + "%");
        card.style.setProperty("--my", p.y + "%");
        active = true;
        card.classList.add("is-filled");
        if (!raf) raf = requestAnimationFrame(tick);
      });

      card.addEventListener("pointermove", (e) => {
        if (!active) return;
        rect = card.getBoundingClientRect();
        target = toPercent(e);
      });

      card.addEventListener("pointerleave", (e) => {
        if (!active) return;
        rect = card.getBoundingClientRect();
        target = toPercent(e); // заливка «стекает» к точке выхода
        active = false;
        card.classList.remove("is-filled");
        card.style.setProperty("--tx", "0px");
        card.style.setProperty("--ty", "0px");
        if (!raf) raf = requestAnimationFrame(tick);
      });
    });
  }
  /* ---------- Жидкий эффект на телефоне ----------
     Наведения на телефоне нет, поэтому:
     — карточка «заливается», когда доходит до середины экрана при прокрутке;
     — при касании жидкость растекается от места, где коснулся палец;
     — пока карточка залита, блик мягко «колышется», как жидкость. */
  function initTouchLiquid() {
    const cards = $$(".service-card");
    const origin = new Map(); // карточка -> { x, y, t0 }
    const active = new Set();
    let raf = null;

    const setPoint = (card, x, y) => {
      card.style.setProperty("--mx", x.toFixed(2) + "%");
      card.style.setProperty("--my", y.toFixed(2) + "%");
    };

    const loop = (now) => {
      active.forEach((card) => {
        const o = origin.get(card);
        const t = (now - o.t0) / 1000;
        setPoint(card, o.x + Math.sin(t * 0.9) * 7, o.y + Math.cos(t * 0.7) * 5);
      });
      raf = active.size ? requestAnimationFrame(loop) : null;
    };

    const fill = (card, x, y) => {
      origin.set(card, { x, y, t0: performance.now() });
      setPoint(card, x, y);
      card.classList.add("is-filled");
      active.add(card);
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const drain = (card) => {
      card.classList.remove("is-filled");
      active.delete(card);
    };

    // Заливка при прокрутке: середина экрана
    const liquidObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { if (!active.has(entry.target)) fill(entry.target, 50, 88); }
        else drain(entry.target);
      });
    }, { rootMargin: "-40% 0px -40% 0px" });
    cards.forEach((card) => liquidObserver.observe(card));

    // Касание: жидкость растекается от пальца
    cards.forEach((card) => {
      card.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") return;
        const r = card.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 100;
        const y = ((e.clientY - r.top) / r.height) * 100;
        if (active.has(card)) origin.set(card, { x, y, t0: performance.now() });
        else fill(card, x, y);
      }, { passive: true });
    });
  }

  if (!prefersReducedMotion) {
    if (finePointer.matches) initLiquidCards();
    else if ("IntersectionObserver" in window) initTouchLiquid();
  }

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
    SERVICES.forEach((s, i) => {
      const label = document.createElement("label");
      label.className = "choice";
      label.innerHTML = `
        <input type="radio" name="service" value="${escHtml(s.name)}" id="svc-${i}">
        <span class="choice__name">${escHtml(s.name)}</span>
        <span class="choice__price">${escHtml(s.price)}</span>`;
      if (s.name === state.service) label.querySelector("input").checked = true;
      serviceChoices.appendChild(label);
    });
    if (state.service && !SERVICES.some((s) => s.name === state.service)) state.service = "";
  }
  renderServiceChoices();

  // Цены и длительность из админки: обновляем карточки услуг и список в окне записи.
  // Выключенную в админке услугу на сайте не показываем.
  D.servicesReady.then(() => {
    renderServiceChoices();
    $$(".service-card[data-service]").forEach((card) => {
      const s = SERVICES.find((x) => x.name === card.dataset.service);
      if (!s) { card.hidden = true; return; }
      const priceEl = $(".service-card__price", card);
      const timeEl = $(".service-card__time", card);
      if (priceEl) {
        priceEl.classList.toggle("service-card__price--tbd", s.priceValue == null && s.price === "уточнить");
        priceEl.innerHTML = s.price === "уточнить"
          ? "уточнить"
          : escHtml(s.price).replace(/\s*сомони$/, " <small>сомони</small>");
      }
      if (timeEl) timeEl.textContent = "Длительность: " + D.formatDuration(s.duration);
    });
  });

  const masterChoices = $("#masterChoices");
  MASTERS.forEach((m, i) => {
    const label = document.createElement("label");
    label.className = "choice choice--master";
    label.innerHTML = `
      <input type="radio" name="master" value="${m.id}" id="mst-${i}">
      <span class="choice__name">${m.name}</span>`;
    if (m.id === ANY) {
      label.querySelector(".choice__name").style.cssText = "font-family:var(--font-sans);font-size:15px;";
    }
    masterChoices.appendChild(label);
  });

  // Резерв для браузеров без :has()
  function syncCheckedClass(container) {
    $$(".choice", container).forEach((c) => c.classList.toggle("is-checked", c.querySelector("input").checked));
  }

  form.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "service") {
      state.service = t.value;
      errorOf("service").textContent = "";
      syncCheckedClass(serviceChoices);
    }
    if (t.name === "master") {
      state.master = t.value;
      errorOf("master").textContent = "";
      syncCheckedClass(masterChoices);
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

  function priceOf(serviceName) {
    const s = SERVICES.find((x) => x.name === serviceName);
    return s ? s.price : "";
  }

  function renderSummary() {
    summaryBox.innerHTML = `
      <span><strong>Услуга:</strong> ${state.service} — ${priceOf(state.service)}</span>
      <span><strong>Мастер:</strong> ${masterName(state.master)}</span>
      <span><strong>Когда:</strong> ${formatDate(state.date)}, ${state.time}</span>`;
  }

  function validateStep(step) {
    if (step === 1 && !state.service) { errorOf("service").textContent = "Выберите услугу"; return false; }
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
      ["Услуга", state.service],
      ["Стоимость", priceOf(state.service)],
      ["Мастер", D.barberName(entry.barberId)],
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
  $$("[data-book-service]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirmBox.hidden) resetBooking();
      selectRadio("service", btn.dataset.bookService);
      goToStep(2);
      openBooking();
    });
  });

  // Кнопки у мастеров: мастер выбран заранее
  $$("[data-book-master]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!confirmBox.hidden) resetBooking();
      selectRadio("master", btn.dataset.bookMaster);
      goToStep(state.service ? 3 : 1);
      openBooking();
    });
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
})();
