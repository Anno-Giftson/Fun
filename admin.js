/* ============================================================================
   TOYBOX — control deck, remote config, telemetry, HUD
   Loaded after app.js. The public site works without a backend; this layer
   upgrades it when a Supabase anon key is present in supabase-config.js.
   ========================================================================== */
(() => {
  'use strict';

  const T = window.Toybox;
  if (!T) { console.warn('TOYBOX core missing'); return; }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const cfg = window.TOYBOX_SUPABASE || {};
  const configured = Boolean(cfg.url && cfg.anonKey && !/PASTE|YOUR_|REPLACE/i.test(cfg.anonKey));

  const TOY_IDS = ['orbit', 'bloom', 'prism', 'spiro', 'words', 'pop'];
  const THEME_IDS = ['cosmic', 'sunset', 'mint', 'candy'];
  const COLOR_KEYS = ['a1', 'a2', 'a3', 'a4', 'bg', 'bg2'];

  const TOY_DEFAULTS = {
    orbit: { enabled: true, name: 'Orbit', emoji: '🪐', desc: 'Gravity is a toy now. Hold to drop a black hole, double-click to cause a scene.', color: '#8b5cff' },
    bloom: { enabled: true, name: 'Bloom', emoji: '🎛️', desc: 'A tiny synth garden. Plant some notes, press play, watch them bloom.', color: '#b8ff5c' },
    prism: { enabled: true, name: 'Prism', emoji: '🔮', desc: 'Paint one stroke and let the mirrors do the rest. Neon kaleidoscope.', color: '#22d3ee' },
    spiro: { enabled: true, name: 'Spiro', emoji: '🌀', desc: 'Hypnotic curves drawn by a very small, very dedicated robot.', color: '#ffd166' },
    words: { enabled: true, name: 'Word Machine', emoji: '📝', desc: 'Silly laws, compliments, band names. Nonsense, generated on demand.', color: '#ff5d8f' },
    pop: { enabled: true, name: 'Bubble Wrap', emoji: '🫧', desc: 'The classic. But infinite. And it makes extremely satisfying sounds.', color: '#a3e635' },
  };

  const THEME_DEFAULTS = {
    cosmic: { a1: '#8b5cff', a2: '#22d3ee', a3: '#ff5d8f', a4: '#ffd166', bg: '#070712', bg2: '#0b0a1e' },
    sunset: { a1: '#ff7a45', a2: '#ffb03a', a3: '#ff4d8d', a4: '#b06bff', bg: '#120810', bg2: '#1d0c15' },
    mint: { a1: '#2ee6a8', a2: '#7dd3fc', a3: '#a3e635', a4: '#ffd166', bg: '#06120e', bg2: '#0a1c17' },
    candy: { a1: '#ff5db1', a2: '#5b8cff', a3: '#ffd166', a4: '#7cffcb', bg: '#0d0718', bg2: '#170b27' },
  };

  const DEFAULT_FACTS = (T.getFacts && T.getFacts()) || [
    'A group of flamingos is called a flamboyance.',
    'Octopuses have three hearts and blue blood.',
    'Bananas are berries, but strawberries are not.',
    'Venus takes longer to rotate once than it takes to orbit the Sun.',
    'Sharks have existed longer than trees.',
    'The unicorn is the national animal of Scotland.',
  ];

  const DEFAULT_CONFIG = {
    version: 2,
    site: {
      name: 'TOYBOX',
      footer: 'No ads, no leaderboard.',
    },
    announcement: { enabled: false, text: '' },
    maintenance: { text: 'The toybox is being reconfigured. Check back shortly.' },
    hero: {
      eyebrow: 'A tiny internet playground',
      top: 'WELCOME TO',
      accent: 'THE TOYBOX',
      sub: 'Six little experiments for your eyeballs and eardrums.\nNo scores, no quests, no productivity. Just poke around.',
    },
    defaults: { theme: 'cosmic', sound: true },
    features: { hud: true, maintenance: false, partyOnLoad: false },
    toys: JSON.parse(JSON.stringify(TOY_DEFAULTS)),
    order: TOY_IDS.slice(),
    facts: DEFAULT_FACTS.slice(),
    themes: JSON.parse(JSON.stringify(THEME_DEFAULTS)),
  };

  const state = {
    client: null,
    session: null,
    user: null,
    isAdmin: false,
    status: configured ? 'ready' : 'local',
    config: null,
    source: 'default',
    draft: null,
    dirty: false,
    lastDeploy: null,
    remoteUpdatedAt: null,
    themeEditing: 'cosmic',
    lastOpen: null,
  };

  let lastToken = '';

  /* ── tiny helpers ─────────────────────────────────────────────────────── */
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const validHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  const lsGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const lsSet = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private */ } };
  const ssGet = (key) => { try { return sessionStorage.getItem(key); } catch { return null; } };
  const ssSet = (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* private */ } };
  const val = (id) => $('#' + id)?.value ?? '';
  const formatTime = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const safeHost = (url) => {
    try { return new URL(url).host; } catch { return url; }
  };

  function merge(base, patch) {
    if (Array.isArray(base)) return Array.isArray(patch) ? patch.slice() : base.slice();
    if (isObj(base) && isObj(patch)) {
      const out = { ...base };
      Object.keys(patch).forEach((key) => {
        out[key] = isObj(base[key]) || Array.isArray(base[key]) ? merge(base[key], patch[key]) : patch[key];
      });
      return out;
    }
    return patch === undefined ? base : patch;
  }

  function normalizeConfig(raw) {
    const c = merge(DEFAULT_CONFIG, raw || {});
    c.site = merge(DEFAULT_CONFIG.site, c.site || {});
    c.site.name = String(c.site.name || 'TOYBOX').trim().slice(0, 40) || 'TOYBOX';
    c.site.footer = String(c.site.footer ?? DEFAULT_CONFIG.site.footer).trim().slice(0, 220);

    c.hero = merge(DEFAULT_CONFIG.hero, c.hero || {});
    ['eyebrow', 'top', 'accent'].forEach((key) => {
      c.hero[key] = String(c.hero[key] ?? DEFAULT_CONFIG.hero[key]).trim().slice(0, 120);
    });
    c.hero.sub = String(c.hero.sub ?? DEFAULT_CONFIG.hero.sub).trim().slice(0, 500);

    c.announcement = merge(DEFAULT_CONFIG.announcement, c.announcement || {});
    c.announcement.enabled = !!c.announcement.enabled;
    c.announcement.text = String(c.announcement.text || '').trim().slice(0, 300);

    c.maintenance = merge(DEFAULT_CONFIG.maintenance, c.maintenance || {});
    c.maintenance.text = String(c.maintenance.text || DEFAULT_CONFIG.maintenance.text).trim().slice(0, 300);

    c.defaults = merge(DEFAULT_CONFIG.defaults, c.defaults || {});
    if (!THEME_DEFAULTS[c.defaults.theme]) c.defaults.theme = 'cosmic';
    c.defaults.sound = c.defaults.sound !== false;

    c.features = merge(DEFAULT_CONFIG.features, c.features || {});
    c.features.hud = c.features.hud !== false;
    c.features.maintenance = !!c.features.maintenance;
    c.features.partyOnLoad = !!c.features.partyOnLoad;

    const sourceToys = c.toys || {};
    const toys = {};
    TOY_IDS.forEach((id) => {
      const toy = merge(TOY_DEFAULTS[id], sourceToys[id] || {});
      toy.enabled = toy.enabled !== false;
      toy.emoji = String(toy.emoji || TOY_DEFAULTS[id].emoji).slice(0, 8);
      toy.name = String(toy.name || TOY_DEFAULTS[id].name).trim().slice(0, 40) || TOY_DEFAULTS[id].name;
      toy.desc = String(toy.desc || TOY_DEFAULTS[id].desc).trim().slice(0, 300);
      toy.color = validHex(toy.color) ? toy.color : TOY_DEFAULTS[id].color;
      toys[id] = toy;
    });
    c.toys = toys;

    const order = Array.isArray(c.order) ? c.order.filter((id) => TOY_IDS.includes(id)) : [];
    TOY_IDS.forEach((id) => { if (!order.includes(id)) order.push(id); });
    c.order = [...new Set(order)];

    c.facts = Array.isArray(c.facts) ? c.facts.map((f) => String(f).trim()).filter(Boolean) : [];
    if (!c.facts.length) c.facts = DEFAULT_FACTS.slice();

    const themes = {};
    THEME_IDS.forEach((name) => {
      const theme = merge(THEME_DEFAULTS[name], (c.themes && c.themes[name]) || {});
      COLOR_KEYS.forEach((key) => { if (!validHex(theme[key])) theme[key] = THEME_DEFAULTS[name][key]; });
      themes[name] = theme;
    });
    c.themes = themes;
    c.version = 2;
    return c;
  }

  /* ── public application ───────────────────────────────────────────────── */
  function applyConfig(config) {
    state.config = config;
    T.App.siteName = config.site.name || 'TOYBOX';

    const brand = $('#brand-name');
    if (brand) brand.textContent = T.App.siteName;
    const splashTitle = $('#splash-title');
    if (splashTitle) splashTitle.textContent = T.App.siteName;
    const footerBrand = $('.footer-inner strong');
    if (footerBrand) footerBrand.textContent = T.App.siteName;
    const footerNote = $('#footer-note');
    if (footerNote) footerNote.textContent = config.site.footer;

    const eyebrow = $('#hero-eyebrow');
    if (eyebrow) eyebrow.textContent = config.hero.eyebrow;
    const top = $('#hero-top');
    if (top) top.textContent = config.hero.top;
    const accent = $('#hero-accent');
    if (accent) accent.textContent = config.hero.accent;
    const sub = $('#hero-sub');
    if (sub) sub.innerHTML = esc(config.hero.sub).replace(/\n/g, '<br>');

    applyToys(config);
    T.setFacts(config.facts);
    applyThemeOverrides(config.themes);

    if (lsGet('toybox-theme') === null) T.setTheme(config.defaults.theme, false, false);
    if (lsGet('toybox-sound') === null) T.setSound(!!config.defaults.sound, false, false);

    applyAnnouncement();
    applyHud();
    applyMaintenance();
    setDocumentTitle();

    if (state.isAdmin && !state.dirty && !$('#admin-panel')?.hidden) fillForm(config);
    maybeParty();
  }

  function applyToys(config) {
    T.App.disabledRooms.clear();
    const nav = $('.nav');
    const grid = $('.toy-grid');
    if (!nav || !grid) return;

    config.order.forEach((id) => {
      const toy = config.toys[id];
      const pill = $(`.nav-pill[data-toy="${id}"]`);
      const card = $(`.toy-card[data-toy="${id}"]`);
      if (!toy || !pill || !card) return;

      pill.hidden = !toy.enabled;
      card.hidden = !toy.enabled;
      const pillEmoji = pill.querySelector('.nav-emoji');
      const pillLabel = pill.querySelector('.nav-label');
      if (pillEmoji) pillEmoji.textContent = toy.emoji;
      if (pillLabel) pillLabel.textContent = toy.name;
      const cardEmoji = card.querySelector('.toy-emoji');
      const cardName = card.querySelector('.toy-name');
      const cardDesc = card.querySelector('.toy-desc');
      if (cardEmoji) cardEmoji.textContent = toy.emoji;
      if (cardName) cardName.textContent = toy.name;
      if (cardDesc) cardDesc.textContent = toy.desc;
      card.style.setProperty('--c', toy.color);

      nav.appendChild(pill);
      grid.appendChild(card);
      if (!toy.enabled) T.App.disabledRooms.add(id);
    });

    const first = config.order.find((id) => config.toys[id].enabled) || 'home';
    const start = $('#start-poking');
    if (start) start.dataset.go = first;

    if (T.App.disabledRooms.has(T.App.room)) T.go('home', { force: true });
  }

  function applyThemeOverrides(themes) {
    if (!themes) return;
    let styleEl = $('#theme-overrides');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'theme-overrides';
      document.head.appendChild(styleEl);
    }
    const varMap = { a1: '--accent', a2: '--accent-2', a3: '--accent-3', a4: '--accent-4', bg: '--bg', bg2: '--bg-2' };
    styleEl.textContent = THEME_IDS.map((name) => {
      const theme = themes[name] || {};
      const vars = COLOR_KEYS
        .filter((key) => validHex(theme[key]))
        .map((key) => `${varMap[key]}:${theme[key]}`);
      return `html[data-theme="${name}"]{${vars.join(';')}}`;
    }).join('\n');

    $$('.swatch').forEach((swatch) => {
      const theme = themes[swatch.dataset.theme];
      if (theme) {
        swatch.style.setProperty('--s1', theme.a1);
        swatch.style.setProperty('--s2', theme.a2);
      }
    });
    const current = themes[document.documentElement.dataset.theme];
    if (current && validHex(current.bg)) {
      const meta = $('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', current.bg);
    }
  }

  function applyAnnouncement() {
    const el = $('#announcement');
    if (!el) return;
    const text = (state.config.announcement.text || '').trim();
    const dismissed = ssGet('toybox-announce-dismissed') === text;
    el.hidden = !(state.config.announcement.enabled && text && !dismissed);
    const label = $('#announcement-text');
    if (label) label.textContent = text;
  }

  function applyHud() {
    const hud = $('#hud');
    if (hud) hud.hidden = !state.config.features.hud || T.App.room === 'admin';
  }

  function applyMaintenance() {
    const el = $('#maintenance');
    if (!el || !state.config) return;
    const active = state.config.features.maintenance && !state.isAdmin && T.App.room !== 'admin';
    el.hidden = !active;
    if (active) {
      const text = $('#maintenance-text');
      if (text) text.textContent = state.config.maintenance.text;
    }
  }

  function setDocumentTitle() {
    if (!state.config) return;
    const name = T.App.siteName;
    if (T.App.room === 'home') document.title = `${name} — a tiny internet playground`;
    else if (T.App.room === 'admin') document.title = `Control Deck · ${name}`;
    else document.title = `${T.App.room[0].toUpperCase() + T.App.room.slice(1)} · ${name}`;
  }

  function maybeParty() {
    if (!state.config?.features.partyOnLoad) return;
    if (ssGet('toybox-party-on-load')) return;
    const goParty = () => {
      if (ssGet('toybox-party-on-load')) return;
      ssSet('toybox-party-on-load', '1');
      setTimeout(() => T.partyMode(), 900);
    };
    if (T.App.entered) goParty();
    else window.addEventListener('toybox:enter', goParty, { once: true });
  }

  /* ── HUD ──────────────────────────────────────────────────────────────── */
  function initHud() {
    const hud = $('#hud');
    if (!hud) return;
    if (lsGet('toybox-hud-collapsed') === '1') hud.classList.add('collapsed');
    const toggle = $('#hud-toggle');
    if (toggle) {
      toggle.textContent = hud.classList.contains('collapsed') ? '+' : '−';
      toggle.setAttribute('aria-expanded', String(!hud.classList.contains('collapsed')));
      toggle.addEventListener('click', () => {
        const collapsed = hud.classList.toggle('collapsed');
        toggle.textContent = collapsed ? '+' : '−';
        toggle.setAttribute('aria-expanded', String(!collapsed));
        lsSet('toybox-hud-collapsed', collapsed ? '1' : '0');
      });
    }

    const spark = $('#hud-spark');
    const sctx = spark ? spark.getContext('2d') : null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (spark) {
      spark.width = 150 * dpr;
      spark.height = 32 * dpr;
    }
    const history = [];
    let frames = 0;
    let last = performance.now();

    const drawSpark = () => {
      if (!sctx) return;
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.clearRect(0, 0, 150, 32);
      sctx.strokeStyle = 'rgba(255,255,255,.07)';
      sctx.lineWidth = 1;
      for (let y = 8; y < 32; y += 8) {
        sctx.beginPath();
        sctx.moveTo(0, y);
        sctx.lineTo(150, y);
        sctx.stroke();
      }
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#22d3ee';
      const n = Math.max(2, history.length);
      sctx.beginPath();
      history.forEach((value, index) => {
        const x = (index / (n - 1)) * 150;
        const y = 30 - Math.min(1, value / 90) * 26;
        if (index === 0) sctx.moveTo(x, y);
        else sctx.lineTo(x, y);
      });
      sctx.strokeStyle = accent;
      sctx.lineWidth = 1.5;
      sctx.stroke();
      sctx.lineTo(150, 32);
      sctx.lineTo(0, 32);
      sctx.closePath();
      sctx.globalAlpha = 0.12;
      sctx.fillStyle = accent;
      sctx.fill();
      sctx.globalAlpha = 1;
    };

    const update = () => {
      if (!state.config) return;
      const fps = $('#hud-fps');
      const room = $('#hud-room');
      const theme = $('#hud-theme');
      const audio = $('#hud-audio');
      const status = $('#hud-status');
      const led = $('#hud-led');
      const mode = $('#hud-mode');
      if (fps) fps.textContent = history.length ? String(Math.round(history[history.length - 1])) : '—';
      if (room) room.textContent = T.App.room === 'admin' ? 'ADMIN' : T.App.room.toUpperCase();
      if (theme) theme.textContent = T.App.theme.toUpperCase();
      if (audio) audio.textContent = T.App.sound ? 'ON' : 'OFF';
      if (status) status.textContent = `SYS // ${state.status === 'sync' ? 'SYNC' : state.status === 'error' ? 'LINK ERR' : 'LOCAL'}`;
      if (led) led.classList.toggle('sync', state.status === 'sync');
      if (mode) mode.textContent = state.isAdmin ? 'ADMIN' : 'GUEST';
    };

    const loop = (now) => {
      frames++;
      if (now - last >= 500) {
        const fps = Math.round((frames * 1000) / (now - last));
        frames = 0;
        last = now;
        history.push(Math.max(0, Math.min(120, fps)));
        if (history.length > 26) history.shift();
        if (!hud.hidden) {
          update();
          drawSpark();
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /* ── backend ──────────────────────────────────────────────────────────── */
  function initBackend() {
    if (!configured) {
      state.status = 'local';
      showGate('SETUP REQUIRED', '');
      return;
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      state.status = 'error';
      showGate('SDK OFFLINE', 'Could not load the Supabase client from the CDN.');
      return;
    }
    try {
      state.client = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
    } catch (err) {
      state.status = 'error';
      showGate('CONFIG ERROR', err.message);
      return;
    }
    state.status = 'ready';

    state.client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        resetAuth();
        showGate('AUTH REQUIRED', 'Signed out.');
        applyMaintenance();
      } else if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') && session) {
        handleSession(session);
      }
    });

    state.client.auth.getSession().then(({ data }) => {
      if (data.session) handleSession(data.session);
      else {
        state.session = null;
        state.user = null;
        showGate('AUTH REQUIRED', '');
      }
    }).catch((err) => {
      showGate('AUTH ERROR', err.message);
    });
    updateBackendUI();
  }

  function resetAuth() {
    lastToken = '';
    state.session = null;
    state.user = null;
    state.isAdmin = false;
    state.dirty = false;
    const badge = $('#admin-email-badge');
    if (badge) badge.textContent = '—';
    updateBackendUI();
  }

  async function handleSession(session) {
    if (!session || lastToken === session.access_token) return;
    lastToken = session.access_token;
    state.session = session;
    state.user = session.user;
    updateAccountFields();
    updateBackendUI();

    try {
      const { data, error } = await state.client.rpc('is_admin');
      if (error) {
        state.isAdmin = false;
        showGate('SCHEMA ERROR', error.message);
        const signout = $('#admin-signout');
        if (signout) signout.hidden = false;
        applyMaintenance();
        return;
      }
      if (data !== true) {
        state.isAdmin = false;
        showGate('ACCESS DENIED', `This account is not an admin. UID: ${session.user.id}`);
        const signout = $('#admin-signout');
        if (signout) signout.hidden = false;
        applyMaintenance();
        return;
      }
      state.isAdmin = true;
      showPanel();
      applyMaintenance();
      logEvent('admin_login', { email: session.user.email || null });
      cleanAdminQuery();
      if (T.App.room !== 'admin') T.go('admin', { force: true });
    } catch (err) {
      showGate('AUTH ERROR', err.message);
    }
  }

  function cleanAdminQuery() {
    try {
      if (location.search || location.hash !== '#admin') {
        history.replaceState({}, '', location.pathname + '#admin');
      }
    } catch { /* file:// */ }
  }

  function updateAccountFields() {
    const email = state.user?.email || '—';
    const accountEmail = $('#adm-account-email');
    if (accountEmail) accountEmail.textContent = email;
    const uid = $('#adm-account-uid');
    if (uid) uid.textContent = state.user?.id || '—';
    const exp = $('#adm-account-exp');
    if (exp) exp.textContent = state.session?.expires_at ? formatTime(state.session.expires_at * 1000) : '—';
    const last = $('#adm-account-last');
    if (last) last.textContent = formatTime(state.user?.last_sign_in_at);
    const badge = $('#admin-email-badge');
    if (badge) badge.textContent = email;
  }

  function updateBackendUI() {
    const link = $('#admin-link-status');
    if (link) {
      link.textContent = !configured ? 'LINK OFFLINE'
        : state.status === 'sync' ? 'LINK SYNC'
          : state.status === 'error' ? 'LINK ERROR'
            : 'LINK READY';
    }
    const led = $('#admin-link-led');
    if (led) led.className = 'led' + (state.status === 'sync' ? ' on' : state.status === 'error' ? ' err' : '');
    const backend = $('#admin-backend');
    if (backend) backend.textContent = configured ? `backend: ${safeHost(cfg.url)}` : 'backend: not configured';
    const source = $('#admin-source');
    if (source) source.textContent = `SOURCE ${String(state.source || 'default').toUpperCase()}`;
    const last = $('#admin-last-deploy');
    if (last) {
      const stamp = state.lastDeploy || state.remoteUpdatedAt;
      last.textContent = stamp ? `LAST DEPLOY ${formatTime(stamp)}` : 'LAST DEPLOY —';
    }
    const badge = $('#admin-email-badge');
    if (badge) badge.textContent = state.user?.email || '—';
  }

  async function loadConfig() {
    if (!state.client) {
      state.config = normalizeConfig({});
      state.source = 'default';
      state.status = 'local';
      applyConfig(state.config);
      updateBackendUI();
      logEvent('page_view', { path: location.pathname });
      return;
    }
    try {
      const { data, error } = await state.client
        .from('site_config')
        .select('data, updated_at')
        .eq('id', 'main')
        .maybeSingle();
      if (error) throw error;
      if (data?.data) {
        state.config = normalizeConfig(data.data);
        state.source = 'remote';
        state.remoteUpdatedAt = data.updated_at;
        state.status = 'sync';
      } else {
        state.config = normalizeConfig({});
        state.source = 'default';
        state.status = 'local';
      }
    } catch (err) {
      console.warn('TOYBOX config unavailable:', err.message);
      state.config = normalizeConfig({});
      state.source = 'default';
      state.status = 'error';
    }
    applyConfig(state.config);
    updateBackendUI();
    logEvent('page_view', { path: location.pathname });
  }

  function showGate(status, message) {
    const gate = $('#admin-gate');
    const panel = $('#admin-panel');
    if (!gate || !panel) return;
    gate.hidden = false;
    panel.hidden = true;
    const gateStatus = $('#gate-status');
    if (gateStatus) gateStatus.textContent = status || 'AUTH REQUIRED';
    const msg = $('#admin-msg');
    if (msg) msg.textContent = message || '';
    const setup = $('#admin-setup');
    if (setup) setup.hidden = configured;
    const form = $('#admin-login-form');
    if (form) form.hidden = !configured;
    const signout = $('#admin-signout');
    if (signout) signout.hidden = !state.session;
    updateBackendUI();
  }

  function showPanel() {
    const gate = $('#admin-gate');
    const panel = $('#admin-panel');
    if (!gate || !panel) return;
    gate.hidden = true;
    panel.hidden = false;
    const signout = $('#admin-signout');
    if (signout) signout.hidden = false;
    updateBackendUI();
    if (!state.dirty) fillForm(state.config);
    loadTelemetry();
  }

  /* ── admin forms ──────────────────────────────────────────────────────── */
  function fillForm(config) {
    if (!config) return;
    state.draft = clone(config);
    const set = (id, value) => {
      const el = $('#' + id);
      if (el) el.value = value ?? '';
    };
    set('adm-site-name', config.site.name);
    set('adm-footer', config.site.footer);
    set('adm-ann-text', config.announcement.text);
    set('adm-ann-enabled', config.announcement.enabled ? '1' : '0');
    set('adm-maint-text', config.maintenance.text);
    set('adm-hero-eyebrow', config.hero.eyebrow);
    set('adm-hero-top', config.hero.top);
    set('adm-hero-accent', config.hero.accent);
    set('adm-hero-sub', config.hero.sub);
    set('adm-default-theme', config.defaults.theme);
    set('adm-default-sound', config.defaults.sound ? 'on' : 'off');
    set('adm-feature-hud', config.features.hud ? '1' : '0');
    set('adm-feature-maint', config.features.maintenance ? '1' : '0');
    set('adm-feature-party', config.features.partyOnLoad ? '1' : '0');
    set('adm-facts', config.facts.join('\n'));
    set('adm-json', JSON.stringify(config, null, 2));

    if (!THEME_IDS.includes(state.themeEditing)) state.themeEditing = config.defaults.theme;
    set('adm-theme-select', state.themeEditing);
    fillThemeColors();
    renderToys(config);
    updateAccountFields();

    state.dirty = false;
    const dirty = $('#admin-dirty');
    if (dirty) dirty.hidden = true;
    setDeployStatus('READY');
    const jsonMsg = $('#admin-json-msg');
    if (jsonMsg) jsonMsg.textContent = '';
    updateBackendUI();
  }

  function renderToys(config) {
    const box = $('#admin-toys');
    if (!box) return;
    box.textContent = '';
    const order = config.order.filter((id) => config.toys[id]);
    order.forEach((id) => {
      const toy = config.toys[id];
      const row = document.createElement('div');
      row.className = 'toy-row';
      row.dataset.id = id;
      row.innerHTML = `
        <div class="order">
          <button type="button" data-move="up" aria-label="Move ${esc(toy.name)} up">▲</button>
          <button type="button" data-move="down" aria-label="Move ${esc(toy.name)} down">▼</button>
        </div>
        <label class="row-toggle"><input type="checkbox" data-field="enabled" ${toy.enabled ? 'checked' : ''}><span>${toy.enabled ? 'ON' : 'OFF'}</span></label>
        <label class="row-field"><span>EMOJI</span><input type="text" data-field="emoji" maxlength="4" value="${esc(toy.emoji)}"></label>
        <label class="row-field"><span>NAME</span><input type="text" data-field="name" value="${esc(toy.name)}"></label>
        <label class="row-field row-desc"><span>DESCRIPTION</span><input type="text" data-field="desc" value="${esc(toy.desc)}"></label>
        <label class="row-field"><span>COLOR</span><input type="color" data-field="color" value="${toy.color}"></label>
      `;
      box.appendChild(row);

      const toggle = row.querySelector('[data-field="enabled"]');
      const toggleLabel = toggle?.nextElementSibling;
      if (toggle) {
        toggle.addEventListener('change', () => {
          if (toggleLabel) toggleLabel.textContent = toggle.checked ? 'ON' : 'OFF';
          markDirty();
        });
      }
      row.querySelectorAll('input[type="text"], input[type="color"]').forEach((input) => {
        input.addEventListener('input', markDirty);
      });
      const up = row.querySelector('[data-move="up"]');
      if (up) up.addEventListener('click', () => {
        if (row.previousElementSibling) {
          box.insertBefore(row, row.previousElementSibling);
          markDirty();
        }
      });
      const down = row.querySelector('[data-move="down"]');
      if (down) down.addEventListener('click', () => {
        if (row.nextElementSibling) {
          box.insertBefore(row.nextElementSibling, row);
          markDirty();
        }
      });
    });
  }

  function fillThemeColors() {
    const theme = state.draft?.themes?.[state.themeEditing] || THEME_DEFAULTS[state.themeEditing] || THEME_DEFAULTS.cosmic;
    COLOR_KEYS.forEach((key) => {
      const input = $('#adm-color-' + key);
      if (input) input.value = validHex(theme[key]) ? theme[key] : THEME_DEFAULTS.cosmic[key];
    });
    const preview = $('#admin-theme-preview');
    if (preview) preview.textContent = `PREVIEW // ${state.themeEditing.toUpperCase()} // Aa 0123`;
  }

  function collectForm() {
    const out = clone(state.draft || state.config || DEFAULT_CONFIG);
    out.version = 2;
    out.site = { ...(out.site || {}), name: val('adm-site-name').trim() || 'TOYBOX', footer: val('adm-footer').trim() };
    out.hero = {
      ...(out.hero || {}),
      eyebrow: val('adm-hero-eyebrow').trim(),
      top: val('adm-hero-top').trim(),
      accent: val('adm-hero-accent').trim(),
      sub: val('adm-hero-sub').trim(),
    };
    out.announcement = { enabled: val('adm-ann-enabled') === '1', text: val('adm-ann-text').trim() };
    out.maintenance = { text: val('adm-maint-text').trim() };
    out.defaults = { theme: val('adm-default-theme'), sound: val('adm-default-sound') === 'on' };
    out.features = {
      hud: val('adm-feature-hud') === '1',
      maintenance: val('adm-feature-maint') === '1',
      partyOnLoad: val('adm-feature-party') === '1',
    };
    out.facts = val('adm-facts').split('\n').map((f) => f.trim()).filter(Boolean);

    const toys = {};
    const order = [];
    $$('#admin-toys .toy-row').forEach((row) => {
      const id = row.dataset.id;
      if (!TOY_IDS.includes(id)) return;
      const field = (name) => row.querySelector(`[data-field="${name}"]`);
      const color = field('color')?.value;
      toys[id] = {
        enabled: !!field('enabled')?.checked,
        emoji: (field('emoji')?.value || TOY_DEFAULTS[id].emoji).trim(),
        name: (field('name')?.value || TOY_DEFAULTS[id].name).trim(),
        desc: (field('desc')?.value || TOY_DEFAULTS[id].desc).trim(),
        color: validHex(color) ? color : TOY_DEFAULTS[id].color,
      };
      order.push(id);
    });
    if (order.length) {
      out.toys = toys;
      out.order = order;
    }
    out.themes = clone(state.draft?.themes || out.themes || THEME_DEFAULTS);
    return normalizeConfig(out);
  }

  function markDirty() {
    if (!state.isAdmin) return;
    state.dirty = true;
    const dirty = $('#admin-dirty');
    if (dirty) dirty.hidden = false;
    setDeployStatus('UNSAVED');
  }

  function setDeployStatus(text, tone) {
    const el = $('#admin-deploy-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = tone === 'err' ? 'var(--accent-3)' : tone === 'ok' ? '#3ef2a4' : '';
  }

  async function saveConfig() {
    if (!state.client || !state.isAdmin) {
      T.toast('Admin session required');
      return;
    }
    const next = collectForm();
    if (JSON.stringify(next).length > 240000) {
      setDeployStatus('CONFIG TOO LARGE', 'err');
      T.toast('Config is too large to deploy');
      return;
    }
    state.draft = next;
    const btn = $('#admin-deploy');
    const oldLabel = btn?.textContent || 'DEPLOY CONFIG';
    if (btn) { btn.disabled = true; btn.textContent = 'DEPLOYING…'; }
    setDeployStatus('PUSHING…');
    try {
      const { error } = await state.client.from('site_config').upsert({
        id: 'main',
        data: next,
        updated_by: state.user.id,
      }, { onConflict: 'id' });
      if (error) throw error;
      state.config = normalizeConfig(next);
      state.source = 'remote';
      state.status = 'sync';
      state.lastDeploy = new Date().toISOString();
      state.dirty = false;
      applyConfig(state.config);
      fillForm(state.config);
      setDeployStatus('DEPLOYED // 200 OK', 'ok');
      T.toast('CONFIG DEPLOYED // 200 OK');
      logEvent('config_save', { version: state.config.version });
      loadTelemetry();
    } catch (err) {
      console.error('TOYBOX deploy failed:', err);
      setDeployStatus('DEPLOY FAILED', 'err');
      T.toast('Deploy failed: ' + err.message, 4200);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldLabel; }
    }
  }

  async function loadTelemetry() {
    if (!state.client || !state.isAdmin) return;
    const stats = ['stat-events', 'stat-visits', 'stat-opens', 'stat-admins'];
    stats.forEach((id) => { const el = $('#' + id); if (el) el.textContent = '--'; });
    try {
      const [total, visits, opens, admins, recent] = await Promise.all([
        state.client.from('site_events').select('*', { count: 'exact', head: true }),
        state.client.from('site_events').select('*', { count: 'exact', head: true }).eq('event', 'page_view'),
        state.client.from('site_events').select('*', { count: 'exact', head: true }).eq('event', 'toy_open'),
        state.client.from('admins').select('*', { count: 'exact', head: true }),
        state.client.from('site_events').select('*').order('created_at', { ascending: false }).limit(24),
      ]);
      const failed = [total, visits, opens, admins, recent].find((result) => result.error);
      if (failed) throw failed.error;
      const setStat = (id, value) => { const el = $('#' + id); if (el) el.textContent = value == null ? '—' : String(value); };
      setStat('stat-events', total.count);
      setStat('stat-visits', visits.count);
      setStat('stat-opens', opens.count);
      setStat('stat-admins', admins.count);
      renderEvents(recent.data || []);
    } catch (err) {
      console.warn('TOYBOX telemetry unavailable:', err.message);
      stats.forEach((id) => { const el = $('#' + id); if (el) el.textContent = '—'; });
      const box = $('#admin-events');
      if (box) {
        box.textContent = '';
        const p = document.createElement('p');
        p.className = 'log-empty';
        p.textContent = 'telemetry unavailable — run supabase/schema.sql';
        box.appendChild(p);
      }
    }
  }

  function renderEvents(rows) {
    const box = $('#admin-events');
    if (!box) return;
    box.textContent = '';
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'log-empty';
      p.textContent = '— no events —';
      box.appendChild(p);
      return;
    }
    rows.forEach((row) => {
      const line = document.createElement('div');
      line.className = 'event-row';
      const time = document.createElement('span');
      time.textContent = formatTime(row.created_at);
      const event = document.createElement('b');
      event.textContent = row.event || 'event';
      const payload = document.createElement('span');
      payload.textContent = JSON.stringify(row.payload || {}).slice(0, 140);
      line.append(time, event, payload);
      box.appendChild(line);
    });
  }

  function logEvent(event, payload = {}) {
    if (!state.client) return;
    if (event === 'page_view') {
      if (ssGet('toybox-view-logged')) return;
      ssSet('toybox-view-logged', '1');
    }
    if (event === 'toy_open') {
      const now = Date.now();
      if (state.lastOpen && state.lastOpen.room === payload.room && now - state.lastOpen.at < 2500) return;
      state.lastOpen = { room: payload.room, at: now };
    }
    state.client.from('site_events').insert({
      event,
      payload,
      user_id: state.user?.id || null,
    }).then(({ error }) => {
      if (error) console.debug('TOYBOX event skipped:', error.message);
    }).catch(() => {});
  }

  /* ── auth actions ─────────────────────────────────────────────────────── */
  async function signInWithPassword(event) {
    event.preventDefault();
    if (!state.client) return;
    const email = val('admin-email').trim();
    const password = val('admin-password');
    const msg = $('#admin-msg');
    if (!email || !password) {
      if (msg) msg.textContent = 'EMAIL AND PASSWORD REQUIRED';
      return;
    }
    if (msg) msg.textContent = 'AUTHENTICATING…';
    const { error } = await state.client.auth.signInWithPassword({ email, password });
    if (error) {
      if (msg) msg.textContent = error.message.toUpperCase();
    } else {
      const pass = $('#admin-password');
      if (pass) pass.value = '';
    }
  }

  async function sendMagicLink() {
    if (!state.client) return;
    const email = val('admin-email').trim();
    const msg = $('#admin-msg');
    if (!email) {
      if (msg) msg.textContent = 'EMAIL REQUIRED';
      return;
    }
    if (msg) msg.textContent = 'SENDING MAGIC LINK…';
    const redirect = location.origin + location.pathname + '?admin=1';
    const { error } = await state.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirect, shouldCreateUser: false },
    });
    if (msg) msg.textContent = error ? error.message.toUpperCase() : `MAGIC LINK SENT // ${email}`;
  }

  async function signOut() {
    if (!state.client) return;
    await state.client.auth.signOut();
  }

  async function updatePassword(event) {
    event.preventDefault();
    if (!state.client) return;
    const password = val('adm-new-password');
    const msg = $('#admin-account-msg');
    if (password.length < 8) {
      if (msg) msg.textContent = 'PASSWORD MUST BE AT LEAST 8 CHARACTERS';
      return;
    }
    const { error } = await state.client.auth.updateUser({ password });
    if (msg) msg.textContent = error ? error.message.toUpperCase() : 'PASSWORD UPDATED // 200 OK';
    if (!error) {
      const input = $('#adm-new-password');
      if (input) input.value = '';
    }
  }

  /* ── events ───────────────────────────────────────────────────────────── */
  function bindEvents() {
    $('#admin-login-form')?.addEventListener('submit', signInWithPassword);
    $('#admin-magic')?.addEventListener('click', sendMagicLink);
    $('#admin-signout')?.addEventListener('click', signOut);
    $('#admin-deploy')?.addEventListener('click', saveConfig);
    $('#admin-refresh')?.addEventListener('click', loadTelemetry);
    $('#admin-password-form')?.addEventListener('submit', updatePassword);
    $('#announcement-close')?.addEventListener('click', () => {
      ssSet('toybox-announce-dismissed', state.config?.announcement?.text || '');
      const el = $('#announcement');
      if (el) el.hidden = true;
    });

    $$('.deck-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        $$('.deck-tab').forEach((other) => other.setAttribute('aria-selected', String(other === tab)));
        $$('.deck-panel').forEach((panel) => { panel.hidden = panel.dataset.panel !== tab.dataset.tab; });
        if (tab.dataset.tab === 'overview') loadTelemetry();
      });
    });

    ['adm-site-name', 'adm-default-theme', 'adm-default-sound', 'adm-feature-hud', 'adm-feature-maint',
      'adm-feature-party', 'adm-hero-eyebrow', 'adm-hero-top', 'adm-hero-accent', 'adm-hero-sub',
      'adm-footer', 'adm-ann-text', 'adm-ann-enabled', 'adm-maint-text', 'adm-facts'].forEach((id) => {
      const el = $('#' + id);
      if (el) {
        el.addEventListener('input', markDirty);
        el.addEventListener('change', markDirty);
      }
    });

    $('#adm-theme-select')?.addEventListener('change', (event) => {
      state.themeEditing = event.target.value;
      fillThemeColors();
      T.setTheme(state.themeEditing, false, false);
    });
    $$('#admin-colors input[type="color"]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.id.replace('adm-color-', '');
        if (!state.draft?.themes?.[state.themeEditing]) return;
        state.draft.themes[state.themeEditing][key] = input.value;
        applyThemeOverrides(state.draft.themes);
        T.setTheme(state.themeEditing, false, false);
        markDirty();
      });
    });
    $('#admin-theme-reset')?.addEventListener('click', () => {
      if (!state.draft?.themes) return;
      state.draft.themes[state.themeEditing] = clone(THEME_DEFAULTS[state.themeEditing]);
      fillThemeColors();
      applyThemeOverrides(state.draft.themes);
      T.setTheme(state.themeEditing, false, false);
      markDirty();
    });

    $('#admin-json-load')?.addEventListener('click', () => {
      const msg = $('#admin-json-msg');
      try {
        const parsed = JSON.parse(val('adm-json'));
        const next = normalizeConfig(parsed);
        fillForm(next);
        markDirty();
        if (msg) msg.textContent = 'VALID JSON // LOADED';
      } catch (err) {
        if (msg) msg.textContent = 'INVALID JSON: ' + err.message;
      }
    });
    $('#admin-json-download')?.addEventListener('click', () => {
      const data = JSON.stringify(collectForm(), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'toybox-config.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $('#admin-reset')?.addEventListener('click', () => {
      if (!confirm('Reset the public site to factory defaults and deploy?')) return;
      state.draft = normalizeConfig(DEFAULT_CONFIG);
      fillForm(state.draft);
      saveConfig();
    });
    $('#admin-clear-events')?.addEventListener('click', async () => {
      if (!state.client || !state.isAdmin) return;
      if (!confirm('Delete all telemetry events?')) return;
      const { error } = await state.client.from('site_events').delete().gt('id', 0);
      if (error) T.toast('Clear failed: ' + error.message);
      else {
        T.toast('EVENT LOG CLEARED');
        loadTelemetry();
      }
    });

    window.addEventListener('toybox:room', (event) => {
      const room = event.detail.room;
      document.body.classList.toggle('admin-mode', room === 'admin');
      applyHud();
      applyMaintenance();
      $$('[data-go="admin"]').forEach((el) => {
        if (room === 'admin') el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      });
      if (TOY_IDS.includes(room)) logEvent('toy_open', { room });
      if (room === 'admin') {
        document.title = `Control Deck · ${T.App.siteName}`;
        if (state.isAdmin) {
          if ($('#admin-panel')?.hidden) showPanel();
          else loadTelemetry();
        } else if ($('#admin-gate')?.hidden) {
          showGate('AUTH REQUIRED', '');
        }
      }
    });
    window.addEventListener('toybox:theme', (event) => {
      logEvent('theme_change', { theme: event.detail.theme });
      updateBackendUI();
    });
    window.addEventListener('toybox:sound', (event) => {
      logEvent('sound_toggle', { on: event.detail.on });
    });
    window.addEventListener('toybox:party', () => logEvent('party'));
    window.addEventListener('toybox:enter', maybeParty, { once: true });

    window.addEventListener('keydown', (event) => {
      const tag = (event.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || event.target.isContentEditable) return;
      if (event.key === '~' || event.key === '`' || (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'a')) {
        event.preventDefault();
        T.go('admin', { push: true });
      }
    });
  }

  function init() {
    initHud();
    bindEvents();
    document.body.classList.toggle('admin-mode', T.App.room === 'admin');
    state.config = normalizeConfig(DEFAULT_CONFIG);
    applyConfig(state.config);
    initBackend();
    loadConfig();
    if (TOY_IDS.includes(T.App.room)) logEvent('toy_open', { room: T.App.room, initial: true });

    if (new URLSearchParams(location.search).has('admin')) {
      const splash = $('#splash');
      if (splash) splash.classList.add('gone');
      document.body.classList.remove('splash-open');
      ssSet('toybox-entered', '1');
      setTimeout(() => T.go('admin', { push: false }), 0);
    }
  }

  window.ToyboxAdmin = {
    state,
    normalizeConfig,
    applyConfig,
    loadConfig,
    loadTelemetry,
    saveConfig,
    fillForm,
    collectForm,
    open: () => T.go('admin', { push: true }),
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
