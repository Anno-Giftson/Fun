/* ==========================================================================
   TOYBOX — a tiny internet playground
   Vanilla JS. Canvas. Web Audio. No dependencies, no build step.
   ========================================================================== */
(() => {
  'use strict';

  /* ───────────────────────────── utilities ───────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const TAU = Math.PI * 2;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function withAlpha(color, alpha) {
    color = String(color).trim();
    if (color.startsWith('#')) {
      let h = color.slice(1);
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      const n = parseInt(h, 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
    }
    if (color.startsWith('rgb(')) return color.replace('rgb(', 'rgba(').replace(')', `,${alpha})`);
    return color;
  }

  function palette() {
    return [cssVar('--accent'), cssVar('--accent-2'), cssVar('--accent-3'), cssVar('--accent-4'), '#ffffff'];
  }

  function fitCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
  }

  function onResize(el, fn) {
    let pending = 0;
    const run = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(fn);
    };
    if ('ResizeObserver' in window) new ResizeObserver(run).observe(el);
    window.addEventListener('resize', run);
    return run;
  }

  function downloadCanvas(canvas, name) {
    const a = document.createElement('a');
    a.download = name;
    a.href = canvas.toDataURL('image/png');
    a.click();
  }

  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
    sget(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
    sset(key, value) { try { sessionStorage.setItem(key, value); } catch { /* private mode */ } },
  };

  const App = {
    room: 'home',
    sound: store.get('toybox-sound') !== 'off',
    theme: store.get('toybox-theme') || 'cosmic',
    audio: null,
    master: null,
    noise: null,
    toys: {},
    entered: false,
    siteName: 'TOYBOX',
    disabledRooms: new Set(),
  };

  /* ───────────────────────────── audio ───────────────────────────── */
  function ensureAudio() {
    if (!App.audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      App.audio = new AC();
      const comp = App.audio.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 22;
      comp.ratio.value = 7;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      App.master = App.audio.createGain();
      App.master.gain.value = App.sound ? 0.7 : 0;
      App.master.connect(comp).connect(App.audio.destination);
      App.noise = makeNoise();
    }
    if (App.audio.state === 'suspended') App.audio.resume();
    return App.audio;
  }

  function makeNoise() {
    const ac = App.audio;
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 1.2), ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function tone(opts = {}) {
    if (!App.sound) return;
    const ac = ensureAudio();
    if (!ac) return;
    const t0 = opts.when ?? ac.currentTime;
    const dur = opts.dur ?? 0.25;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, opts.freq ?? 440), t0);
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t0 + (opts.slideTime ?? dur));
    }
    const vol = opts.vol ?? 0.2;
    const attack = opts.attack ?? 0.005;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc;
    if (opts.filter) {
      const f = ac.createBiquadFilter();
      f.type = opts.filter.type || 'lowpass';
      f.frequency.value = opts.filter.freq || 1000;
      f.Q.value = opts.filter.q || 1;
      node.connect(f);
      node = f;
    }
    node.connect(gain).connect(App.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(opts = {}) {
    if (!App.sound) return;
    const ac = ensureAudio();
    if (!ac || !App.noise) return;
    const t0 = opts.when ?? ac.currentTime;
    const dur = opts.dur ?? 0.06;
    const src = ac.createBufferSource();
    src.buffer = App.noise;
    const filter = ac.createBiquadFilter();
    filter.type = opts.type || 'highpass';
    filter.frequency.value = opts.freq ?? 4000;
    filter.Q.value = opts.q ?? 0.8;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(Math.max(0.0002, opts.vol ?? 0.12), t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(App.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function setSound(on, announce = true, persist = true) {
    App.sound = on;
    if (persist) store.set('toybox-sound', on ? 'on' : 'off');
    if (on) ensureAudio();
    if (App.master && App.audio) {
      App.master.gain.setTargetAtTime(on ? 0.7 : 0, App.audio.currentTime, 0.04);
    }
    const btn = $('#sound-toggle');
    btn.textContent = on ? '🔊' : '🔇';
    btn.setAttribute('aria-pressed', String(on));
    if (on && announce) {
      tone({ freq: 660, type: 'sine', dur: 0.14, vol: 0.12 });
      tone({ freq: 990, type: 'sine', dur: 0.2, vol: 0.1, when: (App.audio?.currentTime || 0) + 0.08 });
    }
    if (announce) toast(on ? 'Sound on 🔊' : 'Muted 🔇');
    window.dispatchEvent(new CustomEvent('toybox:sound', { detail: { on } }));
  }

  /* ───────────────────────────── toast ───────────────────────────── */
  let toastTimer = 0;
  function toast(msg, ms = 2600) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* ───────────────────────────── confetti ───────────────────────────── */
  const fx = { canvas: null, ctx: null, w: 0, h: 0, dpr: 1, parts: [], raf: 0, running: false };

  function resizeFx() {
    const canvas = fx.canvas;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    fx.dpr = dpr;
    fx.w = window.innerWidth;
    fx.h = window.innerHeight;
    canvas.width = Math.round(fx.w * dpr);
    canvas.height = Math.round(fx.h * dpr);
    fx.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function burst(x, y, opts = {}) {
    const n = opts.count ?? 46;
    const spread = opts.spread ?? 8;
    const colors = opts.colors || palette();
    const power = opts.power ?? 1;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU);
      const spd = rand(1.5, spread) * power;
      fx.parts.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - rand(1, 5) * power,
        w: rand(4, 10),
        h: rand(4, 9),
        rot: rand(0, TAU),
        vr: rand(-0.25, 0.25),
        color: choice(colors),
        life: 0,
        max: rand(55, 105),
        shape: Math.random() < 0.35 ? 'circle' : 'rect',
      });
    }
    startFx();
  }

  function confettiStorm() {
    const colors = palette();
    const w = window.innerWidth;
    for (let i = 0; i < 7; i++) {
      setTimeout(() => {
        burst(rand(w * 0.1, w * 0.9), rand(-20, window.innerHeight * 0.25), {
          count: 50, spread: 11, power: 1.2, colors,
        });
      }, i * 120);
    }
  }

  function startFx() {
    if (fx.running) return;
    fx.running = true;
    const step = () => {
      const ctx = fx.ctx;
      ctx.clearRect(0, 0, fx.w, fx.h);
      for (let i = fx.parts.length - 1; i >= 0; i--) {
        const p = fx.parts[i];
        p.life++;
        p.vy += 0.16;
        p.vx *= 0.995;
        p.vy *= 0.995;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        const fade = 1 - p.life / p.max;
        if (fade <= 0 || p.y > fx.h + 40) {
          fx.parts.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = clamp(fade * 1.4, 0, 1);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w / 2, 0, TAU);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      if (fx.parts.length) {
        fx.raf = requestAnimationFrame(step);
      } else {
        fx.running = false;
        ctx.clearRect(0, 0, fx.w, fx.h);
      }
    };
    fx.raf = requestAnimationFrame(step);
  }

  /* ───────────────────────────── ambient background ───────────────────────────── */
  const bg = {
    canvas: null, ctx: null, w: 0, h: 0,
    stars: [], orbs: [], ripples: [], t: 0,
    pointer: { x: -999, y: -999 },
    raf: 0, running: false,
  };

  function initBackground() {
    bg.canvas = $('#bg-canvas');
    bg.ctx = bg.canvas.getContext('2d');
    resizeBg();
    bg.stars = Array.from({ length: 130 }, () => ({
      x: Math.random(), y: Math.random(),
      r: rand(0.5, 1.8), ph: rand(0, TAU), sp: rand(0.6, 2.2),
    }));
    bg.orbs = Array.from({ length: 15 }, () => ({
      x: Math.random(), y: Math.random(),
      r: rand(70, 190),
      vx: rand(-0.00009, 0.00009),
      vy: rand(-0.00006, 0.00006),
      ci: randInt(0, 3),
      a: rand(0.05, 0.12),
    }));
    onResize(document.body, resizeBg);
    window.addEventListener('pointermove', (e) => {
      bg.pointer.x = e.clientX;
      bg.pointer.y = e.clientY;
    }, { passive: true });
    window.addEventListener('pointerdown', (e) => {
      bg.ripples.push({ x: e.clientX, y: e.clientY, r: 0, life: 0, max: 70 });
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopBg(); else startBg();
    });
    startBg();
  }

  function resizeBg() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    bg.w = window.innerWidth;
    bg.h = window.innerHeight;
    bg.canvas.width = Math.round(bg.w * dpr);
    bg.canvas.height = Math.round(bg.h * dpr);
    bg.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startBg() {
    if (bg.running || document.hidden) return;
    bg.running = true;
    let last = performance.now();
    const frame = (now) => {
      if (!bg.running) return;
      const dt = Math.min(50, now - last);
      last = now;
      drawBackground(dt);
      bg.raf = requestAnimationFrame(frame);
    };
    bg.raf = requestAnimationFrame(frame);
  }

  function stopBg() {
    bg.running = false;
    cancelAnimationFrame(bg.raf);
  }

  function drawBackground(dt) {
    const ctx = bg.ctx;
    const w = bg.w, h = bg.h;
    if (!reducedMotion) bg.t += dt * 0.001;
    const t = bg.t;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    const c1 = cssVar('--accent');
    const c2 = cssVar('--accent-2');
    const c3 = cssVar('--accent-3');

    const ribbons = [
      { base: 0.30, amp: 0.09, freq: 0.0038, speed: 0.30, color: c1, alpha: 0.12, thick: 0.20 },
      { base: 0.46, amp: 0.07, freq: 0.0026, speed: -0.22, color: c2, alpha: 0.10, thick: 0.16 },
      { base: 0.62, amp: 0.10, freq: 0.0031, speed: 0.17, color: c3, alpha: 0.08, thick: 0.24 },
    ];
    for (const rb of ribbons) {
      const grad = ctx.createLinearGradient(0, h * (rb.base - rb.thick), 0, h * (rb.base + rb.thick));
      grad.addColorStop(0, withAlpha(rb.color, 0));
      grad.addColorStop(0.45, withAlpha(rb.color, rb.alpha));
      grad.addColorStop(1, withAlpha(rb.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      const step = 28;
      for (let x = -step; x <= w + step; x += step) {
        const y = h * rb.base
          + Math.sin(x * rb.freq + t * rb.speed) * h * rb.amp
          + Math.sin(x * rb.freq * 0.47 - t * rb.speed * 0.7) * h * rb.amp * 0.7;
        if (x === -step) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = w + step; x >= -step; x -= step) {
        const y = h * rb.base
          + Math.sin(x * rb.freq + t * rb.speed) * h * rb.amp
          + Math.sin(x * rb.freq * 0.47 - t * rb.speed * 0.7) * h * rb.amp * 0.7
          + h * rb.thick;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    const px = (bg.pointer.x - w / 2) * 0.004;
    const py = (bg.pointer.y - h / 2) * 0.004;
    for (const s of bg.stars) {
      const a = 0.25 + Math.sin(t * s.sp + s.ph) * 0.25;
      ctx.globalAlpha = clamp(a, 0, 0.6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x * w - px, s.y * h - py, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const colors = [c1, c2, c3, cssVar('--accent-4')];
    for (const o of bg.orbs) {
      if (!reducedMotion) {
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        if (o.x < -0.15) o.x = 1.15;
        if (o.x > 1.15) o.x = -0.15;
        if (o.y < -0.15) o.y = 1.15;
        if (o.y > 1.15) o.y = -0.15;
      }
      const g = ctx.createRadialGradient(o.x * w, o.y * h, 0, o.x * w, o.y * h, o.r);
      g.addColorStop(0, withAlpha(colors[o.ci], o.a));
      g.addColorStop(1, withAlpha(colors[o.ci], 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(o.x * w, o.y * h, o.r, 0, TAU);
      ctx.fill();
    }

    if (bg.pointer.x > -500) {
      const g = ctx.createRadialGradient(bg.pointer.x, bg.pointer.y, 0, bg.pointer.x, bg.pointer.y, 300);
      g.addColorStop(0, withAlpha(c2, 0.055));
      g.addColorStop(1, withAlpha(c2, 0));
      ctx.fillStyle = g;
      ctx.fillRect(bg.pointer.x - 300, bg.pointer.y - 300, 600, 600);
    }

    for (let i = bg.ripples.length - 1; i >= 0; i--) {
      const r = bg.ripples[i];
      r.life++;
      r.r += 9;
      const a = 1 - r.life / r.max;
      if (a <= 0) { bg.ripples.splice(i, 1); continue; }
      ctx.strokeStyle = withAlpha(c2, a * 0.22);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, TAU);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  /* ───────────────────────────── cursor buddy ───────────────────────────── */
  const buddy = { el: null, x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, active: false, pressed: false, raf: 0 };

  function initBuddy() {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    buddy.el = $('#buddy');
    buddy.x = window.innerWidth / 2;
    buddy.y = window.innerHeight / 2;
    buddy.tx = buddy.x;
    buddy.ty = buddy.y;
    const eyes = $$('.buddy-eye', buddy.el);

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      buddy.tx = e.clientX + 16;
      buddy.ty = e.clientY + 18;
      if (!buddy.active) {
        buddy.active = true;
        if (!buddy.pressed) buddy.el.classList.add('visible');
        if (!buddy.raf) buddyLoop();
      }
      clearTimeout(buddy.idleTimer);
      buddy.idleTimer = setTimeout(() => {
        buddy.active = false;
        buddy.el.classList.remove('visible');
      }, 1400);
    }, { passive: true });

    window.addEventListener('pointerdown', (e) => {
      buddy.pressed = true;
      if (!buddy.active) return;
      if (e.target && e.target.tagName === 'CANVAS') buddy.el.classList.remove('visible');
      buddy.el.classList.remove('boing');
      void buddy.el.offsetWidth;
      buddy.el.classList.add('boing');
    });

    window.addEventListener('pointerup', () => {
      buddy.pressed = false;
      if (buddy.active) buddy.el.classList.add('visible');
    });

    document.addEventListener('mouseleave', () => {
      buddy.active = false;
      buddy.el.classList.remove('visible');
    });

    function buddyLoop() {
      const dx = buddy.tx - buddy.x;
      const dy = buddy.ty - buddy.y;
      buddy.x += dx * 0.16;
      buddy.y += dy * 0.16;
      buddy.vx = dx;
      buddy.vy = dy;
      const speed = Math.min(1, Math.hypot(dx, dy) / 60);
      const scale = 1 + speed * 0.35;
      buddy.el.style.transform = `translate3d(${buddy.x}px, ${buddy.y}px, 0) scale(${scale})`;
      const ang = Math.atan2(dy, dx);
      const ex = Math.cos(ang) * 2;
      const ey = Math.sin(ang) * 2;
      for (const eye of eyes) eye.style.transform = `translate(${ex}px, ${ey}px)`;
      if (buddy.active) {
        buddy.raf = requestAnimationFrame(buddyLoop);
      } else {
        buddy.raf = 0;
      }
    }
  }

  /* ───────────────────────────── theme ───────────────────────────── */
  function setTheme(name, announce = true, persist = true) {
    App.theme = name;
    document.documentElement.dataset.theme = name;
    if (persist) store.set('toybox-theme', name);
    $$('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.theme === name)));
    if (announce) {
      toast(`${name[0].toUpperCase() + name.slice(1)} mode 🎨`);
      if (App.sound) {
        const notes = [523, 659, 784];
        notes.forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.2, vol: 0.07, when: (App.audio?.currentTime || 0) + i * 0.05 }));
      }
    }
    window.dispatchEvent(new CustomEvent('toybox:theme', { detail: { theme: name } }));
  }

  /* ───────────────────────────── home extras ───────────────────────────── */
  let facts = [
    'A group of flamingos is called a flamboyance.',
    'Octopuses have three hearts and blue blood.',
    'Bananas are berries, but strawberries are not.',
    'The Eiffel Tower can grow about 15 cm taller in summer as its metal expands.',
    'Venus takes longer to rotate once than it takes to orbit the Sun.',
    'Sharks have existed longer than trees.',
    'The unicorn is the national animal of Scotland.',
    'Sea otters sometimes hold paws while resting in groups called rafts.',
    'The first known computer bug was a moth found in a Harvard Mark II in 1947.',
    'Wombats produce cube-shaped droppings, which may help them mark territory without rolling away.',
    'Cows can form strong social bonds and may become stressed when separated from a companion.',
    'There are more possible chess games than there are atoms in the observable universe.',
    'Your body contains roughly enough iron to make a small nail.',
    'Honey can stay edible for a very long time when sealed and stored properly.',
    'The Moon drifts about 3.8 cm farther from Earth each year.',
    'The first webcam watched a coffee pot at Cambridge University.',
    'The term “robot” comes from the Czech word robota, meaning forced labor.',
    'A cumulus cloud can weigh hundreds of tons.',
  ];
  let factIndex = 0;

  function setFacts(list) {
    if (!Array.isArray(list) || !list.length) return;
    facts = list.slice();
    factIndex = Math.max(0, Math.min(factIndex, facts.length - 1));
    const el = $('#fact');
    if (el) el.textContent = facts[factIndex];
  }

  function initHome() {
    const clock = $('#clock');
    const fact = $('#fact');
    const tick = () => {
      const now = new Date();
      clock.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };
    tick();
    setInterval(tick, 1000);

    factIndex = randInt(0, facts.length - 1);
    fact.textContent = facts[factIndex];
    const nextFact = () => {
      fact.style.opacity = '0';
      setTimeout(() => {
        factIndex = (factIndex + 1) % facts.length;
        fact.textContent = facts[factIndex];
        fact.style.opacity = '1';
      }, 280);
    };
    setInterval(nextFact, 7000);
    $('.chip-fact').addEventListener('click', nextFact);

    $$('[data-surprise]').forEach((btn) => btn.addEventListener('click', () => {
      const rooms = ['orbit', 'bloom', 'prism', 'spiro', 'words', 'pop']
        .filter((r) => r !== App.room && !App.disabledRooms.has(r));
      const pick = choice(rooms);
      go(pick, { push: true });
      toast(`🎲 Rolled: ${pick[0].toUpperCase() + pick.slice(1)}`);
      burst(window.innerWidth / 2, window.innerHeight / 3, { count: 28, spread: 6 });
    }));
  }

  /* ───────────────────────────── router ───────────────────────────── */
  const roomOrder = ['home', 'orbit', 'bloom', 'prism', 'spiro', 'words', 'pop', 'admin'];

  function go(room, opts = {}) {
    if (!roomOrder.includes(room)) room = 'home';
    if (App.disabledRooms.has(room)) {
      if (room !== App.room) toast('That toy is offline for maintenance.');
      room = 'home';
    }
    if (room === App.room && !opts.force) {
      if (opts.push) window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const prev = App.toys[App.room];
    if (prev && prev.exit) prev.exit();

    $$('.room').forEach((sec) => {
      sec.hidden = sec.dataset.room !== room;
      sec.classList.remove('in');
    });
    const sec = document.getElementById(room);
    if (!sec) return;
    sec.hidden = false;
    void sec.offsetWidth;
    sec.classList.add('in');

    App.room = room;
    $$('.nav-pill').forEach((p) => {
      if (p.dataset.go === room) p.setAttribute('aria-current', 'page');
      else p.removeAttribute('aria-current');
    });
    const url = '#' + room;
    try {
      if (opts.push) history.pushState({ room }, '', url);
      else history.replaceState({ room }, '', url);
    } catch {
      /* history is restricted on file:// — navigation still works */
    }
    document.title = room === 'home'
      ? `${App.siteName} — a tiny internet playground`
      : `${room[0].toUpperCase() + room.slice(1)} · ${App.siteName}`;

    window.scrollTo({ top: 0, behavior: 'auto' });
    const toy = App.toys[room];
    if (toy && toy.enter) toy.enter();
    window.dispatchEvent(new CustomEvent('toybox:room', { detail: { room } }));
  }

  function initRouter() {
    document.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-go]');
      if (nav) {
        e.preventDefault();
        go(nav.dataset.go, { push: true });
      }
    });
    window.addEventListener('popstate', () => {
      go(location.hash.slice(1) || 'home', { force: true });
    });
  }

  /* ───────────────────────────── keyboard ───────────────────────────── */
  function initKeyboard() {
    let buffer = '';
    let bufferTimer = 0;
    let lastParty = -Infinity;

    const remember = (key) => {
      buffer = (buffer + key).slice(-12);
      clearTimeout(bufferTimer);
      bufferTimer = setTimeout(() => { buffer = ''; }, 1500);
    };

    window.addEventListener('keydown', (e) => {
      window.__kb = (window.__kb || 0) + 1;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        toast('1–7 jump · R surprise · M mute · ~ console · type “party”');
        buffer = '';
        return;
      }

      if (/^[1-7]$/.test(e.key)) {
        buffer = '';
        go(roomOrder[Number(e.key) - 1], { push: true });
        return;
      }

      if (!/^[a-zA-Z]$/.test(e.key)) return;
      remember(e.key.toLowerCase());
      window.__buf = buffer;

      if (buffer.includes('party')) {
        buffer = '';
        if (performance.now() - lastParty > 12000) {
          lastParty = performance.now();
          partyMode();
        }
        return;
      }

      // Single-key shortcuts only when they are not part of a word being typed.
      if (buffer.length === 1) {
        if (e.key.toLowerCase() === 'r') {
          buffer = '';
          $('[data-surprise]')?.click();
        } else if (e.key.toLowerCase() === 'm') {
          buffer = '';
          setSound(!App.sound);
        }
      }
    });
  }

  let partyTimer = 0;
  function partyMode() {
    document.body.classList.add('party');
    toast('🎉 PARTY MODE. This is your life now.', 4000);
    confettiStorm();
    if (App.sound) {
      const ac = ensureAudio();
      const base = ac ? ac.currentTime : 0;
      [523, 659, 784, 1046, 784, 1046].forEach((f, i) => {
        tone({ freq: f, type: 'triangle', dur: 0.28, vol: 0.12, when: base + i * 0.11 });
      });
    }
    clearTimeout(partyTimer);
    partyTimer = setTimeout(() => document.body.classList.remove('party'), 9000);
    window.dispatchEvent(new CustomEvent('toybox:party'));
  }

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 01 — ORBIT
     ═══════════════════════════════════════════════════════════════════════ */
  const orbit = (() => {
    const canvas = $('#orbit-canvas');
    let ctx = null;
    let w = 0, h = 0;
    let balls = [], sparks = [];
    let well = null;
    let raf = 0, running = false, last = 0;
    let gravity = 1, bounce = 0.9, trails = 0.16;
    let colors = [];
    let initialized = false;
    let pointerId = null;

    function init() {
      if (initialized) return;
      initialized = true;
      colors = palette();
      ctx = canvas.getContext('2d');
      resize(true);
      onResize(canvas.parentElement, () => resize(false));

      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        pointerId = e.pointerId;
        canvas.setPointerCapture?.(e.pointerId);
        const p = pos(e);
        well = { x: p.x, y: p.y };
        e.preventDefault();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (well && (pointerId === null || e.pointerId === pointerId)) {
          const p = pos(e);
          well.x = p.x;
          well.y = p.y;
        }
      });
      const drop = (e) => {
        if (pointerId !== null && e.pointerId !== pointerId) return;
        well = null;
        pointerId = null;
      };
      canvas.addEventListener('pointerup', drop);
      canvas.addEventListener('pointercancel', drop);
      canvas.addEventListener('pointerleave', (e) => { if (e.buttons === 0) well = null; });

      canvas.addEventListener('dblclick', (e) => {
        const p = pos(e);
        for (const b of balls) {
          const dx = b.x - p.x, dy = b.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < 260) {
            const f = (1 - d / 260) * 22;
            b.vx += (dx / d) * f;
            b.vy += (dy / d) * f;
          }
        }
        sparks.push(...Array.from({ length: 26 }, () => {
          const a = rand(0, TAU), s = rand(2, 9);
          return { x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: rand(24, 48), color: choice(colors), r: rand(1, 3) };
        }));
        const rect = canvas.getBoundingClientRect();
        burst(p.x + rect.left, p.y + rect.top, { count: 18, spread: 5 });
      });

      $('#orbit-gravity').addEventListener('input', (e) => {
        gravity = +e.target.value;
        $('#orbit-gravity-out').textContent = gravity.toFixed(1) + '×';
      });
      $('#orbit-bounce').addEventListener('input', (e) => {
        bounce = +e.target.value;
        $('#orbit-bounce-out').textContent = bounce.toFixed(2);
      });
      $('#orbit-trails').addEventListener('input', (e) => {
        trails = +e.target.value;
        const label = trails <= 0.1 ? 'short' : trails <= 0.22 ? 'medium' : 'long';
        $('#orbit-trails-out').textContent = label;
      });
      $('#orbit-add').addEventListener('click', () => addBalls(25));
      $('#orbit-reset').addEventListener('click', () => reset());
    }

    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function resize(initial) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const fit = fitCanvas(canvas);
      ctx = fit.ctx;
      const oldW = w, oldH = h;
      w = fit.w;
      h = fit.h;
      if (initial || !balls.length) {
        reset();
      } else {
        for (const b of balls) {
          if (oldW > 0) b.x = (b.x / oldW) * w;
          if (oldH > 0) b.y = (b.y / oldH) * h;
          b.x = clamp(b.x, b.r, Math.max(b.r + 1, w - b.r));
          b.y = clamp(b.y, b.r, Math.max(b.r + 1, h - b.r));
        }
      }
      ctx.fillStyle = '#07071a';
      ctx.fillRect(0, 0, w, h);
    }

    function makeBall(x, y) {
      const r = rand(3.5, 9.5);
      const speed = rand(0.3, 2.3);
      const a = rand(0, TAU);
      return {
        x: x ?? rand(r, Math.max(r + 1, w - r)),
        y: y ?? rand(r, Math.max(r + 1, h - r)),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r,
        color: choice(colors),
      };
    }

    function addBalls(n) {
      for (let i = 0; i < n; i++) balls.push(makeBall());
      if (balls.length > 220) balls.splice(0, balls.length - 220);
    }

    function reset() {
      balls = [];
      sparks = [];
      well = null;
      if (!colors.length) colors = palette();
      addBalls(70);
      if (ctx) {
        ctx.fillStyle = '#07071a';
        ctx.fillRect(0, 0, w, h);
      }
    }

    function step(dt) {
      const f = clamp(dt / 16.667, 0.15, 2.2);

      for (const b of balls) {
        if (well) {
          const dx = well.x - b.x;
          const dy = well.y - b.y;
          const d2 = dx * dx + dy * dy;
          const d = Math.sqrt(d2) + 0.001;
          const force = (3000 * gravity) / (d2 + 3500);
          b.vx += (dx / d) * force * f;
          b.vy += (dy / d) * force * f;
          b.vx += (-dy / d) * force * 0.5 * f;
          b.vy += (dx / d) * force * 0.5 * f;
        }
        b.vx *= 0.9985;
        b.vy *= 0.9985;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 17) {
          b.vx = (b.vx / sp) * 17;
          b.vy = (b.vy / sp) * 17;
        }
        b.x += b.vx * f;
        b.y += b.vy * f;
        if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * bounce; }
        else if (b.x + b.r > w) { b.x = w - b.r; b.vx = -Math.abs(b.vx) * bounce; }
        if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy) * bounce; }
        else if (b.y + b.r > h) { b.y = h - b.r; b.vy = -Math.abs(b.vy) * bounce; }
      }

      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const min = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 === 0) continue;
          const d = Math.sqrt(d2);
          const nx = dx / d, ny = dy / d;
          const overlap = min - d;
          a.x -= nx * overlap * 0.5;
          a.y -= ny * overlap * 0.5;
          b.x += nx * overlap * 0.5;
          b.y += ny * overlap * 0.5;
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn > 0) continue;
          const ma = a.r * a.r, mb = b.r * b.r;
          const imp = (-(1 + bounce) * vn) / (1 / ma + 1 / mb);
          a.vx -= (imp / ma) * nx;
          a.vy -= (imp / ma) * ny;
          b.vx += (imp / mb) * nx;
          b.vy += (imp / mb) * ny;
          if (-vn > 3.2 && sparks.length < 160) {
            for (let k = 0; k < 3; k++) {
              const ang = rand(0, TAU), spd = rand(0.5, 3);
              sparks.push({
                x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
                vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
                life: 0, max: rand(16, 34), color: Math.random() < 0.5 ? a.color : b.color, r: rand(0.8, 2.2),
              });
            }
          }
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life++;
        s.x += s.vx * f;
        s.y += s.vy * f;
        s.vx *= 0.96;
        s.vy *= 0.96;
        if (s.life >= s.max) sparks.splice(i, 1);
      }
    }

    function draw() {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(7,7,20,${trails})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      if (well) {
        const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.12;
        const g = ctx.createRadialGradient(well.x, well.y, 0, well.x, well.y, 120 * pulse);
        g.addColorStop(0, withAlpha(colors[0], 0.5));
        g.addColorStop(0.35, withAlpha(colors[1], 0.16));
        g.addColorStop(1, withAlpha(colors[1], 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(well.x, well.y, 120 * pulse, 0, TAU);
        ctx.fill();
        for (let i = 0; i < 3; i++) {
          ctx.strokeStyle = withAlpha(i % 2 ? colors[1] : colors[0], 0.5 - i * 0.12);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(well.x, well.y, 12 + i * 11 + Math.sin(performance.now() * 0.004 + i) * 4, 0, TAU);
          ctx.stroke();
        }
      }

      for (const b of balls) {
        ctx.fillStyle = withAlpha(b.color, 0.16);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 2.3, 0, TAU);
        ctx.fill();
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.28, b.y - b.r * 0.3, Math.max(0.6, b.r * 0.32), 0, TAU);
        ctx.fill();
      }

      for (const s of sparks) {
        const a = 1 - s.life / s.max;
        ctx.fillStyle = withAlpha(s.color, a);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    function loop(ts) {
      if (!running) return;
      const dt = last ? Math.min(42, ts - last) : 16;
      last = ts;
      step(dt);
      draw();
      raf = requestAnimationFrame(loop);
    }

    return {
      enter() {
        init();
        if (!running) {
          running = true;
          last = 0;
          resize(false);
          raf = requestAnimationFrame(loop);
        }
      },
      exit() {
        running = false;
        cancelAnimationFrame(raf);
        raf = 0;
        well = null;
      },
    };
  })();
  App.toys.orbit = orbit;

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 02 — BLOOM
     ═══════════════════════════════════════════════════════════════════════ */
  const bloom = (() => {
    const gridEl = $('#bloom-grid');
    const STEPS = 16;
    const TRACKS = [
      { name: 'Kick', color: '#ffd166', kind: 'kick' },
      { name: 'Bass', color: '#b8ff5c', kind: 'bass' },
      { name: 'Pluck', color: '#22d3ee', kind: 'pluck' },
      { name: 'Bell', color: '#ff5d8f', kind: 'bell' },
      { name: 'Shhh', color: '#8b5cff', kind: 'hat' },
    ];
    const PRESET = [
      [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
      [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
      [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    ];
    const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27];

    let state = PRESET.map((r) => r.slice());
    let pads = [];
    let playing = false;
    let bpm = 104;
    let stepDur = 60 / bpm / 4;
    let currentStep = 0;
    let nextTime = 0;
    let timer = 0;
    let queue = [];
    let raf = 0;
    let initialized = false;

    const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

    function init() {
      if (initialized) return;
      initialized = true;
      build();
      $('#bloom-play').addEventListener('click', () => (playing ? stop() : start()));
      $('#bloom-shuffle').addEventListener('click', randomize);
      $('#bloom-clear').addEventListener('click', clearAll);
      const tempo = $('#bloom-bpm');
      tempo.addEventListener('input', (e) => {
        bpm = +e.target.value;
        stepDur = 60 / bpm / 4;
        $('#bloom-bpm-out').textContent = bpm;
      });
    }

    function build() {
      gridEl.innerHTML = '';
      pads = TRACKS.map(() => []);
      TRACKS.forEach((t, ti) => {
        const row = document.createElement('div');
        row.className = 'track';
        const label = document.createElement('div');
        label.className = 'track-label';
        label.innerHTML = `<span class="track-dot" style="--c:${t.color}"></span>${t.name}`;
        const padWrap = document.createElement('div');
        padWrap.className = 'pads';
        padWrap.style.setProperty('--c', t.color);
        for (let s = 0; s < STEPS; s++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'pad' + (state[ti][s] ? ' on' : '');
          b.style.setProperty('--c', t.color);
          b.setAttribute('aria-label', `${t.name}, step ${s + 1}`);
          b.setAttribute('aria-pressed', String(!!state[ti][s]));
          b.addEventListener('click', () => toggle(ti, s));
          padWrap.appendChild(b);
          pads[ti][s] = b;
        }
        row.append(label, padWrap);
        gridEl.appendChild(row);
      });
    }

    function toggle(ti, s) {
      state[ti][s] = state[ti][s] ? 0 : 1;
      const pad = pads[ti][s];
      pad.classList.toggle('on', !!state[ti][s]);
      pad.setAttribute('aria-pressed', String(!!state[ti][s]));
      if (state[ti][s] && App.sound) trigger(ti, s, undefined);
    }

    function randomize() {
      const probs = [0.3, 0.3, 0.26, 0.14, 0.22];
      state = TRACKS.map((_, ti) => Array.from({ length: STEPS }, () => (Math.random() < probs[ti] ? 1 : 0)));
      state[0][0] = 1;
      state[0][4] = 1;
      state[0][8] = 1;
      state[0][12] = 1;
      refresh();
      if (App.sound) {
        [0, 4, 7, 12].forEach((_, i) => tone({ freq: midiToFreq(57 + SCALE[i * 2]), type: 'triangle', dur: 0.14, vol: 0.08, when: (App.audio?.currentTime || 0) + i * 0.06 }));
      }
    }

    function clearAll() {
      state = TRACKS.map(() => new Array(STEPS).fill(0));
      refresh();
    }

    function refresh() {
      TRACKS.forEach((_, ti) => {
        for (let s = 0; s < STEPS; s++) {
          pads[ti][s].classList.toggle('on', !!state[ti][s]);
          pads[ti][s].setAttribute('aria-pressed', String(!!state[ti][s]));
        }
      });
    }

    function trigger(ti, step, when) {
      const kind = TRACKS[ti].kind;
      if (kind === 'kick') {
        tone({ freq: 155, slideTo: 44, slideTime: 0.2, type: 'sine', dur: 0.32, vol: 0.5, when });
        noiseBurst({ dur: 0.018, vol: 0.07, freq: 1800, when });
      } else if (kind === 'bass') {
        const f = midiToFreq(33 + SCALE[step % SCALE.length]);
        tone({ freq: f, type: 'triangle', dur: 0.3, vol: 0.2, when, filter: { type: 'lowpass', freq: 620, q: 5 } });
      } else if (kind === 'pluck') {
        const f = midiToFreq(57 + SCALE[(step * 2 + 3) % SCALE.length]);
        tone({ freq: f, type: 'triangle', dur: 0.17, vol: 0.11, when });
        tone({ freq: f * 2, type: 'sine', dur: 0.11, vol: 0.045, when });
      } else if (kind === 'bell') {
        const f = midiToFreq(69 + SCALE[(step + 2) % SCALE.length]);
        tone({ freq: f, type: 'sine', dur: 0.9, vol: 0.085, when });
        tone({ freq: f * 2.01, type: 'sine', dur: 0.5, vol: 0.03, when });
      } else {
        noiseBurst({ dur: 0.05, vol: 0.055, freq: 7200, when });
      }
    }

    function start() {
      ensureAudio();
      if (!App.audio || playing) return;
      playing = true;
      bpm = +$('#bloom-bpm').value;
      stepDur = 60 / bpm / 4;
      currentStep = 0;
      queue = [];
      nextTime = App.audio.currentTime + 0.08;
      clearInterval(timer);
      timer = setInterval(scheduler, 25);
      updatePlayBtn();
      if (!raf) raf = requestAnimationFrame(visualLoop);
    }

    function stop() {
      playing = false;
      clearInterval(timer);
      timer = 0;
      queue = [];
      cancelAnimationFrame(raf);
      raf = 0;
      $$('.pad', gridEl).forEach((p) => p.classList.remove('is-step', 'flash'));
      updatePlayBtn();
    }

    function scheduler() {
      if (!App.audio) return;
      while (nextTime < App.audio.currentTime + 0.12) {
        const flashes = [];
        for (let ti = 0; ti < TRACKS.length; ti++) {
          if (state[ti][currentStep]) {
            trigger(ti, currentStep, nextTime);
            flashes.push(ti);
          }
        }
        queue.push({ step: currentStep, time: nextTime, flashes });
        nextTime += stepDur;
        currentStep = (currentStep + 1) % STEPS;
      }
    }

    function visualLoop() {
      if (!playing) { raf = 0; return; }
      const now = App.audio ? App.audio.currentTime : performance.now() / 1000;
      while (queue.length && queue[0].time <= now) {
        const q = queue.shift();
        for (let ti = 0; ti < TRACKS.length; ti++) {
          const pad = pads[ti][q.step];
          pad.classList.add('is-step');
          if (q.flashes.includes(ti)) {
            pad.classList.add('flash');
            setTimeout(() => pad.classList.remove('flash'), 130);
          }
        }
        const prevStep = (q.step + STEPS - 1) % STEPS;
        setTimeout(() => {
          for (let ti = 0; ti < TRACKS.length; ti++) pads[ti][prevStep].classList.remove('is-step');
        }, 90);
      }
      raf = requestAnimationFrame(visualLoop);
    }

    function updatePlayBtn() {
      const btn = $('#bloom-play');
      btn.innerHTML = playing ? '<span class="play-ico">⏸</span> Pause' : '<span class="play-ico">▶</span> Play';
      btn.setAttribute('aria-pressed', String(playing));
    }

    return {
      enter() {
        init();
        $('#bloom-bpm-out').textContent = bpm;
      },
      exit() {
        stop();
      },
    };
  })();
  App.toys.bloom = bloom;

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 03 — PRISM
     ═══════════════════════════════════════════════════════════════════════ */
  const prism = (() => {
    const canvas = $('#prism-canvas');
    let ctx = null;
    let w = 0, h = 0;
    let symmetry = 6;
    let brush = 6;
    let hue = rand(160, 320);
    let drawing = false;
    let last = null;
    let auto = false;
    let autoT = 0;
    let autoPrev = null;
    let raf = 0;
    let initialized = false;

    function init() {
      if (initialized) return;
      initialized = true;
      ctx = canvas.getContext('2d');
      resize();
      onResize(canvas.parentElement, resize);

      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        canvas.setPointerCapture?.(e.pointerId);
        drawing = true;
        last = pos(e);
        dot(last);
        e.preventDefault();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!drawing) return;
        const p = pos(e);
        if (last) drawStroke(last, p);
        last = p;
      });
      const end = () => { drawing = false; last = null; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('pointerleave', end);

      $('#prism-sym').addEventListener('input', (e) => {
        symmetry = +e.target.value;
        $('#prism-sym-out').textContent = symmetry;
        clear(true);
      });
      $('#prism-brush').addEventListener('input', (e) => {
        brush = +e.target.value;
        $('#prism-brush-out').textContent = brush;
      });
      $('#prism-clear').addEventListener('click', clear);
      $('#prism-save').addEventListener('click', () => {
        downloadCanvas(canvas, 'toybox-prism.png');
        toast('Saved your mirror mess 💾');
      });
      $('#prism-auto').addEventListener('click', toggleAuto);
    }

    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const fit = fitCanvas(canvas);
      ctx = fit.ctx;
      w = fit.w;
      h = fit.h;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      paintBg();
      autoPrev = null;
    }

    function paintBg() {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#07071a';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
      g.addColorStop(0, 'rgba(52, 38, 110, 0.4)');
      g.addColorStop(1, 'rgba(7, 7, 26, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    function withMirrors(fn) {
      const cx = w / 2, cy = h / 2;
      for (let k = 0; k < symmetry; k++) {
        const ang = (k * TAU) / symmetry;
        for (let m = 0; m < 2; m++) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ang);
          if (m === 1) ctx.scale(1, -1);
          fn(cx, cy);
          ctx.restore();
        }
      }
    }

    function drawStroke(a, b) {
      hue = (hue + 0.55) % 360;
      const col = (l, alpha) => `hsla(${hue} 95% ${l}% / ${alpha})`;
      ctx.globalCompositeOperation = 'lighter';
      withMirrors((cx, cy) => {
        ctx.beginPath();
        ctx.moveTo(a.x - cx, a.y - cy);
        ctx.lineTo(b.x - cx, b.y - cy);
        ctx.strokeStyle = col(65, 0.1);
        ctx.lineWidth = brush * 3.4;
        ctx.stroke();
        ctx.strokeStyle = col(65, 0.85);
        ctx.lineWidth = brush;
        ctx.stroke();
        if (brush >= 3) {
          ctx.strokeStyle = col(90, 0.7);
          ctx.lineWidth = Math.max(1, brush * 0.28);
          ctx.stroke();
        }
      });
      ctx.globalCompositeOperation = 'source-over';
    }

    function dot(p) {
      ctx.globalCompositeOperation = 'lighter';
      withMirrors((cx, cy) => {
        ctx.beginPath();
        ctx.arc(p.x - cx, p.y - cy, Math.max(1.5, brush / 2), 0, TAU);
        ctx.fillStyle = `hsla(${hue} 95% 70% / .8)`;
        ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    }

    function clear(silent) {
      paintBg();
      autoPrev = null;
      if (!silent) toast('Canvas wiped clean 🧽', 1400);
    }

    function toggleAuto() {
      auto = !auto;
      const btn = $('#prism-auto');
      btn.setAttribute('aria-pressed', String(auto));
      if (auto) {
        if (!autoPrev) {
          autoT = rand(0, TAU);
          autoPrev = autoPoint();
        }
        if (!raf) raf = requestAnimationFrame(autoLoop);
      } else {
        cancelAnimationFrame(raf);
        raf = 0;
        autoPrev = null;
      }
    }

    function autoPoint() {
      const cx = w / 2, cy = h / 2;
      const rad = Math.min(w, h) * 0.33;
      return {
        x: cx + Math.sin(autoT) * rad + Math.sin(autoT * 0.37 + 1.3) * rad * 0.4,
        y: cy + Math.cos(autoT * 1.17) * rad + Math.sin(autoT * 0.53) * rad * 0.35,
      };
    }

    function autoLoop() {
      if (!auto) { raf = 0; return; }
      autoT += 0.022;
      const p = autoPoint();
      if (autoPrev) drawStroke(autoPrev, p);
      autoPrev = p;
      raf = requestAnimationFrame(autoLoop);
    }

    return {
      enter() {
        init();
      },
      exit() {
        drawing = false;
        last = null;
        if (auto) toggleAuto();
      },
    };
  })();
  App.toys.prism = prism;

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 04 — SPIRO
     ═══════════════════════════════════════════════════════════════════════ */
  const spiro = (() => {
    const canvas = $('#spiro-canvas');
    let ctx = null;
    let w = 0, h = 0;
    let R = 220, r = 74, d = 96;
    let speed = 1;
    let size = 220;
    let t = 0;
    let prev = null;
    let hue = rand(0, 360);
    let phase = 'draw';
    let phaseAt = 0;
    let raf = 0;
    let running = false;
    let paused = false;
    let last = 0;
    let initialized = false;

    function init() {
      if (initialized) return;
      initialized = true;
      ctx = canvas.getContext('2d');
      resize();
      newPattern();
      onResize(canvas.parentElement, () => { resize(); newPattern(); });

      $('#spiro-speed').addEventListener('input', (e) => {
        speed = +e.target.value;
        $('#spiro-speed-out').textContent = speed.toFixed(1) + '×';
      });
      $('#spiro-size').addEventListener('input', (e) => {
        size = +e.target.value;
        $('#spiro-size-out').textContent = size;
      });
      $('#spiro-size').addEventListener('change', () => newPattern());
      $('#spiro-new').addEventListener('click', () => newPattern(true));
      $('#spiro-save').addEventListener('click', () => {
        downloadCanvas(canvas, 'toybox-spiro.png');
        toast('Curve captured 💾');
      });
      $('#spiro-pause').addEventListener('click', togglePause);
    }

    function togglePause() {
      paused = !paused;
      const btn = $('#spiro-pause');
      btn.setAttribute('aria-pressed', String(paused));
      btn.textContent = paused ? '▶ Resume' : '⏸ Pause';
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const fit = fitCanvas(canvas);
      ctx = fit.ctx;
      w = fit.w;
      h = fit.h;
      ctx.lineCap = 'round';
      paintBg();
    }

    function paintBg() {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#07071a';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.6);
      g.addColorStop(0, 'rgba(40, 34, 92, 0.38)');
      g.addColorStop(1, 'rgba(7, 7, 26, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    function newPattern(withToast) {
      R = Math.round(rand(140, 260));
      r = Math.round(R * rand(0.2, 0.68));
      r = Math.max(12, Math.min(r, R - 12));
      d = Math.round(R * rand(0.25, 0.85));
      hue = rand(0, 360);
      t = 0;
      prev = null;
      phase = 'draw';
      phaseAt = performance.now();
      if (ctx) paintBg();
      if (withToast) toast('New curve, who dis 🌀', 1400);
    }

    function drawSeg(a, b) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = `hsla(${hue} 95% 65% / .12)`;
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = `hsla(${hue} 95% 68% / .9)`;
      ctx.lineWidth = 1.9;
      ctx.stroke();
      hue = (hue + 0.3) % 360;
      ctx.globalCompositeOperation = 'source-over';
    }

    function loop(ts) {
      if (!running) return;
      const dt = last ? Math.min(50, ts - last) : 16;
      last = ts;
      if (paused) {
        raf = requestAnimationFrame(loop);
        return;
      }
      const now = performance.now();
      const cx = w / 2, cy = h / 2;
      const maxR = Math.max(1, (R - r) + d);
      const k = (size * Math.min(w, h)) / 620 / maxR;

      if (phase === 'draw') {
        const steps = 6;
        for (let i = 0; i < steps; i++) {
          t += 0.045 * speed * (dt / 16.667);
          const a = R * k, b = r * k, dd = d * k;
          const x = cx + (a - b) * Math.cos(t) + dd * Math.cos(((a - b) / b) * t);
          const y = cy + (a - b) * Math.sin(t) - dd * Math.sin(((a - b) / b) * t);
          if (prev) drawSeg(prev, { x, y });
          prev = { x, y };
          if (t > TAU * 14) { phase = 'hold'; phaseAt = now; break; }
        }
        if (prev) {
          ctx.globalCompositeOperation = 'lighter';
          const g = ctx.createRadialGradient(prev.x, prev.y, 0, prev.x, prev.y, 11);
          g.addColorStop(0, `hsla(${hue} 100% 85% / .9)`);
          g.addColorStop(1, `hsla(${hue} 100% 60% / 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(prev.x, prev.y, 11, 0, TAU);
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }
      } else if (phase === 'hold') {
        if (now - phaseAt > 1800) { phase = 'fade'; phaseAt = now; }
      } else if (phase === 'fade') {
        ctx.fillStyle = 'rgba(7,7,26,0.09)';
        ctx.fillRect(0, 0, w, h);
        if (now - phaseAt > 650) newPattern();
      }
      raf = requestAnimationFrame(loop);
    }

    return {
      enter() {
        init();
        if (!running) {
          running = true;
          last = 0;
          raf = requestAnimationFrame(loop);
        }
      },
      exit() {
        running = false;
        cancelAnimationFrame(raf);
        raf = 0;
      },
    };
  })();
  App.toys.spiro = spiro;

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 05 — WORD MACHINE
     ═══════════════════════════════════════════════════════════════════════ */
  const words = (() => {
    const textEl = $('#words-text');
    const kickerEl = $('#words-kicker');
    const modesEl = $('#words-modes');
    let mode = 'law';
    let current = '';
    let typeToken = 0;
    let initialized = false;

    const DATA = {
      law: {
        kicker: 'Absurd law',
        a: ['Every pigeon', 'All library patrons', 'Any robot over two metres', 'Every Tuesday', 'No sandwich', 'The mayor', 'All houseplants', 'Any person named Kevin', 'Every umbrella', 'A single goose', 'All elevators', 'Every fourth sock', 'The entire moon'],
        b: ['must submit', 'is required to carry', 'may not enter', 'shall be issued', 'must apologize to', 'is legally obligated to', 'may only travel with', 'must register', 'shall not be seen without', 'must perform', 'must salute'],
        c: ['a tiny résumé', 'one (1) small hat', 'a formal complaint', 'a licensed emotional support cactus', 'three references', 'a handwritten apology', 'a valid reason to be here', 'a permit for being like that', 'a snack for the committee', 'a dramatic monologue', 'a very serious clipboard'],
        d: ['before 9 a.m.', 'inside any building with a chandelier', 'on weekends and alternate Wednesdays', 'while wearing socks', 'within city limits', 'during a thunderstorm', 'if the moon is visible', 'in the presence of a witness', 'without prior approval', 'for reasons nobody can explain', 'until further notice'],
        build: () => `Section ${randInt(1, 999)}: ${choice(DATA.law.a)} ${choice(DATA.law.b)} ${choice(DATA.law.c)} ${choice(DATA.law.d)}.`,
      },
      compliment: {
        kicker: 'Compliment',
        a: ['You have the energy of', 'You are the human equivalent of', 'Your vibe is', 'You radiate', 'You are basically', 'Your brain is', 'You bring', 'You are a rare combination of'],
        b: ['a golden retriever in a sunbeam', 'a perfectly toasted marshmallow', 'a playlist that never misses', 'a warm towel fresh from the dryer', 'a very confident houseplant', 'an unexpected snow day', 'the last slice of pizza', 'a window seat on a long flight', 'a tiny parade', 'a good hair day that lasts all week', 'a group chat that actually replies'],
        c: ['Never change.', 'The world is better for it.', 'Keep doing whatever this is.', 'Please continue.', 'This is your superpower.', 'We are all better off.', 'Genuinely.'],
        build: () => `${choice(DATA.compliment.a)} ${choice(DATA.compliment.b)}. ${choice(DATA.compliment.c)}`,
      },
      haiku: {
        kicker: 'Haiku (allegedly)',
        five: ['Warm coffee at noon', 'The moon is a coin', 'My socks are damp now', 'A pigeon judges', 'Soft thunder upstairs', 'The plant is plotting', 'Blue light on the wall', 'One very small frog', 'The printer dreams big', 'Rain on the window', 'A spoon in the sink', 'The void says hello', 'My chair is too loud', 'A cloud owes me five'],
        seven: ['The fridge hums a quiet song', 'I forgot why I came here', 'A cloud shaped like a question', 'The cat is not impressed by you', 'Somewhere a kettle is screaming', 'My houseplants are disappointed', 'The moon forgot to clock in', 'A sock has gone missing again', 'The vending machine says no', 'All my tabs are still open', 'The toast is slightly too dark', 'A goose has entered the chat'],
        build: () => `${choice(DATA.haiku.five)}\n${choice(DATA.haiku.seven)}\n${choice(DATA.haiku.five)}`,
      },
      band: {
        kicker: 'Band name',
        a: ['Velvet', 'Electric', 'Sad', 'Cosmic', 'Tiny', 'Feral', 'Lunar', 'Soggy', 'Deluxe', 'Mild', 'Neon', 'Gentle', 'Unlicensed', 'Midnight', 'Extremely Online'],
        b: ['Raccoons', 'Laundromats', 'Cacti', 'Wizards', 'Pigeons', 'Saxophones', 'Comets', 'Houseplants', 'Spoons', 'Pirates', 'Moths', 'Tuesdays', 'Hedgehogs', 'Elevators', 'Socks'],
        build: () => `${Math.random() < 0.35 ? 'The ' : ''}${choice(DATA.band.a)} ${choice(DATA.band.b)}`,
      },
      excuse: {
        kicker: 'Excuse generator',
        a: ['come to the party', 'answer that email', 'go to the gym', 'attend the meeting', 'do the dishes', 'leave the house', 'reply to your text', 'finish the thing', 'be a person today', 'look at another screen'],
        b: ['my cat is using my laptop', 'the moon is in a weird place', 'I am emotionally unavailable to spreadsheets', 'a pigeon looked at me funny', 'my socks are synchronized', 'I have to water the plant (it is judging me)', 'my phone is in the fridge', 'I am waiting for a very specific vibe', 'the stars said “not today”', 'I am already in my pajamas and legally cannot leave', 'a small ghost is sitting on my shoes'],
        build: () => `I can’t ${choice(DATA.excuse.a)} because ${choice(DATA.excuse.b)}.`,
      },
      job: {
        kicker: 'Dream job',
        a: ['Chief Vibe Officer', 'Senior Pigeon Liaison', 'Director of Snacks', 'Professional Cloud Watcher', 'Head of Accidental Naps', 'Chief Nap Officer', 'Senior Sock Matcher', 'Lead Plant Whisperer', 'Manager of Tiny Joys', 'VP of Looking Out the Window', 'Head of Extremely Slow Walks'],
        b: ['at a company that only makes toast', 'for the Moon', 'at a startup that just discovered Tuesdays', 'in a lighthouse with excellent wifi', 'at the Department of Very Good Dogs', 'for a museum of forgotten spoons', 'at a firm that specializes in dramatic exits', 'in a treehouse with a business plan', 'at the Bureau of Slightly Better Mornings', 'for a very small but ambitious puddle'],
        build: () => `${choice(DATA.job.a)} ${choice(DATA.job.b)}.`,
      },
    };

    function init() {
      if (initialized) return;
      initialized = true;
      $$('.mode-pill', modesEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          mode = btn.dataset.mode;
          $$('.mode-pill', modesEl).forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
          kickerEl.textContent = DATA[mode].kicker;
          generate();
        });
      });
      $('#words-generate').addEventListener('click', generate);
      $('#words-copy').addEventListener('click', copy);
    }

    function typewrite(text) {
      const token = ++typeToken;
      textEl.classList.add('typing');
      textEl.textContent = '';
      let i = 0;
      const step = () => {
        if (token !== typeToken) return;
        i++;
        textEl.textContent = text.slice(0, i);
        if (i < text.length) setTimeout(step, 15 + Math.random() * 24);
        else textEl.classList.remove('typing');
      };
      step();
    }

    function generate() {
      init();
      current = DATA[mode].build();
      typewrite(current);
      if (App.sound) {
        const base = (App.audio?.currentTime || 0);
        [0, 2, 4].forEach((n, i) => tone({
          freq: [523, 659, 784][i],
          type: 'triangle',
          dur: 0.16,
          vol: 0.07,
          when: base + i * 0.055,
        }));
      }
      const btn = $('#words-generate');
      const r = btn.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, { count: 22, spread: 6, power: 0.8 });
    }

    async function copy() {
      const value = current || textEl.textContent;
      try {
        await navigator.clipboard.writeText(value);
        toast('Copied to clipboard 📋');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = value;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast('Copied to clipboard 📋');
      }
    }

    return {
      enter() {
        init();
        if (!current) generate();
      },
      exit() {},
    };
  })();
  App.toys.words = words;

  /* ═══════════════════════════════════════════════════════════════════════
     TOY 06 — BUBBLES
     ═══════════════════════════════════════════════════════════════════════ */
  const pop = (() => {
    const canvas = $('#pop-canvas');
    let ctx = null;
    let w = 0, h = 0;
    let bubbles = [];
    let particles = [];
    let hover = null;
    let popping = false;
    let count = 0;
    let total = 0;
    let raf = 0;
    let running = false;
    let last = 0;
    let initialized = false;
    let lastPopAt = 0;
    let time = 0;

    function init() {
      if (initialized) return;
      initialized = true;
      ctx = canvas.getContext('2d');
      resize();
      onResize(canvas.parentElement, () => { resize(); build(); });

      canvas.addEventListener('pointerdown', (e) => {
        popping = true;
        canvas.setPointerCapture?.(e.pointerId);
        const p = pos(e);
        popAt(p.x, p.y);
        e.preventDefault();
      });
      canvas.addEventListener('pointermove', (e) => {
        const p = pos(e);
        hover = findBubble(p.x, p.y);
        if (popping) popAt(p.x, p.y);
      });
      const end = () => { popping = false; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('pointerleave', () => { popping = false; hover = null; });

      $('#pop-refill').addEventListener('click', () => {
        build();
        toast('Fresh sheet, zero guilt 🫧');
        noiseBurst({ dur: 0.18, vol: 0.06, freq: 900, type: 'bandpass', q: 0.7 });
      });
    }

    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const fit = fitCanvas(canvas);
      ctx = fit.ctx;
      w = fit.w;
      h = fit.h;
    }

    function build() {
      if (!w || !h) return;
      const target = 44;
      const gap = 10;
      const cols = Math.max(6, Math.floor((w - 18) / (target + gap)));
      const rows = Math.max(4, Math.floor((h - 18) / (target + gap)));
      const stepX = (w - 18) / cols;
      const stepY = (h - 18) / rows;
      const rad = Math.max(10, Math.min(target / 2, stepX / 2 - 2.5, stepY / 2 - 2.5));
      bubbles = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          bubbles.push({
            x: 9 + stepX * (c + 0.5),
            y: 9 + stepY * (r + 0.5),
            r: rad,
            popped: false,
            popAt: 0,
            hue: 188 + rand(-26, 26),
            wob: rand(0, TAU),
          });
        }
      }
      particles = [];
      hover = null;
      count = 0;
      total = bubbles.length;
      updateUI();
      paint();
    }

    function findBubble(x, y) {
      for (const b of bubbles) {
        if (b.popped) continue;
        const dx = x - b.x, dy = y - b.y;
        if (dx * dx + dy * dy <= (b.r + 2) * (b.r + 2)) return b;
      }
      return null;
    }

    function popAt(x, y) {
      const b = findBubble(x, y);
      if (!b) return;
      b.popped = true;
      b.popAt = performance.now();
      count++;
      for (let i = 0; i < 7; i++) {
        const a = rand(0, TAU);
        const s = rand(0.6, 3.4);
        particles.push({
          x: b.x, y: b.y,
          vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6,
          life: 0, max: rand(16, 32), r: rand(1, 2.6),
          hue: b.hue + rand(-20, 20),
        });
      }
      updateUI();
      const now = performance.now();
      if (now - lastPopAt > 24) {
        lastPopAt = now;
        tone({ freq: 300 + rand(0, 500), type: 'sine', dur: 0.06, vol: 0.16, slideTo: 90 });
        noiseBurst({ dur: 0.018, vol: 0.05, freq: 2600 });
      }
      if (count === total) {
        confettiStorm();
        toast('You popped the entire sheet. Legend. 🫧', 4200);
        if (App.sound) {
          const base = (App.audio?.currentTime || 0);
          [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.3, vol: 0.1, when: base + i * 0.09 }));
        }
      }
    }

    function updateUI() {
      $('#pop-count').textContent = count;
      $('#pop-total').textContent = total;
      $('#pop-bar').style.width = total ? `${(count / total) * 100}%` : '0%';
    }

    function paint() {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#07071a';
      ctx.fillRect(0, 0, w, h);
      const bgGrad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
      bgGrad.addColorStop(0, 'rgba(38, 62, 96, 0.34)');
      bgGrad.addColorStop(1, 'rgba(7, 7, 26, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      for (const b of bubbles) {
        if (b.popped) {
          const age = performance.now() - b.popAt;
          ctx.strokeStyle = `hsla(${b.hue} 80% 80% / .16)`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r * 0.94, 0, TAU);
          ctx.stroke();
          ctx.fillStyle = 'rgba(0, 0, 0, .2)';
          ctx.beginPath();
          ctx.arc(b.x + 1, b.y + 1, b.r * 0.55, 0, TAU);
          ctx.fill();
          if (age < 280) {
            const k = age / 280;
            ctx.strokeStyle = `hsla(${b.hue} 95% 85% / ${0.55 * (1 - k)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r * (1 + k * 1.1), 0, TAU);
            ctx.stroke();
          }
          continue;
        }
        const isHover = b === hover;
        const wobble = 1 + Math.sin(time * 0.0016 + b.wob) * 0.012 + (isHover ? 0.06 : 0);
        const rr = b.r * wobble;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rr, 0, TAU);
        ctx.fillStyle = `hsla(${b.hue} 70% 78% / ${isHover ? 0.16 : 0.09})`;
        ctx.fill();
        ctx.strokeStyle = `hsla(${b.hue} 90% 85% / ${isHover ? 0.7 : 0.4})`;
        ctx.lineWidth = isHover ? 1.6 : 1.1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(b.x - rr * 0.28, b.y - rr * 0.32, rr * 0.22, 0, TAU);
        ctx.fillStyle = 'rgba(255, 255, 255, .45)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(b.x + rr * 0.3, b.y + rr * 0.34, rr * 0.1, 0, TAU);
        ctx.fillStyle = 'rgba(255, 255, 255, .18)';
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        const a = 1 - p.life / p.max;
        ctx.fillStyle = `hsla(${p.hue} 90% 72% / ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    function loop(ts) {
      if (!running) return;
      const dt = last ? Math.min(40, ts - last) : 16;
      last = ts;
      time = ts;
      const f = clamp(dt / 16.667, 0.2, 2);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life++;
        p.x += p.vx * f;
        p.y += p.vy * f;
        p.vy += 0.08 * f;
        p.vx *= 0.97;
        p.vy *= 0.97;
        if (p.life >= p.max) particles.splice(i, 1);
      }
      paint();
      raf = requestAnimationFrame(loop);
    }

    return {
      enter() {
        init();
        if (!bubbles.length) build();
        if (!running) {
          running = true;
          last = 0;
          raf = requestAnimationFrame(loop);
        }
      },
      exit() {
        running = false;
        popping = false;
        cancelAnimationFrame(raf);
        raf = 0;
      },
    };
  })();
  App.toys.pop = pop;


  /* ───────────────────────────── boot: core ───────────────────────────── */
  function initCore() {
    fx.canvas = $('#fx-canvas');
    fx.ctx = fx.canvas.getContext('2d');
    resizeFx();
    window.addEventListener('resize', resizeFx);

    initBackground();
    initBuddy();
    initHome();
    initRouter();
    initKeyboard();

    setTheme(App.theme, false, false);
    const soundBtn = $('#sound-toggle');
    soundBtn.textContent = App.sound ? '🔊' : '🔇';
    soundBtn.setAttribute('aria-pressed', String(App.sound));
    soundBtn.addEventListener('click', () => setSound(!App.sound));
    $$('.swatch').forEach((s) => s.addEventListener('click', () => setTheme(s.dataset.theme)));
    $('#surprise').addEventListener('click', () => $('[data-surprise]')?.click());

    const splash = $('#splash');
    const enter = () => {
      if (App.entered) return;
      App.entered = true;
      ensureAudio();
      if (App.sound) {
        const base = App.audio ? App.audio.currentTime : 0;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          tone({ freq: f, type: 'triangle', dur: 0.5, vol: 0.1, when: base + 0.06 + i * 0.075 });
        });
      }
      burst(window.innerWidth / 2, window.innerHeight / 2, { count: 70, spread: 10, power: 1.1 });
      splash.classList.add('gone');
      document.body.classList.remove('splash-open');
      store.sset('toybox-entered', '1');
      window.dispatchEvent(new CustomEvent('toybox:enter'));
    };
    if (store.sget('toybox-entered')) {
      splash.classList.add('gone');
      document.body.classList.remove('splash-open');
      App.entered = true;
      window.dispatchEvent(new CustomEvent('toybox:enter'));
    } else {
      $('#enter').addEventListener('click', enter);
      splash.addEventListener('click', (e) => {
        if (e.target === splash || e.target.closest('.splash-inner')) enter();
      });
    }

    const initial = location.hash.slice(1) || 'home';
    App.room = '';
    go(initial, { force: true });
  }

  window.Toybox = {
    App, go, tone, noiseBurst, burst, toast, palette, withAlpha, fitCanvas, onResize, downloadCanvas,
    setTheme, setSound, setFacts, partyMode, confettiStorm, getFacts: () => facts.slice(),
  };

  window.addEventListener('DOMContentLoaded', initCore);
})();
