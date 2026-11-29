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
    people: [],
    person: "",
    from: "",
    to: ""
  };

  var el = {
    auth: document.querySelector("[data-auth-panel]"),
    claim: document.querySelector("[data-claim-panel]"),
    chat: document.querySelector("[data-chat-panel]"),
    tabs: document.querySelectorAll("[data-tab]"),
    forms: document.querySelectorAll("[data-form]"),
    signup: document.querySelector("[data-form='signup']"),
    login: document.querySelector("[data-form='login']"),
    claimForm: document.querySelector("[data-form='claim']"),
    claimName: document.querySelector("[data-claim-name]"),
    googleBtns: document.querySelectorAll("[data-google]"),
    error: document.querySelector("[data-error]"),
    whoami: document.querySelector("[data-whoami]"),
    signOut: document.querySelector("[data-signout]"),
    log: document.querySelector("[data-log]"),
    person: document.querySelector("[data-filter-person]"),
    from: document.querySelector("[data-filter-from]"),
    to: document.querySelector("[data-filter-to]"),
    clear: document.querySelector("[data-filter-clear]"),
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

        if (el.whoami) el.whoami.textContent = state.profile.display_name;
        show(el.chat);
        loadPeople();
        loadMessages();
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
  el.tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      var name = tab.getAttribute("data-tab");
      el.tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      [el.signup, el.login].forEach(function (f) {
        if (f) f.hidden = f.getAttribute("data-form") !== name;
      });
      error("");
    });
  });

  if (el.signup) {
    el.signup.addEventListener("submit", function (event) {
      event.preventDefault();
      var f = el.signup;
      var btn = f.querySelector("button[type=submit]");
      var name = f.elements.display_name.value.trim();
      var email = f.elements.email.value.trim();
      var password = f.elements.password.value;
      var code = f.elements.invite_code.value.trim();
      var batch = f.elements.batch.value;

      if (name.length < 2) return error("Use at least two characters for your name.");
      if (password.length < 8) return error("Use a password of at least eight characters.");
      if (!code) return error("The invite code is required.");

      busy(btn, true);
      error("");
      db.auth.signUp({
        email: email,
        password: password,
        options: { data: { display_name: name, invite_code: code, batch: batch } }
      }).then(function (res) {
        busy(btn, false);
        if (res.error) return error(res.error.message);
        if (res.data && res.data.session) return;         /* signed straight in */
        error("Account created. If you are not signed in, ask the CR to confirm your code.");
        boot(null);
      });
    });
  }

  if (el.login) {
    el.login.addEventListener("submit", function (event) {
      event.preventDefault();
      var f = el.login;
      var btn = f.querySelector("button[type=submit]");
      busy(btn, true);
      error("");
      db.auth.signInWithPassword({
        email: f.elements.email.value.trim(),
        password: f.elements.password.value
      }).then(function (res) {
        busy(btn, false);
        if (res.error) error(res.error.message);
      });
    });
  }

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
  function loadPeople() {
    db.from("profiles").select("id, display_name").order("display_name")
      .then(function (res) {
        if (res.error || !res.data) return;
        state.people = res.data;
        if (!el.person) return;
        el.person.innerHTML = '<option value="">Everyone</option>' +
          res.data.map(function (p) {
            return '<option value="' + esc(p.id) + '">' + esc(p.display_name) + "</option>";
          }).join("");
        el.person.value = state.person;
      });
  }

  function loadMessages() {
    var q = db.from("messages_with_author")
      .select("id, sender_id, body, created_at, display_name")
      .order("created_at", { ascending: false })
      .limit(120);

    if (state.person) q = q.eq("sender_id", state.person);
    if (state.from) q = q.gte("created_at", state.from + "T00:00:00");
    if (state.to) q = q.lte("created_at", state.to + "T23:59:59");

    q.then(function (res) {
      if (res.error) return error(res.error.message);
      render(res.data || []);
    });
  }

  function render(rows) {
    if (!el.log) return;
    rows = rows.slice().reverse();

    if (!rows.length) {
      el.log.innerHTML = '<p class="chat-empty">No messages in this view yet.</p>';
      if (el.count) el.count.textContent = "";
      return;
    }

    el.log.innerHTML = rows.map(function (m) {
      var mine = state.session && m.sender_id === state.session.user.id;
      return '<article class="msg' + (mine ? " is-mine" : "") + '">' +
        '<div class="msg__head"><b>' + esc(m.display_name) + "</b>" +
        "<time>" + esc(when(m.created_at)) + "</time></div>" +
        '<p class="msg__body">' + esc(m.body).replace(/\n/g, "<br>") + "</p></article>";
    }).join("");

    if (el.count) {
      el.count.textContent = rows.length + (rows.length === 1 ? " message" : " messages");
    }
    el.log.scrollTop = el.log.scrollHeight;
  }

  if (el.person) {
    el.person.addEventListener("change", function () {
      state.person = el.person.value;
      loadMessages();
    });
  }
  if (el.from) {
    el.from.addEventListener("change", function () {
      state.from = el.from.value;
      loadMessages();
    });
  }
  if (el.to) {
    el.to.addEventListener("change", function () {
      state.to = el.to.value;
      loadMessages();
    });
  }
  if (el.clear) {
    el.clear.addEventListener("click", function () {
      state.person = ""; state.from = ""; state.to = "";
      if (el.person) el.person.value = "";
      if (el.from) el.from.value = "";
      if (el.to) el.to.value = "";
      loadMessages();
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
  db.channel("bu-chat")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" },
      function () { if (state.profile) loadMessages(); })
    .subscribe();
})();
