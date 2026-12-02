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
  var STEP = 1000 / FPS;

  var cssSize = 0;                   // the square the orb is drawn in, in CSS px
  var last = 0;                      // timestamp of the previous painted frame
  var clock = 0;                     // the orb's own clock, in seconds
  var raf = 0;
  var visible = true;
  var started = false;

  function size() {
    var box = canvas.getBoundingClientRect();
    var side = Math.round(Math.min(box.width, box.height));
    if (!side || side === cssSize) return false;

    var dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    cssSize = side;
    canvas.width = Math.round(side * dpr);
    canvas.height = Math.round(side * dpr);
    /* setTransform rather than scale(), so a resize cannot stack transforms */
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  function paint() {
    var raw = engine.MODE_FRAMES[preset.mode](cssSize, clock * preset.speed, preset.opts);
    var frame = engine.finalizeFrame(raw.dots, raw.lines);
    ctx.clearRect(0, 0, cssSize, cssSize);
    engine.paintFrame(ctx, frame, document.documentElement.getAttribute("data-theme") === "dark");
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
  if ("IntersectionObserver" in window) {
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
