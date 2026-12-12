/*
  Shared cookie choice banner and Google Analytics 4 loader.
  Used by cardanode.com.au and compare.cardanode.com.au.

  - Consent Mode defaults to denied before anything else runs.
  - The Google tag loads only after the visitor chooses Accept.
  - One cookie (cn_consent) holds the choice and is shared by both sites.
  - No dependencies, no inline styles, no inline scripts. Works under a CSP
    of script-src 'self' https://www.googletagmanager.com and style-src 'self'.
*/
(function () {
  'use strict';

  var script = document.currentScript || document.querySelector('script[data-ga4]');
  if (!script) return;

  var GA_ID = script.getAttribute('data-ga4') || '';
  var PRIVACY_URL = script.getAttribute('data-privacy-url') || '/privacy/';
  var COOKIE = 'cn_consent';
  var MAX_AGE = 15552000; // 180 days
  var GRANTED = 'v1.granted';
  var DENIED = 'v1.denied';
  var SHARED_DOMAIN = 'cardanode.com.au';
  var SHARED_HOSTS = ['cardanode.com.au', 'www.cardanode.com.au', 'compare.cardanode.com.au'];
  var host = location.hostname;
  var isProdHost = SHARED_HOSTS.indexOf(host) !== -1;

  /* ---- 1. Consent Mode default: denied. Runs before any Google script. ---- */
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  window.gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied'
  });

  /* ---- 2. Saved choice ---- */
  function readChoice() {
    var m = document.cookie.match(/(?:^|;\s*)cn_consent=([^;]*)/);
    if (!m) return null;
    return m[1] === GRANTED || m[1] === DENIED ? m[1] : null;
  }

  function saveChoice(value) {
    var c = COOKIE + '=' + value + '; Path=/; Max-Age=' + MAX_AGE + '; SameSite=Lax; Secure';
    if (isProdHost) c += '; Domain=' + SHARED_DOMAIN;
    document.cookie = c;
  }

  /* ---- 3. Load Google Analytics (only after Accept) ---- */
  var gaLoaded = false;

  function loadAnalytics() {
    if (gaLoaded || !GA_ID) return;
    gaLoaded = true;
    window['ga-disable-' + GA_ID] = false;
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, isProdHost ? {} : { debug_mode: true });
  }

  function deleteGaCookies() {
    var names = document.cookie.split(';').map(function (p) {
      return p.split('=')[0].replace(/^\s+/, '');
    }).filter(function (n) {
      return n === '_ga' || n.indexOf('_ga_') === 0;
    });
    var parts = host.split('.');
    var domains = [null];
    for (var i = 0; i < parts.length - 1; i++) {
      domains.push(parts.slice(i).join('.'));
    }
    names.forEach(function (n) {
      domains.forEach(function (d) {
        document.cookie = n + '=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT' +
          (d ? '; Domain=' + d : '');
      });
    });
  }

  function withdraw() {
    window['ga-disable-' + GA_ID] = true;
    window.gtag('consent', 'update', { analytics_storage: 'denied' });
    deleteGaCookies();
    location.reload();
  }

  /* ---- 5. Banner ---- */
  var banner = null;
  var heading = null;
  var opener = null;
  var cssRequested = false;

  function whenStyled(cb) {
    if (cssRequested) { cb(); return; }
    cssRequested = true;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/consent.css' + (script.src.indexOf('?') !== -1 ? script.src.slice(script.src.indexOf('?')) : '');
    var done = false;
    function finish() { if (!done) { done = true; cb(); } }
    link.addEventListener('load', finish);
    link.addEventListener('error', finish);
    document.head.appendChild(link);
    setTimeout(finish, 3000);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function buildBanner() {
    banner = el('section', 'cn-banner');
    banner.setAttribute('aria-label', 'Cookie choice');
    banner.hidden = true;

    var inner = el('div', 'cn-inner');
    var text = el('div', 'cn-text');
    heading = el('h2', 'cn-heading', 'Analytics cookies');
    heading.tabIndex = -1;
    var p = el('p', 'cn-body',
      'Can we use Google Analytics to count visits and see which pages help people? It only runs if you say yes. ');
    var a = el('a', 'cn-link', 'Privacy');
    a.href = PRIVACY_URL;
    p.appendChild(a);
    text.appendChild(heading);
    text.appendChild(p);

    var actions = el('div', 'cn-actions');
    var accept = el('button', 'cn-btn', 'Accept');
    accept.type = 'button';
    var reject = el('button', 'cn-btn', 'Reject');
    reject.type = 'button';
    accept.addEventListener('click', onAccept);
    reject.addEventListener('click', onReject);
    actions.appendChild(accept);
    actions.appendChild(reject);

    inner.appendChild(text);
    inner.appendChild(actions);
    banner.appendChild(inner);
    banner.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && opener) closeBanner();
    });
    document.body.appendChild(banner);
  }

  // Keep the page footer reachable while the banner is showing.
  var savedPadding = null;

  function fitPadding() {
    if (!banner || banner.hidden) return;
    document.body.style.paddingBottom = banner.offsetHeight + 'px';
  }

  window.addEventListener('resize', fitPadding);

  // Re-measure when the banner's own size changes (text wrap, font load).
  var bannerObserver = null;

  function watchBanner() {
    if (window.ResizeObserver && !bannerObserver) {
      bannerObserver = new ResizeObserver(fitPadding);
      bannerObserver.observe(banner);
    }
  }

  function unwatchBanner() {
    if (bannerObserver) {
      bannerObserver.disconnect();
      bannerObserver = null;
    }
  }

  function showBanner(focus) {
    whenStyled(function () {
      if (!banner) buildBanner();
      banner.hidden = false;
      if (savedPadding === null) savedPadding = document.body.style.paddingBottom;
      fitPadding();
      watchBanner();
      if (focus) heading.focus();
    });
  }

  function closeBanner() {
    if (banner) banner.hidden = true;
    unwatchBanner();
    if (savedPadding !== null) {
      document.body.style.paddingBottom = savedPadding;
      savedPadding = null;
    }
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  }

  function onAccept() {
    saveChoice(GRANTED);
    closeBanner();
    loadAnalytics();
  }

  function onReject() {
    var wasLoaded = gaLoaded;
    saveChoice(DENIED);
    closeBanner();
    if (wasLoaded) withdraw();
  }

  /* ---- 7. Reopen from any [data-consent-settings] element ---- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    while (t && t.nodeType === 1 && !t.hasAttribute('data-consent-settings')) t = t.parentNode;
    if (!t || t.nodeType !== 1) return;
    e.preventDefault();
    opener = t;
    showBanner(true);
  });

  /* ---- Start ---- */
  var choice = readChoice();
  if (choice === GRANTED) loadAnalytics();
  if (choice === null) showBanner(false);
  // The footer button needs consent.css even when the banner stays hidden.
  if (document.querySelector('[data-consent-settings]')) whenStyled(function () {});
})();
