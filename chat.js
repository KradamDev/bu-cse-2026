/* BU CSE 2026 — class chat.
   Talks to Supabase directly with the publishable key; every rule is enforced
   by row level security in the database, not here. */
(function () {
  "use strict";

  var cfg = window.BU_SUPABASE || {};
  if (!cfg.url || !cfg.key || !window.supabase) return;

  var db = window.supabase.createClient(cfg.url, cfg.key);

  var state = {
    session: null,
    profile: null,
    pinned: [],          /* my pins, newest first: {id, body, display_name} */
    pinnedIds: {}        /* the same, as a lookup for rendering */
  };

  var menuState = { id: null, mine: false, pinned: false, confirming: false };

  var el = {
    auth: document.querySelector("[data-auth-panel]"),
    claim: document.querySelector("[data-claim-panel]"),
    chat: document.querySelector("[data-chat-panel]"),
    claimForm: document.querySelector("[data-form='claim']"),
    claimName: document.querySelector("[data-claim-name]"),
    googleBtns: document.querySelectorAll("[data-google]"),
    error: document.querySelector("[data-error]"),
    signOut: document.querySelector("[data-signout]"),
    log: document.querySelector("[data-log]"),
    pin: document.querySelector("[data-pin]"),
    pinText: document.querySelector("[data-pin-text]"),
    pinLabel: document.querySelector("[data-pin-label]"),
    unpin: document.querySelector("[data-unpin]"),
    menu: document.querySelector("[data-msg-menu]"),
    composer: document.querySelector("[data-composer]"),
    send: document.querySelector("[data-send]"),
    count: document.querySelector("[data-count]")
  };

  /* --- helpers ----------------------------------------------------------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function show(node) {
    [el.auth, el.claim, el.chat].forEach(function (n) { if (n) n.hidden = n !== node; });
  }

  /* every panel has its own error slot; write to all of them so the message
     shows wherever the person happens to be */
  function error(msg) {
    document.querySelectorAll("[data-error]").forEach(function (node) {
      node.textContent = msg || "";
      node.hidden = !msg;
    });
  }

  function when(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + ", " +
      d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.setAttribute("aria-busy", on ? "true" : "false");
  }

  /* --- session ----------------------------------------------------------- */
  function boot(session) {
    state.session = session || null;
    error("");

    if (!state.session) {
      state.profile = null;
      if (el.signOut) el.signOut.hidden = true;
      show(el.auth);
      return;
    }

    db.from("profiles")
      .select("id, display_name, batch, role")
      .eq("id", state.session.user.id)
      .maybeSingle()
      .then(function (res) {
        if (res.error) { error(res.error.message); }
        state.profile = res.data || null;

        if (!state.profile) {
          if (el.claimName) {
            var meta = (state.session.user && state.session.user.user_metadata) || {};
            var known = (meta.display_name || meta.full_name || meta.name ||
              (state.session.user.email || "").split("@")[0] || "").trim();
            el.claimName.textContent = known || "your account";
          }
          show(el.claim);
          return;
        }

        if (el.signOut) el.signOut.hidden = false;
        show(el.chat);
        loadMessages();
        loadPinned();
      });
  }

  db.auth.getSession().then(function (res) {
    boot(res.data ? res.data.session : null);
  });

  db.auth.onAuthStateChange(function (_event, session) {
    if (session && state.session && session.user.id === state.session.user.id) return;
    boot(session);
  });

  /* --- signup, login, logout -------------------------------------------- */
  el.googleBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      error("");
      if (window.AndroidBridge && window.AndroidBridge.startGoogleSignIn) {
        window.AndroidBridge.startGoogleSignIn();          /* inside the app */
      } else {
        db.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin + location.pathname }
        }).then(function (res) { if (res.error) error(res.error.message); });
      }
    });
  });

  /* the app calls this with a Google ID token */
  window.onNativeGoogleToken = function (token) {
    if (!token) return error("Google sign-in was cancelled.");
    db.auth.signInWithIdToken({ provider: "google", token: token })
      .then(function (res) { if (res.error) error(res.error.message); });
  };

  /* and this when it could not get one, with the reason attached — a bare
     null cannot tell a dismissal from a misconfigured certificate */
  window.onNativeGoogleTokenError = function (reason) {
    error("Google sign-in failed" + (reason ? ": " + reason : ""));
  };

  if (el.signOut) {
    el.signOut.addEventListener("click", function () {
      db.auth.signOut().then(function () { boot(null); });
    });
  }

  /* --- claiming a profile after Google sign-in -------------------------- */
  if (el.claimForm) {
    el.claimForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var f = el.claimForm;
      var btn = f.querySelector("button[type=submit]");
      busy(btn, true);
      error("");
      db.rpc("claim_profile", {
        p_invite_code: f.elements.invite_code.value.trim(),
        p_batch: f.elements.batch.value
      }).then(function (res) {
        busy(btn, false);
        if (res.error) return error(res.error.message);
        boot(state.session);
      });
    });
  }

  /* --- messages ---------------------------------------------------------- */
  function dayLabel(iso) {
    var d = new Date(iso), now = new Date();
    function same(a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate();
    }
    if (same(d, now)) return "Today";
    var y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (same(d, y)) return "Yesterday";
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }

  function clock(iso) {
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }

  function loadMessages() {
    db.from("messages_with_author")
      .select("id, sender_id, body, created_at, display_name")
      .order("created_at", { ascending: false })
      .limit(150)
      .then(function (res) {
        if (res.error) return error(res.error.message);
        render(res.data || []);
      });
  }

  function loadPinned() {
    db.from("pins")
      .select("message_id, created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .then(function (res) {
        if (res.error || !res.data || !res.data.length) {
          state.pinned = [];
          state.pinnedIds = {};
          renderPin();
          return;
        }
        var order = res.data.map(function (r) { return r.message_id; });
        db.from("messages_with_author")
          .select("id, body, display_name, created_at")
          .in("id", order)
          .then(function (second) {
            if (second.error || !second.data) return;
            var byId = {};
            second.data.forEach(function (m) { byId[m.id] = m; });
            state.pinned = order.map(function (id) { return byId[id]; }).filter(Boolean);
            state.pinnedIds = {};
            state.pinned.forEach(function (m) { state.pinnedIds[m.id] = true; });
            renderPin();
            loadMessages();          /* so the pin marks in the thread follow */
          });
      });
  }

  function renderPin() {
    if (!el.pin) return;
    if (!state.pinned.length) {
      el.pin.hidden = true;
      document.body.classList.remove("has-pin");
      return;
    }
    var top = state.pinned[0];
    el.pin.hidden = false;
    document.body.classList.add("has-pin");
    el.pinLabel.textContent = "Pinned message";
    el.pinText.textContent = top.display_name + ": " + top.body;
    if (el.unpin) el.unpin.setAttribute("data-unpin-id", top.id);
  }

  var PIN_GLYPH =
    '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6z"/><path d="M12 15v5"/></svg>';

  var MORE_GLYPH =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
    '<circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/>' +
    '<circle cx="12" cy="19" r="1.7"/></svg>';

  function render(rows) {
    if (!el.log) return;
    rows = rows.slice().reverse();

    if (!rows.length) {
      el.log.innerHTML = '<p class="chat-empty">No messages yet. Say hello.</p>';
      return;
    }

    var out = "";
    var lastDay = "";

    rows.forEach(function (m) {
      var mine = state.session && m.sender_id === state.session.user.id;
      var day = dayLabel(m.created_at);
      if (day !== lastDay) {
        out += '<div class="chat-day"><span>' + esc(day) + "</span></div>";
        lastDay = day;
      }
      out += '<article class="msg' + (mine ? " is-mine" : "") + '"' +
        ' data-id="' + esc(m.id) + '" data-mine="' + (mine ? "1" : "0") + '"' +
        ' data-pinned="' + (state.pinnedIds[m.id] ? "1" : "0") + '">' +
        '<div class="msg__bubble">' +
        (mine ? "" : '<span class="msg__name">' + esc(m.display_name) + "</span>") +
        '<p class="msg__body">' + esc(m.body).replace(/\n/g, "<br>") + "</p>" +
        '<span class="msg__meta">' + (state.pinnedIds[m.id] ? PIN_GLYPH : "") +
        "<time>" + esc(clock(m.created_at)) + "</time></span>" +
        "</div>" +
        '<button class="msg__more" type="button" aria-label="Message actions">' +
        MORE_GLYPH + "</button>" +
        "</article>";
    });

    var nearBottom =
      (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 260);

    el.log.innerHTML = out;

    if (firstPaint || nearBottom) scrollToEnd();
    firstPaint = false;
  }

  var firstPaint = true;

  function scrollToEnd() {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "auto" });
  }

  /* --- pin and delete ---------------------------------------------------- */
  /* only one pin per person: a new pin replaces the old one */
  function setPin(id, on) {
    var uid = state.session.user.id;

    if (!on) {
      return db.from("pins").delete().eq("message_id", Number(id)).eq("user_id", uid)
        .then(afterPin);
    }

    db.from("pins").delete().eq("user_id", uid).then(function () {
      db.from("pins").insert({ user_id: uid, message_id: Number(id) }).then(afterPin);
    });
  }

  function afterPin(res) {
    if (res && res.error) return error(res.error.message);
    error("");
    loadPinned();
  }

  function removeMessage(id) {
    db.from("messages").delete().eq("id", id).then(function (res) {
      if (res.error) return error(res.error.message);
      error("");
      loadMessages();
      loadPinned();
    });
  }

  /* --- the little action menu -------------------------------------------- */
  function menuHtml(confirming) {
    if (confirming) {
      return '<button class="msg-menu__item is-danger" type="button" data-act="delete">' +
        "Delete for everyone</button>" +
        '<button class="msg-menu__item" type="button" data-act="cancel">Cancel</button>';
    }
    return '<button class="msg-menu__item" type="button" data-act="pin">' +
      (menuState.pinned ? "Unpin" : "Pin") + "</button>" +
      (menuState.mine
        ? '<button class="msg-menu__item" type="button" data-act="delete">Delete</button>'
        : "") +
      '<button class="msg-menu__item" type="button" data-act="cancel">Cancel</button>';
  }

  function openMenu(btn, article) {
    if (!el.menu || !article) return;
    menuState.id = article.getAttribute("data-id");
    menuState.mine = article.getAttribute("data-mine") === "1";
    menuState.pinned = article.getAttribute("data-pinned") === "1";
    menuState.confirming = false;

    el.menu.innerHTML = menuHtml(false);
    el.menu.hidden = false;

    var r = btn.getBoundingClientRect();
    var w = el.menu.offsetWidth || 176;
    var h = el.menu.offsetHeight || 120;
    var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);

    el.menu.style.left = left + "px";
    el.menu.style.top = top + "px";
  }

  function closeMenu() {
    if (el.menu) el.menu.hidden = true;
    menuState.confirming = false;
  }

  if (el.log) {
    el.log.addEventListener("click", function (event) {
      var more = event.target.closest(".msg__more");
      if (!more) return;
      event.stopPropagation();
      openMenu(more, more.closest(".msg"));
    });

    /* a long press on a phone arrives as contextmenu */
    el.log.addEventListener("contextmenu", function (event) {
      var article = event.target.closest(".msg");
      if (!article) return;
      event.preventDefault();
      openMenu(article.querySelector(".msg__more"), article);
    });

    window.addEventListener("scroll", closeMenu, { passive: true });
  }

  if (el.menu) {
    el.menu.addEventListener("click", function (event) {
      /* without this the document handler below sees a target that the
         re-render has already detached, and closes the menu mid-confirm */
      event.stopPropagation();
      var btn = event.target.closest("[data-act]");
      if (!btn) return;
      var act = btn.getAttribute("data-act");

      if (act === "cancel") return closeMenu();

      if (act === "pin") {
        setPin(menuState.id, !menuState.pinned);
        return closeMenu();
      }

      if (act === "delete") {
        if (!menuState.confirming) {
          menuState.confirming = true;
          el.menu.innerHTML = menuHtml(true);
          return;
        }
        removeMessage(menuState.id);
        return closeMenu();
      }
    });
  }

  document.addEventListener("click", function (event) {
    if (el.menu && !el.menu.hidden && !event.target.closest("[data-msg-menu]") &&
        !event.target.closest(".msg__more")) {
      closeMenu();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeMenu();
  });

  /* tapping the banner walks to the message it points at */
  var pinJump = document.querySelector("[data-pin-jump]");
  if (pinJump) {
    pinJump.addEventListener("click", function () {
      var top = state.pinned[0];
      if (!top) return;
      var target = el.log && el.log.querySelector('.msg[data-id="' + top.id + '"]');
      if (!target) return error("That message is further up than this view goes.");
      error("");
      target.scrollIntoView({ block: "center", behavior: "smooth" });
      target.classList.add("is-flash");
      setTimeout(function () { target.classList.remove("is-flash"); }, 1700);
    });
  }

  if (el.unpin) {
    el.unpin.addEventListener("click", function () {
      var id = el.unpin.getAttribute("data-unpin-id");
      if (id) setPin(id, false);
    });
  }

  if (el.composer) {
    function sendMessage() {
      var body = el.composer.value.trim();
      if (!body || !state.session) return;
      if (body.length > 2000) return error("That message is over 2000 characters.");
      busy(el.send, true);
      db.from("messages").insert({ sender_id: state.session.user.id, body: body })
        .then(function (res) {
          busy(el.send, false);
          if (res.error) return error(res.error.message);
          el.composer.value = "";
          error("");
          loadMessages();
        });
    }

    if (el.send) el.send.addEventListener("click", sendMessage);

    el.composer.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
      }
    });
  }

  /* --- live updates ------------------------------------------------------ */
  function refresh() {
    if (!state.profile) return;
    loadMessages();
    loadPinned();
  }

  db.channel("bu-chat")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, refresh)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, refresh)
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, refresh)
    .subscribe();
})();
