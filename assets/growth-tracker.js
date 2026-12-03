/* ==========================================================================
 * Cinderkeep Growth Attribution & Telemetry Funnel Tracker (/assets/growth-tracker.js)
 * - Captures utm_source, utm_medium, utm_campaign, ref & document.referrer
 * - Listens for iframe postMessage { type: 'ck:telemetry', event, payload }
 * - Forwards to window.CK_ANALYTICS_ENDPOINT / GA4 gtag / Plausible / Umami / Zaraz
 * - Renders live geek pixel funnel HUD at bottom-right when ?growth_debug=1
 * ========================================================================== */
(function () {
  'use strict';

  var CTX_KEY = 'ck_growth_ctx_v1';
  var LOG_KEY = 'ck_growth_events_v1';
  var DBG_KEY = 'ck_growth_debug_v1';
  var MAX_EVENTS = 60;
  var DEFAULT_GA_ID = 'G-8P23PWV77S';
  var DEFAULT_CF_BEACON = '6a6bfed164fe42a1bacabc9a574aacb3';

  function initCloudflareRUM() {
    var cfToken = window.CK_CF_BEACON || DEFAULT_CF_BEACON;
    if (!cfToken || document.querySelector('script[data-cf-beacon]')) return;
    var b = document.createElement('script');
    b.defer = true;
    b.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    b.setAttribute('data-cf-beacon', JSON.stringify({ token: cfToken }));
    if (document.head) {
      document.head.appendChild(b);
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        if (document.head) document.head.appendChild(b);
      });
    }
  }

  function initGA4() {
    var gaId = window.CK_GA_ID || DEFAULT_GA_ID;
    if (!gaId || typeof window.gtag === 'function') return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', gaId, { send_page_view: true });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(gaId);
    if (document.head) {
      document.head.appendChild(s);
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        if (document.head) document.head.appendChild(s);
      });
    }
  }

  var memCtx = null;
  var memEvents = [];
  var bootMs = Date.now();
  var debugRoot = null;
  var debugBodyEl = null;
  var debugTimerEl = null;
  var debugPillsEl = null;

  function safeGetSession(key) {
    try {
      return window.sessionStorage ? window.sessionStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeSetSession(key, val) {
    try {
      if (window.sessionStorage) {
        window.sessionStorage.setItem(key, val);
      }
    } catch (e) {}
  }

  function inferChannel(utmSource, refParam, referrerUrl) {
    if (utmSource) return utmSource;
    if (refParam) return 'ref:' + refParam;
    if (!referrerUrl) return 'direct';
    try {
      var host = new URL(referrerUrl).hostname.toLowerCase();
      if (host === window.location.hostname.toLowerCase()) return 'internal';
      if (host.indexOf('ycombinator.com') !== -1) return 'hackernews (organic)';
      if (host.indexOf('reddit.com') !== -1 || host.indexOf('redd.it') !== -1) return 'reddit (organic)';
      if (host.indexOf('itch.io') !== -1) return 'itch.io (referral)';
      if (host.indexOf('newgrounds.com') !== -1) return 'newgrounds (referral)';
      if (host.indexOf('google.') !== -1) return 'google (organic)';
      if (host.indexOf('bing.com') !== -1 || host.indexOf('duckduckgo.com') !== -1) return 'search (organic)';
      if (host.indexOf('t.co') !== -1 || host.indexOf('x.com') !== -1 || host.indexOf('twitter.com') !== -1) return 'x (social)';
      if (host.indexOf('youtube.com') !== -1 || host.indexOf('youtu.be') !== -1) return 'youtube (video)';
      if (host.indexOf('tiktok.com') !== -1) return 'tiktok (video)';
      return host;
    } catch (e) {
      return 'referral';
    }
  }

  function initAttribution() {
    var existing = null;
    var raw = safeGetSession(CTX_KEY);
    if (raw) {
      try { existing = JSON.parse(raw); } catch (e) { existing = null; }
    }

    var params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (e) {
      params = null;
    }

    var utmSource = params ? (params.get('utm_source') || '') : '';
    var utmMedium = params ? (params.get('utm_medium') || '') : '';
    var utmCampaign = params ? (params.get('utm_campaign') || '') : '';
    var utmContent = params ? (params.get('utm_content') || '') : '';
    var refParam = params ? (params.get('ref') || '') : '';
    var referrer = document.referrer || '';

    var hasFreshQuery = !!(utmSource || utmMedium || utmCampaign || refParam);

    if (!existing || hasFreshQuery) {
      existing = {
        sessionId: (existing && existing.sessionId) || ('ck_' + Math.random().toString(36).slice(2, 10)),
        startedAt: (existing && existing.startedAt) || Date.now(),
        landingPath: (existing && !hasFreshQuery && existing.landingPath) || window.location.pathname,
        utm_source: utmSource || (existing && existing.utm_source) || '',
        utm_medium: utmMedium || (existing && existing.utm_medium) || '',
        utm_campaign: utmCampaign || (existing && existing.utm_campaign) || '',
        utm_content: utmContent || (existing && existing.utm_content) || '',
        ref: refParam || (existing && existing.ref) || '',
        referrer: (existing && existing.referrer) || referrer,
        channel: ''
      };
      existing.channel = inferChannel(existing.utm_source, existing.ref, existing.referrer);
      safeSetSession(CTX_KEY, JSON.stringify(existing));
    }

    memCtx = existing;
    bootMs = existing.startedAt || Date.now();

    var rawEvents = safeGetSession(LOG_KEY);
    if (rawEvents) {
      try {
        var parsed = JSON.parse(rawEvents);
        if (Array.isArray(parsed)) memEvents = parsed;
      } catch (e) {}
    }
  }

  function getDwellSec() {
    return Math.max(0, Math.floor((Date.now() - bootMs) / 1000));
  }

  function formatDwell(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' + m : String(m)) + 'm ' + (s < 10 ? '0' + s : String(s)) + 's';
  }

  function forwardToSinks(entry) {
    var flatProps = {
      utm_source: memCtx.utm_source || memCtx.channel || 'direct',
      utm_medium: memCtx.utm_medium || 'none',
      utm_campaign: memCtx.utm_campaign || 'organic',
      ref: memCtx.ref || '',
      page_path: entry.page,
      dwell_sec: entry.dwellSec
    };

    if (entry.payload && typeof entry.payload === 'object') {
      var keys = Object.keys(entry.payload);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = entry.payload[k];
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          flatProps[k] = v;
        }
      }
    }

    // 1. Custom Endpoint (Cloudflare Worker / PostHog / Self-hosted)
    var endpoint = window.CK_ANALYTICS_ENDPOINT;
    if (typeof endpoint === 'string' && endpoint.length > 0) {
      var body = JSON.stringify({
        event: entry.event,
        payload: entry.payload,
        attribution: memCtx,
        dwellSec: entry.dwellSec,
        page: entry.page,
        ts: entry.ts
      });
      try {
        if (navigator.sendBeacon) {
          var blob = new Blob([body], { type: 'application/json' });
          navigator.sendBeacon(endpoint, blob);
        } else if (typeof window.fetch === 'function') {
          window.fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body,
            keepalive: true
          }).catch(function () {});
        }
      } catch (e) {}
    }

    // 2. Google Analytics 4 (gtag)
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'ck_' + entry.event, flatProps);
      }
    } catch (e) {}

    // 3. Plausible Analytics
    try {
      if (typeof window.plausible === 'function') {
        window.plausible('ck:' + entry.event, { props: flatProps });
      }
    } catch (e) {}

    // 4. Cloudflare Zaraz / Umami compatibility
    try {
      if (window.zaraz && typeof window.zaraz.track === 'function') {
        window.zaraz.track('ck_' + entry.event, flatProps);
      }
      if (window.umami && typeof window.umami.track === 'function') {
        window.umami.track('ck_' + entry.event, flatProps);
      }
    } catch (e) {}
  }

  function recordEvent(eventName, payload) {
    if (!eventName || typeof eventName !== 'string') return;
    var cleanName = eventName.replace(/[^a-zA-Z0-9_:-]/g, '').slice(0, 48);
    if (!cleanName) return;

    var entry = {
      seq: memEvents.length + 1,
      event: cleanName,
      payload: (payload && typeof payload === 'object') ? payload : {},
      dwellSec: getDwellSec(),
      page: window.location.pathname,
      ts: new Date().toISOString()
    };

    memEvents.push(entry);
    if (memEvents.length > MAX_EVENTS) {
      memEvents = memEvents.slice(memEvents.length - MAX_EVENTS);
    }
    safeSetSession(LOG_KEY, JSON.stringify(memEvents));

    forwardToSinks(entry);
    renderDebugPanel();
  }

  function isDebugEnabled() {
    try {
      var p = new URLSearchParams(window.location.search).get('growth_debug');
      if (p === '1' || p === 'true') {
        safeSetSession(DBG_KEY, '1');
        return true;
      }
      if (p === '0' || p === 'false') {
        safeSetSession(DBG_KEY, '0');
        return false;
      }
    } catch (e) {}
    return safeGetSession(DBG_KEY) === '1';
  }

  function hasEvent(names) {
    for (var i = 0; i < memEvents.length; i++) {
      for (var j = 0; j < names.length; j++) {
        if (memEvents[i].event === names[j]) return true;
      }
    }
    return false;
  }

  function mountDebugPanel() {
    if (debugRoot || !document.body) return;

    var root = document.createElement('aside');
    root.id = 'ck-growth-debug';
    root.setAttribute('aria-label', 'Growth Attribution & Funnel Telemetry Monitor');
    root.style.cssText = [
      'position:fixed',
      'right:12px',
      'bottom:12px',
      'width:min(360px, calc(100vw - 24px))',
      'max-height:58vh',
      'display:flex',
      'flex-direction:column',
      'background:#0B0E17',
      'border:2px solid #E8B04A',
      'box-shadow:0 8px 28px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,217,168,0.22)',
      'color:#EFE4CD',
      'font:11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      'z-index:9999'
    ].join(';');

    var hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:#161B2A;border-bottom:1px solid #5D4C35;color:#FFD9A8;font-weight:700;';
    var titleSpan = document.createElement('span');
    titleSpan.textContent = '⚡ GROWTH FUNNEL HUD';

    var btnGroup = document.createElement('span');
    btnGroup.style.cssText = 'display:inline-flex;gap:5px;align-items:center;';

    var simBtn = document.createElement('button');
    simBtn.type = 'button';
    simBtn.textContent = '[Ping]';
    simBtn.title = 'Emit a test ck:telemetry event';
    simBtn.style.cssText = 'background:#111520;color:#9FD08A;border:1px solid #5D4C35;font:inherit;padding:1px 5px;cursor:pointer;';
    simBtn.addEventListener('click', function () {
      recordEvent('debug_ping', { wave: 1, check: 'ok' });
    });

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '[×]';
    closeBtn.title = 'Hide Growth Debug Overlay';
    closeBtn.style.cssText = 'background:#111520;color:#EFE4CD;border:1px solid #5D4C35;font:inherit;padding:1px 5px;cursor:pointer;';
    closeBtn.addEventListener('click', function () {
      safeSetSession(DBG_KEY, '0');
      if (debugRoot && debugRoot.parentNode) {
        debugRoot.parentNode.removeChild(debugRoot);
      }
      debugRoot = null;
    });

    btnGroup.appendChild(simBtn);
    btnGroup.appendChild(closeBtn);
    hdr.appendChild(titleSpan);
    hdr.appendChild(btnGroup);

    var meta = document.createElement('div');
    meta.style.cssText = 'padding:6px 8px;border-bottom:1px solid #2A3044;background:#0E121D;color:#B8AE99;';
    var srcRow = document.createElement('div');
    srcRow.innerHTML =
      'SRC: <strong style="color:#E8B04A">' + escapeHtml(memCtx.utm_source || memCtx.channel || 'direct') + '</strong>' +
      ' · MED: <strong style="color:#EFE4CD">' + escapeHtml(memCtx.utm_medium || '-') + '</strong>' +
      ' · CMP: <strong style="color:#EFE4CD">' + escapeHtml(memCtx.utm_campaign || '-') + '</strong>';
    var refRow = document.createElement('div');
    refRow.style.cssText = 'display:flex;justify-content:space-between;gap:6px;margin-top:2px;';
    var refLeft = document.createElement('span');
    refLeft.textContent = 'REF: ' + (memCtx.ref || (memCtx.referrer ? shortHost(memCtx.referrer) : 'none'));
    debugTimerEl = document.createElement('span');
    debugTimerEl.style.color = '#9FD08A';
    debugTimerEl.textContent = 'DWELL: ' + formatDwell(getDwellSec());
    refRow.appendChild(refLeft);
    refRow.appendChild(debugTimerEl);
    meta.appendChild(srcRow);
    meta.appendChild(refRow);

    debugPillsEl = document.createElement('div');
    debugPillsEl.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:5px 8px;border-bottom:1px solid #2A3044;background:#111520;';

    debugBodyEl = document.createElement('div');
    debugBodyEl.style.cssText = 'padding:6px 8px;overflow-y:auto;max-height:190px;display:flex;flex-direction:column;gap:3px;';

    root.appendChild(hdr);
    root.appendChild(meta);
    root.appendChild(debugPillsEl);
    root.appendChild(debugBodyEl);
    document.body.appendChild(root);
    debugRoot = root;

    setInterval(function () {
      if (debugTimerEl) {
        debugTimerEl.textContent = 'DWELL: ' + formatDwell(getDwellSec());
      }
    }, 1000);

    renderDebugPanel();
  }

  function shortHost(u) {
    try { return new URL(u).hostname; } catch (e) { return u.slice(0, 24); }
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderDebugPanel() {
    if (!debugRoot || !debugBodyEl || !debugPillsEl) return;

    var stages = [
      { label: 'BOOT', keys: ['game_boot'] },
      { label: 'BUILD', keys: ['tower_build'] },
      { label: 'WAVE', keys: ['wave_start', 'early_call'] },
      { label: 'BOSS', keys: ['boss_defeat'] },
      { label: 'CLEAR', keys: ['stage_clear', 'victory'] },
      { label: 'ENDLESS', keys: ['endless_wave'] }
    ];

    debugPillsEl.innerHTML = '';
    for (var s = 0; s < stages.length; s++) {
      var hit = hasEvent(stages[s].keys);
      var pill = document.createElement('span');
      pill.style.cssText = hit
        ? 'padding:1px 5px;border:1px solid #9FD08A;color:#9FD08A;background:rgba(159,208,138,0.14);font-size:10px;'
        : 'padding:1px 5px;border:1px solid #3A342C;color:#787062;font-size:10px;';
      pill.textContent = (hit ? '✓ ' : '· ') + stages[s].label;
      debugPillsEl.appendChild(pill);
    }

    debugBodyEl.innerHTML = '';
    var start = Math.max(0, memEvents.length - 18);
    for (var i = memEvents.length - 1; i >= start; i--) {
      var ev = memEvents[i];
      var row = document.createElement('div');
      row.style.cssText = 'border-bottom:1px dashed #1F2536;padding-bottom:2px;word-break:break-all;';
      var compactPayload = '';
      try {
        var pStr = JSON.stringify(ev.payload || {});
        if (pStr && pStr !== '{}') compactPayload = ' ' + pStr.slice(0, 72);
      } catch (e) {}
      row.innerHTML =
        '<span style="color:#787062">+' + ev.dwellSec + 's</span> ' +
        '<strong style="color:#FFD9A8">' + escapeHtml(ev.event) + '</strong>' +
        '<span style="color:#9FD08A">' + escapeHtml(compactPayload) + '</span>';
      debugBodyEl.appendChild(row);
    }
  }

  function handleTelemetryPayload(raw) {
    if (!raw || typeof raw !== 'object') return;
    if (raw.type !== 'ck:telemetry') return;
    var evName = raw.event || (raw.detail && raw.detail.event) || '';
    var evPayload = raw.payload || raw.detail || {};
    if (evName) {
      recordEvent(evName, evPayload);
    }
  }

  initGA4();
  initCloudflareRUM();
  initAttribution();

  // Listen to iframe postMessage from /game/index.html
  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (typeof d === 'string') {
      if (d.indexOf('ck:telemetry') === -1) return;
      try { d = JSON.parse(d); } catch (e) { return; }
    }
    handleTelemetryPayload(d);
  });

  // Also listen to direct CustomEvent('ck:telemetry') if hosted in same window
  window.addEventListener('ck:telemetry', function (ev) {
    var det = (ev && ev.detail) || {};
    var evName = det.event || det.name || '';
    var evPayload = det.payload || det;
    if (evName) {
      recordEvent(evName, evPayload);
    }
  });

  function onReady() {
    recordEvent('page_view', { title: document.title });
    if (isDebugEnabled()) {
      mountDebugPanel();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }

  window.CKGrowth = {
    getAttribution: function () { return memCtx; },
    getEvents: function () { return memEvents.slice(); },
    record: recordEvent,
    openDebug: function () {
      safeSetSession(DBG_KEY, '1');
      mountDebugPanel();
    }
  };
})();
