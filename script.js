/* BU CSE 2026 — small behaviours, no dependencies. */
(function () {
  "use strict";

  /* --- Mobile navigation ------------------------------------------------- */
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.querySelector("#site-nav");

  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });

    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) {
        nav.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) {
        nav.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }

  /* --- Active nav item (works for stubs too) ----------------------------- */
  function pageSlug(path) {
    var file = String(path || "").split("#")[0].split("/").pop();
    if (!file) return "index";
    return file.replace(/\.html$/, "") || "index";
  }

  var here = pageSlug(location.pathname);
  document.querySelectorAll("#site-nav a, .bottom-nav a").forEach(function (link) {
    if (pageSlug(link.getAttribute("href")) === here) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  /* --- Scroll reveal ----------------------------------------------------- */
  var revealables = document.querySelectorAll(".reveal");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!("IntersectionObserver" in window) || reduce) {
    revealables.forEach(function (el) { el.classList.add("is-in"); });
  } else {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    revealables.forEach(function (el) { io.observe(el); });
  }

  /* --- Campus clock (IST) ------------------------------------------------ */
  var clock = document.querySelector("#clock");
  if (clock) {
    var tick = function () {
      var now = new Date();
      var time = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(now);
      var day = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "short"
      }).format(now);
      clock.textContent = time;
      var zone = document.querySelector("#clock-zone");
      if (zone) zone.textContent = "Campus time · IST";

      var dateEl = document.querySelector("[data-clock-date]");
      if (dateEl) {
        dateEl.textContent = new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          weekday: "short",
          day: "numeric",
          month: "short"
        }).format(now);
      }
    };
    tick();
    setInterval(tick, 15000);
  }

  /* --- Student list filter (one or more searchable lists) ---------------- */
  document.querySelectorAll("[data-student-block]").forEach(function (block) {
    var search = block.querySelector("[data-student-search]");
    var list = block.querySelector("[data-student-list]");
    if (!search || !list) return;

    var empty = list.querySelector("[data-student-empty]");
    var rows = Array.prototype.slice.call(list.querySelectorAll("li[data-name]"));

    /* data-name is "01 aadity kumar" — the roll, then the name */
    rows.forEach(function (row) {
      var parts = row.getAttribute("data-name").split(" ");
      row.setAttribute("data-person", parts.slice(1).join(" "));
    });

    search.addEventListener("input", function () {
      var q = search.value.trim().toLowerCase();
      var shown = 0;

      rows.forEach(function (row) {
        /* one rule only: the name must begin with what was typed */
        var hit = !q || row.getAttribute("data-person").indexOf(q) === 0;
        row.classList.toggle("is-hidden", !hit);
        if (hit) shown++;
      });

      if (empty) empty.hidden = shown !== 0;
    });
  });

  /* --- Photo lightbox ---------------------------------------------------- */
  var lightbox = document.querySelector("#lightbox");
  var tiles = document.querySelectorAll("[data-full]");

  if (lightbox && tiles.length && typeof lightbox.showModal === "function") {
    var lbImg = lightbox.querySelector(".lightbox__img");
    var lbCap = lightbox.querySelector(".lightbox__caption");
    var lbClose = lightbox.querySelector(".lightbox__close");

    /* The viewer takes the shape of the photo: a landscape picture gets a
       landscape window, a portrait one gets a portrait window, and either
       way it is capped to the screen. */
    function fitViewer() {
      if (!lbImg.naturalWidth || !lbImg.naturalHeight) return;
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var ratio = lbImg.naturalWidth / lbImg.naturalHeight;
      var w = vw;
      var h = Math.round(w / ratio);
      if (h > vh) {
        h = vh;
        w = Math.round(h * ratio);
      }
      lightbox.style.width = w + "px";
      lightbox.style.height = h + "px";
    }

    tiles.forEach(function (tile) {
      tile.addEventListener("click", function () {
        var full = tile.getAttribute("data-full");
        var alt = tile.querySelector("img").getAttribute("alt");

        lbImg.setAttribute("src", full);
        lbImg.setAttribute("alt", alt);
        lbCap.textContent = tile.getAttribute("data-caption") || "";

        lightbox.showModal();
        fitViewer();                       /* cached images are ready at once */

        if (!lbImg.complete || !lbImg.naturalWidth) {
          lbImg.addEventListener("load", fitViewer, { once: true });
        }
      });
    });

    window.addEventListener("resize", function () {
      if (lightbox.open) fitViewer();
    });

    lbClose.addEventListener("click", function () { lightbox.close(); });
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox) lightbox.close();
    });
    lightbox.addEventListener("close", function () {
      lbImg.removeAttribute("src");
      lbImg.setAttribute("alt", "");
    });
  }

  /* --- Progressive photo wall -------------------------------------------- */
  var wall = document.querySelector("[data-photo-wall]");
  var moreBtn = document.querySelector("[data-load-more]");

  if (wall && moreBtn) {
    var wallItems = Array.prototype.slice.call(wall.querySelectorAll(".photo-wall__item"));
    var STEP = 15;
    var shown = Math.min(STEP, wallItems.length);

    wallItems.forEach(function (item, i) {
      if (i >= shown) item.classList.add("is-pending");
    });

    var moreWrap = moreBtn.parentElement;

    function updateMore() {
      var left = wallItems.length - shown;
      if (left <= 0) {
        moreBtn.hidden = true;
        if (moreWrap) moreWrap.hidden = true;
        return;
      }
      moreBtn.hidden = false;
      if (moreWrap) moreWrap.hidden = false;
      moreBtn.textContent = left > STEP
        ? "Load " + STEP + " more photos"
        : "Load the last " + left + (left === 1 ? " photo" : " photos");
    }

    moreBtn.addEventListener("click", function () {
      var next = Math.min(shown + STEP, wallItems.length);
      for (var i = shown; i < next; i++) wallItems[i].classList.remove("is-pending");
      shown = next;
      updateMore();
    });

    updateMore();
  }

  /* --- Timetable: today's classes and today's row ------------------------ */
  var TIMETABLE = {
    Mon: [
      { slot: "I · 10–11", subject: "Environment & Ecology", who: "A. K. Giri" },
      { slot: "II · 11–12", subject: "Engg. Mathematics", who: "Mrs. Ritu Masandra" },
      { slot: "III · 12–1", subject: "Professional Communication", who: "Dr. Manisha Jain" },
      { slot: "IV–V · 2–4", subject: "CCP Lab (B2) · Mechanics Lab (B1)", who: "Er. B. B. Niranjan · Er. Rajat Kushwaha", lab: true }
    ],
    Tue: [
      { slot: "I · 10–11", subject: "Environment & Ecology", who: "A. K. Giri" },
      { slot: "II · 11–12", subject: "Engg. Mathematics", who: "Mrs. Ritu Masandra" },
      { slot: "III · 12–1", subject: "Professional Communication", who: "Dr. Manisha Jain" },
      { slot: "IV–V · 2–4", subject: "Professional Communication Lab", who: "Dr. Manisha Jain · Communication Lab", lab: true }
    ],
    Wed: [
      { slot: "I · 10–11", subject: "Engg. Physics", who: "Dr. Anjita Srivastava" },
      { slot: "II · 11–12", subject: "Engg. Mathematics", who: "Mrs. Ritu Masandra" },
      { slot: "III · 12–1", subject: "Professional Communication", who: "Dr. Manisha Jain" },
      { slot: "IV–V · 2–4", subject: "Mechanics Lab (B2) · CAD Lab (B1)", who: "Er. Rajat Kushwaha · Dr. Satendra Upadhyay", lab: true }
    ],
    Thu: [
      { slot: "I · 10–11", subject: "Engg. Physics", who: "Dr. Anjita Srivastava" },
      { slot: "II · 11–12", subject: "Engg. Mechanics", who: "Er. Rajat Kushwaha" },
      { slot: "III · 12–1", subject: "CCP", who: "Er. B. B. Niranjan" },
      { slot: "IV–V · 2–4", subject: "CAD Lab (B2) · CCP Lab (B1)", who: "Dr. Satendra Upadhyay · Er. B. B. Niranjan", lab: true }
    ],
    Fri: [
      { slot: "II · 11–12", subject: "Engg. Mechanics", who: "Er. Rajat Kushwaha" },
      { slot: "III · 12–1", subject: "CCP", who: "Er. B. B. Niranjan" },
      { slot: "IV–V · 2–4", subject: "CCP Lab", who: "Er. B. B. Niranjan · Lab 1 · both batches", lab: true }
    ],
    Sat: [
      { slot: "II · 11–12", subject: "Engg. Mechanics", who: "Er. Rajat Kushwaha" },
      { slot: "III · 12–1", subject: "CCP", who: "Er. B. B. Niranjan" }
    ]
  };

  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var FULL_DAYS = {
    Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday",
    Thu: "Thursday", Fri: "Friday", Sat: "Saturday"
  };
  var todayKey = DAY_NAMES[new Date().getDay()];

  /* home page: compact strip */
  var strip = document.querySelector("[data-today-classes]");
  if (strip) {
    var dayLabel = strip.querySelector("[data-today-day]");
    var dateLabel = strip.querySelector("[data-today-date]");
    var list = strip.querySelector("[data-today-list]");
    var entries = TIMETABLE[todayKey] || [];

    if (dayLabel) dayLabel.textContent = FULL_DAYS[todayKey] || todayKey;
    if (dateLabel) {
      dateLabel.textContent = new Intl.DateTimeFormat("en-IN", {
        day: "numeric", month: "long"
      }).format(new Date());
    }

    if (list) {
      if (!entries.length) {
        var empty = document.createElement("li");
        empty.className = "today-strip__empty";
        empty.textContent = "No classes today. The full week is on the info page.";
        list.appendChild(empty);
        list.classList.add("is-empty");
      } else {
        entries.forEach(function (e) {
          var li = document.createElement("li");
          var slot = document.createElement("span");
          slot.className = "slot";
          slot.textContent = e.slot;
          var subject = document.createElement("span");
          subject.className = "subject";
          subject.textContent = e.subject;
          var who = document.createElement("span");
          who.className = "who";
          who.textContent = e.who;
          li.appendChild(slot);
          li.appendChild(subject);
          li.appendChild(who);
          list.appendChild(li);
        });
      }
    }
  }

  /* info page: mark today's row */
  var grid = document.querySelector(".timetable--grid");
  if (grid && todayKey !== "Sun") {
    Array.prototype.forEach.call(grid.querySelectorAll("tbody tr"), function (row) {
      var head = row.querySelector('th[scope="row"]');
      if (head && head.textContent.trim() === todayKey) {
        row.classList.add("is-today");
        head.setAttribute("aria-current", "date");
      }
    });
  }

  /* --- One-time cleanup ---------------------------------------------------
     A caching service worker used to be registered here. It is gone, but a
     device that installed it keeps it until something unregisters it, and a
     half-updated worker is what makes every page fail to load. This runs once
     on any page that still opens, clears the registration and the caches, and
     leaves the site as a plain website. */
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
    if (window.caches && caches.keys) {
      caches.keys().then(function (keys) {
        keys.forEach(function (key) { caches.delete(key); });
      }).catch(function () {});
    }
  }

  /* --- Theme switch ------------------------------------------------------ */
  /* The switch is a checkbox: the page reads its state, and flipping it sets
     the theme. Anything else that changes the theme calls syncThemeSwitch so
     the knob stays in step. */
  var themeBtn = document.querySelector("[data-theme-toggle]");

  function setTheme(next) {
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("bu-theme", next); } catch (e) {}
    syncThemeSwitch();
  }

  function syncThemeSwitch() {
    if (!themeBtn) return;
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    themeBtn.checked = dark;
    themeBtn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }

  if (themeBtn) {
    syncThemeSwitch();
    themeBtn.addEventListener("change", function () {
      setTheme(themeBtn.checked ? "dark" : "light");
    });
  }

  /* --- share the timetable with the attendance page ---------------------- */
  window.BU_TIMETABLE = TIMETABLE;

  /* --- Attendance button, in the header --------------------------------- */
  var attBtn = document.createElement("a");
  attBtn.className = "header-att";
  attBtn.href = "attendance.html";
  attBtn.setAttribute("aria-label", "Attendance tracker");
  attBtn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>' +
    '<path d="m8.5 15.5 2.2 2.2 4.3-4.6"/></svg>';

  var headerInner = document.querySelector(".header-inner");
  /* the switch is a checkbox inside a label now, so the label is the thing
     that sits in the header row */
  var themeAnchor = document.querySelector(".theme-switch") ||
    document.querySelector("[data-theme-toggle]");
  if (headerInner && themeAnchor && themeAnchor.parentElement === headerInner) {
    headerInner.insertBefore(attBtn, themeAnchor);
  } else if (headerInner) {
    headerInner.appendChild(attBtn);
  }

  if (location.pathname.indexOf("attendance") !== -1) {
    attBtn.classList.add("is-current");
    attBtn.setAttribute("aria-current", "page");
  }

  /* --- Back to top ------------------------------------------------------- */
  var toTop = document.createElement("button");
  toTop.type = "button";
  toTop.className = "to-top";
  toTop.setAttribute("aria-label", "Back to top");
  toTop.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
  document.body.appendChild(toTop);

  function syncToTop() {
    /* one class toggle; the browser already coalesces scroll events per frame */
    toTop.classList.toggle("is-visible", window.scrollY > 400);
  }
  window.addEventListener("scroll", syncToTop, { passive: true });
  window.addEventListener("resize", syncToTop);
  syncToTop();

  toTop.addEventListener("click", function () {
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });

  /* --- Exams: mark the next paper ---------------------------------------- */
  var examRows = Array.prototype.slice.call(document.querySelectorAll("[data-exam-date]"));
  if (examRows.length) {
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    var nextRow = null;
    examRows.forEach(function (row) {
      row.classList.remove("is-next");
      var when = new Date(row.getAttribute("data-exam-date") + "T00:00:00");
      if (!nextRow && when >= midnight) nextRow = row;
    });
    if (nextRow) nextRow.classList.add("is-next");
  }

  /* --- Footer year ------------------------------------------------------- */
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = String(new Date().getFullYear());
  });

  /* --- mailto forms: prefill a tidy subject ----------------------------- */
  document.querySelectorAll("[data-mail-form]").forEach(function (form) {
    form.addEventListener("submit", function () {
      var topic = form.querySelector('[name="topic"]');
      var name = form.querySelector('[name="name"]');
      var subject = "BU CSE 2026 — " + (topic ? topic.value : "Feedback");
      if (name && name.value.trim()) subject += " (" + name.value.trim() + ")";
      form.setAttribute(
        "action",
        "mailto:kradam2557@gmail.com?subject=" + encodeURIComponent(subject)
      );
    });
  });
})();
