// Runs before the app, and without it. When the app's files don't arrive, the page would otherwise stay blank.
(function () {
  var KEY = "protolab:boot", WAITS = [1000, 3000, 6000], WITHIN = 60000, waiting = false;

  /** Plain styles, because the style sheet may be what's missing. */
  function say(role, title, text, again) {
    var root = document.getElementById("root");
    if (!root) { addEventListener("DOMContentLoaded", function () { say(role, title, text, again); }); return; }
    var box = document.createElement("div"), h = document.createElement("h1"), p = document.createElement("p");
    box.setAttribute("role", role);
    box.style.cssText = "max-width:34rem;margin:18vh auto 0;padding:0 24px;font:16px/1.5 system-ui,sans-serif;color:#e8edf2";
    h.style.cssText = "font-size:22px;font-weight:600;margin:0 0 8px"; h.textContent = title; p.style.margin = "0"; p.textContent = text;
    box.append(h, p);
    if (again) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = "Try again";
      b.style.cssText = "margin-top:20px;padding:8px 16px;border:0;border-radius:6px;background:#f5b83d;color:#171c22;font:inherit;font-weight:600;cursor:pointer";
      b.onclick = function () { try { sessionStorage.removeItem(KEY); } catch (e) { /* Reloading is what counts. */ } location.reload(); };
      box.append(b);
    }
    document.documentElement.style.background = "#171c22";
    root.replaceChildren(box);
  }

  try { void localStorage.length; void sessionStorage.length; } catch (e) {
    say("alert", "Your browser is blocking storage for this site", "ProtoLab keeps your projects in your browser, so it can't start without it. Allow cookies and site data for this site in your browser's settings, then try again.", true);
    return;
  }

  // The page's own style sheets, noted just before the app starts. The ones the app adds later are its own business.
  var own = null;
  document.addEventListener("readystatechange", function () { own = own || Array.from(document.querySelectorAll('link[rel="stylesheet"]')); });

  // Loading errors don't bubble, so this listens on the way down.
  addEventListener("error", function (e) {
    var el = e.target, script = el instanceof HTMLScriptElement && el.type === "module", style = el instanceof HTMLLinkElement && el.rel === "stylesheet" && (!own || own.includes(el));
    if ((!script && !style) || waiting) return;
    waiting = true;
    var root = document.getElementById("root"), up = !!root && root.childElementCount > 0, was = null;
    try { was = JSON.parse(sessionStorage.getItem(KEY)); } catch (x) { /* Counts as the first time. */ }
    if (!was || Date.now() - was.at > WITHIN) was = { n: 0, at: Date.now() };
    // An app that did start without its styles is left on the page: it's plain, but it works.
    if (was.n >= WAITS.length) { if (!up) say("alert", "ProtoLab didn't load", "The site may be in the middle of an update, or your connection dropped. Projects saved in this browser are safe. Wait a minute, then try again.", true); return; }
    if (!up) say("status", "ProtoLab is being updated", "One moment. This page will reload by itself.", false);
    sessionStorage.setItem(KEY, JSON.stringify({ n: was.n + 1, at: was.at }));
    setTimeout(function () { location.reload(); }, WAITS[was.n]);
  }, true);
})();
