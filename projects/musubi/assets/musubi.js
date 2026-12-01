/* Interactive figures for the MUSUBI project page: motion carousel, exploration-noise lab,
   method stepper and learning-curve explorer. Plain DOM + SVG, no dependencies. */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const C = {
    act: '#d9473b', actRamp: ['#ef9a91', '#d9473b', '#8c2219'], torque: '#2a6fd6',
    biceps: '#e0a21b', bicepsText: '#b07d00', triceps: '#7b4fb8',
    ink: '#30383d', ink2: '#626b70', axis: '#aeb6bb', grid: '#e7e9ea',
  };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, attrs = {}, parent) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, v);
    if (parent) parent.append(node);
    return node;
  }
  function text(parent, x, y, str, attrs = {}) {
    const t = el('text', {x, y, ...attrs}, parent);
    t.textContent = str;
    return t;
  }
  function svgRoot(host, w, h, label) {
    const svg = el('svg', {viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label});
    host.replaceChildren(svg);
    return svg;
  }
  function segmented(host, options, current, onPick, label) {
    host.setAttribute('role', 'group');
    host.setAttribute('aria-label', label);
    const buttons = options.map(([value, name]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.dataset.value = value;
      b.addEventListener('click', () => { set(value); onPick(value); });
      host.append(b);
      return b;
    });
    function set(value) { buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === String(value)))); }
    set(current);
    return set;
  }
  const fitWidth = (host, max) => Math.max(330, Math.min(max, Math.round(host.clientWidth || max)));
  function onResize(host, redraw) {
    let last = host.clientWidth, t;
    new ResizeObserver(() => {
      if (Math.abs(host.clientWidth - last) < 8) return;
      last = host.clientWidth;
      clearTimeout(t);
      t = setTimeout(redraw, 120);
    }).observe(host);
  }
  // Play/pause toggle with a fixed accessible name for each state (no aria-pressed, since the name changes).
  const ICON_PAUSE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1"/><rect x="9.5" y="2" width="3.5" height="12" rx="1"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2.2v11.6a.8.8 0 0 0 1.2.7l9.4-5.8a.8.8 0 0 0 0-1.4L5.2 1.5a.8.8 0 0 0-1.2.7z"/></svg>';
  function renderToggle(button, playing, name) {
    const label = `${playing ? 'Pause' : 'Play'} ${name}`;
    button.removeAttribute('aria-pressed');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
  }
  const fmtSamples = v => (v === 0 ? '0' : `${+(v / 1e6).toFixed(v % 1e6 ? 1 : 0)}M`);
  function niceStep(span, maxTicks) {
    const raw = span / maxTicks;
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw);
  }

  /* ---------- Motion carousel ---------- */
  function carousel(root) {
    const items = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
    const video = root.querySelector('video');
    const caption = root.querySelector('[data-caption]');
    const nav = root.querySelector('[data-motions]');
    const toggle = root.querySelector('[data-carousel-toggle]');
    let index = 0;
    let visible = false;
    let playing = !reduceMotion;   // the reader's play/pause choice, kept while the video is off screen
    const buttons = items.map((item, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = item.name;
      b.addEventListener('click', () => show(i, true));
      nav.append(b);
      return b;
    });
    function show(i, user) {
      index = (i + items.length) % items.length;
      const item = items[index];
      buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === index)));
      video.poster = item.poster;
      video.src = item.video;
      video.setAttribute('aria-label', item.name);
      caption.textContent = item.caption;
      if (user) setPlaying(true);
      else if (visible && playing) video.play().catch(() => {});
    }
    function setPlaying(on) {
      playing = on;
      renderToggle(toggle, playing, 'motion videos');
      if (playing && visible) video.play().catch(() => {});
      else video.pause();
    }
    root.querySelector('[data-prev]').addEventListener('click', () => show(index - 1, true));
    root.querySelector('[data-next]').addEventListener('click', () => show(index + 1, true));
    video.addEventListener('ended', () => show(index + 1, false));
    video.addEventListener('click', () => setPlaying(!playing));
    toggle.addEventListener('click', () => setPlaying(!playing));
    toggle.hidden = false;
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (!visible) video.pause();
      else if (playing) video.play().catch(() => {});
    }, {threshold: 0.4}).observe(video);
    renderToggle(toggle, playing, 'motion videos');
    show(0, false);
  }

  /* ---------- Elbow: contract/relax combinations (talk slides 7 and 8) ---------- */
  // Each muscle either contracts (filled dot) or relaxes (hollow dot). Biceps and triceps each have the
  // same total strength split equally over their lines, so the elbow torque is
  // mean(biceps contracted) - mean(triceps contracted). Rows sit at their torque, bend at the top.
  function elbowLab(root) {
    const host = root.querySelector('[data-elbow-plot]');
    const arm = root.querySelector('[data-elbow-arm]');
    const readout = root.querySelector('[data-elbow-readout]');
    const sampleBtn = root.querySelector('[data-elbow-sample]');
    const CONFIGS = [
      {triceps: 1, biceps: 1, label: '1 biceps, 1 triceps', arm: 'arm-2', near: 0, nearWord: 'cancels out'},
      {triceps: 3, biceps: 2, label: '2 biceps, 3 triceps', arm: 'arm-5', near: 1 / 6, nearWord: 'cancels near 0'},
    ];
    const RED = '#d9473b', BLUE = '#2a6fd6', BLUE_TEXT = '#1d4f9c';
    let cfg = CONFIGS[0], picked = null, timer = null, tally = null, chipAt = null;
    const key = t => Math.round(t * 600);
    function combos(c) {
      const n = c.triceps + c.biceps, out = [];
      for (let m = 0; m < 2 ** n; m++) {
        const bits = Array.from({length: n}, (_, i) => (m >> (n - 1 - i)) & 1);
        const tri = bits.slice(0, c.triceps), bi = bits.slice(c.triceps);
        const tau = bi.reduce((a, b) => a + b) / c.biceps - tri.reduce((a, b) => a + b) / c.triceps;
        out.push({bits, tau});
      }
      return out;
    }
    function draw() {
      const all = combos(cfg);
      const rows = new Map();
      for (const c of all) { const k = key(c.tau); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(c); }
      const n = cfg.triceps + cfg.biceps;
      const small = n > 2;
      const r = small ? 9 : 12, step = small ? 22 : 32, pad = small ? 9 : 14;
      const fs = small ? (host.clientWidth < 500 ? 36 : 27) : (host.clientWidth < 400 ? 22 : 17);
      const chipW = (n - 1) * step + 2 * r + 2 * pad, chipH = 2 * r + (small ? 10 : 22), gapX = small ? 8 : 12;
      const maxPerRow = Math.max(...[...rows.values()].map(v => v.length));
      const axisX = fs * 4.6, chipX = axisX + 26, top = small ? 70 : 54;
      const pitch = small ? chipH + 5 : chipH + 18;                   // per 1/6 of torque for 5 muscles
      const unit = small ? pitch * 6 : pitch * 1;                      // pixels per unit torque
      const yOf = t => top + 24 + (1 - t) * unit;
      const H = yOf(-1) + chipH + 32;
      const rowsRight = chipX + maxPerRow * (chipW + gapX);
      const W = rowsRight + fs * (small ? 8.5 : 10);
      const svg = el('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'elbow__svg',
        'aria-label': `Elbow torque of every contract-relax combination of ${cfg.label}`});
      host.replaceChildren(svg);
      root.querySelector('.elbow').classList.toggle('elbow--wide', small);
      const defs = el('defs', {}, svg);
      const m = el('marker', {id: 'elbow-axis-head', viewBox: '0 0 10 10', refX: 5, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse'}, defs);
      el('path', {d: 'M0,0 L10,5 L0,10 z', fill: '#7d7c78'}, m);
      text(svg, axisX, top - 14, 'elbow torque', {'text-anchor': 'middle', class: 'elbow-axis-title', style: `font-size:${fs - 1}px`});
      el('line', {x1: axisX, x2: axisX, y1: top, y2: H - 18, stroke: '#7d7c78', 'stroke-width': 1.6,
        'marker-start': 'url(#elbow-axis-head)', 'marker-end': 'url(#elbow-axis-head)'}, svg);
      for (const [t, word] of [[1, 'bend'], [0, '0'], [-1, 'extend']]) {
        const y = yOf(t) + chipH / 2;
        el('line', {x1: axisX - 7, x2: axisX, y1: y, y2: y, stroke: '#7d7c78', 'stroke-width': 1.4}, svg);
        text(svg, axisX - 14, y + fs * 0.35, word, {'text-anchor': 'end', class: 'elbow-tick', style: `font-size:${fs}px`});
      }
      // Highlight boxes drawn first so the chips sit on top.
      const boxFor = (pred, color, fill, word, wordColor) => {
        const ks = [...rows.keys()].filter(k => pred(k / 600));
        if (!ks.length) return;
        const ys = ks.map(k => yOf(k / 600));
        const most = Math.max(...ks.map(k => rows.get(k).length));
        const x0 = chipX - 7, x1 = chipX + most * (chipW + gapX) - gapX + 7;
        const y0 = Math.min(...ys) - 7, y1 = Math.max(...ys) + chipH + 7;
        el('rect', {x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 7, fill, stroke: color, 'stroke-width': 2.2}, svg);
        text(svg, x1 + 12, (y0 + y1) / 2 + fs * 0.35, word, {class: 'elbow-note', style: `fill:${wordColor};font-size:${fs}px`});
      };
      boxFor(t => t > 1 - 1e-9, BLUE, '#eef4fd', 'only 1 bends fully', BLUE_TEXT);
      boxFor(t => Math.abs(t) <= cfg.near + 1e-9, RED, '#fdeceb', cfg.nearWord, '#b8322a');
      chipAt = new Map();
      tally = tally || new Map();
      for (const [k, list] of rows) {
        const y = yOf(k / 600);
        list.forEach((c, i) => {
          const x = chipX + i * (chipW + gapX);
          const g = el('g', {class: 'elbow-chip'}, svg);
          el('rect', {x, y, width: chipW, height: chipH, rx: small ? 3 : 6, fill: '#fff', stroke: '#c9c8c3', 'stroke-width': 1.3}, g);
          c.bits.forEach((on, j) => {
            const color = j < cfg.triceps ? C.triceps : C.biceps;
            el('circle', {cx: x + pad + r + j * step, cy: y + chipH / 2, r, fill: on ? color : '#fff', stroke: color, 'stroke-width': small ? 1.6 : 2.4}, g);
          });
          chipAt.set(c.bits.join(''), g);
        });
      }
      if (picked) mark(picked);
    }
    function mark(bits) {
      for (const g of chipAt.values()) g.classList.remove('elbow-chip--picked');
      const g = chipAt.get(bits.join(''));
      if (g) g.classList.add('elbow-chip--picked');
    }
    function report() {
      const total = 2 ** (cfg.triceps + cfg.biceps);
      const n = tally.get('n') || 0;
      const base = `<strong>${total}</strong> contract/relax combinations of ${cfg.label}. Only <strong>one</strong> bends the elbow fully.`;
      if (!n) { readout.innerHTML = base; return; }
      readout.innerHTML = `${base} Random noise so far: <strong style="color:#b8322a">${tally.get('near') || 0}</strong> of ${n} ${n === 1 ? 'sample' : 'samples'}
        ${cfg.near ? 'near 0' : 'cancel out'}, <strong style="color:${BLUE_TEXT}">${tally.get('bend') || 0}</strong> full bend.`;
    }
    function sampleOnce() {
      const n = cfg.triceps + cfg.biceps;
      const bits = Array.from({length: n}, () => +(Math.random() < 0.5));
      const tri = bits.slice(0, cfg.triceps), bi = bits.slice(cfg.triceps);
      const tau = bi.reduce((a, b) => a + b) / cfg.biceps - tri.reduce((a, b) => a + b) / cfg.triceps;
      picked = bits;
      tally.set('n', (tally.get('n') || 0) + 1);
      if (Math.abs(tau) <= cfg.near + 1e-9) tally.set('near', (tally.get('near') || 0) + 1);
      if (tau > 1 - 1e-9) tally.set('bend', (tally.get('bend') || 0) + 1);
      mark(bits);
      report();
    }
    function stopSampling() {
      if (!timer) return;
      clearInterval(timer); timer = null;
      sampleBtn.textContent = 'Sample random noise';
    }
    segmented(root.querySelector('[data-elbow-config]'), CONFIGS.map((c, i) => [String(i), c.label]), '0', v => {
      cfg = CONFIGS[+v]; picked = null; tally = new Map();
      arm.src = `./assets/diagram/${cfg.arm}.webp`;
      draw(); report();
    }, 'Muscles at the elbow');
    sampleBtn.addEventListener('click', () => {
      if (timer) { stopSampling(); return; }
      sampleOnce();
      if (reduceMotion) return;
      timer = setInterval(sampleOnce, 350);
      sampleBtn.textContent = 'Stop';
    });
    new IntersectionObserver(([e]) => { if (!e.isIntersecting) stopSampling(); }).observe(root);
    draw();
    report();
    onResize(host, draw);
  }

  /* ---------- Muscle count and hip torque exploration (talk slide 10) ---------- */
  function noiseLab(root) {
    const data = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
    const host = root.querySelector('[data-noise-plot]');
    const readout = root.querySelector('[data-noise-readout]');
    const card = root.querySelector('[data-noise-card]');
    const RAMP = ['#e06b60', '#c93126', '#7a140e'];
    let character = 'ostrich', count = 120;
    const LIM = 0.42;
    const gauss = (v, s) => Math.exp(-0.5 * (v / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
    function draw() {
      const ch = data[character];
      // Narrow screens: a compact plot with the labels stacked to the right of the peaks.
      const narrow = host.clientWidth < 520;
      const [W, H, L, R, T, B] = narrow ? [480, 420, 40, 12, 18, 84] : [760, 470, 54, 250, 22, 92];
      const fs = narrow ? 21 : 18;
      const svg = el('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'noise__svg',
        'aria-label': `${ch.joint} torque change from exploration noise with ${count} muscles`});
      host.replaceChildren(svg);
      const x = v => L + (v + LIM) / (2 * LIM) * (W - L - R);
      const peak = gauss(0, Math.min(...ch.variants.map(v => v.std))) * 1.04;
      const y = d => H - B - d / peak * (H - B - T);
      const base = H - B;
      const path = s => {
        let d = '';
        for (let i = 0; i <= 240; i++) { const v = -LIM + 2 * LIM * i / 240; d += `${i ? 'L' : 'M'}${x(v).toFixed(1)},${y(gauss(v, s)).toFixed(1)}`; }
        return d;
      };
      el('line', {x1: L, x2: W - R, y1: base, y2: base, stroke: '#52514e', 'stroke-width': 1.4}, svg);
      for (const t of [-0.2, 0, 0.2]) {
        el('line', {x1: x(t), x2: x(t), y1: base, y2: base + 6, stroke: '#52514e', 'stroke-width': 1.2}, svg);
        text(svg, x(t), base + 26, t === 0 ? '0.0' : `${t < 0 ? '−' : ''}${Math.abs(t).toFixed(1)}`, {'text-anchor': 'middle', class: 'noise-tick'});
      }
      const Joint = `${ch.joint[0].toUpperCase()}${ch.joint.slice(1)}`;
      text(svg, x(0), H - 36, `${Joint} torque change from exploration noise`, {'text-anchor': 'middle', class: 'noise-axis'});
      text(svg, x(0), H - 12, `(relative to half the ${ch.joint}'s torque range)`, {'text-anchor': 'middle', class: 'noise-axis'});
      text(svg, 22, (T + base) / 2, 'Probability density', {'text-anchor': 'middle', class: 'noise-axis', transform: `rotate(-90 22 ${(T + base) / 2})`});
      // Curves: the current muscle count is drawn fully, the others faintly.
      ch.variants.forEach((v, i) => {
        const on = v.n === count;
        el('path', {d: path(v.std), fill: 'none', stroke: RAMP[i], 'stroke-width': on ? 3.4 : 2, opacity: on ? 1 : 0.28}, svg);
      });
      el('path', {d: path(data.sigmaTorque), fill: 'none', stroke: C.torque, 'stroke-width': 3.6}, svg);
      // Labels at equal vertical steps, joined to each peak by a dotted leader (as on the slide).
      const lx = x(0) + (narrow ? 40 : 92);
      const labelY = i => T + 14 + (2 - i) * (narrow ? 30 : 46);
      ch.variants.forEach((v, i) => {
        const on = v.n === count;
        const py = y(gauss(0, v.std)), ly = labelY(i);
        el('path', {d: `M${x(0) + 5},${py} L${lx - 6},${ly - 6}`, stroke: RAMP[i], 'stroke-width': 1.3, 'stroke-dasharray': '2 3', opacity: on ? 1 : 0.4}, svg);
        text(svg, lx, ly, `${v.n} muscles`, {class: `noise-curve-label${on ? ' noise-curve-label--on' : ''}`, style: `fill:${RAMP[i]};font-size:${fs}px`});
      });
      const bx = lx + 152, by0 = labelY(2) - 18, by1 = labelY(0) + 4;
      if (!narrow) el('path', {d: `M${bx},${by0} h8 V${by1} h-8`, fill: 'none', stroke: RAMP[1], 'stroke-width': 1.6}, svg);
      if (!narrow) ['independent noise', 'of the same size', 'on every muscle'].forEach((s, k) => text(svg, bx + 16, by0 + 16 + k * 22, s, {class: 'noise-note', style: `fill:${RAMP[1]}`}));
      const ty = labelY(0) + (narrow ? 62 : 70), tp = y(gauss(0, data.sigmaTorque));
      el('path', {d: `M${x(0) + 5},${tp} L${lx - 6},${ty - 6}`, stroke: C.torque, 'stroke-width': 1.3, 'stroke-dasharray': '2 3'}, svg);
      (narrow ? ['Torque noise:', 'same at any', 'muscle count'] : ['Torque noise:', 'same at any muscle count']).forEach((line, k) =>
        text(svg, lx, ty + k * (fs + 5), line, {class: 'noise-curve-label noise-curve-label--on', style: `fill:${C.torque};font-size:${fs}px`}));
      const cur = ch.variants.find(v => v.n === count);
      readout.innerHTML = `With ${count} muscles, independent noise of the same size on every activation changes the ${ch.joint} torque by
        <strong style="color:${RAMP[ch.variants.indexOf(cur)]}">${cur.std.toFixed(3)}</strong> (1 std).
        Noise on the joint torque: <strong style="color:${C.torque}">${data.sigmaTorque.toFixed(3)}</strong> at any muscle count.`;
      if (card) {
        const show = character === 'ostrich';
        card.hidden = !show;
        if (show) {
          const k = {120: '1x', 240: '2x', 480: '4x'}[count];
          card.querySelector('img').src = `./assets/diagram/hip-${k}.webp`;
          card.querySelector('img').alt = `Ostrich right hip muscles with ${count} muscles in the model`;
        }
      }
    }
    segmented(root.querySelector('[data-noise-character]'), [['ostrich', 'Ostrich hip'], ['chimanoid', 'Chimanoid lumbar']], character, v => { character = v; draw(); }, 'Character and joint');
    // The muscle count steps 120 -> 240 -> 480 on its own; picking a count jumps there and restarts the timer.
    const counts = data.ostrich.variants.map(v => v.n);
    const countNav = root.querySelector('[data-noise-count]');
    const setCount = segmented(countNav, counts.map(n => [String(n), `${n} muscles`]), String(count), v => player.go(counts.indexOf(+v)), 'Muscle count');
    const countButtons = [...countNav.querySelectorAll('button')];
    countButtons.forEach(b => b.insertAdjacentHTML('beforeend', '<i class="seq-progress" aria-hidden="true"></i>'));
    // Preload the three hip cards so the swap does not flash.
    for (const k of ['1x', '2x', '4x']) { const im = new Image(); im.src = `./assets/diagram/hip-${k}.webp`; }
    const player = autoplay({
      count: counts.length, dwell: 2600, watch: root, hoverTarget: null,
      toggle: root.querySelector('[data-noise-toggle]'), name: 'muscle-count animation',
      progress: i => countButtons[i].querySelector('.seq-progress'),
      onStep: i => { count = counts[i]; setCount(String(count)); draw(); },
    });
    player.go(0);
    onResize(host, draw);
  }

  /* ---------- Autoplay: advance a sequence over time while it is on screen ---------- */
  // Pauses while off screen, while the pointer is over `hoverTarget`, and through the toggle button.
  // Starts paused when the reader prefers reduced motion.
  function autoplay({count, dwell, onStep, watch, hoverTarget, toggle, name, progress}) {
    let index = 0, playing = !reduceMotion, visible = false, hovered = false;
    let timer = null, startedAt = 0, remaining = dwell;
    const running = () => playing && visible && !hovered;
    function setProgress(state) {
      if (!progress) return;
      const bar = progress(index);
      if (!bar) return;
      if (state === 'restart') {
        bar.style.animation = 'none';
        void bar.offsetWidth;
        bar.style.animation = `seq-progress ${dwell}ms linear forwards`;
      }
      bar.style.animationPlayState = running() ? 'running' : 'paused';
    }
    function schedule() {
      clearTimeout(timer);
      timer = null;
      if (!running()) { setProgress('pause'); return; }
      startedAt = performance.now();
      timer = setTimeout(() => go(index + 1), remaining);
      setProgress('resume');
    }
    function stop() {
      if (timer) { clearTimeout(timer); timer = null; remaining = Math.max(0, remaining - (performance.now() - startedAt)); }
      setProgress('pause');
    }
    function go(i) {
      index = ((i % count) + count) % count;
      onStep(index);
      remaining = dwell;
      if (progress) for (let k = 0; k < count; k++) { const b = progress(k); if (b) b.style.animation = 'none'; }
      setProgress('restart');
      schedule();
    }
    function render() {
      if (toggle) renderToggle(toggle, playing, name);
    }
    if (toggle) toggle.addEventListener('click', () => { playing = !playing; render(); playing ? schedule() : stop(); });
    if (hoverTarget) {
      hoverTarget.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { hovered = true; stop(); } });
      hoverTarget.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { hovered = false; schedule(); } });
    }
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? schedule() : stop(); }, {threshold: 0.35}).observe(watch);
    render();
    return {go, current: () => index};
  }

  /* ---------- Policy / simulator diagram (talk slides 13-17) ---------- */
  // The parts are the images of the talk slides, placed at the slides' coordinates (1920 x 1080 units).
  // The wide layout copies the slides; the narrow layout puts the policy and the simulator on two rows.
  const D = {red: '#d9473b', blue: '#2a6fd6', ink: '#52514e', dark: '#1a1a1a', box: '#ececea'};
  const IMG = './assets/diagram/';
  const PART = {
    net: [393, 347.6], trap: [338.5, 316.5], torque: [43.7, 129.2], character: [183.6, 419.2],
    noise: [135.5, 204], backprop: [417.4, 141.5], jacobian: [179.7, 96.9],
  };
  const FLOW = 504;          // y of the action wires on the slides
  const NOISE_SUM = 170;     // y of the sum node inside the noise image
  const LAYOUT = {
    wide: {
      viewBox: '40 190 1840 700',
      usual: {policy: [64.5, 214, 494.3, 537], sim: [930, 214, 925.5, 537], net: [115.3, 330.1], trap: [987.5, 346], torque: [1337.4, 439.4], character: [1554.4, 301.3], noise: [676.8, 334]},
      musubi: {policy: [64.5, 214, 913.5, 537], sim: [1428, 214, 427.5, 537], net: [115.3, 330.1], trap: [516, 346], torque: [865.9, 439.4], character: [1554.4, 301.3], noise: [1135, 334]},
    },
    narrow: {
      viewBox: '-6 0 1012 1300',
      usual: {policy: [20, 20, 494.3, 537], sim: [20, 727, 925, 537], net: [70.8, 136.1], trap: [400, 858.75, -1], torque: [344.9, 952.4], character: [50, 814.3], noise: [965, 642]},
      musubi: {policy: [20, 20, 913.5, 537], sim: [507, 727, 427.5, 537], net: [70.8, 136.1], trap: [471.5, 152], torque: [821.4, 245.4], character: [633.4, 814.3], noise: [965, 642]},
    },
  };

  function buildDiagram(host, narrow) {
    const L = LAYOUT[narrow ? 'narrow' : 'wide'];
    const svg = el('svg', {viewBox: L.viewBox, role: 'img', class: `diagram__svg${narrow ? ' diagram__svg--narrow' : ''}`});
    host.replaceChildren(svg);
    const defs = el('defs', {}, svg);
    for (const [name, color] of [['ink', D.ink], ['red', D.red], ['blue', D.blue]]) {
      const m = el('marker', {id: `d-head-${name}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 3, markerHeight: 3, orient: 'auto'}, defs);
      el('path', {d: 'M0,0 L10,5 L0,10 z', fill: color}, m);
    }
    const head = {[D.ink]: 'ink', [D.red]: 'red', [D.blue]: 'blue'};
    const mover = () => el('g', {class: 'd-move'}, svg);
    const image = (g, name, x = 0, y = 0) => { const [w, h] = PART[name.split('-')[0]]; return el('image', {href: `${IMG}${name}.webp`, x, y, width: w, height: h}, g); };
    function box(label) {
      const g = mover();
      const r = el('rect', {class: 'd-box', rx: 22, fill: D.box}, g);
      text(g, 39, 64, label, {class: 'd-title'});
      return {g, r};
    }
    const policy = box('Policy');
    const sim = box('Simulator');
    const net = mover(); image(net, 'net');
    const trap = mover(); image(trap, 'trap');
    const torque = mover(); image(torque, 'torque');
    const character = mover(); image(character, 'character');
    // Noise: red on the activations, blue on the joint torque. Wide: the slide image (bump above the sum node).
    // Narrow: the bump sits left of the vertical wire, so the image is split into the bump and the sum node.
    const noise = mover();
    noise.classList.add('d-noise');
    const noiseColors = {};
    for (const c of ['red', 'blue']) {
      const g = el('g', {class: 'd-noise__color'}, noise);
      if (!narrow) {
        image(g, `noise-${c}`, -PART.noise[0] / 2, -NOISE_SUM);
        text(g, 0, -NOISE_SUM - 21, 'noise', {'text-anchor': 'middle', class: 'd-label d-strong', style: `fill:${D[c]}`});
      } else {
        const crop = (y0, h, x, y) => {
          const v = el('svg', {x, y, width: PART.noise[0], height: h, viewBox: `0 ${y0} ${PART.noise[0]} ${h}`}, g);
          image(v, `noise-${c}`);
        };
        crop(0, 82, -235, -45);                       // bump
        crop(NOISE_SUM - 33, 66, -PART.noise[0] / 2, -33);  // sum node
        el('path', {d: 'M-92,0 H-36', stroke: D[c], 'stroke-width': 3, 'marker-end': `url(#d-head-${c})`}, g);
        text(g, -167, -62, 'noise', {'text-anchor': 'middle', class: 'd-label d-strong', style: `fill:${D[c]}`});
      }
      noiseColors[c] = g;
    }
    const wires = el('g', {class: 'd-wires'}, svg);

    const place = (g, [x, y, s]) => { g.style.transform = `translate(${x}px, ${y}px)${s === -1 ? ` translate(${PART.trap[0]}px, 0) scale(-1, 1)` : ''}`; };
    function placeBox(b, [x, y, w, h]) {
      place(b.g, [x, y]);
      b.r.setAttribute('width', w); b.r.setAttribute('height', h);
      b.r.style.width = `${w}px`; b.r.style.height = `${h}px`;
    }
    const wire = (d, color, width = 6, arrow = true) => el('path', {d, fill: 'none', stroke: color, 'stroke-width': width,
      'stroke-linejoin': 'miter', 'marker-end': arrow ? `url(#d-head-${head[color]})` : null}, wires);
    const label = (x, y, str, {fill, ...attrs} = {}) => text(wires, x, y, str, {'text-anchor': 'middle', class: 'd-label', style: fill ? `fill:${fill}` : null, ...attrs});

    return function render(step) {
      const P = L[step.layout];
      const musubi = step.layout === 'musubi';
      const loopLabel = step.layout === 'usual' && !step.noise ? 'state' : 'state, reward';
      svg.setAttribute('aria-label', step.title);
      placeBox(policy, P.policy);
      placeBox(sim, P.sim);
      for (const [g, k] of [[net, 'net'], [trap, 'trap'], [torque, 'torque'], [character, 'character'], [noise, 'noise']]) place(g, P[k]);
      if (!narrow) noise.style.transform = `translate(${P.noise[0] + PART.noise[0] / 2}px, ${P.noise[1] + NOISE_SUM}px)`;
      noise.style.opacity = step.noise ? 1 : 0;
      noiseColors.red.style.opacity = musubi ? 0 : 1;
      noiseColors.blue.style.opacity = musubi ? 1 : 0;
      wires.replaceChildren();
      wires.classList.remove('d-wires--in');
      void wires.getBBox();
      wires.classList.add('d-wires--in');
      const flipped = P.trap[2] === -1;
      const trapLeft = P.trap[0];
      const trapMid = trapLeft + 169.6;
      const flow = P.trap[1] + (FLOW - 346);                  // wire height in this row
      const tqMid = P.torque[0] + 22.3;
      const actEnd = P.net[0] + 400.8;                        // right edge of the activation bar
      const tqRight = P.torque[0] + 43.2, tqLeft = P.torque[0];
      const chLeft = P.character[0] + 8.8, chRight = P.character[0] + PART.character[0] - 8.8;
      if (!step.gradient) {
        label(trapMid, flow - 7, 'muscle', {fill: D.dark});
        label(trapMid, flow + 34, 'dynamics', {fill: D.dark});
      }
      label(P.net[0] + 330, P.net[1] + 391, 'activations');
      label(tqMid, flow + 135, 'torque');
      if (!narrow) {
        const [nx] = [P.noise[0] + PART.noise[0] / 2];
        if (musubi) {
          if (step.noise) { wire(`M${tqRight},${FLOW} H${nx - 29.5}`, D.blue); wire(`M${nx + 29.5},${FLOW} H${chLeft}`, D.blue); }
          else wire(`M${tqRight},${FLOW} H${chLeft}`, D.blue);
        } else {
          if (step.noise) { wire(`M${actEnd},${FLOW} H${nx - 30.2}`, D.red); wire(`M${nx + 29.2},${FLOW} H${trapLeft + 0.2}`, D.red); }
          else wire(`M${actEnd},${FLOW} H${trapLeft - 0.7}`, D.red);
          wire(`M${tqRight},${FLOW} H${chLeft}`, D.blue);
        }
        wire('M1646.1,751 V816.5 H311.8 V751', D.ink, 3.6);
        label(978.1, 863, loopLabel);
      } else {
        const [bx, by] = P.noise, row1 = 310, row2 = 1017;
        const color = musubi ? D.blue : D.red;
        const start = musubi ? `M${tqRight},${row1}` : `M${actEnd},${row1}`;
        const end = musubi ? `H${chRight}` : `H${trapLeft + PART.trap[0] + 0.2}`;
        if (step.noise) { wire(`${start} H${bx} V${by - 30.2}`, color); wire(`M${bx},${by + 29.2} V${row2} ${end}`, color); }
        else wire(`${start} H${bx} V${row2} ${end}`, color);
        if (!musubi) wire(`M${tqLeft},${row2} H${chRight}`, D.blue);
        const cx = P.character[0] + PART.character[0] / 2;
        wire(`M${cx},1264 V1284 H4 V${row1} H${P.policy[0]}`, D.ink, 3.6);
        label(26, 655, loopLabel, {'text-anchor': 'start'});
      }
      if (step.gradient) {
        const g = el('g', {}, wires);
        image(g, 'backprop', trapLeft - 40.1, P.trap[1] - 56.9);
        image(g, 'jacobian', trapLeft + 68.7, P.trap[1] + 109);
        label(trapLeft + 170.4, P.trap[1] - 80, 'Backpropagation', {class: 'd-label d-strong', fill: D.dark});
      }
    };
  }

  // A diagram host keeps one current step and rebuilds only when the wide/narrow layout changes.
  function diagramHost(host, NARROW_BELOW = 700) {
    let narrow = null, render = null, step = null;
    function build() {
      const isNarrow = host.clientWidth < NARROW_BELOW;
      if (isNarrow === narrow) return;
      narrow = isNarrow;
      host.classList.toggle('diagram__plot--narrow', narrow);
      host.classList.add('diagram__plot--static');
      render = buildDiagram(host, narrow);
      if (step) render(step);
      requestAnimationFrame(() => host.classList.remove('diagram__plot--static'));
    }
    build();
    new ResizeObserver(build).observe(host);
    return s => { step = s; render(s); };
  }

  function staticDiagram(root) {
    const show = diagramHost(root.querySelector('[data-diagram-plot]'));
    show(JSON.parse(root.dataset.diagram));
  }

  function methodStepper(root) {
    const host = root.querySelector('[data-method-plot]');
    const caption = root.querySelector('[data-method-caption]');
    const steps = JSON.parse(root.querySelector('script[type="application/json"]').textContent);
    const show = diagramHost(host);
    const nav = root.querySelector('[data-method-steps]');
    const buttons = steps.map((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span class="method__num">${i + 1}</span><span class="method__label"> ${s.title}</span><i class="seq-progress" aria-hidden="true"></i>`;
      b.setAttribute('aria-label', `Step ${i + 1}: ${s.title}`);
      b.addEventListener('click', () => player.go(i));
      nav.append(b);
      return b;
    });
    const player = autoplay({
      count: steps.length, dwell: 6500, watch: host, hoverTarget: root.querySelector('[data-method-stage]'),
      toggle: root.querySelector('[data-method-toggle]'), name: 'method steps',
      progress: i => buttons[i].querySelector('.seq-progress'),
      onStep: i => {
        buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
        show(steps[i]);
        caption.innerHTML = `<strong class="method__caption-title">${i + 1}. ${steps[i].title}</strong>${steps[i].caption}`;
      },
    });
    player.go(0);
  }

  /* ---------- Learning-curve explorer ---------- */
  async function curves(root) {
    const res = await fetch(root.dataset.src);
    if (!res.ok) return;
    const data = await res.json();
    const host = root.querySelector('[data-curve-plot]');
    const tip = root.querySelector('[data-curve-tip]');
    const legend = root.querySelector('[data-curve-legend]');
    const panelNav = root.querySelector('[data-curve-panels]');
    const countNav = root.querySelector('[data-curve-count]');
    let group = 'tracking', panelIndex = 0, countFilter = 'all';
    const hidden = new Set();
    let W = 680;
    const H = 360, L = 58, R = 18, T = 14, B = 46;
    const method = s => s.label.replace(/ \((\d)x\)$/, '');
    const count = s => (s.label.match(/\((\d)x\)$/) || [, '1'])[1] + 'x';
    const visible = s => !hidden.has(method(s)) && (group !== 'muscles' || countFilter === 'all' || count(s) === countFilter);
    let setPanel;
    function buildPanelNav() {
      panelNav.replaceChildren();
      setPanel = segmented(panelNav, data[group].map((p, i) => [String(i), p.title]), String(panelIndex), v => { panelIndex = +v; draw(); }, 'Task');
      countNav.hidden = group !== 'muscles';
    }
    function buildLegend() {
      legend.replaceChildren();
      const seen = new Map();
      for (const p of data[group]) for (const s of p.series) if (!seen.has(method(s))) seen.set(method(s), s.color);
      for (const [name, color] of seen) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(!hidden.has(name)));
        b.innerHTML = `<i style="--series-color:${color}" aria-hidden="true"></i>${name}`;
        b.addEventListener('click', () => {
          hidden.has(name) ? hidden.delete(name) : hidden.add(name);
          b.setAttribute('aria-pressed', String(!hidden.has(name)));
          draw();
        });
        legend.append(b);
      }
    }
    let scale;
    function draw() {
      const p = data[group][panelIndex];
      W = fitWidth(host, 680);
      const x0 = Math.max(0, p.xlim[0]), x1 = p.xlim[1], y0 = Math.max(0, p.ylim[0]), y1 = p.ylim[1];
      const x = v => L + (v - x0) / (x1 - x0) * (W - L - R);
      const y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
      scale = {x, y, x0, x1, p};
      const svg = svgRoot(host, W, H, `${p.title}: reward over training samples`);
      const clip = el('clipPath', {id: 'curve-clip'}, el('defs', {}, svg));
      el('rect', {x: L, y: T, width: W - L - R, height: H - T - B}, clip);
      const ys = niceStep(y1 - y0, 5);
      for (let v = Math.ceil(y0 / ys) * ys; v <= y1; v += ys) {
        el('line', {x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: C.grid}, svg);
        text(svg, L - 8, y(v) + 4, String(+v.toFixed(1)), {'text-anchor': 'end', class: 'lab-tick'});
      }
      const xs = [1e6, 2e6, 5e6, 1e7, 2e7, 5e7].find(st => (x1 - x0) / st <= (W < 520 ? 4 : 7));
      for (let v = Math.ceil(x0 / xs) * xs; v <= x1; v += xs) {
        el('line', {x1: x(v), x2: x(v), y1: H - B, y2: H - B + 5, stroke: C.axis}, svg);
        text(svg, x(v), H - B + 19, fmtSamples(v), {'text-anchor': 'middle', class: 'lab-tick'});
      }
      el('path', {d: `M${L},${T} V${H - B} H${W - R}`, fill: 'none', stroke: C.axis}, svg);
      text(svg, (L + W - R) / 2, H - 6, 'Training samples', {'text-anchor': 'middle', class: 'lab-label'});
      text(svg, 14, (T + H - B) / 2, 'Reward', {'text-anchor': 'middle', class: 'lab-label', transform: `rotate(-90 14 ${(T + H - B) / 2})`});
      const g = el('g', {'clip-path': 'url(#curve-clip)'}, svg);
      for (const s of p.series) {
        if (!visible(s) || !s.bx) continue;
        let d = s.bx.map((v, i) => `${i ? 'L' : 'M'}${x(v).toFixed(1)},${y(s.hi[i]).toFixed(1)}`).join('');
        for (let i = s.bx.length - 1; i >= 0; i--) d += `L${x(s.bx[i]).toFixed(1)},${y(s.lo[i]).toFixed(1)}`;
        el('path', {d: d + 'Z', fill: s.color, opacity: 0.12}, g);
      }
      for (const s of p.series) {
        if (!visible(s)) continue;
        el('path', {d: s.x.map((v, i) => `${i ? 'L' : 'M'}${x(v).toFixed(1)},${y(s.y[i]).toFixed(1)}`).join(''), fill: 'none', stroke: s.color,
          'stroke-width': method(s) === 'MUSUBI' ? 2.8 : 2.2, 'stroke-dasharray': s.dash || null, 'stroke-linejoin': 'round'}, g);
      }
      el('line', {class: 'curve-cursor', x1: 0, x2: 0, y1: T, y2: H - B, stroke: '#8a959b', 'stroke-dasharray': '3 3', visibility: 'hidden'}, svg);
      tip.hidden = true;
    }
    function interp(xs, ys, v) {
      if (v < xs[0] || v > xs[xs.length - 1]) return null;
      let i = 1;
      while (xs[i] < v) i++;
      const t = (v - xs[i - 1]) / (xs[i] - xs[i - 1] || 1);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
    function hover(ev) {
      const svg = host.querySelector('svg');
      const rect = svg.getBoundingClientRect();
      const px = (ev.clientX - rect.left) / rect.width * W;
      const {x, x0, x1, p} = scale;
      if (px < L || px > W - R) { leave(); return; }
      const v = x0 + (px - L) / (W - L - R) * (x1 - x0);
      const rows = p.series.filter(visible).map(s => ({s, val: interp(s.x, s.y, v)})).filter(r => r.val !== null).sort((a, b) => b.val - a.val);
      const cursor = svg.querySelector('.curve-cursor');
      cursor.setAttribute('x1', x(v));
      cursor.setAttribute('x2', x(v));
      cursor.setAttribute('visibility', 'visible');
      tip.innerHTML = `<div class="curve-tip__x">${(v / 1e6).toFixed(1)}M samples</div>` +
        rows.map(r => `<div><i style="--series-color:${r.s.color}"></i>${r.s.label}<strong>${r.val.toFixed(0)}</strong></div>`).join('');
      tip.hidden = false;
      const left = (x(v) / W) * rect.width;
      tip.style.left = `${left > rect.width / 2 ? left - tip.offsetWidth - 14 : left + 14}px`;
    }
    function leave() {
      const cursor = host.querySelector('.curve-cursor');
      if (cursor) cursor.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    }
    host.addEventListener('pointermove', hover);
    host.addEventListener('pointerleave', leave);
    segmented(root.querySelector('[data-curve-group]'), [['tracking', 'Motion tracking'], ['muscles', 'More muscles']], group, v => {
      group = v; panelIndex = 0; hidden.clear(); buildPanelNav(); buildLegend(); draw();
      root.querySelector('[data-curve-note]').innerHTML = v === 'tracking' ? root.dataset.noteTracking : root.dataset.noteMuscles;
    }, 'Experiment');
    segmented(countNav, [['all', 'All'], ['1x', '1×'], ['2x', '2×'], ['4x', '4×']], countFilter, v => { countFilter = v; draw(); }, 'Muscle count');
    const dashes = {'1x': null, '2x': '6 4', '4x': '1.5 3'};
    countNav.querySelectorAll('button').forEach(btn => {
      if (!(btn.dataset.value in dashes)) return;
      const sw = el('svg', {width: 22, height: 8, 'aria-hidden': 'true', class: 'curves__dash'});
      el('line', {x1: 1, x2: 21, y1: 4, y2: 4, stroke: 'currentColor', 'stroke-width': 2, 'stroke-dasharray': dashes[btn.dataset.value]}, sw);
      btn.append(sw);
    });
    root.querySelector('[data-curve-note]').innerHTML = root.dataset.noteTracking;
    buildPanelNav();
    buildLegend();
    draw();
    onResize(host, draw);
  }

  function init() {
    document.querySelectorAll('[data-carousel]').forEach(carousel);
    document.querySelectorAll('[data-elbow-lab]').forEach(elbowLab);
    document.querySelectorAll('[data-noise-lab]').forEach(noiseLab);
    document.querySelectorAll('[data-diagram]').forEach(staticDiagram);
    document.querySelectorAll('[data-method]').forEach(methodStepper);
    document.querySelectorAll('[data-curves]').forEach(r => curves(r).catch(() => {}));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
