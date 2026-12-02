/* One-page navigation.
 *
 * Every link on this site points at a real .html file, and on some devices
 * those navigations fail — the front page loads, the rest do not, and nothing
 * in the markup explains why. So the site stops asking the browser to navigate
 * at all: a click fetches the page, takes its <main> and puts it where the old
 * one was, then updates the address bar. The browser never leaves the document
 * that already loaded, so a navigation that would have failed never happens.
 *
 * It degrades to ordinary navigation: no fetch, a failed fetch, a link to
 * another site, a modified click — every one of those falls through to the
 * plain browser behaviour, and the site still works exactly as it did.
 */
(function () {
  "use strict";

  if (!window.fetch || !window.DOMParser || !history.pushState) return;

  var main = document.querySelector("main");
  if (!main) return;

  var loading = false;

  function pageFromHref(href) {
    if (!href) return null;
    if (/^(https?:|mailto:|tel:|javascript:)/i.test(href)) return null;
    if (href.charAt(0) === "#") return null;
    var clean = href.split("#")[0].split("?")[0];
    if (!/\.html$/.test(clean)) return null;
    return clean;
  }

  function setCurrent(clean) {
    document.querySelectorAll(".nav a, .bottom-nav a").forEach(function (link) {
      var href = link.getAttribute("href") || "";
      if (href.split("#")[0] === clean) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function runPageScripts(doc) {
    doc.querySelectorAll("script[src]").forEach(function (tag) {
      var src = tag.getAttribute("src");
      if (!src) return;
      /* script.js is already running on this page; running it again would bind
         every handler twice */
      if (/(^|\/)script\.js$/.test(src)) return;
      if (document.querySelector('script[src="' + src + '"]')) return;
      var copy = document.createElement("script");
      copy.src = src;
      copy.defer = true;
      document.body.appendChild(copy);
    });
  }

  function load(clean, push) {
    if (loading) return;
    loading = true;
    document.documentElement.classList.add("is-loading");

    fetch(clean, { credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error("bad status " + res.status);
        return res.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var next = doc.querySelector("main");
        if (!next) throw new Error("no main");

        main.replaceWith(next);
        main = next;
        document.title = doc.title;
        document.documentElement.classList.remove("is-loading");

        /* the inline theme script and the per-page scripts both live outside
           <main>, so only the page's own scripts are re-run here */
        runPageScripts(doc);
        setCurrent(clean);
        if (push) history.pushState({ page: clean }, "", clean);
        window.scrollTo(0, 0);
      })
      .catch(function () {
        /* anything unexpected: do the ordinary thing */
        document.documentElement.classList.remove("is-loading");
        location.href = clean;
      })
      .then(function () { loading = false; });
  }

  document.addEventListener("click", function (event) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    var link = event.target.closest ? event.target.closest("a[href]") : null;
    if (!link || link.target === "_blank" || link.hasAttribute("download")) return;

    var clean = pageFromHref(link.getAttribute("href"));
    if (!clean) return;

    event.preventDefault();
    load(clean, true);
  });

  window.addEventListener("popstate", function (event) {
    var clean = (event.state && event.state.page) || null;
    if (clean) load(clean, false);
  });
})();
