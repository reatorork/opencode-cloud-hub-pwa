/* OpenCode Cloud Hub — app.js (vanilla JS, no build step, loaded with defer) */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  const APP_VERSION = '1.2.0';

  const KEYS = {
    token: 'och.token',
    codespace: 'och.codespace',
    backend: 'och.backend',
    autoping: 'och.autoping',
    lastPing: 'och.lastPing',
    lastPingMs: 'och.lastPingMs',
    pingStats: 'och.pingStats',
    lastPairLink: 'och.lastPairLink',
    lastPairLinkAt: 'och.lastPairLinkAt',
    preconfigVersion: 'och.preconfigVersion'
  };

  const GITHUB_API = 'https://api.github.com';
  const REPO_URL = 'https://github.com/reatorork/opencode-cloud-hub';
  const FRESH_JUST_NOW_MS = 5000;
  const DIAG_HEALTH_TIMEOUT_MS = 4000;
  const DIAG_STATUS_TIMEOUT_MS = 5000;
  const TOKEN_CHECK_TIMEOUT_MS = 10000;
  const PULL_START_SLOP_PX = 6;
  const PULL_THRESHOLD_PX = 70;
  const PULL_MAX_PX = 90;
  const PULL_RESET_DELAY_MS = 300;
  const QR_CANVAS_SIZE = 220;
  const QR_QUIET_MODULES = 4;
  const TIMER_BUDGET_SECONDS = 240 * 60;
  const LOW_TIME_SECONDS = 15 * 60;
  const AUTOPING_INTERVAL_MS = 15 * 60 * 1000;
  const PING_TIMEOUT_MS = 15000;
  const PAIR_TIMEOUT_MS = 250000;
  const PAIR_LINK_TTL_MS = 5 * 60 * 1000;
  const REQUEST_TIMEOUT_MS = 15000;
  const POLL_SLOW_MS = 10000;
  const POLL_FAST_MS = 5000;
  const FAST_POLL_MAX_MS = 5 * 60 * 1000;
  const REFRESH_AFTER_PING_MS = 1500;
  const TOAST_TTL_MS = 3800;
  const TOAST_MAX = 3;
  const ACTIVITY_MAX = 5;
  const ERROR_TOAST_THROTTLE_MS = 30000;
  const PAIR_META_TEXT = 'Действует 5 минут · одноразовая';
  const CODESPACE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  function $(id) {
    return document.getElementById(id);
  }

  function on(id, type, handler) {
    const node = $(id);
    if (node) node.addEventListener(type, handler);
  }

  function valueOf(id) {
    const node = $(id);
    return node && typeof node.value === 'string' ? node.value : '';
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setNodeContent(node, child) {
    if (!node) return;
    clearNode(node);
    node.appendChild(child);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function fmtClock(date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  function fmtClockSec(date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
  }

  function fmtDateTime(ms) {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '—';
    try {
      return d.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (err) {
      return d.toLocaleString();
    }
  }

  function fmtAgo(elapsedMs) {
    const ms = Math.max(0, Number(elapsedMs) || 0);
    if (ms < FRESH_JUST_NOW_MS) return 'обновлено только что';
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return 'обновлено ' + sec + ' с назад';
    const min = Math.floor(sec / 60);
    return 'обновлено ' + min + ' мин назад';
  }

  function fmtUptime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    if (total < 60) return total + ' с';
    if (total < 3600) return Math.floor(total / 60) + ' мин';
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h + ' ч ' + m + ' мин';
  }

  function todayKey(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function vibrate(pattern) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
    } catch (err) {
      /* vibration is best-effort */
    }
  }

  function setBtnLoading(btn, loading) {
    if (!btn) return;
    btn.classList.toggle('is-loading', !!loading);
    if (loading) btn.setAttribute('aria-busy', 'true');
    else btn.removeAttribute('aria-busy');
  }

  const STORE = {
    get(key, fallback) {
      try {
        const v = window.localStorage.getItem(key);
        return v === null ? fallback : v;
      } catch (err) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, String(value));
      } catch (err) {
        /* storage may be unavailable (private mode) */
      }
    },
    remove(key) {
      try {
        window.localStorage.removeItem(key);
      } catch (err) {
        /* ignore */
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Embedded preconfiguration (injected by the Android WebView wrapper)
  // ---------------------------------------------------------------------------

  let appInitialized = false;

  function isValidPreconfigBackend(value) {
    if (typeof value !== 'string' || !value) return false;
    if (/\s/.test(value)) return false;
    if (!/^https:\/\//i.test(value)) return false;
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:' || !parsed.hostname) return false;
      if (parsed.username || parsed.password) return false;
      return true;
    } catch (err) {
      return false;
    }
  }

  function applyPreconfig(cfg, opts) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return false;
    if (typeof cfg.token !== 'string') return false;
    const token = cfg.token.trim();
    if (!token) return false;
    if (typeof cfg.codespace !== 'string') return false;
    const codespace = cfg.codespace.trim();
    if (!codespace || !CODESPACE_NAME_RE.test(codespace)) return false;

    const backend = isValidPreconfigBackend(cfg.backend) ? cfg.backend : '';
    let version = '1';
    try {
      if (cfg.version !== undefined && cfg.version !== null) {
        const normalized = String(cfg.version).trim();
        if (normalized) version = normalized;
      }
    } catch (err) {
      version = '1';
    }
    const autoPingEnabled = cfg.autoPing !== false;

    try {
      const ls = window.localStorage;
      if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function' ||
          typeof ls.removeItem !== 'function') {
        return false;
      }

      const storedVersion = ls.getItem(KEYS.preconfigVersion);
      if (storedVersion !== null && storedVersion !== undefined && String(storedVersion) === version) {
        return false;
      }

      const prevToken = ls.getItem(KEYS.token);
      const prevCodespace = ls.getItem(KEYS.codespace);

      ls.setItem(KEYS.token, token);
      ls.setItem(KEYS.codespace, codespace);
      ls.setItem(KEYS.backend, backend);
      ls.setItem(KEYS.autoping, autoPingEnabled ? '1' : '');
      if (prevToken !== token || prevCodespace !== codespace) {
        ls.removeItem(KEYS.lastPairLink);
        ls.removeItem(KEYS.lastPairLinkAt);
      }
      ls.setItem(KEYS.preconfigVersion, version);
      const savedVersion = ls.getItem(KEYS.preconfigVersion);
      if (savedVersion === null || savedVersion === undefined || String(savedVersion) !== version) {
        return false;
      }
    } catch (err) {
      return false;
    }

    const options = opts || {};
    if (options.reload === true && appInitialized) {
      try {
        if (window.location && typeof window.location.reload === 'function') {
          window.location.reload();
        }
      } catch (err) {
        /* reload is best-effort */
      }
    }
    return true;
  }

  window.__ochApplyPreconfig = function (cfg) {
    return applyPreconfig(cfg, { reload: true });
  };

  // ---------------------------------------------------------------------------
  // App state
  // ---------------------------------------------------------------------------

  const config = {
    token: '',
    codespace: '',
    backend: ''
  };

  let stateKey = 'other';
  let stateKnown = false;
  let availableSince = 0;
  let lastUsedAt = null;

  let refreshing = false;
  let pollTimer = null;
  let pollIntervalMs = POLL_SLOW_MS;
  let fastPollTarget = null;
  let fastPollUntil = 0;
  let clockTimer = null;

  let actionBusy = null; // 'start' | 'stop' | null
  let pingInFlight = false;
  let pairInFlight = false;
  let discovering = false;

  let autopingEnabled = false;
  let autopingTimer = null;
  let autopingNextAt = 0;
  let autopingAttemptedUnknown = false;

  let pairLink = '';
  let pairLinkAt = 0;
  let pairMetaOverride = '';

  let lastErrorToast = { message: '', at: 0 };
  let deferredInstallPrompt = null;

  // v1.2.0 freshness / diagnostics / offline / refresh state
  let lastUpdatedAt = 0;
  let lastDiagAt = 0;
  let diagInFlight = false;
  let diagRanOnce = false;
  let refreshUiDepth = 0;
  let refreshNetworkError = false;
  let refreshAllInFlight = false;

  // Pull-to-refresh state
  let pullStartY = null;
  let pullActive = false;
  let pullDelta = 0;
  let pullBusy = false;

  // Token check state
  let tokenChecking = false;

  // Pair QR / Wake Lock state
  let pairQrLink = '';
  let wakeLockSentinel = null;
  let wakeLockPending = false;
  let wakeLockHeld = false;

  // PWA update state
  let swRegistration = null;
  let swReloading = false;
  let swReloadScheduled = false;
  let swUpdateBannerShown = false;

  // ---------------------------------------------------------------------------
  // Configuration / backend
  // ---------------------------------------------------------------------------

  function loadConfig() {
    config.token = String(STORE.get(KEYS.token, '') || '');
    config.codespace = String(STORE.get(KEYS.codespace, '') || '');
    config.backend = String(STORE.get(KEYS.backend, '') || '');

    const tokenInput = $('token-input');
    if (tokenInput) tokenInput.value = config.token;
    const codespaceInput = $('codespace-input');
    if (codespaceInput) codespaceInput.value = config.codespace;
    const backendInput = $('backend-input');
    if (backendInput) backendInput.value = config.backend;

    // Restore a persisted pair link only while it is still within its 5-minute validity.
    const storedLink = String(STORE.get(KEYS.lastPairLink, '') || '').trim();
    const storedAt = parseInt(String(STORE.get(KEYS.lastPairLinkAt, '') || ''), 10);
    const now = Date.now();
    if (storedLink && Number.isFinite(storedAt) && storedAt > 0 && now - storedAt < PAIR_LINK_TTL_MS) {
      pairLink = storedLink;
      pairLinkAt = storedAt > now ? now : storedAt;
    } else {
      pairLink = '';
      pairLinkAt = 0;
      STORE.remove(KEYS.lastPairLink);
      STORE.remove(KEYS.lastPairLinkAt);
    }
  }

  function isConfigured() {
    return !!(config.token && config.codespace);
  }

  function isHttpsUrl(value) {
    try {
      const u = new URL(value);
      return u.protocol === 'https:' && !!u.hostname;
    } catch (err) {
      return false;
    }
  }

  function computeBackend() {
    const manual = String(config.backend || '').trim().replace(/\/+$/, '');
    // Only use a custom backend when it is a valid https:// URL; otherwise fall back to default.
    if (manual && /^https:\/\//i.test(manual) && isHttpsUrl(manual)) return manual;
    const cs = String(config.codespace || '').trim();
    if (!cs || !CODESPACE_NAME_RE.test(cs)) return '';
    return 'https://' + cs + '-8080.app.github.dev';
  }

  function validateConfigInput(codespace, backend) {
    if (codespace && !CODESPACE_NAME_RE.test(codespace)) {
      return {
        field: 'codespace',
        error: 'Некорректное имя Codespace: допустимы латинские буквы, цифры, «-» и «_» (до 100 символов).'
      };
    }
    if (backend) {
      if (!/^https:\/\//i.test(backend)) {
        return { field: 'backend', error: 'Адрес backend должен начинаться с https://' };
      }
      if (/\s/.test(backend)) {
        return { field: 'backend', error: 'Адрес backend не должен содержать пробелы.' };
      }
      if (!isHttpsUrl(backend)) {
        return {
          field: 'backend',
          error: 'Некорректный адрес backend. Пример: https://<codespace>-8080.app.github.dev'
        };
      }
      let parsed = null;
      try {
        parsed = new URL(backend);
      } catch (err) {
        parsed = null;
      }
      if (parsed && (parsed.username || parsed.password)) {
        return { field: 'backend', error: 'Адрес backend не должен содержать логин или пароль.' };
      }
    }
    return null;
  }

  function updateHeader() {
    const title = $('codespace-title');
    if (title) title.textContent = config.codespace || 'Codespace';
  }

  function resetForNewTarget() {
    lastUsedAt = null;
    stateKnown = false;
    autopingAttemptedUnknown = false;
    autopingNextAt = 0;
    clearPairLink();
    applyState('other', 'Нет данных', 'Данные ещё не загружены');
    updateTimer();
    renderPairUI();
  }

  function saveConfig() {
    const prevCodespace = config.codespace;
    const prevBackend = computeBackend();

    const token = valueOf('token-input').trim();
    const codespace = valueOf('codespace-input').trim();
    const backend = valueOf('backend-input').trim().replace(/\/+$/, '');

    const validation = validateConfigInput(codespace, backend);
    if (validation) {
      showBanner(validation.error);
      toast(validation.error, 'error');
      const field = $(validation.field === 'codespace' ? 'codespace-input' : 'backend-input');
      if (field && typeof field.focus === 'function') {
        try {
          field.focus();
        } catch (err) {
          /* focus is best-effort */
        }
      }
      renderButtons();
      return;
    }

    config.token = token;
    config.codespace = codespace;
    config.backend = backend;

    STORE.set(KEYS.token, token);
    STORE.set(KEYS.codespace, codespace);
    STORE.set(KEYS.backend, backend);

    const backendInput = $('backend-input');
    if (backendInput && backendInput.value !== backend) backendInput.value = backend;

    const changedTarget = prevCodespace !== codespace || prevBackend !== computeBackend();
    if (changedTarget) resetForNewTarget();

    updateHeader();
    hideBanner();

    if (!isConfigured()) {
      hideDash();
      setSettingsOpen(true);
      toast('Укажите GitHub-токен и имя Codespace', 'warn');
      renderButtons();
      return;
    }

    showDash();
    setSettingsOpen(false);
    fastPollTarget = null;
    pollIntervalMs = POLL_SLOW_MS;
    refreshCodespace();
    scheduleNextPoll(POLL_SLOW_MS);
    if (autopingEnabled) startAutoping();
    renderButtons();
    logActivity('Настройки сохранены');
    toast('Настройки сохранены', 'success');
  }

  function showDash() {
    const dash = $('dash');
    if (dash) dash.hidden = false;
  }

  function hideDash() {
    const dash = $('dash');
    if (dash) dash.hidden = true;
  }

  function setSettingsOpen(open) {
    const panel = $('settings-panel');
    const toggle = $('settings-toggle');
    if (!toggle) return; // without a toggle the panel stays always visible
    if (panel) panel.classList.toggle('is-open', !!open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function toggleSettings() {
    const panel = $('settings-panel');
    const toggle = $('settings-toggle');
    const isOpen = panel
      ? panel.classList.contains('is-open')
      : !!(toggle && toggle.getAttribute('aria-expanded') === 'true');
    setSettingsOpen(!isOpen);
  }

  // ---------------------------------------------------------------------------
  // Toasts & activity log
  // ---------------------------------------------------------------------------

  function toast(message, type) {
    const container = $('toast-container');
    if (!container) return;
    const kinds = { success: true, error: true, info: true, warn: true };
    const kind = kinds[type] ? type : 'info';
    if (kind === 'error') vibrate([12, 30, 12]);
    const el = document.createElement('div');
    el.className = 'toast toast--' + kind;
    el.setAttribute('role', 'status');
    el.textContent = String(message);
    container.appendChild(el);
    while (container.children.length > TOAST_MAX) {
      container.removeChild(container.firstElementChild);
    }
    const remove = function () {
      if (el.parentNode === container) container.removeChild(el);
    };
    el.addEventListener('click', remove);
    setTimeout(remove, TOAST_TTL_MS);
  }

  function logActivity(message) {
    const list = $('activity-list');
    if (!list) return;
    const li = document.createElement('li');
    li.className = 'activity-item';
    const timeEl = document.createElement('span');
    timeEl.className = 'activity-time';
    timeEl.textContent = fmtClockSec(new Date());
    const msgEl = document.createElement('span');
    msgEl.className = 'activity-message';
    msgEl.textContent = String(message);
    li.appendChild(timeEl);
    li.appendChild(document.createTextNode(' '));
    li.appendChild(msgEl);
    list.insertBefore(li, list.firstElementChild || null);
    while (list.children.length > ACTIVITY_MAX) {
      list.removeChild(list.lastElementChild);
    }
  }

  // ---------------------------------------------------------------------------
  // Connection banner
  // ---------------------------------------------------------------------------

  function showBanner(message) {
    const banner = $('connection-banner');
    if (!banner) return;
    banner.textContent = String(message);
    banner.hidden = false;
  }

  function hideBanner() {
    const banner = $('connection-banner');
    if (!banner) return;
    banner.hidden = true;
    banner.textContent = '';
  }

  function reportGitHubError(message, opts) {
    // skipBanner is used for offline (network) failures: #offline-banner reports those
    // instead, so the two banners do not double up.
    if (!(opts && opts.skipBanner)) showBanner(message);
    const now = Date.now();
    if (now - lastErrorToast.at >= ERROR_TOAST_THROTTLE_MS || lastErrorToast.message !== message) {
      lastErrorToast = { message: message, at: now };
      toast(message, 'error');
      logActivity(message);
    }
  }

  function githubErrorText(status) {
    if (status === 401) return 'Токен недействителен или истёк. Обновите GitHub PAT в настройках.';
    if (status === 403) return 'Нет доступа (403). Проверьте scope codespace у токена.';
    if (status === 404) return 'Codespace не найден (404). Проверьте имя в настройках.';
    if (status === 422) return 'GitHub отклонил запрос (422). Проверьте имя Codespace.';
    if (status === 429) return 'GitHub API: слишком много запросов (429). Подождите немного.';
    if (status >= 500) return 'GitHub API временно недоступен (' + status + '). Повторим позже.';
    return 'GitHub API: ошибка ' + status + '.';
  }

  function githubActionErrorText(status, actionWord) {
    if (status === 401) return 'GitHub: токен недействителен или просрочен (401).';
    if (status === 403) {
      return 'GitHub: недостаточно прав, чтобы ' + actionWord + ' Codespace (403). Нужен токен с правом codespaces.';
    }
    if (status === 404) return 'Codespace не найден (404). Проверьте имя в настройках.';
    if (status === 422) return 'GitHub отклонил запрос (422).';
    if (429 === status) return 'GitHub API: слишком много запросов (429). Попробуйте позже.';
    if (status >= 500) return 'GitHub API временно недоступен (' + status + ').';
    return 'GitHub API: ошибка ' + status + '.';
  }

  // ---------------------------------------------------------------------------
  // GitHub API
  // ---------------------------------------------------------------------------

  function githubHeaders(token) {
    return {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  async function apiRequest(path, options) {
    const opts = options || {};
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(GITHUB_API + path, {
        method: opts.method || 'GET',
        headers: githubHeaders(config.token),
        signal: controller.signal,
        cache: 'no-store'
      });
      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (err) {
          data = null;
        }
      }
      return { ok: res.ok, status: res.status, data: data };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------------------------------------------------------------------------
  // Backend helper (Codespaces PWA helper on port 8080)
  // ---------------------------------------------------------------------------

  async function postJson(url, body, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: controller.signal,
        cache: 'no-store'
      });
      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (err) {
          data = null;
        }
      }
      return { ok: res.ok, status: res.status, data: data };
    } finally {
      clearTimeout(timer);
    }
  }

  // Codespaces becomes Available a few seconds before postStartCommand finishes publishing
  // port 8080. After a fresh start, retry /ping and /pair network failures for up to 30 s
  // instead of surfacing a transient "Backend недоступен".
  async function postJsonReady(url, body, timeoutMs) {
    const deadline = Date.now() + 30000;
    let attempt = 0;
    for (;;) {
      try {
        return await postJson(url, body, timeoutMs);
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        const recent = availableSince > 0 && (Date.now() - availableSince) < 45000;
        if (recent && Date.now() < deadline && attempt < 8) {
          attempt += 1;
          await new Promise(function (resolve) { setTimeout(resolve, 3000); });
          continue;
        }
        throw err;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Codespace state, polling, timer
  // ---------------------------------------------------------------------------

  function normalizeState(raw) {
    const key = String(raw || '').toLowerCase();
    if (key === 'available') return { key: 'available', label: 'Доступен' };
    if (
      key === 'starting' || key === 'updating' || key === 'provisioning' ||
      key === 'queued' || key === 'created' || key === 'awaiting'
    ) {
      return { key: 'starting', label: 'Запускается' };
    }
    if (key === 'shutdown') return { key: 'shutdown', label: 'Выключен' };
    if (key === 'stopping') return { key: 'stopping', label: 'Останавливается' };
    if (key === 'failed') return { key: 'other', label: 'Ошибка' };
    if (key === 'archived') return { key: 'other', label: 'Архив' };
    return { key: 'other', label: 'Неизвестно' };
  }

  function stateDescription(key, rawState) {
    if (key === 'available') return 'Готов к подключению';
    if (key === 'starting') return 'GitHub поднимает контейнер…';
    if (key === 'shutdown') return 'Нажмите «Запустить Codespace»';
    if (key === 'stopping') return 'GitHub останавливает контейнер…';
    return rawState ? 'Состояние GitHub: ' + rawState : 'Состояние неизвестно';
  }

  function applyState(key, label, subText) {
    const prevKey = stateKey;
    stateKey = key;
    if (key === 'available') {
      if (prevKey !== 'available') availableSince = Date.now();
    } else {
      availableSince = 0;
    }
    const badge = $('state-badge');
    if (badge) badge.dataset.state = key;
    if (document.body) document.body.dataset.state = key;
    const labelEl = $('state-label');
    if (labelEl) labelEl.textContent = label;
    const subEl = $('state-sub');
    if (subEl && typeof subText === 'string') subEl.textContent = subText;
    renderButtons();
  }

  function applyCodespaceData(data) {
    const rawState = data && data.state !== undefined && data.state !== null ? String(data.state) : '';
    const norm = normalizeState(rawState);

    const title = $('codespace-title');
    if (title) {
      const name = typeof data.name === 'string' && data.name ? data.name : config.codespace;
      title.textContent = name || 'Codespace';
    }

    stateKnown = !!rawState;
    applyState(norm.key, norm.label, stateDescription(norm.key, rawState));

    lastUsedAt = data && typeof data.last_used_at === 'string' && data.last_used_at
      ? data.last_used_at
      : null;
    updateTimer();

    const metaEl = $('codespace-meta');
    if (metaEl) {
      let machine = '';
      if (data && data.machine && typeof data.machine === 'object') {
        machine = String(data.machine.display_name || data.machine.name || '');
      } else if (data && typeof data.machine === 'string') {
        machine = data.machine;
      }
      const location = data && data.location ? String(data.location) : '';
      const metaText = [machine, location].filter(Boolean).join(' · ');
      metaEl.textContent = metaText;
      metaEl.hidden = !metaText;
    }

    if (fastPollTarget && stateKey === fastPollTarget) {
      fastPollTarget = null;
      pollIntervalMs = POLL_SLOW_MS;
    }
  }

  // ---------------------------------------------------------------------------
  // Freshness, offline banner, refresh-all
  // ---------------------------------------------------------------------------

  function beginRefreshUI() {
    refreshUiDepth += 1;
    if (refreshUiDepth !== 1) return;
    if (document.body) document.body.classList.add('is-refreshing');
    setBtnLoading($('refresh-btn'), true);
  }

  function endRefreshUI() {
    if (refreshUiDepth > 0) refreshUiDepth -= 1;
    if (refreshUiDepth !== 0) return;
    if (document.body) document.body.classList.remove('is-refreshing');
    setBtnLoading($('refresh-btn'), false);
  }

  function updateFreshness() {
    const lastEl = $('last-updated');
    if (lastEl) {
      lastEl.textContent = lastUpdatedAt ? fmtAgo(Date.now() - lastUpdatedAt) : 'Ожидание данных…';
    }
    const diagEl = $('diag-updated');
    if (diagEl) {
      diagEl.textContent = lastDiagAt
        ? 'обновлено ' + fmtClockSec(new Date(lastDiagAt))
        : '—';
    }
  }

  function isNavigatorOffline() {
    try {
      return navigator.onLine === false;
    } catch (err) {
      return false;
    }
  }

  function syncOfflineBanner() {
    const el = $('offline-banner');
    if (!el) return;
    el.hidden = !(isNavigatorOffline() || refreshNetworkError);
  }

  async function refreshCodespace() {
    if (!isConfigured()) {
      showBanner('Укажите GitHub-токен и имя Codespace в настройках.');
      return null;
    }
    if (refreshing) return null;
    refreshing = true;
    beginRefreshUI();
    try {
      const r = await apiRequest('/user/codespaces/' + encodeURIComponent(config.codespace), { method: 'GET' });
      if (!r.ok) {
        reportGitHubError(githubErrorText(r.status));
        return null;
      }
      if (!r.data || typeof r.data !== 'object') {
        reportGitHubError('GitHub API вернул неожиданный ответ.');
        return null;
      }
      refreshNetworkError = false;
      syncOfflineBanner();
      hideBanner();
      lastErrorToast = { message: '', at: 0 };
      lastUpdatedAt = Date.now();
      updateFreshness();
      applyCodespaceData(r.data);
      if (!diagRanOnce) {
        diagRanOnce = true;
        runDiagnostics();
      }
      return r.data;
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      if (aborted) {
        reportGitHubError('GitHub API не ответил вовремя (таймаут 15 с).');
      } else {
        // Network failure: #offline-banner takes over from #connection-banner.
        refreshNetworkError = true;
        syncOfflineBanner();
        reportGitHubError('Нет связи с GitHub API. Проверьте интернет.', { skipBanner: true });
      }
      return null;
    } finally {
      refreshing = false;
      endRefreshUI();
    }
  }

  async function refreshAll() {
    if (refreshAllInFlight) return;
    refreshAllInFlight = true;
    beginRefreshUI();
    try {
      await refreshCodespace();
      await runDiagnostics();
    } catch (err) {
      /* refreshAll never rejects */
    } finally {
      refreshAllInFlight = false;
      endRefreshUI();
    }
  }

  function handleOnline() {
    refreshNetworkError = false;
    syncOfflineBanner();
    if (!isConfigured()) return;
    toast('Соединение восстановлено', 'success');
    refreshAll();
  }

  function handleOffline() {
    syncOfflineBanner();
  }

  function scheduleNextPoll(delay) {
    if (pollTimer) clearTimeout(pollTimer);
    const ms = typeof delay === 'number' ? delay : pollIntervalMs;
    pollTimer = setTimeout(pollTick, ms);
  }

  async function pollTick() {
    pollTimer = null;
    if (!isConfigured()) {
      scheduleNextPoll(POLL_SLOW_MS);
      return;
    }
    if (document.hidden) {
      scheduleNextPoll(pollIntervalMs);
      return;
    }
    await refreshCodespace();
    if (fastPollTarget && (stateKey === fastPollTarget || Date.now() > fastPollUntil)) {
      fastPollTarget = null;
      pollIntervalMs = POLL_SLOW_MS;
    }
    if (!pollTimer) scheduleNextPoll(pollIntervalMs);
  }

  async function manualRefresh() {
    await refreshAll();
  }

  function updateTimer() {
    const valueEl = $('timer-value');
    const labelEl = $('timer-label');
    const fillEl = $('session-progress-fill');
    const barEl = $('session-progress');
    const lastUsedEl = $('last-used');

    const ts = lastUsedAt ? Date.parse(lastUsedAt) : NaN;

    if (!lastUsedAt || Number.isNaN(ts)) {
      if (valueEl) {
        valueEl.textContent = '—';
        valueEl.classList.remove('is-low');
      }
      if (labelEl) labelEl.textContent = 'Сессия не активна';
      if (fillEl) fillEl.style.width = '0%';
      if (barEl) {
        barEl.setAttribute('aria-valuenow', '0');
        barEl.setAttribute('aria-valuetext', 'Нет данных о сессии');
        barEl.classList.remove('is-low');
      }
      if (lastUsedEl) lastUsedEl.textContent = '—';
      return;
    }

    const elapsedSec = (Date.now() - ts) / 1000;
    const remaining = Math.max(0, TIMER_BUDGET_SECONDS - elapsedSec);
    const secs = Math.max(0, Math.ceil(remaining));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;

    if (valueEl) valueEl.textContent = h + ':' + pad2(m) + ':' + pad2(s);

    if (labelEl) {
      if (remaining > 60 * 60) labelEl.textContent = 'Запас сессии';
      else if (remaining >= LOW_TIME_SECONDS) labelEl.textContent = 'Сессия истекает';
      else labelEl.textContent = 'Почти лимит';
    }

    const pct = Math.max(0, Math.min(100, (remaining / TIMER_BUDGET_SECONDS) * 100));
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
    if (barEl) {
      barEl.setAttribute('aria-valuenow', String(Math.round(pct)));
      barEl.setAttribute('aria-valuetext', 'Осталось ' + h + ' ч ' + m + ' мин');
    }

    const low = remaining < LOW_TIME_SECONDS;
    if (valueEl) valueEl.classList.toggle('is-low', low);
    if (barEl) barEl.classList.toggle('is-low', low);
    if (lastUsedEl) lastUsedEl.textContent = fmtDateTime(ts);
  }

  function renderButtons() {
    const configured = isConfigured();
    const busy = !!actionBusy;

    const startBtn = $('start-btn');
    if (startBtn) {
      startBtn.disabled = !configured || busy || stateKey !== 'shutdown';
    }
    const stopBtn = $('stop-btn');
    if (stopBtn) {
      stopBtn.disabled = !configured || busy || !(stateKey === 'available' || stateKey === 'starting');
    }
    const pingBtn = $('ping-btn');
    if (pingBtn) {
      pingBtn.disabled = !configured || busy || stateKey !== 'available' || pingInFlight;
    }
    const pairBtn = $('pair-btn');
    if (pairBtn) {
      pairBtn.disabled = !configured || busy || stateKey !== 'available' || pairInFlight;
    }
    const shareBtn = $('share-link-btn');
    if (shareBtn) {
      const hasValidLink = !!(pairLink && pairRemainingMs() > 0 && !pairInFlight);
      shareBtn.disabled = !hasValidLink;
    }
  }

  // ---------------------------------------------------------------------------
  // Start / stop Codespace
  // ---------------------------------------------------------------------------

  async function startCodespace() {
    if (actionBusy || stateKey !== 'shutdown') return;
    if (!isConfigured()) {
      toast('Сначала укажите токен и имя Codespace', 'warn');
      setSettingsOpen(true);
      return;
    }
    const btn = $('start-btn');
    actionBusy = 'start';
    setBtnLoading(btn, true);
    vibrate(10);
    renderButtons();
    try {
      const r = await apiRequest(
        '/user/codespaces/' + encodeURIComponent(config.codespace) + '/start',
        { method: 'POST' }
      );
      if (!r.ok) {
        const msg = githubActionErrorText(r.status, 'запустить');
        showBanner(msg);
        toast(msg, 'error');
        logActivity('Ошибка запуска · HTTP ' + r.status);
        return;
      }
      toast('Запуск Codespace…', 'info');
      logActivity('Запрошен запуск Codespace');
      stateKnown = true;
      applyState('starting', 'Запускается', 'GitHub поднимает контейнер…');
      fastPollTarget = 'available';
      fastPollUntil = Date.now() + FAST_POLL_MAX_MS;
      pollIntervalMs = POLL_FAST_MS;
      scheduleNextPoll(2000);
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      const msg = aborted
        ? 'GitHub не ответил вовремя. Попробуйте ещё раз.'
        : 'Нет связи с GitHub API. Проверьте интернет.';
      showBanner(msg);
      toast(msg, 'error');
      logActivity('Ошибка запуска · ' + (aborted ? 'таймаут' : 'сеть'));
    } finally {
      actionBusy = null;
      setBtnLoading(btn, false);
      renderButtons();
    }
  }

  async function stopCodespace() {
    if (actionBusy) return;
    if (!(stateKey === 'available' || stateKey === 'starting')) return;
    if (!isConfigured()) {
      toast('Сначала укажите токен и имя Codespace', 'warn');
      setSettingsOpen(true);
      return;
    }
    const btn = $('stop-btn');
    actionBusy = 'stop';
    setBtnLoading(btn, true);
    vibrate(10);
    renderButtons();
    try {
      const r = await apiRequest(
        '/user/codespaces/' + encodeURIComponent(config.codespace) + '/stop',
        { method: 'POST' }
      );
      if (!r.ok) {
        const msg = githubActionErrorText(r.status, 'остановить');
        showBanner(msg);
        toast(msg, 'error');
        logActivity('Ошибка остановки · HTTP ' + r.status);
        return;
      }
      toast('Останавливаем Codespace…', 'info');
      logActivity('Запрошена остановка Codespace');
      stateKnown = true;
      applyState('stopping', 'Останавливается', 'GitHub останавливает контейнер…');
      fastPollTarget = 'shutdown';
      fastPollUntil = Date.now() + FAST_POLL_MAX_MS;
      pollIntervalMs = POLL_FAST_MS;
      scheduleNextPoll(2000);
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      const msg = aborted
        ? 'GitHub не ответил вовремя. Попробуйте ещё раз.'
        : 'Нет связи с GitHub API. Проверьте интернет.';
      showBanner(msg);
      toast(msg, 'error');
      logActivity('Ошибка остановки · ' + (aborted ? 'таймаут' : 'сеть'));
    } finally {
      actionBusy = null;
      setBtnLoading(btn, false);
      renderButtons();
    }
  }

  // ---------------------------------------------------------------------------
  // Ping & auto-ping
  // ---------------------------------------------------------------------------

  function setPingStatus(text) {
    const el = $('ping-status');
    if (el) el.textContent = text;
  }

  function getLastPingMs() {
    const raw = STORE.get(KEYS.lastPing, '');
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function getLastPingMsValue() {
    const raw = STORE.get(KEYS.lastPingMs, '');
    if (raw === '' || raw === null || raw === undefined) return null;
    const n = parseInt(String(raw), 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function readPingStats() {
    const today = todayKey();
    try {
      const raw = STORE.get(KEYS.pingStats, '');
      if (!raw) return { day: today, count: 0 };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.day !== today) {
        return { day: today, count: 0 };
      }
      const count = Math.max(0, Math.floor(Number(parsed.count) || 0));
      return { day: today, count: count };
    } catch (err) {
      return { day: today, count: 0 };
    }
  }

  function recordPingSuccess(latency) {
    const stats = readPingStats();
    const next = { day: stats.day, count: stats.count + 1 };
    STORE.set(KEYS.pingStats, JSON.stringify(next));
    STORE.set(KEYS.lastPingMs, String(Math.max(0, Math.round(Number(latency) || 0))));
  }

  function initPingStatus() {
    const last = getLastPingMs();
    if (!last) return;
    const ms = getLastPingMsValue();
    if (ms === null) {
      setPingStatus('Последний пинг · ' + fmtClockSec(new Date(last)));
    } else {
      setPingStatus('Последний пинг ' + fmtClockSec(new Date(last)) + ' · ' + ms + ' мс');
    }
  }

  async function doPing(source, manual) {
    if (pingInFlight) return false;
    const base = computeBackend();
    if (!base) {
      if (manual) toast('Не указан адрес backend. Сохраните настройки подключения.', 'warn');
      return false;
    }
    const src = source === 'auto' ? 'auto' : 'manual';
    pingInFlight = true;
    const btn = $('ping-btn');
    if (manual) setBtnLoading(btn, true);
    renderButtons();
    updateAutopingUI();

    const perf = typeof performance !== 'undefined' && performance.now ? function () { return performance.now(); } : function () { return Date.now(); };
    const startedAt = perf();

    try {
      const r = await postJsonReady(base + '/ping', { source: src }, PING_TIMEOUT_MS);
      const latency = Math.max(0, Math.round(perf() - startedAt));
      const ok = r.ok && (!r.data || r.data.ok !== false);
      if (ok) {
        const now = Date.now();
        STORE.set(KEYS.lastPing, String(now));
        recordPingSuccess(latency);
        setPingStatus('Пинг отправлен · ' + fmtClockSec(new Date(now)) + ' · ' + latency + ' мс');
        if (autopingEnabled) autopingNextAt = now + AUTOPING_INTERVAL_MS;
        logActivity((src === 'auto' ? 'Авто-пинг' : 'Пинг') + ' отправлен · ' + latency + ' мс');
        if (manual) {
          toast('Пинг успешен · ' + latency + ' мс', 'success');
          vibrate(8);
          setTimeout(function () { refreshCodespace(); }, REFRESH_AFTER_PING_MS);
        }
        return true;
      }
      const code = r.data && r.data.error ? ' · ' + r.data.error : '';
      setPingStatus('Ошибка пинга · HTTP ' + r.status);
      if (src !== 'auto') toast('Пинг не удался · HTTP ' + r.status + code, 'error');
      logActivity('Ошибка пинга · HTTP ' + r.status);
      return false;
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      setPingStatus(aborted ? 'Таймаут пинга' : 'Backend недоступен');
      if (src !== 'auto') toast(aborted ? 'Пинг: превышен таймаут 15 с' : 'Пинг: backend недоступен', 'error');
      logActivity(aborted ? 'Ошибка пинга · таймаут' : 'Ошибка пинга · сеть');
      return false;
    } finally {
      pingInFlight = false;
      if (manual) setBtnLoading(btn, false);
      renderButtons();
      updateAutopingUI();
    }
  }

  function maybeAutoPing() {
    if (!autopingEnabled || pingInFlight) return;
    const now = Date.now();
    if (!autopingNextAt) autopingNextAt = now + AUTOPING_INTERVAL_MS;
    if (now < autopingNextAt) return;
    if (!computeBackend()) return; // wait for configuration; stays due
    if (stateKey !== 'available') {
      if (stateKnown || autopingAttemptedUnknown) {
        // Codespace is not running: skip silently and keep the regular schedule.
        autopingNextAt = now + AUTOPING_INTERVAL_MS;
        return;
      }
      // State is not known yet: allow exactly one attempt, then rely on state.
      autopingAttemptedUnknown = true;
      autopingNextAt = now + AUTOPING_INTERVAL_MS;
      doPing('auto', false);
      return;
    }
    autopingNextAt = now + AUTOPING_INTERVAL_MS;
    doPing('auto', false);
  }

  function autopingLoop() {
    if (!autopingEnabled) {
      stopAutopingTimer();
      updateAutopingUI();
      return;
    }
    maybeAutoPing();
    updateAutopingUI();
  }

  function stopAutopingTimer() {
    if (autopingTimer) {
      clearInterval(autopingTimer);
      autopingTimer = null;
    }
  }

  function startAutoping() {
    if (!autopingEnabled) {
      stopAutopingTimer();
      autopingNextAt = 0;
      updateAutopingUI();
      return;
    }
    const last = getLastPingMs();
    const now = Date.now();
    autopingNextAt = !last || now - last >= AUTOPING_INTERVAL_MS ? now : last + AUTOPING_INTERVAL_MS;
    maybeAutoPing();
    if (!autopingTimer) autopingTimer = setInterval(autopingLoop, 1000);
    updateAutopingUI();
  }

  function updateAutopingUI() {
    const toggle = $('autoping-toggle');
    if (toggle && toggle.checked !== autopingEnabled) toggle.checked = autopingEnabled;
    const statusEl = $('autoping-status');
    if (!statusEl) return;

    if (!autopingEnabled) {
      statusEl.textContent = 'Авто-пинг выключен';
      return;
    }
    const suffix = ' · сегодня ' + readPingStats().count;
    statusEl.textContent = autopingStatusBase() + suffix;
  }

  function autopingStatusBase() {
    if (!computeBackend()) return 'Авто-пинг включён · укажите подключение';
    if (pingInFlight) return 'Отправляем пинг…';
    if (stateKey !== 'available' && (stateKnown || autopingAttemptedUnknown)) {
      const waitNow = Date.now();
      const waitNext = autopingNextAt || waitNow;
      const waitRemain = waitNext - waitNow;
      if (waitRemain > 0) {
        const waitSec = Math.ceil(waitRemain / 1000);
        return 'Ждём запуск Codespace · проверка через ' +
          pad2(Math.floor(waitSec / 60)) + ':' + pad2(waitSec % 60);
      }
      return 'Ждём запуск Codespace';
    }
    const now = Date.now();
    let next = autopingNextAt;
    if (!next) {
      const last = getLastPingMs();
      next = last ? last + AUTOPING_INTERVAL_MS : now;
    }
    const remain = next - now;
    if (remain <= 0) return 'Следующий пинг: сейчас';
    const totalSec = Math.ceil(remain / 1000);
    const mm = Math.floor(totalSec / 60);
    const ss = totalSec % 60;
    return 'Следующий пинг через ' + pad2(mm) + ':' + pad2(ss);
  }

  // ---------------------------------------------------------------------------
  // Pair link & copy
  // ---------------------------------------------------------------------------

  function pairRemainingMs(now) {
    if (!pairLink || !pairLinkAt) return 0;
    const t = typeof now === 'number' ? now : Date.now();
    const remaining = pairLinkAt + PAIR_LINK_TTL_MS - t;
    if (remaining <= 0) return 0;
    return Math.min(PAIR_LINK_TTL_MS, remaining);
  }

  function pairValidityText(now) {
    const remaining = pairRemainingMs(now);
    if (remaining <= 0) return '';
    const total = Math.max(1, Math.ceil(remaining / 1000));
    const mm = Math.floor(total / 60);
    const ss = total % 60;
    return 'Действует ещё ' + mm + ':' + pad2(ss) + ' · одноразовая';
  }

  function clearPairLink() {
    pairLink = '';
    pairLinkAt = 0;
    pairMetaOverride = '';
    STORE.remove(KEYS.lastPairLink);
    STORE.remove(KEYS.lastPairLinkAt);
  }

  function updatePairMeta() {
    const metaEl = $('pair-meta');
    if (!metaEl) return;
    if (pairMetaOverride) {
      metaEl.textContent = pairMetaOverride;
      return;
    }
    if (pairLink) {
      metaEl.textContent = pairValidityText() || PAIR_META_TEXT;
      return;
    }
    metaEl.textContent = PAIR_META_TEXT;
  }

  function tickPairLink() {
    if (!pairLink) return;
    if (pairRemainingMs() <= 0) {
      clearPairLink();
      renderPairUI();
      logActivity('Срок pair-ссылки истёк');
      return;
    }
    updatePairMeta();
  }

  // Renders the pair link as a QR code on #pair-qr using window.qrcode (docs/qr.js).
  // Falls back to hiding #pair-qr-wrap when the generator or the canvas is unavailable.
  function renderPairQr(link) {
    const wrap = $('pair-qr-wrap');
    const canvas = $('pair-qr');
    const usable = typeof link === 'string' && isHttpsUrl(link) &&
      typeof window.qrcode === 'function' && !!canvas &&
      typeof canvas.getContext === 'function';
    if (!usable) {
      pairQrLink = '';
      if (wrap) wrap.hidden = true;
      return false;
    }
    try {
      // Pair links are ASCII today, but use UTF-8 byte encoding when the library exposes it.
      try {
        const utf8 = window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8'];
        if (typeof utf8 === 'function') window.qrcode.stringToBytes = utf8;
      } catch (err) { /* optional */ }
      const qr = window.qrcode(0, 'M');
      qr.addData(link);
      qr.make();
      const count = typeof qr.getModuleCount === 'function' ? qr.getModuleCount() : 0;
      if (!count) throw new Error('qr module count unavailable');
      const size = QR_CANVAS_SIZE;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2d context unavailable');
      const total = count + QR_QUIET_MODULES * 2;
      const scale = size / total;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#09090B';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (!qr.isDark(row, col)) continue;
          const x1 = Math.floor((col + QR_QUIET_MODULES) * scale);
          const y1 = Math.floor((row + QR_QUIET_MODULES) * scale);
          const x2 = Math.floor((col + QR_QUIET_MODULES + 1) * scale);
          const y2 = Math.floor((row + QR_QUIET_MODULES + 1) * scale);
          ctx.fillRect(x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
        }
      }
      pairQrLink = link;
      if (wrap) wrap.hidden = false;
      return true;
    } catch (err) {
      pairQrLink = '';
      if (wrap) wrap.hidden = true;
      return false;
    }
  }

  function isPairLinkVisible() {
    if (!pairLink || pairRemainingMs() <= 0 || pairInFlight) return false;
    if (document.hidden === true || document.visibilityState === 'hidden') return false;
    const dash = $('dash');
    if (!dash || dash.hidden) return false;
    const card = $('pair-card');
    if (card && card.hidden) return false;
    return true;
  }

  // Wake Lock is strictly best-effort: silently no-op where the API is absent (WebView).
  function syncWakeLock() {
    const note = $('pair-wake-note');
    try {
      const api = typeof navigator !== 'undefined' && navigator && navigator.wakeLock &&
        typeof navigator.wakeLock.request === 'function' ? navigator.wakeLock : null;
      const want = !!api && isPairLinkVisible();
      if (!want) {
        if (wakeLockSentinel) {
          const old = wakeLockSentinel;
          wakeLockSentinel = null;
          wakeLockHeld = false;
          try {
            const p = old.release();
            if (p && typeof p.catch === 'function') p.catch(function () { /* ignore */ });
          } catch (err) {
            /* ignore */
          }
        }
        if (note) note.hidden = true;
        return;
      }
      if (wakeLockSentinel || wakeLockPending) {
        if (note) note.hidden = !wakeLockHeld;
        return;
      }
      wakeLockPending = true;
      let request;
      try {
        request = api.request('screen');
      } catch (err) {
        wakeLockPending = false;
        if (note) note.hidden = true;
        return;
      }
      Promise.resolve(request).then(function (sentinel) {
        wakeLockPending = false;
        if (!sentinel || !isPairLinkVisible()) {
          if (sentinel && typeof sentinel.release === 'function') {
            try {
              const p = sentinel.release();
              if (p && typeof p.catch === 'function') p.catch(function () {});
            } catch (err) {
              /* ignore */
            }
          }
          if (note) note.hidden = true;
          return;
        }
        wakeLockSentinel = sentinel;
        wakeLockHeld = true;
        if (note) note.hidden = false;
        if (typeof sentinel.addEventListener === 'function') {
          sentinel.addEventListener('release', function () {
            if (wakeLockSentinel === sentinel) {
              wakeLockSentinel = null;
              wakeLockHeld = false;
              if (note) note.hidden = true;
            }
          });
        }
      }, function () {
        wakeLockPending = false;
        wakeLockHeld = false;
        if (note) note.hidden = true;
      });
    } catch (err) {
      wakeLockPending = false;
      wakeLockHeld = false;
      if (note) note.hidden = true;
    }
  }

  function renderPairUI() {
    if (pairLink && pairRemainingMs() <= 0) clearPairLink();
    const card = $('pair-card');
    const empty = $('pair-empty');
    const busy = $('pair-busy');
    const linkEl = $('pair-link');
    const metaEl = $('pair-meta');
    const copyBtn = $('copy-link-btn');
    const shareBtn = $('share-link-btn');
    const qrWrap = $('pair-qr-wrap');

    if (busy) busy.hidden = !pairInFlight;

    if (pairInFlight) {
      if (empty) empty.hidden = true;
      if (card) {
        card.hidden = true;
        card.classList.remove('is-visible');
      }
      if (copyBtn) copyBtn.disabled = true;
      if (shareBtn) shareBtn.disabled = true;
      if (qrWrap) qrWrap.hidden = true;
      pairQrLink = '';
      syncWakeLock();
      return;
    }

    if (pairLink) {
      if (empty) empty.hidden = true;
      if (card) {
        card.hidden = false;
        card.classList.add('is-visible');
      }
      if (linkEl) linkEl.textContent = pairLink;
      if (metaEl && !pairMetaOverride) metaEl.textContent = pairValidityText() || PAIR_META_TEXT;
      if (copyBtn) copyBtn.disabled = false;
      if (shareBtn) shareBtn.disabled = false;
      renderPairQr(pairLink);
    } else {
      if (card) {
        card.hidden = true;
        card.classList.remove('is-visible');
      }
      if (empty) empty.hidden = false;
      if (metaEl && !pairMetaOverride) metaEl.textContent = PAIR_META_TEXT;
      if (copyBtn) copyBtn.disabled = true;
      if (shareBtn) shareBtn.disabled = true;
      pairQrLink = '';
      if (qrWrap) qrWrap.hidden = true;
    }

    if (metaEl && pairMetaOverride) metaEl.textContent = pairMetaOverride;
    syncWakeLock();
  }

  function sanitizePairDetail(detail) {
    let s = String(detail || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/\/auth\/connect\/[^\s"'<>]+/gi, '/auth/connect/***');
    if (s.length > 180) s = s.slice(0, 177) + '…';
    return s;
  }

  function pairErrorMessage(status, data) {
    const code = data && data.error ? String(data.error) : '';
    const detail = sanitizePairDetail(data && data.detail);
    if (code === 'opencode_not_found') {
      return 'opencode не найден на сервере (503). Проверьте установку в Codespace.';
    }
    if (code === 'pair_timeout' || status === 504) {
      return 'opencode pair не ответил вовремя' + (detail ? ': ' + detail : ' (таймаут 240 с)');
    }
    if (code === 'pair_failed') {
      return 'opencode pair завершился с ошибкой' + (detail ? ': ' + detail : '');
    }
    if (status === 503) return 'Сервис-помощник недоступен (503). Перезапустите Codespace.';
    if (status === 404) return 'Сервис-помощник не найден (404). Проверьте адрес backend.';
    const suffix = code ? ' · ' + code : '';
    return 'Не удалось получить ссылку (HTTP ' + status + suffix + ')' + (detail ? ': ' + detail : '');
  }

  async function startPair() {
    if (pairInFlight) return false;
    const base = computeBackend();
    if (!base) {
      toast('Не указан адрес backend. Сохраните настройки.', 'warn');
      return false;
    }
    if (stateKey !== 'available') {
      toast('Pair доступен, когда Codespace запущен', 'warn');
      return false;
    }
    pairInFlight = true;
    pairMetaOverride = '';
    const btn = $('pair-btn');
    setBtnLoading(btn, true);
    renderPairUI();
    renderButtons();
    logActivity('Запуск opencode pair --remote…');

    let ok = false;
    try {
      const r = await postJsonReady(base + '/pair', {}, PAIR_TIMEOUT_MS);
      if (r.ok && r.data && typeof r.data.link === 'string' && r.data.link) {
        const now = Date.now();
        let createdAt = now;
        if (typeof r.data.created_at === 'string') {
          const parsed = Date.parse(r.data.created_at);
          if (Number.isFinite(parsed) && parsed <= now && now - parsed < PAIR_LINK_TTL_MS) {
            createdAt = parsed;
          }
        }
        pairLink = r.data.link.trim();
        pairLinkAt = createdAt;
        STORE.set(KEYS.lastPairLink, pairLink);
        STORE.set(KEYS.lastPairLinkAt, String(pairLinkAt));
        pairMetaOverride = '';
        ok = true;
        toast('Ссылка для подключения готова', 'success');
        vibrate(12);
        logActivity('Pair-ссылка получена · действует 5 минут');
      } else if (r.ok) {
        const msg = 'Сервер не вернул ссылку. Попробуйте ещё раз.';
        pairMetaOverride = msg;
        toast(msg, 'error');
        logActivity('Ошибка pair · пустой ответ');
      } else {
        const msg = pairErrorMessage(r.status, r.data);
        pairMetaOverride = msg;
        toast(msg, 'error');
        const code = r.data && r.data.error ? String(r.data.error) : 'HTTP ' + r.status;
        logActivity('Ошибка pair · ' + code);
      }
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      const msg = aborted
        ? 'Pair: превышен таймаут 250 с. Попробуйте ещё раз.'
        : 'Pair: backend недоступен. Проверьте, что Codespace запущен.';
      pairMetaOverride = msg;
      toast(msg, 'error');
      logActivity(aborted ? 'Ошибка pair · таймаут' : 'Ошибка pair · сеть');
    } finally {
      pairInFlight = false;
      setBtnLoading(btn, false);
      renderPairUI();
      renderButtons();
    }
    return ok;
  }

  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        ta.setSelectionRange(0, text.length);
      } catch (err) {
        /* ignore */
      }
      if (typeof document.execCommand !== 'function') {
        document.body.removeChild(ta);
        return false;
      }
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) {
      return false;
    }
  }

  async function copyPairLink() {
    if (pairLink && pairRemainingMs() <= 0) {
      clearPairLink();
      renderPairUI();
      toast('Срок pair-ссылки истёк. Запросите новую ссылку.', 'warn');
      return;
    }
    if (pairLink) updatePairMeta();
    const linkEl = $('pair-link');
    const text = (pairLink || (linkEl && linkEl.textContent) || '').trim();
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (err) {
      copied = false;
    }
    if (!copied) copied = legacyCopy(text);
    if (copied) {
      if (pairLink) updatePairMeta();
      toast('Ссылка скопирована', 'success');
      vibrate(12);
      logActivity('Ссылка скопирована');
    } else {
      toast('Не удалось скопировать. Выделите ссылку вручную.', 'warn');
    }
  }

  async function sharePairLink() {
    if (!pairLink || pairRemainingMs() <= 0) {
      if (pairLink) {
        clearPairLink();
        renderPairUI();
        toast('Срок pair-ссылки истёк. Запросите новую ссылку.', 'warn');
      }
      return;
    }
    vibrate(10);
    const link = pairLink;
    if (typeof navigator !== 'undefined' && navigator && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'OpenCode Cloud Hub',
          text: 'Подключение к OpenCode',
          url: link
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        await copyPairLink();
        return;
      }
    }
    await copyPairLink();
  }

  // ---------------------------------------------------------------------------
  // Discovery of Codespaces
  // ---------------------------------------------------------------------------

  function discoverHint(text) {
    const div = document.createElement('div');
    div.className = 'discover-hint';
    div.textContent = text;
    return div;
  }

  function closeDiscover() {
    const results = $('discover-results');
    if (!results) return;
    clearNode(results);
    results.hidden = true;
  }

  async function discoverCodespaces() {
    if (discovering) return;
    const results = $('discover-results');
    const token = (valueOf('token-input') || config.token || '').trim();
    if (!token) {
      if (results) {
        results.hidden = false;
        setNodeContent(results, discoverHint('Сначала укажите GitHub-токен.'));
      }
      toast('Сначала укажите GitHub-токен', 'warn');
      return;
    }

    discovering = true;
    const btn = $('discover-btn');
    if (btn) {
      btn.disabled = true;
      setBtnLoading(btn, true);
    }
    if (results) {
      results.hidden = false;
      setNodeContent(results, discoverHint('Загружаем Codespaces…'));
    }

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 20000);
    try {
      const res = await fetch(GITHUB_API + '/user/codespaces?per_page=100', {
        method: 'GET',
        headers: githubHeaders(token),
        signal: controller.signal,
        cache: 'no-store'
      });
      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (err) {
          data = null;
        }
      }
      if (!res.ok) {
        const msg = githubErrorText(res.status);
        if (results) {
          results.hidden = false;
          setNodeContent(results, discoverHint(msg));
        }
        toast(msg, 'error');
        return;
      }
      const list = data && Array.isArray(data.codespaces) ? data.codespaces : [];
      const items = list.filter(function (cs) { return cs && typeof cs.name === 'string' && cs.name; });
      if (!results) return;
      results.hidden = false;
      if (!items.length) {
        setNodeContent(results, discoverHint('Codespaces не найдены.'));
        return;
      }
      const frag = document.createDocumentFragment();
      items.forEach(function (cs) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'discover-item';

        const nameEl = document.createElement('span');
        nameEl.className = 'discover-name';
        nameEl.textContent = cs.name;

        const norm = normalizeState(cs.state);
        const stateEl = document.createElement('span');
        stateEl.className = 'discover-state';
        stateEl.dataset.state = norm.key;
        stateEl.textContent = norm.label;

        item.appendChild(nameEl);
        item.appendChild(stateEl);
        item.addEventListener('click', function () {
          const codespaceInput = $('codespace-input');
          if (codespaceInput) {
            codespaceInput.value = cs.name;
            if (typeof codespaceInput.focus === 'function') codespaceInput.focus();
          }
          closeDiscover();
        });
        frag.appendChild(item);
      });
      setNodeContent(results, frag);
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      const msg = aborted
        ? 'GitHub не ответил вовремя (таймаут 20 с).'
        : 'Не удалось получить список Codespaces (сеть).';
      if (results) {
        results.hidden = false;
        setNodeContent(results, discoverHint(msg));
      }
      toast(msg, 'error');
    } finally {
      clearTimeout(timer);
      discovering = false;
      if (btn) {
        btn.disabled = false;
        setBtnLoading(btn, false);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Diagnostics card
  // ---------------------------------------------------------------------------

  function diagSet(id, text, tone) {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.dataset.tone = tone;
  }

  function abortableFetch(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    return fetch(url, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store'
    }).then(function (res) {
      return res.text().catch(function () { return ''; }).then(function (text) {
        let json = null;
        if (text) {
          try {
            json = JSON.parse(text);
          } catch (err) {
            json = null;
          }
        }
        return { ok: res.ok, status: res.status, json: json };
      });
    }).finally(function () {
      clearTimeout(timer);
    });
  }

  async function runDiagnostics() {
    if (diagInFlight) return;
    diagInFlight = true;
    try {
      const base = computeBackend();
      if (!base) {
        diagSet('diag-backend', '—', 'idle');
        diagSet('diag-helper', '—', 'idle');
        diagSet('diag-port', '—', 'idle');
        return;
      }
      const nowFn = typeof performance !== 'undefined' && performance.now
        ? function () { return performance.now(); }
        : function () { return Date.now(); };
      const started = nowFn();
      let health = null;
      try {
        health = await abortableFetch(base + '/health', DIAG_HEALTH_TIMEOUT_MS);
      } catch (err) {
        health = null;
      }
      if (!health) {
        // Network error, timeout, or CORS/HTML response from an unpublished/private port.
        diagSet('diag-backend', 'недоступен', 'bad');
        diagSet('diag-helper', '—', 'idle');
        diagSet('diag-port', 'недоступен или не опубликован', 'bad');
        lastDiagAt = Date.now();
        updateFreshness();
        return;
      }
      const ms = Math.max(0, Math.round(nowFn() - started));
      if (!health.ok) {
        diagSet('diag-backend', 'HTTP ' + health.status, 'bad');
        diagSet('diag-helper', '—', 'idle');
        diagSet('diag-port', '—', 'idle');
        lastDiagAt = Date.now();
        updateFreshness();
        return;
      }
      if (!health.json || typeof health.json !== 'object' || health.json.ok !== true) {
        // 200 with HTML (private port page) or unexpected JSON: treat as unavailable.
        diagSet('diag-backend', 'недоступен', 'bad');
        diagSet('diag-helper', '—', 'idle');
        diagSet('diag-port', 'недоступен или не опубликован', 'bad');
        lastDiagAt = Date.now();
        updateFreshness();
        return;
      }
      const healthService = typeof health.json.service === 'string' && health.json.service
        ? health.json.service
        : '';
      diagSet('diag-backend', 'доступен · ' + ms + ' мс', 'ok');
      let statusRes = null;
      try {
        statusRes = await abortableFetch(base + '/status', DIAG_STATUS_TIMEOUT_MS);
      } catch (err) {
        statusRes = null;
      }
      if (statusRes && statusRes.ok && statusRes.json && typeof statusRes.json === 'object') {
        const service = (typeof statusRes.json.service === 'string' && statusRes.json.service)
          ? statusRes.json.service
          : (healthService || 'helper');
        diagSet('diag-helper', service + ' · uptime ' + fmtUptime(statusRes.json.uptime_seconds), 'ok');
        diagSet('diag-port', '8080 опубликован', 'ok');
      } else {
        diagSet('diag-helper', '—', 'idle');
        diagSet('diag-port', 'не опубликован', 'bad');
      }
      lastDiagAt = Date.now();
      updateFreshness();
    } catch (err) {
      /* diagnostics must never surface unhandled errors */
    } finally {
      diagInFlight = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Token check & repo link
  // ---------------------------------------------------------------------------

  function setTokenCheckStatus(text, tone) {
    const el = $('token-check-status');
    if (!el) return;
    el.textContent = text;
    el.dataset.tone = tone;
  }

  async function checkToken() {
    if (tokenChecking) return;
    const btn = $('check-token-btn');
    const token = String(valueOf('token-input') || config.token || '').trim();
    if (!token) {
      setTokenCheckStatus('Сначала укажите GitHub-токен', 'warn');
      return;
    }
    tokenChecking = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Проверяем…';
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, TOKEN_CHECK_TIMEOUT_MS);
      let res;
      try {
        res = await fetch(GITHUB_API + '/user', {
          method: 'GET',
          headers: githubHeaders(token),
          signal: controller.signal,
          cache: 'no-store'
        });
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 200) {
        let data = null;
        try {
          data = await res.json();
        } catch (err) {
          data = null;
        }
        const login = data && typeof data.login === 'string' ? data.login : '';
        let scopesRaw = null;
        try {
          if (res.headers && typeof res.headers.get === 'function') {
            scopesRaw = res.headers.get('x-oauth-scopes');
          }
        } catch (err) {
          scopesRaw = null;
        }
        const scopesKnown = typeof scopesRaw === 'string' && scopesRaw.trim() !== '';
        let text = '✓ Токен действителен' + (login ? ' · ' + login : '');
        let tone = 'ok';
        if (scopesKnown) {
          if (/(^|[\s,])codespace($|[\s,])/i.test(scopesRaw)) {
            text += ' · scope codespace есть';
          } else {
            text += ' · нет scope codespace';
            tone = 'warn';
          }
        }
        setTokenCheckStatus(text, tone);
      } else if (res.status === 401) {
        setTokenCheckStatus('✗ Токен недействителен или истёк (401)', 'bad');
      } else if (res.status === 403) {
        setTokenCheckStatus('✗ Нет доступа (403)', 'bad');
      } else {
        setTokenCheckStatus('✗ GitHub ответил HTTP ' + res.status, 'warn');
      }
    } catch (err) {
      setTokenCheckStatus('Нет связи с GitHub', 'bad');
    } finally {
      tokenChecking = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Проверить токен';
      }
    }
  }

  function openRepo() {
    try {
      const a = document.createElement('a');
      a.href = REPO_URL;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      toast('\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0442\u043a\u0440\u044b\u0442\u044c \u0441\u0441\u044b\u043b\u043a\u0443', 'info');
    }
  }

  // ---------------------------------------------------------------------------
  // Pull-to-refresh
  // ---------------------------------------------------------------------------

  function isFormControlTarget(target) {
    let node = target;
    let depth = 0;
    while (node && node !== document && depth < 40) {
      depth += 1;
      if (node.nodeType === 1) {
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
            tag === 'OPTION' || tag === 'BUTTON' || tag === 'A') {
          return true;
        }
        if (node.isContentEditable === true) return true;
        if (node.classList &&
            (node.classList.contains('switch') || node.classList.contains('toggle'))) {
          return true;
        }
      }
      node = node.parentNode;
    }
    return false;
  }

  function canStartPull(target) {
    if (pullBusy) return false;
    const dash = $('dash');
    if (!dash || dash.hidden) return false;
    if ((window.scrollY || window.pageYOffset || 0) > 0) return false;
    if (isFormControlTarget(target)) return false;
    return true;
  }

  function setPullIndicator(delta) {
    const ind = $('pull-indicator');
    const txt = $('pull-text');
    const offset = Math.min(Math.max(0, delta), PULL_MAX_PX);
    const ready = delta >= PULL_THRESHOLD_PX;
    if (ind) {
      ind.hidden = false;
      try {
        if (ind.style && typeof ind.style.setProperty === 'function') {
          ind.style.setProperty('--pull-offset', offset + 'px');
        }
      } catch (err) {
        /* ignore */
      }
      if (ind.classList) ind.classList.toggle('is-ready', ready);
    }
    if (txt) txt.textContent = ready ? 'Отпустите для обновления' : 'Потяните для обновления';
  }

  function resetPullIndicator() {
    const ind = $('pull-indicator');
    const txt = $('pull-text');
    if (ind) {
      ind.hidden = true;
      try {
        if (ind.style && typeof ind.style.removeProperty === 'function') {
          ind.style.removeProperty('--pull-offset');
        }
      } catch (err) {
        /* ignore */
      }
      if (ind.classList) {
        ind.classList.remove('is-ready');
        ind.classList.remove('is-refreshing');
      }
    }
    if (txt) txt.textContent = 'Потяните для обновления';
  }

  function onPullTouchStart(e) {
    if (!e || !e.touches || e.touches.length !== 1) return;
    if (!canStartPull(e.target)) return;
    pullStartY = e.touches[0].clientY;
    pullActive = true;
    pullDelta = 0;
  }

  function onPullTouchMove(e) {
    if (!pullActive || pullBusy || pullStartY === null) return;
    if ((window.scrollY || window.pageYOffset || 0) > 0) {
      pullActive = false;
      pullStartY = null;
      pullDelta = 0;
      resetPullIndicator();
      return;
    }
    if (!e || !e.touches || !e.touches.length) return;
    const delta = e.touches[0].clientY - pullStartY;
    if (delta <= PULL_START_SLOP_PX) {
      pullDelta = Math.max(0, delta);
      if (delta <= 0) resetPullIndicator();
      return;
    }
    if (e.cancelable !== false && typeof e.preventDefault === 'function') e.preventDefault();
    pullDelta = delta;
    setPullIndicator(delta);
  }

  function onPullTouchEnd() {
    if (!pullActive) return;
    pullActive = false;
    const delta = pullDelta;
    pullStartY = null;
    pullDelta = 0;
    if (pullBusy) return;
    if (delta >= PULL_THRESHOLD_PX) {
      triggerPullRefresh();
    } else {
      resetPullIndicator();
    }
  }

  function onPullTouchCancel() {
    pullActive = false;
    pullStartY = null;
    pullDelta = 0;
    if (!pullBusy) resetPullIndicator();
  }

  async function triggerPullRefresh() {
    if (pullBusy) return;
    pullBusy = true;
    const ind = $('pull-indicator');
    const txt = $('pull-text');
    if (ind) {
      ind.hidden = false;
      try {
        if (ind.style && typeof ind.style.setProperty === 'function') {
          ind.style.setProperty('--pull-offset', '0px');
        }
      } catch (err) {
        /* ignore */
      }
      if (ind.classList) {
        ind.classList.remove('is-ready');
        ind.classList.add('is-refreshing');
      }
    }
    if (txt) txt.textContent = 'Обновление…';
    try {
      await refreshAll();
    } catch (err) {
      /* refreshAll never rejects */
    }
    setTimeout(function () {
      resetPullIndicator();
      pullBusy = false;
    }, PULL_RESET_DELAY_MS);
  }

  // ---------------------------------------------------------------------------
  // PWA: service worker, update banner, install prompt, year
  // ---------------------------------------------------------------------------

  function showUpdateBanner() {
    if (swReloading) return;
    const banner = $('update-banner');
    swUpdateBannerShown = true;
    if (banner) banner.hidden = false;
  }

  function hideUpdateBanner() {
    const banner = $('update-banner');
    if (banner) banner.hidden = true;
  }

  function reloadOnceForUpdate() {
    if (swReloadScheduled) return;
    swReloadScheduled = true;
    hideUpdateBanner();
    try {
      window.location.reload();
    } catch (err) {
      /* ignore */
    }
  }

  function trackInstallingWorker(worker) {
    if (!worker || typeof worker.addEventListener !== 'function') return;
    worker.addEventListener('statechange', function () {
      if (!worker || worker.state !== 'installed') return;
      // First install has no controller yet; only an update replaces an existing one.
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) showUpdateBanner();
      } catch (err) {
        /* ignore */
      }
    });
  }

  function handleUpdateReloadClick() {
    const reg = swRegistration;
    if (swReloading) return;
    swReloading = true;
    const waiting = reg && reg.waiting ? reg.waiting : null;
    if (waiting && typeof waiting.postMessage === 'function') {
      try {
        waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      } catch (err) {
        /* fall through to reload */
      }
    }
    reloadOnceForUpdate();
  }

  function setupPwa() {
    const installBtn = $('install-btn');
    if (installBtn && !deferredInstallPrompt) installBtn.hidden = true;

    const yearEl = $('year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    on('update-reload-btn', 'click', handleUpdateReloadClick);

    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker &&
          typeof navigator.serviceWorker.register === 'function') {
        const sw = navigator.serviceWorker;
        if (typeof sw.addEventListener === 'function') {
          sw.addEventListener('controllerchange', function () {
            if (swReloading || swUpdateBannerShown) reloadOnceForUpdate();
          });
        }
        const regPromise = sw.register('./sw.js');
        if (regPromise && typeof regPromise.then === 'function') {
          regPromise.then(function (reg) {
            swRegistration = reg;
            if (!reg) return;
            try {
              if (reg.waiting && sw.controller) showUpdateBanner();
            } catch (err) {
              /* ignore */
            }
            if (typeof reg.addEventListener === 'function') {
              reg.addEventListener('updatefound', function () {
                const nw = reg.installing;
                if (!nw) return;
                trackInstallingWorker(nw);
              });
            }
          }, function () { /* offline support is optional (WebView) */ });
        }
      }
    } catch (err) {
      /* service workers unavailable (e.g. Android WebView without SW) */
    }
  }

  function handleBeforeInstall(event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    const installBtn = $('install-btn');
    if (installBtn) installBtn.hidden = false;
  }

  function handleAppInstalled() {
    deferredInstallPrompt = null;
    const installBtn = $('install-btn');
    if (installBtn) installBtn.hidden = true;
    toast('Приложение установлено', 'success');
  }

  async function handleInstallClick() {
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent) return;
    deferredInstallPrompt = null;
    const installBtn = $('install-btn');
    if (installBtn) installBtn.hidden = true;
    try {
      promptEvent.prompt();
      if (promptEvent.userChoice && typeof promptEvent.userChoice.then === 'function') {
        await promptEvent.userChoice;
      }
    } catch (err) {
      /* user dismissed or prompt unavailable */
    }
  }

  // ---------------------------------------------------------------------------
  // Visibility & lifecycle
  // ---------------------------------------------------------------------------

  function handleVisibilityChange() {
    // Releases the wake lock when hidden, re-acquires it when visible and still valid.
    syncWakeLock();
    if (document.hidden || document.visibilityState === 'hidden') return;
    updateFreshness();
    if (isConfigured()) {
      refreshCodespace();
      scheduleNextPoll(pollIntervalMs);
    }
    if (autopingEnabled) {
      const last = getLastPingMs();
      const now = Date.now();
      const overdue = !last || now - last >= AUTOPING_INTERVAL_MS;
      if (overdue && !pingInFlight) {
        autopingNextAt = now;
        maybeAutoPing();
      }
      updateAutopingUI();
    }
  }

  function cleanup() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    stopAutopingTimer();
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    if (wakeLockSentinel) {
      const old = wakeLockSentinel;
      wakeLockSentinel = null;
      wakeLockHeld = false;
      try {
        const p = old.release();
        if (p && typeof p.catch === 'function') p.catch(function () { /* ignore */ });
      } catch (err) {
        /* ignore */
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Wiring & init
  // ---------------------------------------------------------------------------

  function bindEvents() {
    const form = $('config-form');
    const saveBtn = $('save-config-btn');

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        saveConfig();
      });
    }
    if (saveBtn) {
      const type = (saveBtn.getAttribute('type') || 'submit').toLowerCase();
      const insideForm = !!(form && form.contains(saveBtn));
      if (!(insideForm && type === 'submit')) {
        saveBtn.addEventListener('click', function (e) {
          e.preventDefault();
          saveConfig();
        });
      }
    }

    on('refresh-btn', 'click', manualRefresh);
    on('diag-refresh-btn', 'click', refreshAll);
    on('start-btn', 'click', startCodespace);
    on('stop-btn', 'click', stopCodespace);
    on('ping-btn', 'click', function () { doPing('manual', true); });
    on('pair-btn', 'click', startPair);
    on('copy-link-btn', 'click', copyPairLink);
    on('share-link-btn', 'click', sharePairLink);
    on('check-token-btn', 'click', checkToken);
    on('open-repo-btn', 'click', openRepo);
    on('discover-btn', 'click', discoverCodespaces);
    on('settings-toggle', 'click', function (e) {
      e.preventDefault();
      toggleSettings();
    });
    on('install-btn', 'click', handleInstallClick);
    on('autoping-toggle', 'change', function () {
      const toggle = $('autoping-toggle');
      autopingEnabled = !!(toggle && toggle.checked);
      vibrate(8);
      STORE.set(KEYS.autoping, autopingEnabled ? '1' : '0');
      if (autopingEnabled) {
        autopingNextAt = 0;
        autopingAttemptedUnknown = false;
        startAutoping();
        logActivity('Авто-пинг включён');
        toast('Авто-пинг включён · каждые 15 минут', 'info');
      } else {
        stopAutopingTimer();
        autopingNextAt = 0;
        updateAutopingUI();
        logActivity('Авто-пинг выключен');
        toast('Авто-пинг выключен', 'info');
      }
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);
    try {
      if ('onbeforeinstallprompt' in window) {
        window.addEventListener('beforeinstallprompt', handleBeforeInstall);
      }
      window.addEventListener('appinstalled', handleAppInstalled);
      window.addEventListener('pagehide', cleanup);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    } catch (err) {
      /* non-browser WebView host */
    }

    try {
      document.addEventListener('touchstart', onPullTouchStart, { passive: true });
      document.addEventListener('touchmove', onPullTouchMove, { passive: false });
      document.addEventListener('touchend', onPullTouchEnd, { passive: true });
      document.addEventListener('touchcancel', onPullTouchCancel, { passive: true });
    } catch (err) {
      /* touch events unavailable (desktop) */
    }
  }

  function isLocalDebugHost() {
    try {
      const host = String((window.location && window.location.hostname) || '').toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    } catch (err) {
      return false;
    }
  }

  function exposeTestApi() {
    if (!isLocalDebugHost()) return;
    try {
      window.__och = {
        version: APP_VERSION,
        refreshCodespace: refreshCodespace,
        refresh: refreshCodespace,
        refreshAll: refreshAll,
        diagnostics: runDiagnostics,
        checkToken: checkToken,
        share: sharePairLink,
        qr: renderPairQr,
        freshness: updateFreshness,
        tickAutoping: updateAutopingUI,
        toast: toast,
        pingStats: readPingStats,
        ping: function (source) {
          const src = source === 'auto' ? 'auto' : 'manual';
          return doPing(src, src === 'manual');
        },
        pair: startPair,
        state: function () {
          return {
            configured: isConfigured(),
            state: stateKey,
            lastUsedAt: lastUsedAt,
            autoping: autopingEnabled,
            backend: computeBackend(),
            lastUpdatedAt: lastUpdatedAt,
            lastDiagAt: lastDiagAt,
            refreshing: refreshing,
            pullBusy: pullBusy,
            wakeLockHeld: wakeLockHeld
          };
        }
      };
    } catch (err) {
      /* ignore */
    }
  }

  function init() {
    // Seed config embedded by the Android WebView wrapper before reading storage,
    // so the dashboard opens configured without a reload.
    try {
      if (window.__PRECONFIG__) applyPreconfig(window.__PRECONFIG__);
    } catch (err) {
      /* invalid preconfig is ignored */
    }
    loadConfig();
    setupPwa();
    updateHeader();

    const dot = $('state-dot');
    if (dot) dot.setAttribute('aria-hidden', 'true');

    const versionEl = $('app-version');
    if (versionEl) {
      versionEl.textContent = APP_VERSION;
      versionEl.dataset.version = APP_VERSION;
    }

    applyState('other', 'Нет данных', 'Данные ещё не загружены');
    renderPairUI();
    initPingStatus();
    renderButtons();
    updateFreshness();
    syncOfflineBanner();

    autopingEnabled = STORE.get(KEYS.autoping, '') === '1';
    const autopingToggle = $('autoping-toggle');
    if (autopingToggle) autopingToggle.checked = autopingEnabled;

    bindEvents();

    if (isConfigured()) {
      showDash();
      setSettingsOpen(false);
      scheduleNextPoll(0);
    } else {
      hideDash();
      setSettingsOpen(true);
    }

    updateTimer();
    clockTimer = setInterval(function () {
      updateTimer();
      tickPairLink();
      updateFreshness();
    }, 1000);

    if (autopingEnabled) startAutoping();
    else updateAutopingUI();

    if (isLocalDebugHost()) exposeTestApi();
    appInitialized = true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
