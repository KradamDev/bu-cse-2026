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
    profile: null
  };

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
  function loadMessages() {
    db.from("messages_with_author")
      .select("id, sender_id, body, created_at, display_name")
      .order("created_at", { ascending: false })
      .limit(120)
      .then(function (res) {
      if (res.error) return error(res.error.message);
      render(res.data || []);
    });
  }

  function render(rows) {
    if (!el.log) return;
    rows = rows.slice().reverse();

    if (!rows.length) {
      el.log.innerHTML = '<p class="chat-empty">No messages in this view yet.</p>';
      return;
    }

    el.log.innerHTML = rows.map(function (m) {
      var mine = state.session && m.sender_id === state.session.user.id;
      return '<article class="msg' + (mine ? " is-mine" : "") + '">' +
        '<div class="msg__head"><b>' + esc(m.display_name) + "</b>" +
        "<time>" + esc(when(m.created_at)) + "</time></div>" +
        '<p class="msg__body">' + esc(m.body).replace(/\n/g, "<br>") + "</p></article>";
    }).join("");

    el.log.scrollTop = el.log.scrollHeight;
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
