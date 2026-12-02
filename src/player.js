// The site-wide audio player, inlined into every page by src/layouts/Layout.astro. It lives here as a string so the
// Content-Security-Policy (src/security.js) can allow exactly this script by its SHA-256 hash and nothing else inline.
// Edit freely: the hash is computed from this string, so the policy follows automatically.
export const PLAYER_JS = String.raw`
// One player for the whole visit. The #player bar is carried from page to page by the client router
// (transition:persist), so audio keeps playing while the page around it changes. Pages do not own an <audio> that
// plays: each has a Play button that tells the bar what to load. Without scripts, the page's own <audio> still works.
(function () {
  if (window.__player) return;
  window.__player = true;
  var KEY = 'player:v1';
  var bar = function () { return document.getElementById('player'); };
  var audio = function () { return document.getElementById('player-audio'); };
  var current = null; // { src, title, href }
  function save() {
    if (!current) return;
    try { localStorage.setItem(KEY, JSON.stringify({ src: current.src, title: current.title, href: current.href, t: Math.floor(audio().currentTime || 0) })); } catch (e) {}
  }
  function seconds(hash) {
    var m = /^#t=(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(hash || '');
    return m ? (m[1] ? Number(m[1]) : 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
  }
  function seekTo(s) {
    var a = audio();
    var go = function () { try { a.currentTime = s; } catch (e) {} };
    if (a.readyState >= 1) go(); else { a.addEventListener('loadedmetadata', go, { once: true }); a.load(); }
  }
  function load(ep, at) {
    var a = audio(), b = bar();
    if (!current || current.src !== ep.src) {
      current = { src: ep.src, title: ep.title, href: ep.href };
      a.src = ep.src;
      var t = document.getElementById('player-title');
      t.textContent = ep.title; t.href = ep.href;
      if ('mediaSession' in navigator && window.MediaMetadata) {
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: ep.title, artist: b.dataset.show, artwork: [{ src: b.dataset.art }] }); } catch (e) {}
      }
    }
    b.hidden = false;
    if (at != null) seekTo(at);
  }
  function fromButton(btn) { return { src: btn.dataset.src, title: btn.dataset.title, href: btn.dataset.href }; }
  function labels() {
    var a = audio();
    document.querySelectorAll('button[data-play]').forEach(function (btn) {
      var on = current && current.src === btn.dataset.src && !a.paused;
      btn.textContent = on ? 'Pause' : (btn.dataset.label || 'Play episode');
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  // A link that leaves the page for good would stop the audio: another site, the feed, a media file. Those open in a
  // new tab. Only done here, in script: without scripts there is no bar to protect, and links behave as usual.
  function outward() {
    document.querySelectorAll('a[href]').forEach(function (a) {
      if (a.hasAttribute('download') || a.target) return;
      var away = a.host !== location.host || a.hasAttribute('data-astro-reload') || /^\/media\//.test(a.pathname) || /\.(xml|vtt|srt|json|mp3|mp4)$/.test(a.pathname);
      if (!away || !/^https?:$/.test(a.protocol)) return;
      a.target = '_blank';
      var rel = (a.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
      if (rel.indexOf('noopener') < 0) rel.push('noopener');
      a.setAttribute('rel', rel.join(' '));
    });
  }
  // Runs on first load and after every in-site navigation.
  function enhance() {
    outward();
    document.querySelectorAll('button[data-play]').forEach(function (btn) {
      btn.hidden = false;
      var own = btn.previousElementSibling;
      if (own && own.tagName === 'AUDIO') { own.pause(); own.hidden = true; }
    });
    labels();
    var s = seconds(location.hash), btn = document.querySelector('button[data-play][data-seek]');
    if (s != null && btn) load(fromButton(btn), s); // a link to a moment in this episode: cue it, do not autoplay
  }
  // A timestamp in a transcript: move this episode to that moment and play (the click is the user's gesture).
  // Handled on the click itself: the client router changes the address for same-page links without a hashchange event.
  var handled = '';
  function jump(hash) {
    var s = seconds(hash), btn = document.querySelector('button[data-play][data-seek]');
    if (s == null || !btn) return false;
    handled = hash;
    setTimeout(function () { handled = ''; }, 500);
    load(fromButton(btn), s);
    audio().play().catch(function () {});
    return true;
  }
  document.addEventListener('click', function (ev) {
    var link = ev.target.closest && ev.target.closest('a[href*="#t="]');
    if (link && link.pathname === location.pathname && link.host === location.host) { jump(link.hash); return; }
    var btn = ev.target.closest && ev.target.closest('button[data-play]');
    if (!btn) return;
    var a = audio(), same = current && current.src === btn.dataset.src;
    load(fromButton(btn));
    if (same && !a.paused) a.pause(); else a.play().catch(function () {});
  });
  // The address bar edited by hand, or back and forward between two moments on the same page.
  window.addEventListener('hashchange', function () { if (location.hash !== handled) jump(location.hash); });
  function wire() {
    var a = audio();
    if (!a || a.__wired) return;
    a.__wired = true;
    ['play', 'pause', 'ended'].forEach(function (n) { a.addEventListener(n, function () { labels(); save(); }); });
    var last = 0;
    a.addEventListener('timeupdate', function () { var now = Date.now(); if (now - last > 5000) { last = now; save(); } });
    window.addEventListener('pagehide', save);
  }
  // After a full reload or a new tab: put back what was loaded, paused, at the saved moment.
  function restore() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.src && !current) load(s, s.t || null);
    } catch (e) {}
  }
  document.addEventListener('astro:page-load', function () { wire(); enhance(); });
  wire(); restore();
})();
`;
