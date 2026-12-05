// ==UserScript==
// @name         Bypass VIP - Link4m Ultimate (Gzu Bypass)
// @namespace    http://tampermonkey.net/
// @version      4.5
// @author       Gzu Bypass
// @description  Tự động OCR ảnh, giải Widget API 2 bước, tự dán mã & lấy link đích trên mọi tên miền Link4m
// @match        *://link4m.com/*
// @match        *://*.link4m.com/*
// @match        *://link4m.net/*
// @match        *://*.link4m.net/*
// @match        *://link4m.org/*
// @match        *://*.link4m.org/*
// @match        *://link4m.co/*
// @match        *://*.link4m.co/*
// @match        *://s1.link4m.app/*
// @match        *://*.link4m.app/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_openInTab
// @grant        GM_info
// @grant        unsafeWindow
// @connect      *
// @run-at       document-end
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  if (window.__BYPASS_VIP_V4_LOADED) return;
  window.__BYPASS_VIP_V4_LOADED = true;

  /* =========================================================================
   * 🔑 CẤU HÌNH API SERVER & THÔNG TIN TÁC GIẢ
   * ========================================================================= */
  var AUTHOR_NAME    = 'Gzu Bypass';
  var ZALO_CONTACT   = '0388420957';

  var WORKER_API_URL = 'https://late-pond-dd0a.trongbh21.workers.dev';

  var STORAGE_KEY          = 'l4m_trannam_saved_key';
  var STORAGE_KEY_CACHE    = 'l4m_gzu_license_cache';
  var STORAGE_CUSTOM_OCR   = 'l4m_custom_ocr_api_key';
  var STORAGE_AUTO_COPY    = 'l4m_gzu_auto_copy';
  var STORAGE_AUTO_OPEN    = 'l4m_gzu_auto_open';
  var STORAGE_HISTORY      = 'l4m_gzu_history';
  /* ========================================================================= */

  var pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  var MAX_RETRY = 5,
      MAX_HISTORY = 10,
      WRAPPER_TIMEOUT = 60000,
      GUIDE_TIMEOUT = 10000,
      LOAD_TIMEOUT = 30000,
      REQ_TIMEOUT = 25000,
      CAPTCHA_TIMEOUT = 300000,
      WAIT_EXTRA_BUFFER_MS = 250,
      DEFAULT_API_HOST = 'https://s1.link4m.app',
      SCRIPT_VER = '4.5';

  try {
    var gmInfo = typeof GM_info !== 'undefined' ? GM_info : (typeof GM !== 'undefined' && GM && GM.info ? GM.info : null),
        ver = gmInfo && gmInfo.script ? gmInfo.script.version : '';
    if (typeof ver === 'string' && ver) SCRIPT_VER = ver;
  } catch (e) {}

  var initialUrl = '',
      currentTargetUrl = '',
      blockedTaskUrl = '',
      needGoogleRef = false,
      isRunning = false,
      isOcrRunning = false,
      isReady = false,
      isLicenseValid = false,
      activeLicenseInfo = null,
      unlockResolvers = [];

  /* ================= LƯU TRỮ DÙNG CHUNG (GM + LOCALSTORAGE) ================= */
  function readStore(key, fallback) {
    var val = null;
    try {
      if (typeof GM_getValue === 'function') val = GM_getValue(key, null);
    } catch (e) {}
    if (val === null || val === undefined || val === '') {
      try { val = localStorage.getItem(key); } catch (e) {}
    }
    return (val === null || val === undefined || val === '') ? fallback : val;
  }

  function writeStore(key, val) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, val);
    } catch (e) {}
    try { localStorage.setItem(key, String(val)); } catch (e) {}
  }

  function readJsonStore(key, fallback) {
    var raw = readStore(key, '');
    if (!raw) return fallback;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  function writeJsonStore(key, obj) {
    writeStore(key, JSON.stringify(obj));
  }

  function readBoolStore(key, defaultVal) {
    var v = readStore(key, '');
    if (v === '' || v === null || v === undefined) return !!defaultVal;
    return v === true || String(v).toLowerCase() === 'true' || String(v) === '1';
  }

  /* ================= LỊCH SỬ LINK ĐÃ GIẢI ================= */
  function getHistoryList() {
    var list = readJsonStore(STORAGE_HISTORY, []);
    return Array.isArray(list) ? list : [];
  }

  function saveHistoryItem(url) {
    if (!url) return;
    var list = getHistoryList().filter(function (item) {
      return item && item.url && item.url !== url;
    });
    list.unshift({ url: url, ts: Date.now() });
    if (list.length > MAX_HISTORY) list = list.slice(0, MAX_HISTORY);
    writeJsonStore(STORAGE_HISTORY, list);
    renderHistory();
  }

  function clearHistoryList() {
    writeJsonStore(STORAGE_HISTORY, []);
    renderHistory();
  }

  function formatShortTime(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ================= HỆ THỐNG XÁC THỰC KEY QUA CLOUDFLARE WORKER ================= */
  function formatRemainingTime(ms) {
    if (ms <= 0) return 'Đã hết hạn';
    var totalMin = Math.floor(ms / 60000);
    var d = Math.floor(totalMin / 1440);
    var h = Math.floor((totalMin % 1440) / 60);
    var m = totalMin % 60;
    if (d > 0) return d + ' ngày ' + h + ' giờ';
    if (h > 0) return h + ' giờ ' + m + ' phút';
    return Math.max(1, m) + ' phút';
  }

  function readSavedKey() {
    return String(readStore(STORAGE_KEY, '')).trim();
  }

  function saveValidKey(k) {
    writeStore(STORAGE_KEY, k);
    if (!k) writeStore(STORAGE_KEY_CACHE, '');
  }

  async function verifyKeyWithServer(rawKey) {
    var input = String(rawKey || '').trim().toUpperCase();
    if (!input) {
      return { ok: false, msg: 'Vui lòng nhập Key để mở khóa!' };
    }

    var baseUrl = String(WORKER_API_URL || '').replace(/\/+$/, '');
    if (!baseUrl || baseUrl.indexOf('your-subdomain.workers.dev') !== -1) {
      return { ok: false, msg: 'Chưa cấu hình WORKER_API_URL trong code script!' };
    }

    try {
      var res = await httpRequest(baseUrl + '/verify?key=' + encodeURIComponent(input), {
        method: 'GET',
        timeout: 12000,
        headers: { 'accept': 'application/json' }
      });

      var data = JSON.parse((res && res.responseText) || '{}');
      if (data && data.ok) {
        var info = {
          ok: true,
          key: input,
          permanent: !!data.permanent,
          expireAt: data.expireAt || 0,
          label: data.label || (data.permanent ? 'VIP Vĩnh viễn' : 'Đã kích hoạt'),
          verifiedAt: Date.now()
        };
        writeJsonStore(STORAGE_KEY_CACHE, info);
        return info;
      }

      // Key không hợp lệ / hết hạn / bị thu hồi -> xóa cache ngay
      writeStore(STORAGE_KEY_CACHE, '');
      return {
        ok: false,
        msg: (data && data.msg) || 'Key không hợp lệ! Liên hệ Zalo ' + ZALO_CONTACT + ' để mua Key.'
      };
    } catch (err) {
      // Dự phòng nếu server tạm thời gián đoạn mạng (dùng cache tối đa 15 phút nếu key chưa hết hạn)
      var cached = readJsonStore(STORAGE_KEY_CACHE, null);
      if (cached && cached.ok && cached.key === input && (Date.now() - (cached.verifiedAt || 0)) < 15 * 60000) {
        if (cached.permanent || (cached.expireAt && cached.expireAt > Date.now())) {
          return {
            ok: true,
            key: input,
            permanent: cached.permanent,
            expireAt: cached.expireAt,
            label: cached.permanent ? 'VIP Vĩnh viễn' : ('Còn ' + formatRemainingTime(cached.expireAt - Date.now()))
          };
        }
      }
      return {
        ok: false,
        msg: 'Không thể kết nối máy chủ kiểm tra Key (' + formatErr(err) + ')'
      };
    }
  }

  function applyLicenseState(unlocked, info) {
    isLicenseValid = !!unlocked;
    activeLicenseInfo = info || null;
    if (ui.keygate) ui.keygate.style.display = isLicenseValid ? 'none' : 'flex';
    if (ui.iform) ui.iform.style.display = isLicenseValid ? 'flex' : 'none';
    if (ui.optsRow) ui.optsRow.style.display = isLicenseValid ? 'flex' : 'none';
    if (ui.resetKeyBtn) ui.resetKeyBtn.style.display = isLicenseValid ? 'inline-block' : 'none';
    if (ui.keyBadge) {
      if (isLicenseValid && activeLicenseInfo && activeLicenseInfo.label) {
        ui.keyBadge.textContent = activeLicenseInfo.label;
        ui.keyBadge.style.display = 'inline-flex';
      } else {
        ui.keyBadge.style.display = 'none';
      }
    }
    syncControls();
    renderHistory();
    if (isLicenseValid) {
      while (unlockResolvers.length > 0) {
        var fn = unlockResolvers.shift();
        try { fn(); } catch (e) {}
      }
    }
  }

  function waitForKeyUnlock() {
    if (isLicenseValid) return Promise.resolve();
    return new Promise(function (resolve) {
      unlockResolvers.push(resolve);
    });
  }

  function trunc(str, len) {
    if (!str) return '';
    str = String(str);
    len = len || 80;
    return str.length > len ? str.slice(0, len) + '…' : str;
  }

  function formatErr(err) {
    if (err === null || err === undefined) return '';
    if (typeof err === 'string') return err === '[object Object]' ? 'lỗi không xác định' : err;
    if (typeof err.message === 'string' && err.message) return err.message;
    if (typeof err === 'object') {
      var parts = [];
      if (err.status && err.status !== 0) parts.push('HTTP ' + err.status);
      if (typeof err.error === 'string' && err.error && err.error.toLowerCase() !== 'error') parts.push(err.error);
      if (err.statusText && String(err.statusText).toLowerCase() !== 'error') parts.push(String(err.statusText));
      if (!parts.length && err.status === 0) parts.push('lỗi mạng');
      if (!parts.length && err.responseText) parts.push(trunc(String(err.responseText), 100));
      if (!parts.length) {
        try {
          var s = JSON.stringify(err);
          if (s && s.length > 2) parts.push(trunc(s, 120));
        } catch (e) {}
      }
      if (parts.length) return parts.join(' · ');
    }
    var raw = String(err);
    return raw === '[object Object]' ? 'lỗi không xác định' : trunc(raw, 120);
  }

  var ui = {
    root: null, panel: null, fab: null, status: null, statusText: null,
    spin: null, input: null, go: null, urlwrap: null,
    open: true, result: null, rurl: null, rCopy: null,
    rOpen: null, cdfill: null, notice: null, iform: null,
    keygate: null, keyInput: null, keyBtn: null, keyMsg: null,
    copyZaloBtn: null, resetKeyBtn: null, keyBadge: null,
    codeBox: null, codeVal: null, copyCodeBtn: null,
    cfBox: null, openTaskBtn: null,
    optsRow: null, autoCopyChk: null, autoOpenChk: null,
    histWrap: null, histToggle: null, histCount: null, histBody: null,
    histList: null, histClear: null, histOpen: false
  },
  statusMsg = 'Đang khởi tạo…',
  statusType = '',
  showSpin = true,
  timers = {},
  timerSeq = 0,
  statusTicker = null;

  function startStatusTicker() {
    if (statusTicker) return;
    statusTicker = setInterval(renderStatus, 200);
  }

  function stopStatusTicker() {
    if (!statusTicker) return;
    clearInterval(statusTicker);
    statusTicker = null;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
    });
  }

  function clampHostPosition() {
    if (!ui.root) return;
    if (ui.root.style.left === '' && ui.root.style.top === '') return;
    var rect = ui.root.getBoundingClientRect();
    var maxLeft = Math.max(4, window.innerWidth - rect.width - 4);
    var maxTop = Math.max(4, window.innerHeight - rect.height - 4);
    var left = Math.min(Math.max(4, parseFloat(ui.root.style.left) || 0), maxLeft);
    var top = Math.min(Math.max(4, parseFloat(ui.root.style.top) || 0), maxTop);
    ui.root.style.left = left + 'px';
    ui.root.style.top = top + 'px';
  }

  function renderHistory() {
    if (!ui.histWrap || !ui.histList || !ui.histCount) return;
    var list = getHistoryList();
    if (!isLicenseValid || list.length === 0) {
      ui.histWrap.style.display = 'none';
      return;
    }
    ui.histWrap.style.display = 'block';
    ui.histCount.textContent = String(list.length);
    if (ui.histBody) ui.histBody.style.display = ui.histOpen ? 'flex' : 'none';
    if (ui.histToggle) {
      ui.histToggle.setAttribute('data-open', ui.histOpen ? '1' : '0');
    }

    ui.histList.innerHTML = '';
    for (var i = 0; i < list.length; i++) {
      (function (entry) {
        var row = document.createElement('div');
        row.className = 'hitem';

        var meta = document.createElement('div');
        meta.className = 'hmeta';
        var uText = document.createElement('span');
        uText.className = 'hurl';
        uText.title = entry.url;
        uText.textContent = entry.url.replace(/^https?:\/\//i, '');
        var tText = document.createElement('span');
        tText.className = 'htime';
        tText.textContent = formatShortTime(entry.ts || Date.now());
        meta.appendChild(uText);
        meta.appendChild(tText);

        var btns = document.createElement('div');
        btns.className = 'hbtns';
        var bCopy = document.createElement('button');
        bCopy.type = 'button';
        bCopy.className = 'hbtn';
        bCopy.title = 'Copy URL';
        bCopy.textContent = '⧉';
        bCopy.addEventListener('click', function () { copyText(entry.url); });

        var bOpen = document.createElement('button');
        bOpen.type = 'button';
        bOpen.className = 'hbtn';
        bOpen.title = 'Mở URL';
        bOpen.textContent = '↗';
        bOpen.addEventListener('click', function () { openUrlSafely(entry.url); });

        btns.appendChild(bCopy);
        btns.appendChild(bOpen);
        row.appendChild(meta);
        row.appendChild(btns);
        ui.histList.appendChild(row);
      })(list[i]);
    }
  }

  function mountUI() {
    if (ui.root) return;
    var host = document.createElement('div');
    host.id = 'bypass-vip-host';
    host.style.cssText = 'position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:2147483647;';
    var shadow = host.attachShadow({ mode: 'open' });

    var css = `
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.glass-shell {
  position: relative;
  padding: 1px;
  border-radius: 28px;
  background: linear-gradient(
    145deg,
    rgba(255, 255, 255, 0.56) 0%,
    rgba(255, 255, 255, 0.14) 36%,
    rgba(130, 212, 255, 0.24) 68%,
    rgba(255, 255, 255, 0.42) 100%
  );
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.48),
    0 6px 20px rgba(0, 0, 0, 0.25),
    inset 0 1px 1px rgba(255, 255, 255, 0.5);
  animation: lg-pop .3s cubic-bezier(.22, 1, .36, 1);
}
.panel {
  position: relative;
  width: min(378px, calc(100vw - 28px));
  max-height: calc(100vh - 28px);
  overflow-y: auto;
  border-radius: 27px;
  color: rgba(248, 251, 255, 0.96);
  line-height: 1.48;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.24) transparent;
  background:
    radial-gradient(125% 75% at 8% 0%, rgba(165, 224, 255, 0.20) 0%, transparent 56%),
    radial-gradient(95% 65% at 95% 100%, rgba(132, 168, 255, 0.16) 0%, transparent 56%),
    rgba(18, 24, 36, 0.62);
  backdrop-filter: blur(30px) saturate(195%);
  -webkit-backdrop-filter: blur(30px) saturate(195%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.36),
    inset 0 -1px 0 rgba(255, 255, 255, 0.08);
}
.panel::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 27px;
  background: linear-gradient(
    125deg,
    rgba(255, 255, 255, 0.16) 0%,
    rgba(255, 255, 255, 0.03) 26%,
    transparent 52%
  );
  pointer-events: none;
  z-index: 0;
}
.panel > * { position: relative; z-index: 1; }

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 13px 15px 11px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.10), rgba(255, 255, 255, 0.01));
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.head:active { cursor: grabbing; }
.titlewrap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.title {
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.2px;
  color: #ffffff;
  text-shadow: 0 1px 10px rgba(145, 220, 255, 0.35);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.author {
  font-size: 11px;
  font-weight: 500;
  color: rgba(220, 238, 255, 0.72);
  letter-spacing: 0.1px;
}
.ver {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.3px;
  color: rgba(240, 248, 255, 0.9);
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.25);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  padding: 3px 8px;
  border-radius: 999px;
}
.kbadge {
  flex: none;
  align-items: center;
  font-size: 10px;
  font-weight: 600;
  color: #a7f3d0;
  background: rgba(52, 211, 153, 0.16);
  border: 1px solid rgba(167, 243, 208, 0.36);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  padding: 3px 8px;
  border-radius: 999px;
}
.min {
  flex: none;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.24);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  border-radius: 999px;
  color: rgba(255, 255, 255, 0.88);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  transition: transform .15s ease, background .15s ease;
}
.min:hover { background: rgba(255, 255, 255, 0.22); }
.min:active { transform: scale(.92); }

.status {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 15px;
  font-size: 13px;
  color: rgba(235, 244, 255, 0.88);
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
}
#statusText {
  flex: 1;
  min-width: 0;
  word-break: break-word;
  line-height: 1.45;
  font-weight: 500;
  transition: color .18s ease;
}
.stx.ok { color: #86efac; }
.stx.err { color: #fca5a5; }
.stx.warn { color: #fde68a; }
.stx.info { color: #93c5fd; }

.spin {
  display: none;
  width: 13px;
  height: 13px;
  flex: none;
  border: 2px solid rgba(255, 255, 255, 0.18);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: lg-rot .75s linear infinite;
}
.spin.on { display: inline-block; filter: drop-shadow(0 0 6px rgba(155, 225, 255, 0.7)); }
@keyframes lg-rot { to { transform: rotate(360deg) } }

.cdline {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 0;
  height: 2.5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  pointer-events: none;
}
.cdline i {
  display: block;
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(125, 211, 252, 0.9), rgba(255, 255, 255, 0.95));
  box-shadow: 0 0 10px rgba(147, 215, 255, 0.7);
  transition: width .2s linear;
}

.cd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 6px;
  padding: 3px 10px 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.28);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  color: #ffffff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.cd .cddot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #7dd3fc;
  box-shadow: 0 0 8px rgba(125, 211, 252, 0.95);
  animation: lg-pulse 1.1s ease-in-out infinite;
}
@keyframes lg-pulse { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: .45; transform: scale(.78) } }
.cd.urgent {
  background: rgba(248, 113, 113, 0.22);
  border-color: rgba(252, 165, 165, 0.48);
  color: #fee2e2;
}
.cd.urgent .cddot { background: #fca5a5; box-shadow: 0 0 8px rgba(252, 165, 165, 0.9); }

.notice, .codebox, .cfbox {
  display: none;
  margin: 10px 14px 0;
  padding: 10px 12px;
  border-radius: 16px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.notice {
  justify-content: flex-start;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(186, 230, 253, 0.34);
}
.notice.on { display: flex; animation: lg-in .22s ease; }
.nico {
  flex: none;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  border: 1px solid rgba(255, 255, 255, 0.25);
}
.ntx { min-width: 0; font-size: 12.5px; font-weight: 600; color: #e0f2fe; }

.codebox {
  background: rgba(52, 211, 153, 0.14);
  border: 1px solid rgba(167, 243, 208, 0.36);
  font-size: 12.5px;
}
.codebox.on { display: flex; animation: lg-in .22s ease; }
.codeval {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13.5px;
  font-weight: 700;
  color: #6ee7b7;
}

.cfbox {
  background: rgba(251, 191, 36, 0.15);
  border: 1px solid rgba(253, 230, 138, 0.36);
  font-size: 12px;
  color: #fef3c7;
}
.cfbox.on { display: flex; animation: lg-in .22s ease; }

.keygate { padding: 13px 14px 12px; display: flex; flex-direction: column; gap: 10px; }
.kbox {
  padding: 11px 13px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.20);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24);
  font-size: 12.5px;
  color: rgba(241, 245, 249, 0.9);
  line-height: 1.5;
}
.kbox strong { color: #ffffff; }
.zalo-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
}
.zalo-num {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
  color: #bae6fd;
  font-size: 12.5px;
}
.zcopy {
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.30);
  background: rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background .15s ease, transform .12s ease;
}
.zcopy:hover { background: rgba(255, 255, 255, 0.26); }
.zcopy:active { transform: scale(.96); }
.kmsg { font-size: 12px; font-weight: 500; color: #fca5a5; min-height: 16px; padding: 0 4px; }

.inputrow { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 8px; }
.urlwrap {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(0, 0, 0, 0.24);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.28), 0 1px 0 rgba(255, 255, 255, 0.10);
  border-radius: 16px;
  padding: 0 13px;
  transition: border-color .18s ease, background .18s ease, box-shadow .18s ease;
}
.urlwrap:focus-within {
  background: rgba(0, 0, 0, 0.32);
  border-color: rgba(186, 230, 253, 0.62);
  box-shadow: 0 0 0 3px rgba(125, 211, 252, 0.22), inset 0 1px 2px rgba(0, 0, 0, 0.25);
}
.uic { flex: none; font-size: 13px; opacity: .75; }
.url {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  color: #ffffff;
  padding: 11px 0;
  font-size: 13.5px;
}
.url::placeholder { color: rgba(226, 236, 248, 0.45); }
.url:disabled { opacity: .45; }

.go {
  width: 100%;
  min-height: 43px;
  border: 1px solid rgba(255, 255, 255, 0.42);
  border-radius: 999px;
  cursor: pointer;
  background: linear-gradient(180deg, rgba(125, 211, 252, 0.88), rgba(56, 189, 248, 0.78));
  color: #061424;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.1px;
  box-shadow:
    0 8px 22px rgba(56, 189, 248, 0.30),
    inset 0 1px 0 rgba(255, 255, 255, 0.65);
  transition: transform .14s ease, filter .16s ease, box-shadow .16s ease, opacity .16s ease;
}
.go:hover:not(:disabled) {
  filter: brightness(1.06);
  box-shadow: 0 10px 26px rgba(56, 189, 248, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.72);
}
.go:active:not(:disabled) { transform: scale(.98); }
.go:disabled { opacity: .42; cursor: not-allowed; box-shadow: none; }

.opts { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 14px 10px; }
.opt {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 1;
  padding: 7px 10px;
  border-radius: 14px;
  font-size: 12px;
  font-weight: 500;
  color: rgba(240, 247, 255, 0.9);
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
  transition: background .16s ease, border-color .16s ease;
}
.opt:hover { background: rgba(255, 255, 255, 0.13); border-color: rgba(255, 255, 255, 0.28); }
.opt input[type="checkbox"] {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  border: 1px solid rgba(255, 255, 255, 0.24);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.30);
  cursor: pointer;
  flex: none;
  transition: background .22s ease, border-color .22s ease, box-shadow .22s ease;
}
.opt input[type="checkbox"]::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: linear-gradient(180deg, #ffffff, #e6eff8);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transition: transform .22s cubic-bezier(.34, 1.4, .64, 1);
}
.opt input[type="checkbox"]:checked {
  background: linear-gradient(135deg, rgba(52, 211, 153, 0.92), rgba(16, 185, 129, 0.92));
  border-color: rgba(167, 243, 208, 0.65);
  box-shadow: 0 0 12px rgba(52, 211, 153, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.42);
}
.opt input[type="checkbox"]:checked::after { transform: translateX(14px); }

.result {
  margin: 0 14px 10px;
  display: none;
  border-radius: 20px;
  overflow: hidden;
  background: rgba(52, 211, 153, 0.14);
  border: 1px solid rgba(167, 243, 208, 0.34);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28);
}
.result.on { display: block; animation: lg-in .22s ease; }
.rtag {
  padding: 10px 13px 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #a7f3d0;
}
.rurl {
  margin: 8px 11px 0;
  padding: 9px 11px;
  background: rgba(0, 0, 0, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 13px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  color: #ecfdf5;
  word-break: break-all;
  max-height: 80px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(167, 243, 208, 0.35) transparent;
}
.rbtns { display: flex; gap: 8px; padding: 10px 11px 11px; }
.rbtn {
  flex: 1;
  min-height: 40px;
  border-radius: 999px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 700;
  transition: transform .13s ease, filter .15s ease, background .15s ease;
}
.rbtn:active { transform: scale(.97); }
.rbtn.copy {
  border: 1px solid rgba(255, 255, 255, 0.42);
  background: linear-gradient(180deg, rgba(110, 231, 183, 0.92), rgba(52, 211, 153, 0.84));
  color: #042015;
  box-shadow: 0 6px 16px rgba(52, 211, 153, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.rbtn.copy:hover { filter: brightness(1.06); }
.rbtn.open {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.28);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.26);
}
.rbtn.open:hover { background: rgba(255, 255, 255, 0.22); }

.hist {
  margin: 0 14px 10px;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.06);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
  overflow: hidden;
}
.hhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 9px 12px;
  background: transparent;
  border: none;
  color: rgba(240, 248, 255, 0.9);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
  transition: background .15s ease;
}
.hhead:hover { background: rgba(255, 255, 255, 0.06); }
.hbadge {
  display: inline-block;
  margin-left: 5px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  background: rgba(255, 255, 255, 0.18);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #ffffff;
}
.hbody {
  display: none;
  flex-direction: column;
  gap: 6px;
  padding: 0 10px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.10);
}
.hlist {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 136px;
  overflow-y: auto;
  padding-top: 8px;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
}
.hitem {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 9px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.20);
  border: 1px solid rgba(255, 255, 255, 0.10);
}
.hmeta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.hurl {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #f1f5f9;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.htime { font-size: 10px; color: rgba(203, 213, 225, 0.65); }
.hbtns { display: flex; gap: 5px; flex: none; }
.hbtn {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.14);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background .14s ease, transform .12s ease;
}
.hbtn:hover { background: rgba(255, 255, 255, 0.26); }
.hbtn:active { transform: scale(.92); }
.hclear {
  align-self: flex-end;
  background: none;
  border: none;
  color: #fca5a5;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 4px;
}
.hclear:hover { text-decoration: underline; }

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 15px 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.10);
  background: rgba(255, 255, 255, 0.02);
  font-size: 11.5px;
  color: rgba(226, 236, 248, 0.72);
}
.foot span { white-space: nowrap; }
.foot strong { color: #ffffff; font-weight: 600; }
.resetkey {
  flex: none;
  white-space: nowrap;
  background: rgba(255, 255, 255, 0.10);
  border: 1px solid rgba(255, 255, 255, 0.20);
  border-radius: 999px;
  padding: 2px 9px;
  color: #fde68a;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background .15s ease;
}
.resetkey:hover { background: rgba(255, 255, 255, 0.20); }

@keyframes lg-in { from { opacity: 0; transform: translateY(5px) } to { opacity: 1; transform: none } }
@keyframes lg-pop { from { opacity: 0; transform: translateY(12px) scale(.96) } to { opacity: 1; transform: none } }

.fab {
  width: 54px;
  height: 54px;
  border-radius: 50%;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.44);
  background:
    radial-gradient(110% 90% at 25% 15%, rgba(186, 230, 253, 0.35), transparent 60%),
    rgba(20, 28, 42, 0.62);
  backdrop-filter: blur(24px) saturate(190%);
  -webkit-backdrop-filter: blur(24px) saturate(190%);
  color: #ffffff;
  font-size: 20px;
  text-shadow: 0 0 12px rgba(125, 211, 252, 0.8);
  box-shadow:
    0 14px 34px rgba(0, 0, 0, 0.45),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.55),
    inset 0 -1px 1px rgba(255, 255, 255, 0.15);
  animation: lg-pop .24s cubic-bezier(.22, 1, .36, 1);
  transition: transform .16s ease, filter .16s ease;
}
.fab:hover { filter: brightness(1.12); transform: translateY(-1px); }
.fab:active { transform: scale(.92); }
    `;

    shadow.innerHTML =
      '<style>' + css + '</style>' +
      '<div class="glass-shell" id="rwrap">' +
        '<div class="panel" id="panel">' +
          '<div class="head" id="panelHead" title="Nhấn giữ để kéo vị trí">' +
            '<div class="titlewrap">' +
              '<span class="title">⚡ BYPASS VIP</span>' +
              '<span class="author">Tác giả: ' + escapeHtml(AUTHOR_NAME) + '</span>' +
            '</div>' +
            '<span class="kbadge" id="keyBadge" style="display:none"></span>' +
            '<span class="ver">v' + SCRIPT_VER + '</span>' +
            '<button class="min" id="btnMin" title="Thu nhỏ">−</button>' +
          '</div>' +
          '<div class="status" id="status">' +
            '<span class="spin on" id="spin"></span>' +
            '<span id="statusText">Đang khởi tạo…</span>' +
            '<span class="cdline" id="cdline"><i id="cdfill"></i></span>' +
          '</div>' +
          '<div class="notice" id="notice">' +
            '<span class="nico">🔓</span>' +
            '<span class="ntx">Hãy tick xác minh reCaptcha…</span>' +
          '</div>' +
          '<div class="codebox" id="codeBox">' +
            '<span>Mã đã dán: <span class="codeval" id="codeVal"></span></span>' +
            '<button type="button" class="zcopy" id="btnCopyCode">Copy mã</button>' +
          '</div>' +
          '<div class="cfbox" id="cfBox">' +
            '<span>🛡️ Site đích bật Cloudflare/403</span>' +
            '<button type="button" class="zcopy" id="btnOpenTask">🌐 Mở trang nhiệm vụ</button>' +
          '</div>' +
          '<div class="keygate" id="keygate">' +
            '<div class="kbox">' +
              '🔐 Tool yêu cầu <strong>Key kích hoạt</strong> để sử dụng.<br>' +
              'Liên hệ Admin <strong>' + escapeHtml(AUTHOR_NAME) + '</strong> để mua Key qua Zalo:' +
              '<div class="zalo-row">' +
                '<span class="zalo-num">Zalo: ' + escapeHtml(ZALO_CONTACT) + '</span>' +
                '<button type="button" class="zcopy" id="btnCopyZalo">Copy Zalo</button>' +
              '</div>' +
            '</div>' +
            '<div class="urlwrap">' +
              '<span class="uic">🔑</span>' +
              '<input class="url" id="keyInput" type="text" autocomplete="off" spellcheck="false" placeholder="Nhập Key kích hoạt...">' +
            '</div>' +
            '<div class="kmsg" id="keyMsg"></div>' +
            '<button class="go" id="keyBtn" type="button">Mở khóa Tool</button>' +
          '</div>' +
          '<form class="inputrow" id="iform" novalidate style="display:none">' +
            '<div class="urlwrap" id="urlwrap">' +
              '<span class="uic">🔗</span>' +
              '<input class="url" id="url" type="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Nhập URL nhiệm vụ (vd: example.com)" disabled>' +
            '</div>' +
            '<button class="go" id="go" type="submit" disabled>Bắt đầu</button>' +
          '</form>' +
          '<div class="opts" id="optsRow" style="display:none">' +
            '<label class="opt" title="Tự động copy URL đích ngay khi giải xong">' +
              '<span>Tự copy URL</span>' +
              '<input type="checkbox" id="chkAutoCopy">' +
            '</label>' +
            '<label class="opt" title="Tự động mở URL đích sang tab mới ngay khi giải xong">' +
              '<span>Tự mở URL</span>' +
              '<input type="checkbox" id="chkAutoOpen">' +
            '</label>' +
          '</div>' +
          '<div class="result" id="result">' +
            '<div class="rtag">✓ URL đích của bạn</div>' +
            '<div class="rurl" id="rurl"></div>' +
            '<div class="rbtns">' +
              '<button class="rbtn copy" id="rCopy">⧉ Copy URL</button>' +
              '<button class="rbtn open" id="rOpen">↗ Mở URL</button>' +
            '</div>' +
          '</div>' +
          '<div class="hist" id="histWrap" style="display:none">' +
            '<button type="button" class="hhead" id="histToggle">' +
              '<span>📜 Lịch sử vừa giải <span class="hbadge" id="histCount">0</span></span>' +
              '<span>▾</span>' +
            '</button>' +
            '<div class="hbody" id="histBody">' +
              '<div class="hlist" id="histList"></div>' +
              '<button type="button" class="hclear" id="histClear">Xóa lịch sử</button>' +
            '</div>' +
          '</div>' +
          '<div class="foot">' +
            '<span>Tác giả: <strong>' + escapeHtml(AUTHOR_NAME) + '</strong></span>' +
            '<span>Zalo: <strong>' + escapeHtml(ZALO_CONTACT) + '</strong></span>' +
            '<button type="button" class="resetkey" id="btnResetKey" style="display:none">Đổi key</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<button class="fab" id="fab" title="Mở Bypass vip" aria-label="Mở Bypass vip">⚡</button>';

    (document.body || document.documentElement).appendChild(host);

    ui.root = host;
    ui.panel = shadow.getElementById('rwrap');
    ui.fab = shadow.getElementById('fab');
    ui.status = shadow.getElementById('status');
    ui.statusText = shadow.getElementById('statusText');
    ui.spin = shadow.getElementById('spin');
    ui.input = shadow.getElementById('url');
    ui.go = shadow.getElementById('go');
    ui.urlwrap = shadow.getElementById('urlwrap');
    ui.result = shadow.getElementById('result');
    ui.cdfill = shadow.getElementById('cdfill');
    ui.notice = shadow.getElementById('notice');
    ui.rurl = shadow.getElementById('rurl');
    ui.rCopy = shadow.getElementById('rCopy');
    ui.rOpen = shadow.getElementById('rOpen');
    ui.iform = shadow.getElementById('iform');
    ui.keygate = shadow.getElementById('keygate');
    ui.keyInput = shadow.getElementById('keyInput');
    ui.keyBtn = shadow.getElementById('keyBtn');
    ui.keyMsg = shadow.getElementById('keyMsg');
    ui.copyZaloBtn = shadow.getElementById('btnCopyZalo');
    ui.resetKeyBtn = shadow.getElementById('btnResetKey');
    ui.keyBadge = shadow.getElementById('keyBadge');
    ui.codeBox = shadow.getElementById('codeBox');
    ui.codeVal = shadow.getElementById('codeVal');
    ui.copyCodeBtn = shadow.getElementById('btnCopyCode');
    ui.cfBox = shadow.getElementById('cfBox');
    ui.openTaskBtn = shadow.getElementById('btnOpenTask');
    ui.optsRow = shadow.getElementById('optsRow');
    ui.autoCopyChk = shadow.getElementById('chkAutoCopy');
    ui.autoOpenChk = shadow.getElementById('chkAutoOpen');
    ui.histWrap = shadow.getElementById('histWrap');
    ui.histToggle = shadow.getElementById('histToggle');
    ui.histCount = shadow.getElementById('histCount');
    ui.histBody = shadow.getElementById('histBody');
    ui.histList = shadow.getElementById('histList');
    ui.histClear = shadow.getElementById('histClear');

    ui.autoCopyChk.checked = readBoolStore(STORAGE_AUTO_COPY, true);
    ui.autoOpenChk.checked = readBoolStore(STORAGE_AUTO_OPEN, false);
    ui.autoCopyChk.addEventListener('change', function () {
      writeStore(STORAGE_AUTO_COPY, ui.autoCopyChk.checked ? '1' : '0');
    });
    ui.autoOpenChk.addEventListener('change', function () {
      writeStore(STORAGE_AUTO_OPEN, ui.autoOpenChk.checked ? '1' : '0');
    });

    ui.histToggle.addEventListener('click', function () {
      ui.histOpen = !ui.histOpen;
      renderHistory();
      clampHostPosition();
    });
    ui.histClear.addEventListener('click', clearHistoryList);

    /* --- Kéo thả Panel --- */
    var headEl = shadow.getElementById('panelHead');
    var dragState = { active: false, startX: 0, startY: 0, origLeft: 0, origTop: 0 };

    function beginDrag(clientX, clientY, target) {
      if (target && target.closest && target.closest('button')) return false;
      var rect = host.getBoundingClientRect();
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      host.style.left = rect.left + 'px';
      host.style.top = rect.top + 'px';
      dragState.active = true;
      dragState.startX = clientX;
      dragState.startY = clientY;
      dragState.origLeft = rect.left;
      dragState.origTop = rect.top;
      return true;
    }

    function moveDrag(clientX, clientY) {
      if (!dragState.active) return;
      var dx = clientX - dragState.startX;
      var dy = clientY - dragState.startY;
      var rect = host.getBoundingClientRect();
      var maxLeft = Math.max(4, window.innerWidth - rect.width - 4);
      var maxTop = Math.max(4, window.innerHeight - rect.height - 4);
      host.style.left = Math.min(Math.max(4, dragState.origLeft + dx), maxLeft) + 'px';
      host.style.top = Math.min(Math.max(4, dragState.origTop + dy), maxTop) + 'px';
    }

    function endDrag() { dragState.active = false; }

    headEl.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (beginDrag(e.clientX, e.clientY, e.target)) e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (dragState.active) moveDrag(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', endDrag);

    headEl.addEventListener('touchstart', function (e) {
      if (!e.touches || !e.touches[0]) return;
      beginDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (!dragState.active || !e.touches || !e.touches[0]) return;
      e.preventDefault();
      moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    window.addEventListener('touchend', endDrag);
    window.addEventListener('touchcancel', endDrag);
    window.addEventListener('resize', clampHostPosition);

    shadow.getElementById('btnMin').addEventListener('click', function () { togglePanel(false); });
    ui.fab.addEventListener('click', function () { togglePanel(true); });

    async function handleActivateKey() {
      if (ui.keyBtn.disabled) return;
      ui.keyBtn.disabled = true;
      ui.keyBtn.textContent = 'Đang kiểm tra…';
      if (ui.keyMsg) ui.keyMsg.textContent = '';
      setStatus('Đang xác thực Key với máy chủ…', true, 'info');

      try {
        var res = await verifyKeyWithServer(ui.keyInput.value);
        if (!res.ok) {
          if (ui.keyMsg) ui.keyMsg.textContent = res.msg;
          setStatus('🔒 Key không hợp lệ', false, 'err');
          return;
        }
        saveValidKey(res.key);
        setStatus('✓ Mở khóa thành công! (' + res.label + ')', true, 'ok');
        applyLicenseState(true, res);
      } finally {
        ui.keyBtn.disabled = false;
        ui.keyBtn.textContent = 'Mở khóa Tool';
      }
    }

    ui.keyBtn.addEventListener('click', handleActivateKey);
    ui.keyInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        handleActivateKey();
      }
    });

    ui.copyZaloBtn.addEventListener('click', function () {
      copyText(ZALO_CONTACT);
      if (ui.keyMsg) {
        ui.keyMsg.style.color = '#86efac';
        ui.keyMsg.textContent = '✓ Đã copy Zalo: ' + ZALO_CONTACT;
        setTimeout(function () {
          if (ui.keyMsg) {
            ui.keyMsg.style.color = '#fca5a5';
            ui.keyMsg.textContent = '';
          }
        }, 2500);
      }
    });

    ui.copyCodeBtn.addEventListener('click', function () {
      if (ui.codeVal && ui.codeVal.textContent) {
        copyText(ui.codeVal.textContent);
      }
    });

    ui.openTaskBtn.addEventListener('click', function () {
      var target = blockedTaskUrl || currentTargetUrl || (ui.input ? ui.input.value.trim() : '');
      if (!target) return;
      if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
      openUrlSafely(target);
    });

    ui.resetKeyBtn.addEventListener('click', function () {
      saveValidKey('');
      if (ui.keyInput) ui.keyInput.value = '';
      applyLicenseState(false, null);
      setStatus('🔒 Đã khóa — nhập Key mới để tiếp tục', false, 'warn');
    });

    ui.iform.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!isLicenseValid) return;
      if (!ui.input.value.trim() && !isRunning && !isOcrRunning) {
        autoDiscoverAndSolve();
        return;
      }
      startBypass(ui.input.value);
    });

    ui.input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Enter' && e.keyCode !== 13) return;
      e.preventDefault();
      if (!isLicenseValid) return;
      startBypass(ui.input.value);
    });

    ui.rCopy.addEventListener('click', function () {
      if (ui.rurl.textContent) copyText(ui.rurl.textContent);
    });
    ui.rOpen.addEventListener('click', function () {
      var u = ui.rurl.textContent;
      if (u) openUrlSafely(u);
    });

    togglePanel(true);
    syncControls();
    renderHistory();
  }

  function togglePanel(show) {
    ui.open = !!show;
    if (ui.panel) ui.panel.style.display = ui.open ? '' : 'none';
    if (ui.fab) ui.fab.style.display = ui.open ? 'none' : '';
    clampHostPosition();
  }

  function setStatus(msg, spinning, type) {
    statusMsg = String(msg || '');
    statusType = type || '';
    if (typeof spinning === 'boolean') showSpin = spinning;
    renderStatus();
  }

  function renderStatus() {
    if (!ui.statusText) return;
    if (ui.spin) ui.spin.className = 'spin' + (showSpin ? ' on' : '');
    var now = Date.now(), active = null, hasTimers = false;
    for (var k in timers) {
      hasTimers = true;
      var item = timers[k];
      if (!active || item.end < active.end) active = item;
    }
    if (active) {
      startStatusTicker();
      var sec = Math.max(0, Math.ceil((active.end - now) / 1000)),
          fmt = sec >= 60 ? Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2) : sec + 's';
      ui.statusText.className = '';
      var html = (active.label ? escapeHtml(active.label) + ' ' : '') +
                 '<span class="cd' + (sec <= 10 ? ' urgent' : '') + '"><i class="cddot"></i>' + fmt + '</span>';
      if (ui.statusText.innerHTML !== html) ui.statusText.innerHTML = html;
      if (ui.cdfill) {
        var pct = active.dur ? Math.max(0, Math.min(100, (1 - (active.end - now) / active.dur) * 100)) : 0;
        ui.cdfill.style.width = pct + '%';
      }
    } else {
      if (!hasTimers) stopStatusTicker();
      if (ui.cdfill) ui.cdfill.style.width = '0%';
      ui.statusText.className = 'stx' + (statusType ? ' ' + statusType : '');
      ui.statusText.textContent = statusMsg;
    }
  }

  function showResult(url) {
    if (!ui.result || !ui.rurl) return;
    ui.rurl.textContent = url;
    ui.result.classList.add('on');
    clampHostPosition();
  }

  function hideResult() {
    if (ui.result) ui.result.classList.remove('on');
    if (ui.rurl) ui.rurl.textContent = '';
  }

  function showNotice() { if (ui.notice) ui.notice.classList.add('on'); }
  function hideNotice() { if (ui.notice) ui.notice.classList.remove('on'); }

  function showCfWarning(targetUrl) {
    blockedTaskUrl = targetUrl || currentTargetUrl || '';
    if (ui.cfBox) ui.cfBox.classList.add('on');
  }
  function hideCfWarning() {
    blockedTaskUrl = '';
    if (ui.cfBox) ui.cfBox.classList.remove('on');
  }

  function toggleForm(show) {
    if (ui.urlwrap) ui.urlwrap.style.display = show ? '' : 'none';
    if (ui.go) ui.go.style.display = show ? '' : 'none';
  }

  function syncControls() {
    if (!ui.input || !ui.go) return;
    var disabled = isRunning || isOcrRunning || !isReady || !isLicenseValid;
    ui.input.disabled = disabled;
    ui.go.disabled = disabled;
    ui.go.textContent = isRunning ? 'Đang chạy…' : (isOcrRunning ? 'Đang OCR…' : 'Bắt đầu');
  }

  function openUrlSafely(u) {
    if (!u) return;
    try {
      if (typeof GM_openInTab === 'function') {
        GM_openInTab(u, { active: true, insert: true });
        return;
      }
    } catch (e) {}
    try { window.open(u, '_blank', 'noopener'); } catch (e2) {}
  }

  function copyText(text, silent) {
    function done(ok) {
      if (!silent) {
        setStatus(ok ? '✓ Đã copy: ' + text : '✗ Copy thất bại', false, ok ? 'ok' : 'err');
      }
    }
    function fallback() {
      try {
        if (typeof GM_setClipboard === 'function') {
          GM_setClipboard(text);
          return done(true);
        }
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        done(ok);
      } catch (e) { done(false); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }

  /* ================= TỰ ĐIỀN MÃ & BẤM NÚT SUBMIT TRÊN TRANG ================= */
  function findCodeInputOnPage() {
    var inputs = document.querySelectorAll('input[type="text"], input:not([type])');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (inp.disabled || inp.readOnly) continue;
      if (inp.closest && inp.closest('#bypass-vip-host')) continue;
      var attr = ((inp.placeholder || '') + ' ' + (inp.name || '') + ' ' + (inp.id || '') + ' ' + (inp.className || '')).toLowerCase();
      if (attr.includes('mã') || attr.includes('code') || attr.includes('nhập') || attr.includes('password') || attr.includes('key')) {
        return inp;
      }
    }
    return null;
  }

  function fillCodeIntoPageInput(codeStr) {
    if (!codeStr) return;
    if (ui.codeBox && ui.codeVal) {
      ui.codeVal.textContent = codeStr;
      ui.codeBox.classList.add('on');
    }

    var inp = findCodeInputOnPage();
    if (inp) {
      inp.focus();
      var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      if (setter && setter.set) {
        setter.set.call(inp, codeStr);
      } else {
        inp.value = codeStr;
      }
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter', keyCode: 13 }));
    }
  }

  function autoClickPageSubmitButton() {
    var inp = findCodeInputOnPage();
    var scope = (inp && inp.form) ? inp.form : document;
    var candidates = scope.querySelectorAll('button, input[type="submit"], input[type="button"], a.btn, [role="button"]');
    var bestBtn = null;

    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.disabled) continue;
      if (el.closest && el.closest('#bypass-vip-host')) continue;
      var style = window.getComputedStyle(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;

      var txt = (el.innerText || el.textContent || el.value || el.id || el.className || '').trim().toLowerCase();
      if (/tiếp\s*tục|xác\s*nhận|lấy\s*link|get\s*link|continue|submit|verify|go-link|btn-submit/i.test(txt)) {
        bestBtn = el;
        break;
      }
    }

    if (!bestBtn && inp && inp.form) {
      bestBtn = inp.form.querySelector('button[type="submit"], input[type="submit"], button');
    }

    if (bestBtn) {
      try {
        bestBtn.click();
        return true;
      } catch (e) {}
    }
    if (inp && inp.form && typeof inp.form.submit === 'function') {
      try {
        inp.form.submit();
        return true;
      } catch (e) {}
    }
    return false;
  }

  /* ================= LÕI XỬ LÝ LINK4M, OCR & WIDGET API ================= */
  function normalizeInputUrl(raw) {
    var s = (raw || '').trim();
    if (!s) return { err: 'empty' };
    if (!/^[a-zA-Z][a-zA-Z0-9+.\-]*:\/\//.test(s)) s = 'https://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return { err: 'invalid' }; }
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname) return { err: 'invalid' };
    if (/link4m\./i.test(u.hostname)) return { err: 'link4m' };
    return { url: u.href };
  }

  function buildUrlCandidates(urlStr) {
    var list = [], seen = {};
    function push(u) {
      if (u && !seen[u]) {
        seen[u] = true;
        list.push(u);
      }
    }
    push(urlStr);
    try {
      var u = new URL(urlStr);
      var altProto = u.protocol === 'https:' ? 'http:' : 'https:';
      var uAlt = new URL(u.href);
      uAlt.protocol = altProto;
      push(uAlt.href);

      if (!/^www\./i.test(u.hostname)) {
        var uWwwHttps = new URL(u.href);
        uWwwHttps.protocol = 'https:';
        uWwwHttps.hostname = 'www.' + u.hostname;
        push(uWwwHttps.href);

        var uWwwHttp = new URL(u.href);
        uWwwHttp.protocol = 'http:';
        uWwwHttp.hostname = 'www.' + u.hostname;
        push(uWwwHttp.href);
      }
    } catch (e) {}
    return list;
  }

  function stripHtml(html) {
    if (!html) return '';
    html = String(html);
    if (/<[a-z][\s\S]*>/i.test(html)) {
      var d = document.createElement('div');
      d.innerHTML = html;
      return (d.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return html.trim();
  }

  function sleepWithCountdown(ms, label) {
    var tid = null;
    if (label) {
      tid = 'cd' + (++timerSeq);
      timers[tid] = { label: label, end: Date.now() + ms, dur: Math.max(1, ms) };
      renderStatus();
    }
    return new Promise(function (resolve) {
      var end = Date.now() + ms, done = false, timer = null;
      function finish() {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('focus', onVis);
        resolve();
      }
      function tick() {
        if (done) return;
        var rem = end - Date.now();
        if (rem <= 0) return finish();
        timer = setTimeout(tick, Math.min(rem, 200));
      }
      function onVis() {
        if (done || document.hidden) return;
        if (timer) { clearTimeout(timer); timer = null; }
        tick();
      }
      document.addEventListener('visibilitychange', onVis);
      window.addEventListener('focus', onVis);
      tick();
    }).then(function (res) {
      if (tid) {
        delete timers[tid];
        renderStatus();
      }
      return res;
    });
  }

  function waitOnline(timeoutMs) {
    if (navigator.onLine) return Promise.resolve();
    return new Promise(function (resolve) {
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        window.removeEventListener('online', finish);
        clearTimeout(t);
        resolve();
      }
      var t = setTimeout(finish, Math.max(1, timeoutMs || 0));
      window.addEventListener('online', finish);
    });
  }

  function getFullReferer() {
    if (currentTargetUrl) return currentTargetUrl;
    try { return new URL(initialUrl).origin + '/'; } catch (e) { return initialUrl; }
  }

  function getNavHeaders(customRef) {
    var h = {
      'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      'cache-control': 'no-cache',
      'pragma': 'no-cache',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': customRef ? 'cross-site' : 'none',
      'sec-fetch-user': '?1',
      'upgrade-insecure-requests': '1'
    };
    var ref = customRef !== undefined ? customRef : getFullReferer();
    if (ref) h['referer'] = ref;
    return h;
  }

  function getHeaders(customRef) {
    return {
      'accept': '*/*',
      'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      'cache-control': 'no-cache',
      'pragma': 'no-cache',
      'referer': customRef !== undefined ? customRef : getFullReferer()
    };
  }

  function postHeaders(customRef) {
    return {
      'accept': '*/*',
      'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      'cache-control': 'no-cache',
      'content-type': 'application/x-www-form-urlencoded',
      'pragma': 'no-cache',
      'referer': customRef !== undefined ? customRef : getFullReferer()
    };
  }

  function fetchFallback(opts) {
    return fetch(opts.url, {
      method: opts.method || 'GET',
      headers: opts.headers || {},
      body: opts.data,
      credentials: opts.withCredentials ? 'include' : 'omit'
    }).then(function (res) {
      if (opts.responseType === 'arraybuffer') {
        return res.arrayBuffer().then(function (buf) {
          return { status: res.status, response: buf, finalUrl: res.url || opts.url };
        });
      }
      return res.text().then(function (txt) {
        return { status: res.status, responseText: txt, finalUrl: res.url || opts.url };
      });
    });
  }

  function httpRequest(url, opts) {
    opts = Object.assign({}, opts);
    if (opts.method) opts.method = String(opts.method).toUpperCase();
    opts.url = url;
    if (opts.withCredentials === undefined) opts.withCredentials = false;
    if (opts.timeout === undefined) opts.timeout = REQ_TIMEOUT;

    function wrap(fn) {
      return new Promise(function (resolve, reject) {
        fn(Object.assign({}, opts, {
          onload: resolve,
          onerror: function (err) { reject(new Error(formatErr(err) || 'lỗi mạng')); },
          ontimeout: function () { reject(new Error('hết thời gian chờ (' + (opts.timeout / 1000) + 's)')); },
          onabort: function () { reject(new Error('request bị hủy')); }
        }));
      });
    }

    if (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function') {
      return wrap(function (cfg) {
        try {
          var p = GM.xmlHttpRequest(cfg);
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (e) { throw e; }
      });
    }
    if (typeof GM_xmlhttpRequest === 'function') {
      return wrap(function (cfg) { GM_xmlhttpRequest(cfg); });
    }
    return fetchFallback(opts);
  }

  /* ================= TẢI TRANG ĐÍCH & XỬ LÝ CLOUDFLARE / 403 ================= */
  function isCloudflareHtml(body, status) {
    if (!body) return status === 403 || status === 503;
    return /cf-browser-verification|challenge-platform|just a moment|attention required!\s*\|\s*cloudflare|enable javascript and cookies to continue/i.test(body);
  }

  async function fetchTargetPage(urlStr, refHeader, silent) {
    var candidates = buildUrlCandidates(urlStr),
        lastStatus = 0,
        lastErr = '',
        cfBlocked = false;

    for (var i = 0; i < candidates.length; i++) {
      var cand = candidates[i];
      if (i > 0 && !silent) {
        setStatus('Thử giao thức dự phòng (' + cand.replace(/^([a-z]+:\/\/[^\/]+).*$/, '$1') + ')…', true);
      }

      var credModes = [false, true];
      for (var cm = 0; cm < credModes.length; cm++) {
        try {
          var res = await httpRequest(cand, {
            method: 'GET',
            headers: getNavHeaders(refHeader),
            withCredentials: credModes[cm],
            timeout: 12000
          });
          if (res) {
            lastStatus = res.status || 0;
            var body = res.responseText || '';
            if (extractWidgets(body).length > 0) {
              return { ok: true, res: res, usedUrl: res.finalUrl || res.responseURL || cand };
            }
            if (isCloudflareHtml(body, lastStatus)) {
              cfBlocked = true;
              continue;
            }
            if (res.status >= 200 && res.status < 400 && body.length > 0) {
              return { ok: true, res: res, usedUrl: res.finalUrl || res.responseURL || cand };
            }
          }
        } catch (e) {
          lastErr = formatErr(e);
        }
      }
    }
    return { ok: false, status: lastStatus, err: lastErr, cfBlocked: cfBlocked };
  }

  var TLDS = [
    // Tên miền Việt Nam & quốc tế 2 cấp phổ biến
    'com.vn','net.vn','edu.vn','org.vn','gov.vn','info.vn','pro.vn','ac.vn','health.vn','name.vn','biz.vn','int.vn',
    'co.uk','org.uk','me.uk','net.uk','ac.uk','gov.uk','ltd.uk','plc.uk',
    'com.au','net.au','org.au','edu.au','gov.au','id.au','asn.au',
    'com.sg','edu.sg','gov.sg','net.sg','org.sg','per.sg',
    'com.my','net.my','org.my','edu.my','gov.my',
    'com.ph','net.ph','org.ph','edu.ph','gov.ph',
    'co.jp','ne.jp','or.jp','ac.jp','ad.jp','ed.jp','go.jp','gr.jp','lg.jp',
    'co.kr','ne.kr','or.kr','re.kr','pe.kr','go.kr','ac.kr',
    'co.id','web.id','sch.id','or.id','go.id','ac.id','biz.id','my.id',
    'co.th','in.th','ac.th','go.th','or.th','net.th',
    'com.br','net.br','org.br','gov.br','edu.br','art.br','blog.br','dev.br','app.br',
    'com.tw','org.tw','net.tw','edu.tw','gov.tw','idv.tw','game.tw','club.tw',
    'com.hk','org.hk','net.hk','edu.hk','gov.hk','idv.tw',
    'co.in','net.in','org.in','gen.in','firm.in','ind.in','ac.in','edu.in','res.in','gov.in',
    'com.mx','org.mx','net.mx','edu.mx','gob.mx',
    'com.ar','net.ar','org.ar','gob.ar','edu.ar',
    'com.tr','net.tr','org.tr','biz.tr','info.tr','web.tr','gen.tr',
    'com.ua','net.ua','org.ua','in.ua','co.ua','kiev.ua',
    'co.za','org.za','net.za','web.za','gov.za',
    'co.nz','net.nz','org.nz','govt.nz','ac.nz','geek.nz','kiwi.nz',

    // Toàn bộ đuôi 1 cấp (gTLD, nTLD, ccTLD) thông dụng & hay dùng làm site vệ tinh/SEO/Game/Blog
    'vn','com','net','org','edu','gov','mil','int','info','biz','name','pro','mobi','coop','aero','museum','jobs','travel','tel','cat','asia','post','xxx',
    'io','co','me','tv','cc','gg','ws','bz','nu','tk','ml','ga','cf','gq','to','sh','fm','am','ly','gl','vc','sc','lc','ag','ai','im','je','ac','cx','gs','ms','nf','pn','sx','tc','vg','ky','bm','gi','fk','fo','gl','li','lu','mc','sm','va','ad',
    'app','dev','web','site','online','store','shop','tech','blog','news','live','life','world','today','space','cloud','digital','media','network','systems','solutions','services','agency','studio','design','art','ink','wiki','page','press','report','review','reviews','guide','tips','help','support','center','zone','hub','link','click','lat','icu','fun','xyz','top','vip','win','work','club','lol','host','pw','uno','cfd','sbs','cyou','bond','rest','hair','skin','quest','boats','autos','yachts','bet','land','bid','trade','webcam','stream','download','racing','party','science','date','faith','loan','men','accountant','cricket','review','win',
    'game','games','play','casino','poker','bingo','lotto','slot','slots','betting','sport','sports','football','soccer','golf','tennis','run','fit','yoga','gym','health','care','clinic','dental','doctor','hospital','med','pharmacy','bio','organic','eco','green','earth','energy','solar',
    'academy','school','college','university','institute','courses','study','training','education','degree','mba','phd','science','research',
    'money','cash','coin','coins','crypto','token','finance','financial','fund','funds','capital','invest','investment','bank','banking','credit','loans','mortgage','insure','insurance','tax','accountants','trading','forex','exchange','markets','pay','wallet',
    'sale','deals','discount','coupons','promo','market','markets','shopping','boutique','fashion','style','clothing','shoes','watch','watches','jewelry','diamonds','luxury','gold','beauty','makeup','salon','spa','gifts','toys','florist','flowers','pet','pets','dog','cat','horse',
    'food','eat','pizza','cafe','coffee','bar','pub','beer','wine','vodka','restaurant','catering','kitchen','cooking','recipes','menu','diet','fitness',
    'home','house','homes','apartments','condos','villas','properties','property','estate','realestate','land','lease','rent','rentals','build','builders','construction','contractors','plumbing','repair','cleaning','furniture','lighting','garden','farm',
    'car','cars','auto','autos','motorcycles','bike','taxi','limo','cab','flights','cruises','vacations','holiday','holidays','tours','hotel','hotels','resort','camp','tickets','events','show','theater','movie','film','video','tv','radio','audio','music','band','dance','photo','photography','photos','pics','gallery','graphics','camera',
    'book','books','author','read','library','magazine','publishing','editorial','forum','community','social','chat','talk','dating','singles','love','wedding','bridal','family','baby','kids','mom','dad',
    'law','legal','attorney','lawyer','llc','ltd','inc','corp','company','enterprises','holdings','group','partners','associates','consulting','management','marketing','ventures','industries','engineering','software','data','analytics','security','safe','codes','domains','email','hosting','server','storage','tools','works','expert','guru','ninja','rocks','cool','best','plus','pro','max','one','first','prime','direct','express','fast','now','go','run','get','buy','sell','free','open','new','next','future','global','international','city','town','place','spot','box','camp','cards','care','careers','center','ceo','cheap','church','claims','cleaning','clinic','clothing','coach','codes','coffee','college','community','company','computer','condos','construction','consulting','contact','contractors','cooking','cool','country','coupons','courses','credit','creditcard','cricket','cruises','dance','dating','deals','degree','delivery','democrat','dental','dentist','diamonds','digital','direct','directory','discount','doctor','dog','domains','download','education','email','energy','engineer','engineering','enterprises','equipment','estate','events','exchange','expert','exposed','express','fail','faith','family','fan','fans','farm','fashion','feedback','film','finance','financial','fish','fishing','fitness','flights','florist','flowers','fly','foo','football','forsale','foundation','free','fun','fund','furniture','futbol','fyi','gallery','game','games','garden','gift','gifts','gives','glass','global','gold','golf','graphics','gratis','green','gripe','group','guide','guitars','guru','hair','haus','health','healthcare','help','here','hiphop','hockey','holdings','holiday','home','homes','horse','hospital','host','hosting','hot','hotels','house','how','icu','immobilien','industries','ink','institute','insure','international','investments','irish','jewelry','juegos','kaufen','kim','kitchen','kiwi','land','lat','law','lawyer','lease','legal','lgbt','life','lighting','limited','limo','link','live','loan','loans','lol','london','love','ltd','ltda','luxe','luxury','maison','makeup','management','market','marketing','markets','mba','media','memorial','men','menu','miami','moda','moe','mom','money','monster','mortgage','motorcycles','movie','navy','network','new','news','ninja','nyc','observer','okinawa','one','online','ooo','organic','partners','parts','party','pay','pet','pharmacy','photo','photography','photos','pics','pictures','pink','pizza','place','plumbing','plus','poker','porn','press','productions','properties','property','protection','pub','qpon','quest','racing','realty','recipes','red','rehab','reise','reisen','rent','rentals','repair','report','republican','rest','restaurant','review','reviews','rich','rip','rocks','rodeo','room','run','ryukyu','safe','sale','salon','sarl','save','school','schule','science','security','select','services','sex','sexy','shiksha','shoes','shop','shopping','show','singles','site','ski','skin','sky','soccer','social','software','solar','solutions','soy','spa','space','sport','spot','srl','storage','store','stream','studio','study','style','sucks','supplies','supply','support','surf','surgery','systems','tattoo','tax','taxi','team','tech','technology','tennis','theater','theatre','tickets','tienda','tips','tires','today','tokyo','tools','top','tours','town','toys','trade','trading','training','tube','university','uno','vacations','vegas','ventures','vet','viajes','video','villas','vin','vip','vision','vodka','vote','voting','voto','voyage','watch','webcam','website','wedding','wiki','win','wine','work','works','world','wtf','xyz','yoga','yokohama','zone',

    // Toàn bộ mã quốc gia 2 ký tự (ISO 3166-1 alpha-2)
    'ad','ae','af','ag','ai','al','am','ao','aq','ar','as','at','au','aw','ax','az',
    'ba','bb','bd','be','bf','bg','bh','bi','bj','bl','bm','bn','bo','bq','br','bs','bt','bv','bw','by','bz',
    'ca','cc','cd','cf','cg','ch','ci','ck','cl','cm','cn','co','cr','cu','cv','cw','cx','cy','cz',
    'de','dj','dk','dm','do','dz','ec','ee','eg','eh','er','es','et','eu',
    'fi','fj','fk','fm','fo','fr','ga','gb','gd','ge','gf','gg','gh','gi','gl','gm','gn','gp','gq','gr','gs','gt','gu','gw','gy',
    'hk','hm','hn','hr','ht','hu','id','ie','il','im','in','io','iq','ir','is','it','je','jm','jo','jp',
    'ke','kg','kh','ki','km','kn','kp','kr','kw','ky','kz','la','lb','lc','li','lk','lr','ls','lt','lu','lv','ly',
    'ma','mc','md','me','mf','mg','mh','mk','ml','mm','mn','mo','mp','mq','mr','ms','mt','mu','mv','mw','mx','my','mz',
    'na','nc','ne','nf','ng','ni','nl','no','np','nr','nu','nz','om',
    'pa','pe','pf','pg','ph','pk','pl','pm','pn','pr','ps','pt','pw','py','qa',
    're','ro','rs','ru','rw','sa','sb','sc','sd','se','sg','sh','si','sj','sk','sl','sm','sn','so','sr','ss','st','su','sv','sx','sy','sz',
    'tc','td','tf','tg','th','tj','tk','tl','tm','tn','to','tr','tt','tv','tw','tz',
    'ua','ug','uk','um','us','uy','uz','va','vc','ve','vg','vi','vn','vu','wf','ws','ye','yt','za','zm','zw'
  ],
  TLD_MAP = {};
  for (var i = 0; i < TLDS.length; i++) TLD_MAP[TLDS[i]] = true;

  var IGNORE_DOMAINS = /^(?:www\.)?(?:google\.[a-z.]+|link4m\.[a-z.]+|ocr\.space|api\.ocr\.space|gstatic\.com|googleapis\.com|googleusercontent\.com|cloudflare\.com|youtube\.com|youtu\.be|facebook\.com|fb\.com|chrome\.google\.com|android\.com|apple\.com|microsoft\.com|w3\.org|schema\.org|example\.com)$/i;

  function isIgnoredDomain(d) {
    if (!d) return true;
    var clean = String(d).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
    if (IGNORE_DOMAINS.test(clean)) return true;
    if (/link4m|google|gstatic|recaptcha|cloudflare|ocr\.space/i.test(clean)) return true;
    return false;
  }

  function isValidDomain(d) {
    if (!d) return false;
    var clean = String(d).toLowerCase().replace(/^\.+|\.+$/g, ''),
        parts = clean.split('.');
    if (parts.length < 2) return false;
    for (var idx = 0; idx < parts.length; idx++) {
      if (!parts[idx] || !/^[a-z0-9-]+$/.test(parts[idx]) || /^-|-$/.test(parts[idx])) return false;
    }
    var last2 = parts.slice(-2).join('.'),
        last1 = parts[parts.length - 1];
    if (TLD_MAP[last2]) return parts.length >= 3 && parts[parts.length - 3].length >= 2;
    if (TLD_MAP[last1]) return parts.length >= 2 && parts[parts.length - 2].length >= 2;
    return false;
  }

  function parseTaskText(wrapper) {
    var res = { directDomains: [], masks: [] };
    if (!wrapper) return res;
    var txt = (wrapper.innerText || wrapper.textContent || '').replace(/\s+/g, ' '),
        step3Match = txt.match(/Bước\s*3\s*[:.\-]?([\s\S]*?)(?:Bước\s*4|$)/i),
        chunks = [];
    if (step3Match && step3Match[1]) chunks.push(step3Match[1]);
    chunks.push(txt);

    var seenMasks = {}, seenDomains = {};
    for (var c = 0; c < chunks.length; c++) {
      var chunk = chunks[c],
          maskRe = /(?:https?:\/\/)?([a-z0-9.\-]*\*+[a-z0-9.*\-]*\.[a-z]{2,}(?:\.[a-z]{2,})?)/gi,
          m;
      while ((m = maskRe.exec(chunk)) !== null) {
        var raw = m[1].toLowerCase().replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
        if (seenMasks[raw]) continue;
        seenMasks[raw] = true;
        var firstStar = raw.indexOf('*'),
            lastStar = raw.lastIndexOf('*'),
            prefix = raw.slice(0, firstStar),
            suffix = raw.slice(lastStar + 1),
            rxStr = '^' + raw.split(/\*+/).map(function (s) {
              return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }).join('[a-z0-9.-]+') + '$';
        // Tự động nạp thêm TLD từ mask vào TLD_MAP nếu chưa có (vd: .fit, .sbs, .xyz...)
        var sufClean = suffix.replace(/^\./, '');
        if (sufClean && /^[a-z]{2,}(?:\.[a-z]{2,})?$/.test(sufClean)) {
          TLD_MAP[sufClean] = true;
        }
        try {
          res.masks.push({ raw: raw, prefix: prefix, suffix: suffix, regex: new RegExp(rxStr, 'i') });
        } catch (e) {}
      }

      if (c === 0 && res.masks.length === 0) {
        var domRe = /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\.[a-z]{2,})?)\b/gi,
            dm;
        while ((dm = domRe.exec(chunk)) !== null) {
          var dom = dm[1].toLowerCase().replace(/^www\./, '');
          if (!seenDomains[dom] && isValidDomain(dom) && !isIgnoredDomain(dom)) {
            seenDomains[dom] = true;
            res.directDomains.push(dom);
          }
        }
      }
    }
    return res;
  }

  function collectGuideImages(wrapper) {
    var list = [], seen = {};
    function add(url, prio, el) {
      if (!url || typeof url !== 'string') return;
      var u = url.trim();
      if (!u || /^about:|^javascript:/i.test(u)) return;
      if (/^\/\//.test(u)) u = 'https:' + u;
      else if (/^\//.test(u)) u = location.origin + u;
      if (!/^https?:\/\/|^data:image\/|^blob:/i.test(u)) return;
      if (/google|gstatic|recaptcha|logo|icon|avatar|favicon|banner|spinner|loading|\.svg(?:\?|$)/i.test(u)) return;
      if (seen[u]) {
        if (prio < seen[u].priority) seen[u].priority = prio;
        return;
      }
      var item = { url: u, priority: prio, el: el || null };
      seen[u] = item;
      list.push(item);
    }

    if (wrapper) {
      var imgs = wrapper.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) {
        var img = imgs[i],
            src = img.currentSrc || img.src || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || '';
        if (!src) continue;
        var prio = 20 + i;
        if (/\/uploads\/advertiser\//i.test(src) || /img\.link4m\./i.test(src)) {
          prio = /\/1_[^\/]+\.[a-z]+$/i.test(src) ? 1 : 5 + i;
        }
        var prevTxt = '';
        try {
          var p = img.parentElement, prev = img.previousElementSibling || (p ? p.previousElementSibling : null);
          if (prev) prevTxt = prev.textContent || '';
        } catch (e) {}
        if (/Bước\s*3|website|trang\s*web/i.test(prevTxt)) prio = Math.min(prio, 2);
        add(src, prio, img);
      }

      var canvases = wrapper.querySelectorAll('canvas');
      for (var c = 0; c < canvases.length; c++) {
        try {
          var cv = canvases[c];
          if (cv.width > 80 && cv.height > 25) {
            var dUrl = cv.toDataURL('image/png');
            if (dUrl && dUrl.length > 200) add(dUrl, 3 + c, null);
          }
        } catch (e) {}
      }
    }

    try {
      if (window.performance && typeof performance.getEntriesByType === 'function') {
        var entries = performance.getEntriesByType('resource') || [];
        for (var r = 0; r < entries.length; r++) {
          var name = entries[r] && entries[r].name ? String(entries[r].name) : '';
          if (name && /\/uploads\/advertiser\/|img\.link4m\./i.test(name) && /\.(?:jpe?g|png|webp|gif|bmp)(?:\?|$)/i.test(name)) {
            add(name, /\/1_[^\/]+\.[a-z]+(?:\?|$)/i.test(name) ? 1 : 8 + r, null);
          }
        }
      }
    } catch (e) {}

    return list.sort(function (a, b) { return a.priority - b.priority; });
  }

  async function waitGuideImages(wrapper, timeoutMs) {
    var start = Date.now(), maxWait = timeoutMs || 6000;
    while (Date.now() - start < maxWait) {
      var target = document.getElementById('advertise-html-wrapper') || wrapper,
          imgs = collectGuideImages(target);
      if (imgs.length > 0) return imgs;
      await sleepWithCountdown(100);
    }
    return collectGuideImages(document.getElementById('advertise-html-wrapper') || wrapper);
  }

  function arrayBufToBase64(buf) {
    var bytes = new Uint8Array(buf), bin = '', step = 8192;
    for (var i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function imageToBase64(item) {
    var u = item.url;
    if (/^data:image\//i.test(u)) return u;
    try {
      var res = await httpRequest(u, {
        method: 'GET',
        responseType: 'arraybuffer',
        timeout: 12000,
        headers: { 'accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8', 'referer': location.href }
      });
      if (res && res.response && res.response.byteLength > 100) {
        var mime = 'image/jpeg';
        if (/\.png(?:\?|$)/i.test(u)) mime = 'image/png';
        else if (/\.webp(?:\?|$)/i.test(u)) mime = 'image/webp';
        return 'data:' + mime + ';base64,' + arrayBufToBase64(res.response);
      }
    } catch (e) {}
    if (item.el && item.el.complete && item.el.naturalWidth > 0) {
      try {
        var cv = document.createElement('canvas');
        cv.width = item.el.naturalWidth;
        cv.height = item.el.naturalHeight;
        cv.getContext('2d').drawImage(item.el, 0, 0);
        return cv.toDataURL('image/png');
      } catch (e) {}
    }
    return null;
  }

  /* ================= TIỀN XỬ LÝ ẢNH + OCR SONG SONG ĐA NGUỒN ================= */
  function preprocessOcrImage(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width || 600,
              h = img.naturalHeight || img.height || 150,
              variants = [],
              scale = w < 1400 ? 3 : 2,
              cv1 = document.createElement('canvas');
          cv1.width = Math.round(w * scale);
          cv1.height = Math.round(h * scale);
          var ctx1 = cv1.getContext('2d');
          ctx1.fillStyle = '#ffffff';
          ctx1.fillRect(0, 0, cv1.width, cv1.height);
          ctx1.imageSmoothingEnabled = true;
          ctx1.imageSmoothingQuality = 'high';
          try { ctx1.filter = 'contrast(1.35) brightness(1.04)'; } catch (e) {}
          ctx1.drawImage(img, 0, 0, cv1.width, cv1.height);
          variants.push(cv1.toDataURL('image/jpeg', 0.94));

          if (h >= 70) {
            var cropH = Math.round(h * 0.75),
                cv2 = document.createElement('canvas');
            cv2.width = Math.round(w * 3);
            cv2.height = Math.round(cropH * 3);
            var ctx2 = cv2.getContext('2d');
            ctx2.fillStyle = '#ffffff';
            ctx2.fillRect(0, 0, cv2.width, cv2.height);
            ctx2.imageSmoothingEnabled = true;
            ctx2.imageSmoothingQuality = 'high';
            try { ctx2.filter = 'grayscale(1) contrast(1.75) brightness(1.05)'; } catch (e) {}
            ctx2.drawImage(img, 0, 0, w, cropH, 0, 0, cv2.width, cv2.height);
            variants.push(cv2.toDataURL('image/jpeg', 0.94));
          }
          variants.push(dataUrl);
          resolve(variants);
        } catch (e) { resolve([dataUrl]); }
      };
      img.onerror = function () { resolve([dataUrl]); };
      img.src = dataUrl;
    });
  }

  async function callOcrSpace(b64, engine, apiKey) {
    var form = new URLSearchParams();
    form.set('base64Image', b64);
    form.set('language', 'eng');
    form.set('isOverlayRequired', 'false');
    form.set('scale', 'true');
    form.set('OCREngine', String(engine || 2));
    form.set('detectOrientation', 'false');

    var res = await httpRequest('https://api.ocr.space/parse/image', {
      method: 'POST',
      timeout: 8000,
      headers: { 'apikey': apiKey || 'helloworld', 'content-type': 'application/x-www-form-urlencoded' },
      data: form.toString()
    });
    if (!res || res.status >= 400 || !res.responseText) return '';
    var json = JSON.parse(res.responseText);
    if (!json || json.IsErroredOnProcessing || !Array.isArray(json.ParsedResults)) return '';
    var out = [];
    for (var i = 0; i < json.ParsedResults.length; i++) {
      if (json.ParsedResults[i] && json.ParsedResults[i].ParsedText) out.push(json.ParsedResults[i].ParsedText);
    }
    var text = out.join('\n').trim();
    if (/rate\s*limit|ocr\.space|api\s*key|maximum\s*page/i.test(text)) return '';
    return text;
  }

  var tesseractPromise = null;
  function loadTesseract() {
    if (typeof pageWin.Tesseract !== 'undefined') return Promise.resolve(pageWin.Tesseract);
    if (typeof window.Tesseract !== 'undefined') return Promise.resolve(window.Tesseract);
    if (tesseractPromise) return tesseractPromise;

    var cdns = [
      'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
      'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.0/tesseract.min.js'
    ];

    tesseractPromise = new Promise(function (resolve) {
      var idx = 0;
      function tryNextCdn() {
        if (idx >= cdns.length) return resolve(null);
        var url = cdns[idx++];
        var done = false;
        var s = document.createElement('script');
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          tryNextCdn();
        }, 8000);

        s.src = url;
        s.onload = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(pageWin.Tesseract || window.Tesseract || null);
        };
        s.onerror = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          tryNextCdn();
        };
        (document.head || document.documentElement).appendChild(s);
      }
      tryNextCdn();
    });
    return tesseractPromise;
  }

  async function callTesseract(b64) {
    try {
      var T = await loadTesseract();
      if (!T || typeof T.recognize !== 'function') return '';
      var timeoutP = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 15000); });
      var out = await Promise.race([T.recognize(b64, 'eng'), timeoutP]);
      return out && out.data && out.data.text ? String(out.data.text).trim() : '';
    } catch (e) { return ''; }
  }

  function levenshtein(a, b) {
    a = String(a || '').toLowerCase();
    b = String(b || '').toLowerCase();
    var m = a.length, n = b.length, dp = [];
    for (var i = 0; i <= m; i++) {
      dp[i] = [i];
      for (var j = 1; j <= n; j++) dp[i][j] = i === 0 ? j : 0;
    }
    for (var r = 1; r <= m; r++) {
      for (var c = 1; c <= n; c++) {
        dp[r][c] = a[r - 1] === b[c - 1]
          ? dp[r - 1][c - 1]
          : 1 + Math.min(dp[r - 1][c], dp[r][c - 1], dp[r - 1][c - 1]);
      }
    }
    return dp[m][n];
  }

  function extractBestDomainFromOcr(ocrText, taskInfo, requireMaskMatch) {
    if (!ocrText) return null;
    var masks = taskInfo && taskInfo.masks ? taskInfo.masks : [],
        cleaned = String(ocrText)
          .replace(/https?\s*:\s*\/\s*\//gi, 'https://')
          .replace(/([a-z0-9])\s*[,\uff0c·•]\s*([a-z]{2,15}(?:\.[a-z]{2,6})?)\b/gi, function (_, hostPart, extPart) {
            var extLow = extPart.toLowerCase();
            return TLD_MAP[extLow] ? (hostPart + '.' + extLow) : (_);
          })
          .replace(/([a-z0-9])\s*\.\s*([a-z]{2,15}(?:\.[a-z]{2,6})?)\b/gi, function (_, hostPart, extPart) {
            var extLow = extPart.toLowerCase();
            return TLD_MAP[extLow] ? (hostPart + '.' + extLow) : (_);
          }),
        candidates = {};

    function addCandidate(rawDom, baseScore) {
      if (!rawDom) return;
      var dom = String(rawDom).toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/[\/›><"'(),;:\s].*$/, '')
        .replace(/^\.+|\.+$/g, '');
      if (!dom || dom.length < 4 || !isValidDomain(dom) || isIgnoredDomain(dom)) return;
      if (!candidates[dom]) candidates[dom] = { domain: dom, score: 0, count: 0 };
      candidates[dom].count += 1;
      candidates[dom].score += baseScore || 10;
      for (var i = 0; i < masks.length; i++) {
        var mk = masks[i];
        if (mk.regex && mk.regex.test(dom)) candidates[dom].score += 1000;
        else if (mk.suffix && dom.slice(-mk.suffix.length) === mk.suffix) {
          candidates[dom].score += 60;
          if (mk.prefix && dom.indexOf(mk.prefix) === 0) candidates[dom].score += 500;
        }
      }
    }

    var urlRe = /https?:\/\/([a-z0-9][a-z0-9.\-]{1,61}\.[a-z]{2,}(?:\.[a-z]{2,})?)/gi, m;
    while ((m = urlRe.exec(cleaned)) !== null) addCandidate(m[1], 50);

    var lines = cleaned.split(/\r?\n/),
        wordRe = /\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\.[a-z]{2,})?)\b/gi;
    for (var l = 0; l < lines.length; l++) {
      var lineScore = l < 3 ? 30 : 15, wm;
      wordRe.lastIndex = 0;
      while ((wm = wordRe.exec(lines[l])) !== null) addCandidate(wm[1], lineScore);
    }

    for (var k = 0; k < masks.length; k++) {
      var mask = masks[k], pre = mask.prefix || '', suf = mask.suffix || '', sufNoDot = suf.replace(/^\./, '');
      for (var existing in candidates) {
        if (suf && existing.slice(-suf.length) === suf && pre.length >= 3) {
          var head = existing.slice(0, pre.length);
          if (levenshtein(head, pre) > 0 && levenshtein(head, pre) <= 2) {
            addCandidate(pre + existing.slice(pre.length), 800);
          }
        }
      }
      if (pre.length >= 3 && sufNoDot.length >= 2) {
        var gluedRe = /\b([a-z0-9-]{5,40})\b/gi, gm;
        while ((gm = gluedRe.exec(cleaned)) !== null) {
          var tok = gm[1].toLowerCase();
          if (tok.length > pre.length + sufNoDot.length && tok.slice(-sufNoDot.length) === sufNoDot) {
            var tokPre = tok.slice(0, pre.length);
            if (tokPre === pre || (pre.length >= 4 && levenshtein(tokPre, pre) <= 1)) {
              var mid = tok.slice(pre.length, tok.length - sufNoDot.length);
              if (/^[a-z0-9-]+$/.test(mid)) addCandidate(pre + mid + '.' + sufNoDot, 700);
            }
          }
        }
      }
    }

    var best = null;
    for (var d in candidates) {
      if (!best || candidates[d].score > best.score) best = candidates[d];
    }
    if (!best) return null;

    if (requireMaskMatch && masks.length > 0 && best.score < 500) {
      for (var mIdx = 0; mIdx < masks.length; mIdx++) {
        var mkItem = masks[mIdx];
        var mPre = (mkItem.prefix || '').toLowerCase();
        var mSuf = (mkItem.suffix || '').toLowerCase();
        if (mPre && best.domain.indexOf(mPre) === 0 && mSuf && isValidDomain(best.domain)) {
          return best.domain;
        }
        if (mSuf && best.domain.slice(-mSuf.length) === mSuf && isValidDomain(best.domain)) {
          return best.domain;
        }
      }
      if (best.score < 40) return null;
    }
    return best.domain;
  }

  async function ocrSingleImage(item, taskInfo) {
    var b64 = await imageToBase64(item);
    if (!b64) return null;
    var variants = await preprocessOcrImage(b64),
        customKey = String(readStore(STORAGE_CUSTOM_OCR, '')).trim(),
        keys = (customKey ? [customKey] : []).concat([
          'K8531864325060888957',
          'K8339366074155988957',
          'K8494133282252988957',
          'K89899142388957',
          'K81724188988957',
          'helloworld'
        ]),
        hasMasks = !!(taskInfo && taskInfo.masks && taskInfo.masks.length > 0),
        accText = '';

    try {
      var fastDom = await new Promise(function (resolve) {
        var pending = keys.length, resolved = false;
        keys.forEach(function (k) {
          callOcrSpace(variants[0], 2, k).then(function (txt) {
            if (resolved) return;
            if (txt) {
              accText += '\n' + txt;
              var dom = extractBestDomainFromOcr(accText, taskInfo, hasMasks);
              if (dom) {
                resolved = true;
                resolve(dom);
                return;
              }
            }
            if (--pending === 0 && !resolved) resolve(null);
          }).catch(function () {
            if (--pending === 0 && !resolved) resolve(null);
          });
        });
      });
      if (fastDom) return fastDom;
    } catch (e) {}

    if (variants[1]) {
      try {
        var txtCrop = await callOcrSpace(variants[1], 2, keys[0]);
        if (txtCrop) {
          accText += '\n' + txtCrop;
          var domCrop = extractBestDomainFromOcr(accText, taskInfo, hasMasks);
          if (domCrop) return domCrop;
        }
      } catch (e) {}
    }

    setStatus('Đang OCR cục bộ (Tesseract)…', true, 'info');
    var tessTxt = await callTesseract(variants[0]);
    if (tessTxt) {
      accText += '\n' + tessTxt;
      var dom2 = extractBestDomainFromOcr(accText, taskInfo, hasMasks);
      if (dom2) return dom2;
    }

    return extractBestDomainFromOcr(accText, taskInfo, false);
  }

  async function autoDiscoverAndSolve() {
    if (!isLicenseValid) return;
    if (isRunning || isOcrRunning) return;
    isOcrRunning = true;
    syncControls();
    try {
      var wrapper = document.getElementById('advertise-html-wrapper'),
          taskInfo = parseTaskText(wrapper);
      if (taskInfo.directDomains.length > 0) {
        var dom = taskInfo.directDomains[0],
            full = 'https://' + dom;
        ui.input.value = full;
        isOcrRunning = false;
        syncControls();
        setStatus('✓ Đã lấy domain: ' + dom, true, 'ok');
        await startBypass(full);
        return;
      }
      setStatus('Đang lấy ảnh hướng dẫn…', true, 'info');
      var imgs = await waitGuideImages(wrapper, 6000);
      if (!imgs || imgs.length === 0) {
        setStatus('⊘ Không tìm thấy ảnh hướng dẫn — hãy nhập URL', false, 'warn');
        return;
      }
      var foundDom = null, limit = Math.min(imgs.length, 3);
      for (var i = 0; i < limit; i++) {
        setStatus('Đang OCR ảnh (' + (i + 1) + '/' + limit + ')…', true, 'info');
        foundDom = await ocrSingleImage(imgs[i], taskInfo);
        if (foundDom) break;
      }
      if (!foundDom) {
        setStatus('⊘ Không OCR được domain — hãy nhập tay', false, 'warn');
        return;
      }
      var url = 'https://' + foundDom;
      ui.input.value = url;
      isOcrRunning = false;
      syncControls();
      setStatus('✓ Đã OCR: ' + foundDom + ' — bắt đầu giải…', true, 'ok');
      await startBypass(url);
    } catch (e) {
      setStatus('⊘ Lỗi tự động OCR — hãy nhập URL tay', false, 'warn');
    } finally {
      isOcrRunning = false;
      syncControls();
    }
  }

  function extractInternalLinks(html, baseUrl, allowNavLinks) {
    var links = [], seen = {};
    try {
      var base = new URL(baseUrl),
          baseHost = base.hostname.replace(/^www\./i, '').toLowerCase(),
          doc = new DOMParser().parseFromString(html, 'text/html'),
          anchors = doc.querySelectorAll('a[href], [data-href], [data-url]');

      for (var i = 0; i < anchors.length; i++) {
        var rawHref = (anchors[i].getAttribute('href') || anchors[i].getAttribute('data-href') || anchors[i].getAttribute('data-url') || '').trim();
        if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) continue;
        try {
          var resolved = new URL(rawHref, base.href),
              host = resolved.hostname.replace(/^www\./i, '').toLowerCase();
          if (host !== baseHost) continue;
          if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
          resolved.protocol = base.protocol;
          resolved.hash = '';
          var p = resolved.pathname;
          if (!p || p === '/' || p.length < 2) continue;
          if (/\.(?:jpe?g|png|gif|webp|svg|pdf|zip|rar|mp4|mp3|css|js|xml|json)$/i.test(p)) continue;
          if (/\/(?:wp-admin|wp-login|wp-json|feed|cart|checkout|my-account|login|register|tag|author)\b/i.test(p)) continue;
          if (!allowNavLinks && /\/(?:gioi-thieu|lien-he|tuyen-dung|chinh-sach|dieu-khoan|bac-si|doi-ngu)\b/i.test(p)) continue;

          var cleanUrl = resolved.href;
          if (!seen[cleanUrl]) {
            seen[cleanUrl] = true;
            var score = (p.indexOf('-') !== -1 ? 10 : 0) + Math.min(p.length, 35);
            if (/\/(?:tin-tuc|bai-viet|blog|news|kien-thuc|huong-dan|cam-nang|review|top-|khuyen-mai|the-thao|casino)/i.test(p)) {
              score += 25;
            }
            links.push({ url: cleanUrl, score: score });
          }
        } catch (e) {}
      }
    } catch (e) {}
    links.sort(function (a, b) { return b.score - a.score; });
    return links.map(function (x) { return x.url; });
  }

  function extractWidgets(html) {
    var re = /<script[^>]+src=["'](?:https?:)?\/\/([^\/"']+)\/widget\/(service(?:-v\d+)?\.js)\?([^"']*)["']/gi,
        list = [], m;
    while ((m = re.exec(html)) !== null) {
      var keyM = /(?:^|&)key=([^&"'\s]+)/.exec(m[3] || '');
      if (!keyM) continue;
      list.push({
        host: m[1],
        key: keyM[1],
        file: m[2],
        link: 'https://' + m[1] + '/widget/' + m[2] + '?key=' + keyM[1]
      });
    }
    return list;
  }

  function decodeJsEscapes(str) {
    if (!str) return str;
    return String(str)
      .replace(/\\x([0-9A-Fa-f]{2})/g, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      })
      .replace(/\\u([0-9A-Fa-f]{4})/g, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      });
  }

  function extractJsVar(code, name) {
    var m = code.match(new RegExp('var\\s+' + name + '\\s*=\\s*[\'"]([^\'"]+)[\'"]'));
    return m ? decodeJsEscapes(m[1]) : null;
  }

  function extractJsNum(code, name) {
    var m = code.match(new RegExp('var\\s+' + name + '\\s*=\\s*[\'"]?(-?[0-9]+(?:\\.[0-9]+)?)[\'"]?'));
    return m ? m[1] : null;
  }

  function parseWidgetConfig(jsCode) {
    var decodedJs = decodeJsEscapes(jsCode);
    if (!/var\s+get_code\s*=\s*true\s*;/i.test(decodedJs)) {
      return { ok: false, reason: 'get_code != true' };
    }

    var refRe = /var\s+ref_domain_list\s*=\s*\[([^\]]*)\]/g, rm, refList = [];
    while ((rm = refRe.exec(decodedJs)) !== null) {
      var itemRe = /["']([^"']+)["']/g, im;
      while ((im = itemRe.exec(rm[1])) !== null) refList.push(im[1]);
    }

    var filteredRefs = needGoogleRef
      ? refList.filter(function (r) { return /google/i.test(r); })
      : refList.filter(function (r) { return !/google/i.test(r); });

    if (needGoogleRef && filteredRefs.length === 0) return { ok: false, reason: 'không có ref google' };
    if (!needGoogleRef && refList.length !== 0) return { ok: false, reason: 'có ref (' + refList.length + ')' };

    var epRe = /(?:get_code\.html|get_quest_code\.html)/g, epSeen = {}, endpoints = [], em;
    while ((em = epRe.exec(decodedJs)) !== null) {
      if (!epSeen[em[0]]) { epSeen[em[0]] = true; endpoints.push(em[0]); }
    }
    if (endpoints.length === 0) return { ok: false, reason: 'không có endpoint' };

    var uuidName = extractJsVar(decodedJs, 'uuid_name'),
        domain = extractJsVar(decodedJs, 'traffic_domain'),
        key = null, code = null, session = null;

    if (!domain) {
      var dm = decodedJs.match(/["']https?:\/\/["']\s*\+\s*([A-Za-z_$][\w$]*)\s*\+\s*["']\/widget\//);
      if (dm) domain = extractJsVar(decodedJs, dm[1]);
    }
    var km = decodedJs.match(/[?&]key=["']\s*\+\s*([A-Za-z_$][\w$]*)/);
    if (km) key = extractJsVar(decodedJs, km[1]);
    if (!key) key = extractJsVar(decodedJs, 'traffic_key');

    var cm = decodedJs.match(/[?&]code=["']\s*\+\s*([A-Za-z_$][\w$]*)/);
    if (cm) code = extractJsVar(decodedJs, cm[1]);
    if (!code) code = extractJsVar(decodedJs, 'traffic_id');

    var sm = decodedJs.match(/traffic_session=["']\s*\+\s*([A-Za-z_$][\w$]*)/);
    if (sm) session = extractJsVar(decodedJs, sm[1]);
    if (!session) session = extractJsVar(decodedJs, 'traffic_session');
    if (!session) {
      var vm = decodedJs.match(/var\s+(v[a-f0-9]{5,})\s*=\s*['"]([^'"]+)['"]/i);
      if (vm) session = decodeJsEscapes(vm[2]);
    }
    if (!session) {
      var hm = decodedJs.match(/var\s+([A-Za-z_$][\w$]*)\s*=\s*['"]([0-9a-f]{24})['"]/i);
      if (hm) session = hm[2];
    }

    if (!key || !code || !session || !domain) return { ok: false, reason: 'thiếu tham số widget' };

    var reserved = {
      screen: 1, browser: 1, browserVersion: 1, browserMajorVersion: 1, mobile: 1,
      os: 1, osVersion: 1, cookies: 1, flashVersion: 1, lang: 1, client_id: 1,
      pathname: 1, href: 1, hostname: 1, request: 1, publisher_id: 1, slot_id: 1,
      id: 1, key: 1, code: 1, traffic_session: 1
    };
    var sSeen = {}, scrollKeys = [];
    function addScrollKey(k) {
      k = decodeJsEscapes(k || '').trim();
      if (!k || reserved[k] || sSeen[k] || !/^[A-Za-z_$][\w$-]*$/.test(k)) return;
      sSeen[k] = true;
      scrollKeys.push(k);
    }

    var p1 = /jscd\.hasOwnProperty\(\s*['"]([^'"]+)['"]\s*\)/g, m1;
    while ((m1 = p1.exec(decodedJs)) !== null) addScrollKey(m1[1]);

    var p2 = /\bjscd\.([A-Za-z_$][\w$]*)\s*(?:\+=|-=|\+\+|--|=)/g, m2;
    while ((m2 = p2.exec(decodedJs)) !== null) addScrollKey(m2[1]);

    var p3 = /\bjscd\[\s*['"]([^'"]+)['"]\s*\]\s*(?:\+=|-=|\+\+|--|=)/g, m3;
    while ((m3 = p3.exec(decodedJs)) !== null) addScrollKey(m3[1]);

    var p4 = /\bjscd\[\s*([A-Za-z_$][\w$]*)\s*\]\s*(?:\+=|-=|\+\+|--|=)/g, m4;
    while ((m4 = p4.exec(decodedJs)) !== null) {
      var varVal = extractJsVar(decodedJs, m4[1]);
      if (varVal) addScrollKey(varVal);
    }

    var hasScrollHook = /(?:onscroll|scroll|mousewheel|wheel|touchmove)/i.test(decodedJs);
    if (hasScrollHook && scrollKeys.length === 0) {
      addScrollKey('scroll');
      addScrollKey('mouse_scroll');
      addScrollKey('scroll_count');
    }

    return {
      ok: true,
      endpoints: endpoints,
      roles: { key: key, code: code, session: session, domain: domain, uuidName: uuidName },
      totalStep: endpoints[0] === 'get_quest_code.html' ? '2' : '1',
      scrollKeys: scrollKeys,
      hasScrollHook: hasScrollHook
    };
  }

  /* ================= SANDBOX GIẢ LẬP ĐẦY ĐỦ & DỰ PHÒNG CHỐNG CSP ================= */
  function fallbackParseJscdChallenge(jsCode, jscdObj) {
    var out = Object.assign({}, jscdObj || {});
    try {
      var decoded = decodeJsEscapes(jsCode);
      var localVars = {};
      var varRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(['"])(.*?)\2/g, vm;
      while ((vm = varRe.exec(decoded)) !== null) {
        localVars[vm[1]] = vm[3];
      }
      var numRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(-?\d+(?:\.\d+)?)\b/g, nm;
      while ((nm = numRe.exec(decoded)) !== null) {
        localVars[nm[1]] = Number(nm[2]);
      }

      var strAssignRe = /\bjscd(?:\.([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])\s*=\s*(['"])(.*?)\3/g, m;
      while ((m = strAssignRe.exec(decoded)) !== null) {
        var key = m[1] || m[2];
        if (key) out[key] = m[4];
      }

      var numAssignRe = /\bjscd(?:\.([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])\s*=\s*(-?\d+(?:\.\d+)?)\b/g, mn;
      while ((mn = numAssignRe.exec(decoded)) !== null) {
        var nKey = mn[1] || mn[2];
        if (nKey) out[nKey] = Number(mn[3]);
      }

      var varAssignRe = /\bjscd(?:\.([A-Za-z_$][\w$]*)|\[\s*([A-Za-z_$][\w$]*)\s*\])\s*=\s*([A-Za-z_$][\w$]*)\s*;/g, mv;
      while ((mv = varAssignRe.exec(decoded)) !== null) {
        var resolvedKey = mv[1] || localVars[mv[2]];
        if (resolvedKey && Object.prototype.hasOwnProperty.call(localVars, mv[3])) {
          out[resolvedKey] = localVars[mv[3]];
        }
      }
    } catch (e) {}
    return out;
  }

  function evalClientChallenge(jsCode, scopeVars) {
    if (!jsCode || !String(jsCode).trim()) {
      return { ok: true, empty: true, value: undefined, jscd: scopeVars.jscd };
    }
    try {
      var targetUrlObj = new URL(currentTargetUrl),
          simScrollY = Math.floor(Math.random() * 450) + 280,
          cookieJar = '',
          fakeLocation = {
            href: targetUrlObj.href,
            origin: targetUrlObj.origin,
            protocol: targetUrlObj.protocol,
            host: targetUrlObj.host,
            hostname: targetUrlObj.hostname,
            port: targetUrlObj.port,
            pathname: targetUrlObj.pathname,
            search: targetUrlObj.search,
            hash: targetUrlObj.hash,
            toString: function () { return targetUrlObj.href; }
          },
          fakeDocEl = {
            scrollTop: simScrollY,
            scrollHeight: 2800,
            clientHeight: 820
          },
          fakeBody = {
            scrollTop: simScrollY,
            scrollHeight: 2800,
            clientHeight: 820,
            appendChild: function () {},
            removeChild: function () {}
          },
          fakeNavigator = {
            userAgent: navigator.userAgent,
            language: 'vi-VN',
            languages: ['vi-VN', 'vi', 'en-US', 'en'],
            platform: navigator.platform || 'Win32',
            cookieEnabled: true,
            webdriver: false
          },
          fakeScreen = {
            width: screen.width || 1920,
            height: screen.height || 1080,
            availWidth: screen.availWidth || screen.width || 1920,
            availHeight: screen.availHeight || screen.height || 1040,
            colorDepth: 24,
            pixelDepth: 24
          },
          fakeDocument;

      try {
        fakeDocument = new Proxy(document, {
          get: function (target, prop) {
            if (prop === 'URL' || prop === 'documentURI') return targetUrlObj.href;
            if (prop === 'domain') return targetUrlObj.hostname;
            if (prop === 'referrer') return needGoogleRef ? 'https://www.google.com/' : '';
            if (prop === 'location') return fakeLocation;
            if (prop === 'documentElement') return fakeDocEl;
            if (prop === 'body') return fakeBody;
            if (prop === 'cookie') return cookieJar;
            var val = target[prop];
            return typeof val === 'function' ? val.bind(target) : val;
          },
          set: function (target, prop, val) {
            if (prop === 'cookie') {
              cookieJar = String(val);
              return true;
            }
            return true;
          }
        });
      } catch (proxyErr) {
        fakeDocument = {
          URL: targetUrlObj.href,
          documentURI: targetUrlObj.href,
          domain: targetUrlObj.hostname,
          referrer: needGoogleRef ? 'https://www.google.com/' : '',
          location: fakeLocation,
          documentElement: fakeDocEl,
          body: fakeBody,
          cookie: cookieJar,
          getElementById: function () { return null; },
          querySelector: function () { return null; },
          querySelectorAll: function () { return []; }
        };
      }

      var keys = Object.keys(scopeVars || {}),
          prologue =
            'var scrollY = ' + simScrollY + ', pageYOffset = ' + simScrollY + ';\n' +
            'var innerWidth = 1366, innerHeight = 768, outerWidth = 1366, outerHeight = 820;\n';
      for (var i = 0; i < keys.length; i++) {
        prologue += 'var ' + keys[i] + ' = ' + JSON.stringify(scopeVars[keys[i]]) + ';\n';
      }

      var runner = new Function(
        'location',
        'document',
        'navigator',
        'screen',
        prologue +
        String(jsCode) + '\n;' +
        'return { r: (typeof __r !== "undefined" ? __r : undefined), jscd: (typeof jscd !== "undefined" ? jscd : null) };'
      );
      var out = runner.call(pageWin, fakeLocation, fakeDocument, fakeNavigator, fakeScreen);
      return { ok: true, value: out.r, jscd: out.jscd || scopeVars.jscd };
    } catch (e) {
      var parsedFallback = fallbackParseJscdChallenge(jsCode, scopeVars.jscd);
      return {
        ok: false,
        err: e && e.message ? e.message : String(e),
        jscd: parsedFallback
      };
    }
  }

  function detectBrowser() {
    var ua = navigator.userAgent, ver = navigator.appVersion, name = navigator.appName,
        vStr = '' + parseFloat(ver), vMaj = parseInt(ver, 10), idx;
    if ((idx = ua.indexOf('OPR')) !== -1) { name = 'Opera'; vStr = ua.substring(idx + 4); }
    else if ((idx = ua.indexOf('Chrome')) !== -1) { name = 'Chrome'; vStr = ua.substring(idx + 7); }
    else if ((idx = ua.indexOf('Safari')) !== -1) { name = 'Safari'; vStr = ua.substring(idx + 7); }
    else if ((idx = ua.indexOf('Firefox')) !== -1) { name = 'Firefox'; vStr = ua.substring(idx + 8); }
    var cut;
    if ((cut = vStr.indexOf(';')) !== -1) vStr = vStr.substring(0, cut);
    if ((cut = vStr.indexOf(' ')) !== -1) vStr = vStr.substring(0, cut);
    if ((cut = vStr.indexOf(')')) !== -1) vStr = vStr.substring(0, cut);
    vMaj = parseInt('' + vStr, 10);
    if (isNaN(vMaj)) { vStr = '' + parseFloat(ver); vMaj = parseInt(ver, 10); }
    return { browser: name, browserVersion: vStr, browserMajorVersion: vMaj };
  }

  function detectOS() {
    var ua = navigator.userAgent, os = '-', osVer = '-',
        rules = [
          { s: 'Windows 10', r: /(Windows 10.0|Windows NT 10.0)/ },
          { s: 'Windows 8.1', r: /(Windows 8.1|Windows NT 6.3)/ },
          { s: 'Windows 7', r: /(Windows 7|Windows NT 6.1)/ },
          { s: 'Android', r: /Android/ },
          { s: 'Linux', r: /(Linux|X11)/ },
          { s: 'iOS', r: /(iPhone|iPad|iPod)/ },
          { s: 'Mac OS X', r: /Mac OS X/ }
        ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].r.test(ua)) { os = rules[i].s; break; }
    }
    if (/Windows/.test(os)) {
      var wm = /Windows (.*)/.exec(os);
      osVer = wm ? wm[1] : '-';
      os = 'Windows';
    } else if (os === 'Android') {
      var am = /Android ([\.\_\d]+)/.exec(ua);
      osVer = am ? am[1] : '-';
    } else if (os === 'Mac OS X') {
      var mm = /Mac OS X (10[\.\_\d]+)/.exec(ua);
      osVer = mm ? mm[1] : '-';
    }
    return { os: os, osVersion: osVer };
  }

  function generateUUID() {
    var d = new Date().getTime();
    if (window.performance && typeof window.performance.now === 'function') d += performance.now();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (d + Math.random() * 16) % 16 | 0;
      d = Math.floor(d / 16);
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  var browserInfo = detectBrowser(),
      osInfo = detectOS(),
      isMobile = /Mobile|mini|Fennec|Android|iP(ad|od|hone)/.test(navigator.appVersion);

  function buildDeviceFingerprint() {
    var u = new URL(currentTargetUrl);
    return {
      screen: screen.width + ' x ' + screen.height,
      browser: browserInfo.browser,
      browserVersion: browserInfo.browserVersion,
      browserMajorVersion: browserInfo.browserMajorVersion,
      mobile: isMobile,
      os: osInfo.os,
      osVersion: osInfo.osVersion,
      cookies: true,
      flashVersion: 'no check',
      lang: 'vi',
      client_id: generateUUID(),
      pathname: u.pathname,
      href: u.href,
      hostname: u.hostname
    };
  }

  function isCodeMatchingPagePrefix(code) {
    var pfx = getFormField('prefix');
    if (!pfx || !code) return true;
    var c = String(code).trim().toLowerCase(),
        p = String(pfx).trim().toLowerCase();
    if (p.length >= 1 && p.length <= 5 && c.length > p.length) {
      return c.indexOf(p) === 0;
    }
    return true;
  }

  /* ================= XÁC MINH SONG SONG TRANG CON CHO BƯỚC 2 ================= */
  async function resolveValidStep2Page(prevUrl, subpagePool, targetWidgetKey) {
    var prevNorm = String(prevUrl || '').replace(/\/+$/, '');
    var candidates = [];
    if (Array.isArray(subpagePool)) {
      for (var i = 0; i < subpagePool.length; i++) {
        var c = subpagePool[i];
        if (c && String(c).replace(/\/+$/, '') !== prevNorm) {
          candidates.push(c);
        }
      }
    }

    var fallbackValidSubpage = null;
    var maxCheck = Math.min(candidates.length, 4);
    if (maxCheck > 0) {
      var checks = await Promise.all(candidates.slice(0, maxCheck).map(function (candUrl) {
        return fetchTargetPage(candUrl, prevUrl, true).then(function (subRes) {
          if (!subRes.ok || !subRes.res || !subRes.res.responseText) return null;
          var realUrl = subRes.usedUrl || candUrl;
          var widgetsOnSub = extractWidgets(subRes.res.responseText);
          var hasExact = false;
          if (targetWidgetKey) {
            for (var w = 0; w < widgetsOnSub.length; w++) {
              if (widgetsOnSub[w].key === targetWidgetKey) {
                hasExact = true;
                break;
              }
            }
          }
          return {
            url: realUrl,
            hasWidgets: widgetsOnSub.length > 0,
            hasExact: hasExact
          };
        }).catch(function () { return null; });
      }));

      for (var j = 0; j < checks.length; j++) {
        if (!checks[j]) continue;
        if (checks[j].hasExact) return checks[j].url;
        if (checks[j].hasWidgets && !fallbackValidSubpage) fallbackValidSubpage = checks[j].url;
      }
      if (!fallbackValidSubpage) {
        for (var k = 0; k < checks.length; k++) {
          if (checks[k]) {
            fallbackValidSubpage = checks[k].url;
            break;
          }
        }
      }
    }

    if (fallbackValidSubpage) return fallbackValidSubpage;

    try {
      var u = new URL(prevUrl);
      if (u.pathname !== '/' && u.pathname !== '') {
        u.pathname = '/';
        return u.href;
      }
    } catch (e) {}
    return prevUrl;
  }

  async function loadWidgetContext(widget) {
    try {
      var res = await httpRequest(widget.link, { method: 'GET', headers: getHeaders() });
      if (!res || res.status < 200 || res.status >= 400) return null;
      var body = res.responseText || '',
          cfg = parseWidgetConfig(body);
      if (!cfg.ok) return null;
      return { body: body, v: cfg };
    } catch (e) { return null; }
  }

  async function executeWidget(widget, initCtx, subpagePool) {
    var retries = 0,
        questId = null,
        prevJscd = null,
        prevScrollKeys = [],
        totalStep = initCtx.v.totalStep,
        curStep = 1,
        ctx = initCtx,
        phase = 'page',
        step2PrefetchPromise = null;

    function stepLabel() {
      return Math.min(curStep, parseInt(totalStep, 10)) + '/' + totalStep;
    }

    while (true) {
      try {
        if (phase === 'page') {
          var body, cfg;
          if (ctx) {
            body = ctx.body;
            cfg = ctx.v;
            ctx = null;
          } else {
            var wRes = await httpRequest(widget.link, { method: 'GET', headers: getHeaders() });
            body = wRes.responseText || '';
            cfg = parseWidgetConfig(body);
            if (!cfg.ok) return null;
          }

          totalStep = cfg.totalStep;
          var endpoint = cfg.endpoints[0],
              roles = cfg.roles,
              scrollKeys = cfg.scrollKeys || [],
              wait1 = extractJsNum(body, 'traffic_wait_time'),
              wait2 = totalStep === '2' ? extractJsNum(body, 'traffic_step_2_wait_time') : null,
              jscd;

          if (prevJscd) {
            jscd = Object.assign({}, prevJscd);
            for (var s = 0; s < prevScrollKeys.length; s++) delete jscd[prevScrollKeys[s]];
            delete jscd.request;
            try {
              var step2UrlObj = new URL(currentTargetUrl);
              jscd.pathname = step2UrlObj.pathname;
              jscd.href = step2UrlObj.href;
              jscd.hostname = step2UrlObj.hostname;
            } catch (e) {}
          } else {
            jscd = buildDeviceFingerprint();
          }

          for (var k = 0; k < scrollKeys.length; k++) {
            jscd[scrollKeys[k]] = Math.floor(Math.random() * 25) + 18;
          }

          var paramsStr = new URLSearchParams(jscd).toString(),
              postBody = 'traffic_session=' + encodeURIComponent(roles.session) +
                         '&key=' + encodeURIComponent(roles.key) + '&' + paramsStr,
              rawWait = prevJscd ? wait2 : wait1,
              waitSec = parseFloat(rawWait);
          if (isNaN(waitSec) || waitSec < 0) waitSec = 0;

          var clientRes = await httpRequest('https://' + roles.domain + '/widget/client.js', {
            method: 'POST',
            data: postBody,
            headers: postHeaders()
          });
          retries = 0;

          var challengeJs = clientRes.responseText || '',
              evalOut = evalClientChallenge(challengeJs, { jscd: jscd }),
              updatedJscd = evalOut.jscd || jscd;

          if (totalStep === '2' && !questId && !step2PrefetchPromise) {
            step2PrefetchPromise = resolveValidStep2Page(currentTargetUrl, subpagePool, widget.key).catch(function () {
              return null;
            });
          }

          var waitMsg = (cfg.hasScrollHook ? 'Giả lập cuộn & chờ (' : 'Chờ bước (') + stepLabel() + ')';
          var waitMs = waitSec > 0 ? (Math.round(waitSec * 1000) + WAIT_EXTRA_BUFFER_MS) : 0;
          await sleepWithCountdown(waitMs, waitMsg);

          for (var m = 0; m < scrollKeys.length; m++) {
            var sk = scrollKeys[m],
                curVal = parseInt(updatedJscd[sk], 10);
            if (isNaN(curVal) || curVal < 1) curVal = Math.floor(Math.random() * 25) + 18;
            updatedJscd[sk] = curVal + Math.floor(Math.random() * 20) + 12;
          }

          var query = new URLSearchParams();
          if (questId) query.set('id', questId);
          query.set('code', roles.code);
          query.set('traffic_session', roles.session);
          query.set('key', roles.key);
          Object.keys(updatedJscd).forEach(function (prop) {
            if (prop === 'id') return;
            query.append(prop, updatedJscd[prop]);
          });

          phase = 'endpoint';
        }

        if (phase === 'endpoint') {
          var codeRes = await httpRequest('https://' + roles.domain + '/widget/' + endpoint + '?' + query.toString(), {
            method: 'GET',
            headers: getHeaders()
          });
          retries = 0;
          phase = 'page';

          var data;
          try {
            var parsed = JSON.parse((codeRes.responseText || '').trim());
            data = Array.isArray(parsed) ? parsed[0] : parsed;
          } catch (e) { return null; }

          if (!data) return null;
          if (data.id) {
            questId = data.id;
            prevJscd = updatedJscd;
            prevScrollKeys = scrollKeys;
            curStep = Math.min(curStep + 1, parseInt(totalStep, 10));

            var nextUrl = step2PrefetchPromise ? (await step2PrefetchPromise) : null;
            step2PrefetchPromise = null;
            if (!nextUrl) {
              nextUrl = await resolveValidStep2Page(currentTargetUrl, subpagePool, widget.key);
            }
            currentTargetUrl = nextUrl;
            if (ui.input) ui.input.value = currentTargetUrl;
            setStatus('Qua bước 2 (đã xác minh trang con)…', true);
            continue;
          }

          var extractedCode = stripHtml(data.html || data.code || data.password || '');
          if (extractedCode) {
            if (/^-\d+$/.test(extractedCode) || extractedCode.length < 3) {
              setStatus('⊘ Widget trả về mã lỗi (' + extractedCode + ') — thử widget khác…', true, 'warn');
              return null;
            }
            if (!isCodeMatchingPagePrefix(extractedCode)) {
              setStatus('⊘ Mã không khớp tiền tố — thử widget khác…', true, 'warn');
              return null;
            }
            fillCodeIntoPageInput(extractedCode);
            setStatus('✓ Đã lấy & dán mã: ' + extractedCode, false, 'ok');
            return extractedCode;
          }
          var serverMsg = data.info || data.msg || data.message || data.error || '';
          if (serverMsg) {
            setStatus('⊘ Widget từ chối: ' + stripHtml(serverMsg), false, 'warn');
          }
          return null;
        }
      } catch (err) {
        if (retries >= MAX_RETRY) return null;
        retries++;
        var backoff = Math.min(1000 * Math.pow(2, retries - 1), 16000);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('⚠ Mất mạng — chờ kết nối lại để tiếp tục bước ' + stepLabel(), true, 'warn');
          await waitOnline(120000);
        }
        await sleepWithCountdown(backoff);
      }
    }
  }

  function getFormField(name) {
    var el = document.querySelector('input[name="' + name + '"]') || document.querySelector('textarea[name="' + name + '"]');
    return el && el.value ? String(el.value).trim() : '';
  }

  function detectApiHost() {
    try {
      var m = document.documentElement.innerHTML.match(/https:\/\/[a-z0-9-]+\.link4m\.app/gi);
      if (m && m[0]) return m[0];
    } catch (e) {}
    return DEFAULT_API_HOST;
  }

  function link4mPostHeaders() {
    return {
      'accept': '*/*',
      'accept-language': 'vi,en;q=0.9,en-US;q=0.8',
      'cache-control': 'no-cache',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'pragma': 'no-cache',
      'referer': location.href,
      'x-requested-with': 'XMLHttpRequest'
    };
  }

  function triggerRecaptcha() {
    try {
      var g = pageWin.grecaptcha || window.grecaptcha;
      if (!g || typeof g.execute !== 'function') return;
      [undefined, 0, 1, 2].forEach(function (id) {
        try {
          var p = id === undefined ? g.execute() : g.execute(id);
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (e) {}
      });
    } catch (e) {}
  }

  function readRecaptchaToken() {
    var inputs = document.querySelectorAll('[name="g-recaptcha-response"], textarea#g-recaptcha-response');
    for (var i = 0; i < inputs.length; i++) {
      var val = (inputs[i].value || '').trim();
      if (val) return val;
    }
    try {
      var g = pageWin.grecaptcha || window.grecaptcha;
      if (g && typeof g.getResponse === 'function') {
        for (var idx = 0; idx < 4; idx++) {
          var tok = '';
          try { tok = (g.getResponse(idx) || '').trim(); } catch (e) {}
          if (tok) return tok;
        }
      }
    } catch (e) {}
    return '';
  }

  async function waitRecaptchaSolved() {
    var tid = 'recaptcha';
    timers[tid] = { label: '', end: Date.now() + CAPTCHA_TIMEOUT, dur: CAPTCHA_TIMEOUT };
    renderStatus();
    setStatus('👉 Hãy tick xác minh reCaptcha trên trang…', true);
    var start = Date.now();
    try {
      while (Date.now() - start < CAPTCHA_TIMEOUT) {
        var tok = readRecaptchaToken();
        if (tok) return tok;
        await sleepWithCountdown(120);
      }
    } finally {
      delete timers[tid];
      renderStatus();
    }
    return null;
  }

  /* ================= SUBMIT LẤY URL ĐÍCH KÈM TỰ COPY / TỰ MỞ & LỊCH SỬ ================= */
  async function submitCodeAndGetFinalUrl(passwordCode) {
    var alias = getFormField('alias'),
        campaignId = getFormField('campaign_id'),
        displayId = getFormField('display_id'),
        prefix = getFormField('prefix') || passwordCode;

    var hasCaptcha = !!document.querySelector('[name="g-recaptcha-response"], .g-recaptcha, iframe[src*="recaptcha"], iframe[src*="google.com/recaptcha"]'),
        captchaToken = '';

    if (hasCaptcha) {
      showNotice();
      triggerRecaptcha();
      captchaToken = (await waitRecaptchaSolved()) || '';
      hideNotice();
      if (!captchaToken) {
        setStatus('✗ Chờ reCaptcha quá 5 phút', false, 'err');
        return;
      }
    }

    if (!alias || !campaignId || !displayId) {
      var clickedDirect = autoClickPageSubmitButton();
      setStatus(
        clickedDirect
          ? '✓ Đã dán mã ' + passwordCode + ' & tự động bấm Tiếp tục!'
          : '✓ Đã dán mã ' + passwordCode + ' vào ô nhập!',
        false,
        'ok'
      );
      return;
    }

    setStatus('Đang lấy URL đích…', true);
    var apiHost = detectApiHost(),
        payload = 'password=' + encodeURIComponent(passwordCode) +
                  '&alias=' + encodeURIComponent(alias) +
                  '&campaign_id=' + encodeURIComponent(campaignId) +
                  '&display_id=' + encodeURIComponent(displayId) +
                  '&prefix=' + encodeURIComponent(prefix) +
                  '&g-recaptcha-response=' + encodeURIComponent(captchaToken);

    var res = null;
    try {
      res = await httpRequest(apiHost + '/links/get-link-info', {
        method: 'POST',
        data: payload,
        timeout: 25000,
        withCredentials: true,
        headers: link4mPostHeaders()
      });
    } catch (e) {
      res = null;
    }

    var rawResp = (res && res.responseText ? res.responseText : '').trim();
    var json = null;
    try { json = JSON.parse(rawResp); } catch (e) {}

    if (json && json.success && json.url) {
      showResult(json.url);
      saveHistoryItem(json.url);

      var autoCopy = ui.autoCopyChk ? ui.autoCopyChk.checked : readBoolStore(STORAGE_AUTO_COPY, true);
      var autoOpen = ui.autoOpenChk ? ui.autoOpenChk.checked : readBoolStore(STORAGE_AUTO_OPEN, false);
      var statusExtras = [];

      if (autoCopy) {
        copyText(json.url, true);
        statusExtras.push('đã copy');
      }
      if (autoOpen) {
        openUrlSafely(json.url);
        statusExtras.push('đã mở tab');
      }

      setStatus(
        '✓ Lấy URL thành công!' + (statusExtras.length ? ' (' + statusExtras.join(' & ') + ')' : ''),
        false,
        'ok'
      );

      try {
        var clickPayload = 'campaign_id=' + encodeURIComponent(campaignId) +
                           '&display_id=' + encodeURIComponent(displayId) +
                           '&code=' + encodeURIComponent(prefix);
        httpRequest(apiHost + '/widget/click.html', {
          method: 'POST',
          data: clickPayload,
          timeout: 15000,
          withCredentials: true,
          headers: link4mPostHeaders()
        }).catch(function () {});
      } catch (e) {}
      return;
    }

    var fallbackClicked = autoClickPageSubmitButton();
    if (fallbackClicked) {
      setStatus('⚡ Đã tự động bấm nút Tiếp tục trên trang (Session thật)!', false, 'ok');
    } else {
      var errText = (json && (json.info || json.message || json.msg || json.error)) || 'Lấy URL thất bại';
      setStatus('✗ ' + stripHtml(errText), false, 'err');
    }
  }

  async function runWidgetsOnPage(html, subpagePool) {
    var widgets = extractWidgets(html);
    if (widgets.length === 0) return null;
    var ctxList = await Promise.all(widgets.map(function (w) {
      return loadWidgetContext(w).then(function (ctx) {
        return ctx ? { w: w, ctx: ctx } : null;
      });
    }));
    var valid = ctxList.filter(Boolean);
    if (valid.length === 0) return null;
    setStatus('Đang chạy ' + valid.length + ' widget…', true);
    for (var j = 0; j < valid.length; j++) {
      var res = await executeWidget(valid[j].w, valid[j].ctx, subpagePool);
      if (res) return res;
    }
    return null;
  }

  async function startBypass(rawUrl) {
    if (!isLicenseValid) return;
    if (isRunning) return;
    var norm = normalizeInputUrl(rawUrl);
    if (norm.err === 'link4m') {
      setStatus('✗ Đừng nhập URL "Link4m" — hãy nhập URL nhiệm vụ', false, 'err');
      return;
    }
    if (norm.err === 'empty') {
      setStatus('✗ Chưa nhập URL', false, 'err');
      return;
    }
    if (norm.err) {
      setStatus('✗ URL không hợp lệ', false, 'err');
      return;
    }

    isRunning = true;
    hideResult();
    hideNotice();
    hideCfWarning();
    syncControls();

    try {
      initialUrl = norm.url;
      currentTargetUrl = initialUrl;
      setStatus('Đang tải trang nhiệm vụ…', true);

      var fetched = await fetchTargetPage(initialUrl, needGoogleRef ? 'https://www.google.com/' : '');
      if (!fetched.ok) {
        if (fetched.cfBlocked || fetched.status === 403 || fetched.status === 503) {
          showCfWarning(initialUrl);
          setStatus('✗ Trang đích chặn truy cập (HTTP ' + (fetched.status || 403) + ' / Cloudflare) — bấm nút mở trang bên dưới', false, 'err');
        } else if (fetched.status >= 400) {
          setStatus('✗ Trang đích lỗi HTTP ' + fetched.status, false, 'err');
        } else {
          setStatus('✗ Không kết nối được trang đích (hãy bật 1.1.1.1 / WARP nếu bị nhà mạng chặn)', false, 'err');
        }
        return;
      }

      var pageRes = fetched.res;
      currentTargetUrl = fetched.usedUrl || initialUrl;
      if (ui.input) ui.input.value = currentTargetUrl;

      var rootHtml = pageRes.responseText || '',
          subpages = extractInternalLinks(rootHtml, currentTargetUrl, false),
          allNavSubpages = extractInternalLinks(rootHtml, currentTargetUrl, true),
          step2Pool = subpages.length > 0 ? subpages : allNavSubpages,
          parsedTarget = new URL(currentTargetUrl),
          rootWidgets = extractWidgets(rootHtml),
          codeFound = null,
          foundAnyWidget = rootWidgets.length > 0;

      if (rootWidgets.length > 0) {
        codeFound = await runWidgetsOnPage(rootHtml, step2Pool);
      }

      if (!codeFound && (parsedTarget.pathname === '/' || parsedTarget.pathname.length <= 1) && subpages.length > 0) {
        var maxTrySub = Math.min(subpages.length, 4);
        setStatus('Đang quét song song ' + maxTrySub + ' bài viết con…', true);
        var subResults = await Promise.all(subpages.slice(0, maxTrySub).map(function (pickedSubpage) {
          return fetchTargetPage(pickedSubpage, currentTargetUrl, true).then(function (subFetched) {
            if (!subFetched.ok || !subFetched.res || !subFetched.res.responseText) return null;
            var html = subFetched.res.responseText;
            var subWidgets = extractWidgets(html);
            if (subWidgets.length === 0) return null;
            return { url: subFetched.usedUrl || pickedSubpage, html: html };
          }).catch(function () { return null; });
        }));

        for (var sIdx = 0; sIdx < subResults.length; sIdx++) {
          var subItem = subResults[sIdx];
          if (!subItem) continue;
          foundAnyWidget = true;
          currentTargetUrl = subItem.url;
          if (ui.input) ui.input.value = currentTargetUrl;
          var subPool = extractInternalLinks(subItem.html, currentTargetUrl, true);
          if (subPool.length === 0) subPool = step2Pool;
          codeFound = await runWidgetsOnPage(subItem.html, subPool);
          if (codeFound) break;
        }
      }

      if (!codeFound) {
        if (!foundAnyWidget) {
          setStatus('✗ Không tìm thấy widget Link4m trên trang này', false, 'err');
        } else {
          setStatus('⊘ Không lấy được mã hợp lệ (hãy dán link bài viết cụ thể ở Bước 3)', false, 'warn');
        }
        return;
      }

      await submitCodeAndGetFinalUrl(codeFound);
    } catch (e) {
      setStatus('✗ Có lỗi xảy ra: ' + formatErr(e), false, 'err');
    } finally {
      isRunning = false;
      syncControls();
    }
  }

  function isCloudflareChallenge() {
    var t = (document.title || '').trim().toLowerCase().replace(/[.…]+/g, '');
    return t === 'chờ một chút' || t === 'just a moment';
  }

  async function waitCloudflare() {
    if (!isCloudflareChallenge()) return;
    setStatus('⏳ Chờ Cloudflare…', true);
    while (isCloudflareChallenge()) await sleepWithCountdown(250);
  }

  function waitPageLoad() {
    return new Promise(function (resolve) {
      if (document.readyState !== 'loading') return resolve('ready');
      document.addEventListener('DOMContentLoaded', function () { resolve('dom'); }, { once: true });
      setTimeout(function () { resolve('fallback'); }, LOAD_TIMEOUT);
    });
  }

  function hasGateCaptcha(root) {
    var h4s = (root || document).querySelectorAll('h4');
    for (var i = 0; i < h4s.length; i++) {
      if (/check captcha để tiếp tục tới trang đích|check the captcha to continue to the landing page/i.test((h4s[i].textContent || '').replace(/\s+/g, ' '))) {
        return true;
      }
    }
    return false;
  }

  async function waitInstructionWrapper() {
    var tid = 'wrapper';
    timers[tid] = { label: 'Chờ nội dung trang', end: Date.now() + WRAPPER_TIMEOUT };
    renderStatus();
    setStatus('Chờ nội dung hướng dẫn…', true);
    var start = Date.now(), wrapper = null, blockedByCaptcha = false;

    try {
      await new Promise(function (resolve) {
        var done = false, obs = null, iv = null;
        function finish() {
          if (done) return;
          done = true;
          if (obs) obs.disconnect();
          if (iv) clearInterval(iv);
          resolve();
        }
        function check() {
          var w = document.getElementById('advertise-html-wrapper');
          if (w && (w.innerHTML || '').trim() !== '') {
            if (hasGateCaptcha(w)) { blockedByCaptcha = true; wrapper = null; }
            else wrapper = w;
            return finish();
          }
          if (hasGateCaptcha(document)) {
            blockedByCaptcha = true;
            wrapper = null;
            return finish();
          }
          if (Date.now() - start >= WRAPPER_TIMEOUT) return finish();
        }
        check();
        if (!done) {
          obs = new MutationObserver(check);
          obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
          iv = setInterval(check, 120);
        }
      });
    } finally {
      delete timers[tid];
      renderStatus();
    }

    if (blockedByCaptcha) {
      setStatus('👉 Hãy tick reCaptcha trên trang để sang bước lấy mã', false, 'warn');
      toggleForm(false);
      return false;
    }
    if (!wrapper) {
      setStatus('⛔ Dừng — không có nội dung hướng dẫn', false, 'err');
      return false;
    }

    setStatus('Đang kiểm tra hướng dẫn…', true);
    var heading = null, gStart = Date.now();
    while (Date.now() - gStart < GUIDE_TIMEOUT) {
      var curWrap = document.getElementById('advertise-html-wrapper') || wrapper,
          h4 = curWrap ? curWrap.querySelector('h4') : null;
      if (h4 && /HƯỚNG\s*DẪN\s*LẤY\s*MÃ/i.test(h4.textContent || '')) {
        heading = h4;
        break;
      }
      await sleepWithCountdown(100);
    }

    if (heading) {
      var box = document.getElementById('advertise-html-wrapper') || wrapper,
          links = box.querySelectorAll('a[href]'),
          foundGoogle = false;
      for (var i = 0; i < links.length; i++) {
        if (/google\.com/i.test(links[i].getAttribute('href') || '')) {
          foundGoogle = true;
          break;
        }
      }
      needGoogleRef = foundGoogle;
    } else {
      needGoogleRef = false;
    }
    return true;
  }

  function bootstrap() {
    if (/^\/go\/not-found/.test(location.pathname)) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
      return;
    }

    mountUI();

    (async function () {
      var saved = readSavedKey();
      if (saved) {
        if (ui.keyInput) ui.keyInput.value = saved;
        setStatus('Đang kiểm tra Key đã lưu…', true, 'info');
        var check = await verifyKeyWithServer(saved);
        applyLicenseState(check.ok, check.ok ? check : null);
        if (!check.ok) {
          if (ui.keyMsg) ui.keyMsg.textContent = check.msg;
          setStatus('🔒 ' + check.msg, false, 'warn');
        }
      } else {
        applyLicenseState(false, null);
        setStatus('🔒 Vui lòng nhập Key để mở khóa tool', false, 'warn');
      }

      if (!isLicenseValid) {
        await waitForKeyUnlock();
      }
      await waitCloudflare();
      await waitPageLoad();
      var ok = await waitInstructionWrapper();
      if (!ok) return;
      isReady = true;
      syncControls();
      toggleForm(true);
      await autoDiscoverAndSolve();
    }());
  }

  bootstrap();
}());
