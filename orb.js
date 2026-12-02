/* The thinking orb behind the hero heading.
 *
 * The drawing comes from thinking-orbs (MIT, Jakub Antalik) — see
 * assets/thinking-orbs.js. This file is only the runner: it sizes the canvas,
 * decides when to paint, and stops painting whenever nobody is looking.
 *
 * It is deliberately unhurried. The orb turns slowly enough that 30 frames a
 * second are indistinguishable from 60, so half the work is skipped outright,
 * the backing store is capped at 1.5x even on a 3x phone, and the loop stops
 * completely when the hero scrolls away, the tab is hidden, or the reader has
 * asked for reduced motion — in which case one frame is drawn and held.
 */
(function () {
  "use strict";

  var canvas = document.querySelector("[data-orb]");
  if (!canvas || !window.ThinkingOrbs) return;

  var ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  var engine = window.ThinkingOrbs;
  var preset = engine.resolvePreset(canvas.dataset.orb || "working", 64);
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  var FPS = 30;                      // the orb is slow; 30 reads as smooth
  var MAX_DPR = 1.5;                 // a 3x screen gains nothing here
  var MAX_BACKING = 900;             // ceiling on the canvas, whatever the screen
  var ENCLOSE = 1.25;                // sphere covers the screen diagonal
  var SLOW = 0.5;                    // half the preset's pace
  var DOT_ALPHA = 0.55;              // nodes sit back; the web between them stays
  var STEP = 1000 / FPS;

  var cssSize = 0;                   // the square the orb is drawn in, in CSS px
  var last = 0;                      // timestamp of the previous painted frame
  var clock = 0;                     // the orb's own clock, in seconds
  var raf = 0;
  var visible = true;
  var started = false;

  /* The screen is a box and the orb is a sphere around it: the canvas is a
     square whose side is the viewport diagonal times 1.25, because the engine
     draws its sphere across 80% of whatever square it is handed. Centred, the
     four corners of the screen land just inside the surface. */
  function size() {
    var side = Math.round(Math.hypot(window.innerWidth, window.innerHeight) * ENCLOSE);
    if (!side || side === cssSize) return false;

    cssSize = side;
    canvas.style.width = side + "px";
    canvas.style.height = side + "px";

    var dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    var backing = Math.min(Math.round(side * dpr), MAX_BACKING);
    canvas.width = backing;
    canvas.height = backing;
    /* draw in CSS pixels whatever the backing store is, and never let a
       resize stack transforms */
    ctx.setTransform(backing / side, 0, 0, backing / side, 0, 0);
    return true;
  }

  function paint() {
    var raw = engine.MODE_FRAMES[preset.mode](cssSize, clock * preset.speed * SLOW, preset.opts);
    var frame = engine.finalizeFrame(raw.dots, raw.lines);
    var dark = document.documentElement.getAttribute("data-theme") === "dark";

    ctx.clearRect(0, 0, cssSize, cssSize);

    /* two passes rather than paintFrame, so the nodes can be held back while
       the edges between them keep their weight */
    if (frame.lines.length) {
      ctx.globalAlpha = 1;
      engine.paintLines(ctx, frame.lines, dark);
    }
    ctx.globalAlpha = DOT_ALPHA;
    engine.paint(ctx, frame.dots, dark);
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    raf = 0;
    if (!visible || document.hidden) return;

    var delta = last ? Math.min(now - last, 250) : STEP;   // never jump on a long gap
    if (delta < STEP - 1) { raf = requestAnimationFrame(tick); return; }

    last = now;
    clock += delta / 1000;
    paint();
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (started || !visible || document.hidden || reduce.matches) return;
    started = true;
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    started = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /* one frame, held — for reduced motion, and as the first paint before the
     loop starts so the orb is never a blank square */
  function still() {
    stop();
    if (size() || !cssSize) size();
    paint();
  }

  function wake() {
    if (reduce.matches) { still(); return; }
    if (visible && !document.hidden) start();
  }

  /* --- what counts as "worth painting" ---------------------------------- */
  if ("IntersectionObserver" in window && canvas.getBoundingClientRect) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) wake(); else stop();
    }, { rootMargin: "120px" }).observe(canvas);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop(); else wake();
  });

  if (reduce.addEventListener) {
    reduce.addEventListener("change", function () { if (reduce.matches) still(); else wake(); });
  }

  /* the theme switch changes the ink the orb is drawn in */
  new MutationObserver(function () {
    if (reduce.matches || !started) still();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  /* Scrolling gets the main thread to itself. Repainting a full-screen canvas
     every 33ms competes with the compositor for exactly the frames the reader
     is dragging, so the orb holds still while the page moves and picks up again
     a beat after it settles — invisible, because the orb is already slow. */
  var scrollTimer = 0;
  window.addEventListener("scroll", function () {
    stop();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(wake, 160);
  }, { passive: true });

  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (size()) { if (reduce.matches) still(); else paint(); }
    }, 150);
  }, { passive: true });

  /* --- go ---------------------------------------------------------------- */
  size();
  if (reduce.matches) still();
  else { paint(); start(); }
})();
