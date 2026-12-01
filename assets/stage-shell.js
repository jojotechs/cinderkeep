/* ==========================================================================
 * Cinderkeep Stage Shell & Community Monster Poll Controller
 * Zero external dependencies · Preserves WebGL2 iframe state across modes
 * ========================================================================== */
(function () {
  'use strict';

  function emitUiEvent(eventName, payload) {
    if (window.CKGrowth && typeof window.CKGrowth.record === 'function') {
      window.CKGrowth.record(eventName, payload || {});
    }
  }

  function initStageControls() {
    var shell = document.getElementById('game-stage-shell');
    var frame = document.getElementById('game-iframe');
    var fsBtn = document.getElementById('btn-fullscreen');
    var thBtn = document.getElementById('btn-theater');

    if (frame) {
      try {
        var params = new URLSearchParams(window.location.search);
        var reqLang = params.get('lang');
        if (reqLang === 'zh' || reqLang === 'en') {
          var baseGameUrl = (frame.getAttribute('src') || './game/index.html').split('?')[0];
          frame.src = baseGameUrl + '?lang=' + encodeURIComponent(reqLang);
        }
      } catch (e) {}

      frame.addEventListener('pointerdown', function () {
        try { frame.focus(); } catch (e) {}
      });
    }

    function toggleTheater() {
      var active = document.body.classList.toggle('is-theater');
      if (thBtn) {
        thBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      emitUiEvent('ui_theater_toggle', { active: active });
    }

    function exitPseudoFs() {
      document.body.classList.remove('is-pseudo-fs');
      if (fsBtn) fsBtn.setAttribute('aria-pressed', 'false');
    }

    function toggleFullscreen() {
      if (!shell) return;
      var doc = document;
      var fsElem = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (fsElem) {
        if (doc.exitFullscreen) doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        return;
      }
      if (document.body.classList.contains('is-pseudo-fs')) {
        exitPseudoFs();
        return;
      }
      var req = shell.requestFullscreen || shell.webkitRequestFullscreen;
      if (req) {
        try {
          var p = req.call(shell);
          if (p && typeof p.catch === 'function') {
            p.catch(function () {
              document.body.classList.add('is-pseudo-fs');
              if (fsBtn) fsBtn.setAttribute('aria-pressed', 'true');
            });
          }
        } catch (e) {
          document.body.classList.add('is-pseudo-fs');
          if (fsBtn) fsBtn.setAttribute('aria-pressed', 'true');
        }
      } else {
        document.body.classList.add('is-pseudo-fs');
        if (fsBtn) fsBtn.setAttribute('aria-pressed', 'true');
      }
      emitUiEvent('ui_fullscreen', { mode: req ? 'native' : 'viewport' });
    }

    if (thBtn) thBtn.addEventListener('click', toggleTheater);
    if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && document.body.classList.contains('is-pseudo-fs')) {
        exitPseudoFs();
      }
    });

    var trackLinks = document.querySelectorAll('[data-track-click]');
    for (var i = 0; i < trackLinks.length; i++) {
      (function (el) {
        el.addEventListener('click', function () {
          emitUiEvent('outbound_click', {
            target: el.getAttribute('data-track-click'),
            href: el.getAttribute('href') || ''
          });
        });
      })(trackLinks[i]);
    }
  }

  function initMonsterPoll() {
    var box = document.getElementById('monster-poll-box');
    if (!box) return;

    var baseVotes = {
      mirror_mimic: 41,
      drawbridge_lever: 34,
      blight_bell: 29,
      siege_ram: 24
    };
    var picked = null;
    try {
      picked = sessionStorage.getItem('ck_monster_vote');
    } catch (e) {}

    var statusEl = document.getElementById('poll-status-msg');
    var buttons = box.querySelectorAll('[data-monster-id]');

    function renderPoll() {
      var total = 0;
      var k;
      for (k in baseVotes) {
        if (Object.prototype.hasOwnProperty.call(baseVotes, k)) {
          total += baseVotes[k] + (picked === k ? 1 : 0);
        }
      }
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        var id = btn.getAttribute('data-monster-id');
        var count = (baseVotes[id] || 15) + (picked === id ? 1 : 0);
        var pct = total > 0 ? Math.round((count / total) * 100) : 25;
        btn.classList.toggle('is-picked', picked === id);
        var pctEl = btn.querySelector('.poll-pct');
        if (pctEl) {
          pctEl.textContent = pct + '% (' + count + ')';
        }
      }
    }

    for (var j = 0; j < buttons.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-monster-id');
          var label = btn.getAttribute('data-monster-label') || id;
          picked = id;
          try {
            sessionStorage.setItem('ck_monster_vote', id);
          } catch (e) {}
          renderPoll();
          if (statusEl) {
            statusEl.textContent = 'Vote recorded for "' + label + '"! Have an even wilder mechanic? Drop it in our itch.io / Reddit devlog comments — top-voted designs ship in v1.5 Endless Mode.';
          }
          emitUiEvent('monster_vote', { monsterId: id, label: label });
        });
      })(buttons[j]);
    }

    renderPoll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      initStageControls();
      initMonsterPoll();
    });
  } else {
    initStageControls();
    initMonsterPoll();
  }
})();
