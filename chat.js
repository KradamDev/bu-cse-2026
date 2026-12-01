/* BU CSE 2026 — class chat.
   Talks to Supabase directly with the publishable key; every rule is enforced
   by row level security in the database, not here. */
(function () {
  "use strict";

  var cfg = window.BU_SUPABASE || {};
  if (!cfg.url || !cfg.key || !window.supabase) return;

  var db = window.supabase.createClient(cfg.url, cfg.key);

  var PAGE = 50;                 /* messages per fetch */
  var TYPING_MS = 3200;          /* how long "is typing" stays on screen */

  var state = {
    session: null,
    profile: null,
    rows: [],                    /* what is on screen, oldest first */
    pinned: null,
    pinnedIds: {},
    people: [],                  /* { id, display_name, last_read_at } */
    oldest: null,
    hasMore: false,
    search: "",
    replyTo: null,
    editId: null,
    typing: {},                  /* name -> expiry timestamp */
    online: 0,
    channel: null
  };

  var el = {
    auth: q("[data-auth-panel]"),
    claim: q("[data-claim-panel]"),
    chat: q("[data-chat-panel]"),
    settings: q("[data-settings-panel]"),
    profileForm: q("[data-form='profile']"),
    settingsBtn: q("[data-settings]"),
    settingsClose: q("[data-settings-close]"),
    claimForm: q("[data-form='claim']"),
    claimName: q("[data-claim-name]"),
    googleBtns: document.querySelectorAll("[data-google]"),
    signOut: q("[data-signout]"),
    log: q("[data-log]"),
    earlier: q("[data-earlier]"),
    search: q("[data-search]"),
    online: q("[data-online]"),
    typing: q("[data-typing]"),
    pin: q("[data-pin]"),
    pinText: q("[data-pin-text]"),
    pinLabel: q("[data-pin-label]"),
    pinJump: q("[data-pin-jump]"),
    unpin: q("[data-unpin]"),
    menu: q("[data-msg-menu]"),
    composer: q("[data-composer]"),
    send: q("[data-send]"),
    strip: q("[data-strip]"),
    stripLabel: q("[data-strip-label]"),
    stripText: q("[data-strip-text]"),
    stripCancel: q("[data-strip-cancel]")
  };

  var menuState = { id: null, mine: false, pinned: false, confirming: false };

  /* --- small helpers ----------------------------------------------------- */
  function q(sel) { return document.querySelector(sel); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function show(node) {
    [el.auth, el.claim, el.chat, el.settings].forEach(function (n) {
      if (n) n.hidden = n !== node;
    });
  }

  function error(msg) {
    document.querySelectorAll("[data-error]").forEach(function (node) {
      node.textContent = msg || "";
      node.hidden = !msg;
    });
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.setAttribute("aria-busy", on ? "true" : "false");
  }

  function clock(iso) {
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }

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

  function mine(m) { return state.session && m.sender_id === state.session.user.id; }

  function isAdmin() { return state.profile && state.profile.role === "admin"; }

  /* @name becomes a mention when the name belongs to a classmate */
  function withMentions(text) {
    var names = state.people.map(function (p) { return p.display_name; });
    var out = esc(text);
    names.forEach(function (name) {
      var safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp("@" + safe + "(?![\\w])", "gi"),
        '<span class="mention">@' + esc(name) + "</span>");
    });
    return out;
  }

  function seenBy(m) {
    if (!mine(m)) return 0;
    return state.people.filter(function (p) {
      return p.id !== state.session.user.id && p.last_read_at &&
        new Date(p.last_read_at) >= new Date(m.created_at);
    }).length;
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
      .select("id, display_name, batch, role, last_read_at")
      .eq("id", state.session.user.id)
      .maybeSingle()
      .then(function (res) {
        if (res.error) error(res.error.message);
        state.profile = res.data || null;
        state.lastSeen = res.data ? res.data.last_read_at : null;
        state.firstRender = true;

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
        if (el.profileForm) {
          el.profileForm.elements.display_name.value = state.profile.display_name;
          el.profileForm.elements.batch.value = state.profile.batch || "B1";
        }
        show(el.chat);
        markRead();
        loadPeople();
        loadMessages(true);
        loadPinned();
        connectRealtime();
      });
  }

  db.auth.getSession().then(function (res) {
    boot(res.data ? res.data.session : null);
  });

  db.auth.onAuthStateChange(function (_event, session) {
    if (session && state.session && session.user.id === state.session.user.id) return;
    boot(session);
  });

  /* --- sign in, join, sign out ------------------------------------------- */
  el.googleBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      error("");
      if (window.AndroidBridge && window.AndroidBridge.startGoogleSignIn) {
        window.AndroidBridge.startGoogleSignIn();
      } else {
        db.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin + location.pathname }
        }).then(function (res) { if (res.error) error(res.error.message); });
      }
    });
  });

  window.onNativeGoogleToken = function (token) {
    if (!token) return error("Google sign-in was cancelled.");
    db.auth.signInWithIdToken({ provider: "google", token: token })
      .then(function (res) { if (res.error) error(res.error.message); });
  };

  window.onNativeGoogleTokenError = function (reason) {
    error("Google sign-in failed" + (reason ? ": " + reason : ""));
  };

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

  if (el.signOut) {
    el.signOut.addEventListener("click", function () {
      db.auth.signOut().then(function () { boot(null); });
    });
  }

  /* --- profile ----------------------------------------------------------- */
  if (el.settingsBtn) {
    el.settingsBtn.addEventListener("click", function () {
      show(el.settings);
      if (el.profileForm) {
        el.profileForm.elements.display_name.value = state.profile.display_name;
        el.profileForm.elements.batch.value = state.profile.batch || "B1";
      }
    });
  }

  if (el.settingsClose) {
    el.settingsClose.addEventListener("click", function () { show(el.chat); });
  }

  if (el.profileForm) {
    el.profileForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var f = el.profileForm;
      var btn = f.querySelector("button[type=submit]");
      var name = f.elements.display_name.value.trim();
      if (name.length < 2) return error("Use at least two characters for your name.");
      busy(btn, true);
      error("");
      db.from("profiles")
        .update({ display_name: name, batch: f.elements.batch.value })
        .eq("id", state.session.user.id)
        .then(function (res) {
          busy(btn, false);
          if (res.error) return error(res.error.message);
          state.profile.display_name = name;
          state.profile.batch = f.elements.batch.value;
          loadPeople();
          loadMessages(true);
          show(el.chat);
        });
    });
  }

  /* --- reading messages --------------------------------------------------- */
  function loadMessages(fresh) {
    if (fresh) { state.oldest = null; state.hasMore = false; }

    var qy = db.from("messages_with_author")
      .select("id, sender_id, body, created_at, edited_at, reply_to, display_name, reply_body, reply_name")
      .order("created_at", { ascending: false })
      .limit(PAGE);

    if (state.search) qy = qy.ilike("body", "%" + state.search + "%");
    else if (state.oldest) qy = qy.lt("created_at", state.oldest);

    qy.then(function (res) {
      if (res.error) return error(res.error.message);
      var rows = (res.data || []).slice().reverse();

      if (fresh) state.rows = rows;
      else state.rows = rows.concat(state.rows);

      state.hasMore = !state.search && (res.data || []).length === PAGE;
      if (rows.length) state.oldest = rows[0].created_at;

      if (el.earlier) el.earlier.hidden = !state.hasMore;
      render(fresh);
    });
  }

  function loadPeople() {
    db.from("profiles").select("id, display_name, last_read_at")
      .then(function (res) {
        if (res.error || !res.data) return;
        state.people = res.data;
        render(false);
      });
  }

  function loadPinned() {
    db.from("pins").select("message_id, created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .then(function (res) {
        if (res.error || !res.data || !res.data.length) {
          state.pinned = null;
          state.pinnedIds = {};
          return renderPin();
        }
        db.from("messages_with_author")
          .select("id, body, display_name, created_at")
          .eq("id", res.data[0].message_id)
          .maybeSingle()
          .then(function (second) {
            if (second.error || !second.data) {
              state.pinned = null;
              state.pinnedIds = {};
              return renderPin();
            }
            state.pinned = second.data;
            state.pinnedIds = {};
            state.pinnedIds[second.data.id] = true;
            renderPin();
            render(false);
          });
      });
  }

  function renderPin() {
    if (!el.pin) return;
    if (!state.pinned) {
      el.pin.hidden = true;
      document.body.classList.remove("has-pin");
      return;
    }
    el.pin.hidden = false;
    document.body.classList.add("has-pin");
    el.pinLabel.textContent = "Pinned message";
    el.pinText.textContent = state.pinned.display_name + ": " + state.pinned.body;
    if (el.unpin) el.unpin.setAttribute("data-unpin-id", state.pinned.id);
  }

  var PIN_GLYPH =
    '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6z"/><path d="M12 15v5"/></svg>';

  var MORE_GLYPH =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
    '<circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/>' +
    '<circle cx="12" cy="19" r="1.7"/></svg>';

  function render(keepScroll) {
    if (!el.log) return;

    if (!state.rows.length) {
      el.log.innerHTML = '<p class="chat-empty">' +
        (state.search ? "Nothing matches that search." : "No messages yet. Say hello.") + "</p>";
      return;
    }

    var nearBottom =
      (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 260);

    var out = "";
    var lastDay = "";
    var newLine = null;

    if (state.firstRender && state.lastSeen) {
      var fresh = state.rows.filter(function (m) {
        return new Date(m.created_at) > new Date(state.lastSeen) && !mine(m);
      });
      if (fresh.length) newLine = { id: fresh[0].id, count: fresh.length };
    }

    state.rows.forEach(function (m) {
      if (newLine && String(newLine.id) === String(m.id)) {
        out += '<div class="chat-new"><span>' + newLine.count +
          (newLine.count === 1 ? " new message" : " new messages") + "</span></div>";
      }
      var own = mine(m);
      var day = dayLabel(m.created_at);
      if (day !== lastDay) {
        out += '<div class="chat-day"><span>' + esc(day) + "</span></div>";
        lastDay = day;
      }

      var quote = "";
      if (m.reply_to) {
        quote = '<div class="msg__quote">' +
          '<span class="msg__quote-name">' + esc(m.reply_name || "Deleted message") + "</span>" +
          '<span class="msg__quote-body">' + esc(m.reply_body || "This message is gone.") + "</span>" +
          "</div>";
      }

      var seen = own ? seenBy(m) : 0;

      out += '<article class="msg' + (own ? " is-mine" : "") + '"' +
        ' data-id="' + esc(m.id) + '" data-mine="' + (own ? "1" : "0") + '"' +
        ' data-pinned="' + (state.pinnedIds[m.id] ? "1" : "0") + '">' +
        '<div class="msg__bubble">' +
        (own ? "" : '<span class="msg__name">' + esc(m.display_name) + "</span>") +
        quote +
        '<p class="msg__body">' + withMentions(m.body).replace(/\n/g, "<br>") + "</p>" +
        '<span class="msg__meta">' +
        (m.edited_at ? '<span class="msg__edited">edited</span>' : "") +
        (state.pinnedIds[m.id] ? PIN_GLYPH : "") +
        "<time>" + esc(clock(m.created_at)) + "</time>" +
        (own && seen ? '<span class="msg__seen">· seen ' + seen + "</span>" : "") +
        "</span>" +
        "</div>" +
        '<button class="msg__more" type="button" aria-label="Message actions">' + MORE_GLYPH + "</button>" +
        "</article>";
    });

    el.log.innerHTML = out;

    if (!keepScroll || nearBottom) scrollToEnd();
    state.firstRender = false;
  }

  function scrollToEnd() {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "auto" });
  }

  /* --- pinning ------------------------------------------------------------ */
  function setPin(id, on) {
    var uid = state.session.user.id;
    var row = rowById(id);

    var before = { ids: state.pinnedIds, banner: state.pinned };

    /* the screen moves first; the request catches up */
    if (on && row) {
      state.pinnedIds = {};
      state.pinnedIds[row.id] = true;
      state.pinned = { id: row.id, body: row.body, display_name: row.display_name };
    } else {
      state.pinnedIds = {};
      state.pinned = null;
    }
    renderPin();
    render(false);

    var request = on
      /* one row per person is already enforced, so a single upsert replaces
         whatever was pinned before — no delete round trip first */
      ? db.from("pins").upsert(
          { user_id: uid, message_id: Number(id) },
          { onConflict: "user_id" }
        )
      : db.from("pins").delete().eq("user_id", uid);

    request.then(function (res) {
      if (!res || !res.error) return error("");
      state.pinnedIds = before.ids;
      state.pinned = before.banner;
      renderPin();
      render(false);
      error(res.error.message);
    });
  }

  function dropRow(id) {
    var out = [];
    state.rows.forEach(function (m) {
      if (String(m.id) !== String(id)) out.push(m);
    });
    return out;
  }

  /* --- sending, editing, replying ---------------------------------------- */
  function clearStrip() {
    state.replyTo = null;
    state.editId = null;
    if (el.strip) el.strip.hidden = true;
  }

  function setStrip(kind, label, text) {
    if (!el.strip) return;
    el.strip.hidden = false;
    el.stripLabel.textContent = label;
    el.stripText.textContent = text;
    el.strip.setAttribute("data-kind", kind);
  }

  function sendMessage() {
    var body = el.composer.value.trim();
    if (!body || !state.session) return;
    if (body.length > 2000) return error("That message is over 2000 characters.");

    busy(el.send, true);
    error("");

    /* an edit shows on the bubble straight away */
    if (state.editId) {
      var editing = rowById(state.editId);
      var wasBody = editing ? editing.body : "";
      var wasEdited = editing ? editing.edited_at : null;
      var stamp = new Date().toISOString();

      if (editing) {
        editing.body = body;
        editing.edited_at = stamp;
        render(false);
      }
      el.composer.value = "";
      clearStrip();
      error("");

      db.from("messages").update({ body: body, edited_at: stamp })
        .eq("id", editing ? editing.id : state.editId)
        .then(function (res) {
          busy(el.send, false);
          if (!res.error) return;
          if (editing) {
            editing.body = wasBody;
            editing.edited_at = wasEdited;
            render(false);
          }
          error(res.error.message);
        });
      return;
    }

    var row = { sender_id: state.session.user.id, body: body };
    if (state.replyTo) row.reply_to = state.replyTo;

    /* the new message appears before the database answers; the realtime echo
       is ignored because the id is already on screen */
    var tempId = "t" + Date.now();
    var optimistic = {
      id: tempId,
      sender_id: state.session.user.id,
      display_name: state.profile.display_name,
      body: body,
      created_at: new Date().toISOString(),
      edited_at: null,
      reply_to: state.replyTo,
      reply_body: state.replyTo && rowById(state.replyTo) ? rowById(state.replyTo).body : null,
      reply_name: state.replyTo && rowById(state.replyTo) ? rowById(state.replyTo).display_name : null
    };
    state.rows.push(optimistic);
    render(false);
    el.composer.value = "";
    clearStrip();
    error("");

    db.from("messages").insert(row).select("id").maybeSingle().then(function (res) {
      busy(el.send, false);
      if (res.error) {
        state.rows = dropRow(tempId);
        render(false);
        return error(res.error.message);
      }
      if (res.data && res.data.id != null) optimistic.id = res.data.id;
    });
  }

  if (el.send) el.send.addEventListener("click", sendMessage);

  if (el.composer) {
    el.composer.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
      }
    });
    el.composer.addEventListener("input", function () {
      announceTyping();
    });
  }

  if (el.stripCancel) {
    el.stripCancel.addEventListener("click", function () {
      el.composer.value = state.editId ? "" : el.composer.value;
      clearStrip();
      el.composer.focus();
    });
  }

  /* --- the action menu ---------------------------------------------------- */
  function menuHtml(step) {
    if (step === "delete") {
      return '<button class="msg-menu__item is-danger" type="button" data-act="delete">' +
        "Delete for everyone</button>" +
        '<button class="msg-menu__item" type="button" data-act="cancel">Cancel</button>';
    }
    if (step === "report") {
      return '<button class="msg-menu__item" type="button" data-act="report-why" data-why="Spam">Spam</button>' +
        '<button class="msg-menu__item" type="button" data-act="report-why" data-why="Abusive">Abusive</button>' +
        '<button class="msg-menu__item" type="button" data-act="report-why" data-why="Off-topic">Off-topic</button>' +
        '<button class="msg-menu__item" type="button" data-act="cancel">Cancel</button>';
    }

    var html = '<button class="msg-menu__item" type="button" data-act="reply">Reply</button>' +
      '<button class="msg-menu__item" type="button" data-act="pin">' +
      (menuState.pinned ? "Unpin" : "Pin") + "</button>";

    if (menuState.mine) {
      html += '<button class="msg-menu__item" type="button" data-act="edit">Edit</button>';
    }
    if (menuState.mine || isAdmin()) {
      html += '<button class="msg-menu__item" type="button" data-act="delete">Delete</button>';
    }
    if (!menuState.mine) {
      html += '<button class="msg-menu__item" type="button" data-act="report">Report</button>';
    }
    return html + '<button class="msg-menu__item" type="button" data-act="cancel">Cancel</button>';
  }

  function openMenu(btn, article) {
    if (!el.menu || !article) return;
    menuState.id = article.getAttribute("data-id");
    menuState.mine = article.getAttribute("data-mine") === "1";
    menuState.pinned = article.getAttribute("data-pinned") === "1";
    menuState.confirming = false;

    el.menu.innerHTML = menuHtml("");
    el.menu.hidden = false;

    var r = btn.getBoundingClientRect();
    var w = el.menu.offsetWidth || 176;
    var h = el.menu.offsetHeight || 140;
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

  function rowById(id) {
    return state.rows.filter(function (m) { return String(m.id) === String(id); })[0];
  }

  if (el.log) {
    el.log.addEventListener("click", function (event) {
      var more = event.target.closest(".msg__more");
      if (!more) return;
      event.stopPropagation();
      openMenu(more, more.closest(".msg"));
    });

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
      event.stopPropagation();
      var btn = event.target.closest("[data-act]");
      if (!btn) return;
      var act = btn.getAttribute("data-act");
      var row = rowById(menuState.id);

      if (act === "cancel") return closeMenu();

      if (act === "pin") {
        setPin(menuState.id, !menuState.pinned);
        return closeMenu();
      }

      if (act === "reply") {
        if (!row) return closeMenu();
        state.editId = null;
        state.replyTo = row.id;
        setStrip("reply", "Replying to " + row.display_name, row.body);
        closeMenu();
        el.composer.focus();
        return;
      }

      if (act === "edit") {
        if (!row) return closeMenu();
        state.replyTo = null;
        state.editId = row.id;
        setStrip("edit", "Editing your message", row.body);
        el.composer.value = row.body;
        closeMenu();
        el.composer.focus();
        return;
      }

      if (act === "delete") {
        if (!menuState.confirming) {
          menuState.confirming = true;
          el.menu.innerHTML = menuHtml("delete");
          return;
        }
        var id = menuState.id;
        var backup = state.rows.slice();
        var hadPin = !!state.pinnedIds[id];

        state.rows = dropRow(id);
        delete state.pinnedIds[id];
        if (state.pinned && String(state.pinned.id) === String(id)) state.pinned = null;
        renderPin();
        render(false);
        closeMenu();

        db.from("messages").delete().eq("id", id).then(function (res) {
          if (!res.error) return error("");
          state.rows = backup;
          if (hadPin) state.pinnedIds[id] = true;
          render(false);
          error(res.error.message);
        });
        return;
      }

      if (act === "report") {
        el.menu.innerHTML = menuHtml("report");
        return;
      }

      if (act === "report-why") {
        var why = btn.getAttribute("data-why");
        db.from("reports").insert({
          message_id: Number(menuState.id),
          reporter_id: state.session.user.id,
          reason: why
        }).then(function (res) {
          closeMenu();
          if (res.error) {
            if (res.error.code === "23505") return error("You have already reported that message.");
            return error(res.error.message);
          }
          error("");
        });
        return;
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

  if (el.pinJump) {
    el.pinJump.addEventListener("click", function () {
      if (!state.pinned) return;
      var target = el.log && el.log.querySelector('.msg[data-id="' + state.pinned.id + '"]');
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

  /* --- search and paging --------------------------------------------------- */
  var searchTimer = null;
  if (el.search) {
    el.search.addEventListener("input", function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.search = el.search.value.trim();
        loadMessages(true);
      }, 300);
    });
  }

  if (el.earlier) {
    el.earlier.addEventListener("click", function () {
      var before = document.documentElement.scrollHeight;
      busy(el.earlier, true);
      db.from("messages_with_author")
        .select("id, sender_id, body, created_at, edited_at, reply_to, display_name, reply_body, reply_name")
        .order("created_at", { ascending: false })
        .lt("created_at", state.oldest)
        .limit(PAGE)
        .then(function (res) {
          busy(el.earlier, false);
          if (res.error) return error(res.error.message);
          var rows = (res.data || []).slice().reverse();
          state.rows = rows.concat(state.rows);
          state.hasMore = rows.length === PAGE;
          if (rows.length) state.oldest = rows[0].created_at;
          el.earlier.hidden = !state.hasMore;
          render(false);
          window.scrollTo(0, document.documentElement.scrollHeight - before);
        });
    });
  }

  /* --- typing and presence ------------------------------------------------ */
  function announceTyping() {
    if (!state.channel || !state.profile) return;
    var now = Date.now();
    if (state.lastTypingAt && now - state.lastTypingAt < 1800) return;
    state.lastTypingAt = now;
    state.channel.send({
      type: "broadcast",
      event: "typing",
      payload: { name: state.profile.display_name, id: state.session.user.id }
    });
  }

  function showTyping(name) {
    state.typing[name] = Date.now() + TYPING_MS;
    paintTyping();
  }

  function paintTyping() {
    if (!el.typing) return;
    var now = Date.now();
    var names = Object.keys(state.typing).filter(function (n) { return state.typing[n] > now; });
    if (!names.length) {
      el.typing.hidden = true;
      return;
    }
    el.typing.hidden = false;
    el.typing.textContent = names.length === 1
      ? names[0] + " is typing…"
      : names.slice(0, 2).join(" and ") + (names.length > 2 ? " and others" : "") + " are typing…";
  }

  setInterval(paintTyping, 1000);

  function connectRealtime() {
    if (state.channel) return;

    state.channel = db.channel("bu-chat", { config: { presence: { key: state.session.user.id } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, onInsert)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, refresh)
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, refresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "profiles" }, loadPeople)
      .on("broadcast", { event: "typing" }, function (msg) {
        if (!msg.payload || msg.payload.id === state.session.user.id) return;
        showTyping(msg.payload.name || "Someone");
      })
      .on("presence", { event: "sync" }, function () {
        var all = state.channel.presenceState();
        state.online = Object.keys(all).length;
        if (el.online) {
          el.online.hidden = state.online < 2;
          el.online.textContent = state.online + " online";
        }
      })
      .subscribe(function (status) {
        if (status === "SUBSCRIBED") {
          state.channel.track({ name: state.profile.display_name });
        }
      });
  }

  /* a new message is fetched on its own and slotted in, so the thread never
     blanks and nothing already on screen is fetched twice */
  function onInsert(payload) {
    if (!state.profile || !payload || !payload.new) return;
    var id = payload.new.id;
    if (state.rows.some(function (m) { return String(m.id) === String(id); })) return;

    db.from("messages_with_author")
      .select("id, sender_id, body, created_at, edited_at, reply_to, display_name, reply_body, reply_name")
      .eq("id", id)
      .maybeSingle()
      .then(function (res) {
        if (res.error || !res.data) return;
        if (state.rows.some(function (m) { return String(m.id) === String(res.data.id); })) return;
        state.rows.push(res.data);
        render(false);
      });
  }

  function refresh() {
    if (!state.profile) return;
    loadMessages(true);
    loadPinned();
    markRead();
  }

  /* --- read state ---------------------------------------------------------- */
  function markRead() {
    if (!state.profile) return;
    var now = new Date().toISOString();
    db.from("profiles").update({ last_read_at: now }).eq("id", state.session.user.id);
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && state.profile) markRead();
  });
})();
