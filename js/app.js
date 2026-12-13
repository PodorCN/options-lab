// Options Lab UI.
// Needs bsm.js (bsm) and meta.js (PARAMS, PKEYS, OVERLAYS, GREEKS, GREEK, PRESETS).
// Plotly is optional: without it only the table and the formula card update.

const STORAGE_KEY = 'options-lab';
const LEGACY_STORAGE_KEY = 'bsgl'; // key used before the rename; read when the new one is empty
const PLOTLY_FALLBACK_URL = 'https://cdnjs.cloudflare.com/ajax/libs/plotly.js/2.35.2/plotly.min.js';
const MAX_LEGS = 8;
const TYPES = ['c', 'p', 'b', 's'];
const TABS = ['curve', 'surface', 'heat', 'grid'];
const TYPE_NAME = { c: 'Call', p: 'Put', s: 'Position' };

/** Shown under the Position buttons. */
const MODE_HINTS = {
  c: 'One European call option.',
  p: 'One European put option.',
  b: 'A call and a put with the same inputs, drawn together to compare. Surface 3D and Heatmap show the call.',
  s: 'Several options, and optionally stock, held together. The chart and table show the whole position.',
};

/** Shown under the view tabs. */
const VIEW_DESCS = {
  curve: 'How one Greek changes as the X-axis input moves. Every other input stays at its slider value.',
  surface: 'One Greek over two inputs at once, the X-axis and the Y-axis. Drag to rotate, scroll to zoom.',
  heat: 'The same surface seen from above: color shows the value of the Greek.',
  grid: 'Every Greek against the X-axis input. Click a panel to open it in the Curve view.',
};

const $ = (id) => document.getElementById(id);
const greekSel = $('greekSel');
const xSel = $('xSel');
const ySel = $('ySel');
const ovSel = $('ovSel');
const presetSel = $('presetSel');

let hasPlot = false;
let frozenY = null; // y-range kept while "Freeze y-axis" is on
let deltaError = ''; // message from the last failed "Set strike by delta"
const sliders = {}; // param key -> { row, input, output, name }
const miniPanels = {}; // greek key -> panel element in the All Greeks view

/* ===================== Small helpers ===================== */

function sliderToValue(k, pos) {
  const P = PARAMS[k];
  return P.toValue ? P.toValue(pos) : pos;
}
function valueToSlider(k, v) {
  const P = PARAMS[k];
  return P.toSlider ? P.toSlider(v) : v;
}
function axisLabel(k) {
  const P = PARAMS[k];
  return `${P.name} ${P.sym}${P.unit ? ` (${P.unit})` : ''}`;
}
/** Plotly hover placeholder for input k on the given axis ('x', 'y'). */
function hoverValue(k, axis) {
  return `%{${axis}${PARAMS[k].pct ? ':.2%' : ':.4g'}}`;
}
function scaleOf(g) {
  return state.units ? GREEK[g].scale : 1;
}
function unitOf(g) {
  return state.units ? GREEK[g].unit : GREEK[g].rawUnit;
}
function linspace(a, b, n) {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}
/** Five significant digits, like the chart hovers. */
function fmtNum(v) {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a < 1e-12) return '0';
  return a >= 1e-4 && a < 1e6 ? v.toPrecision(5) : v.toExponential(4);
}
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
function cssList(name) {
  return cssVar(name)
    .split(',')
    .map((s) => s.trim());
}

/* ===================== State ===================== */

const DEFAULT_INPUTS = Object.fromEntries(PKEYS.map((k) => [k, sliderToValue(k, PARAMS[k].init)]));

const state = {
  type: 'c', // 'c' call, 'p' put, 'b' call & put, 's' strategy
  greek: 'delta',
  x: 'S',
  y: 'T', // second input for Surface 3D and Heatmap
  overlay: 'none',
  tab: 'curve',
  units: true, // trader units
  freeze: false,
  p: { ...DEFAULT_INPUTS },
  legs: [],
  preset: 'straddle',
  showLegs: true,
};

function loadState() {
  let saved = null;
  try {
    saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY) || 'null',
    );
  } catch {
    return;
  }
  if (!saved || typeof saved !== 'object') return;
  if ('ov' in saved && !('overlay' in saved)) saved.overlay = saved.ov; // legacy field name
  for (const k of ['type', 'greek', 'x', 'y', 'overlay', 'tab', 'units', 'preset', 'showLegs']) {
    if (k in saved) state[k] = saved[k];
  }
  for (const k of PKEYS) if (Number.isFinite(saved.p?.[k])) state.p[k] = saved.p[k];
  if (Array.isArray(saved.legs)) state.legs = saved.legs.slice(0, MAX_LEGS);

  // drop anything a newer or older version may have left behind
  if (!TYPES.includes(state.type)) state.type = 'c';
  if (!TABS.includes(state.tab)) state.tab = 'curve';
  if (!GREEK[state.greek]) state.greek = 'delta';
  if (!PARAMS[state.x]) state.x = 'S';
  if (!PARAMS[state.y]) state.y = 'T';
  if (!PARAMS[state.overlay]) state.overlay = 'none';
  if (!PRESETS[state.preset]) state.preset = 'custom';
}

function saveState() {
  const { type, greek, x, y, overlay, tab, units, p, legs, preset, showLegs } = state;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ type, greek, x, y, overlay, tab, units, p, legs, preset, showLegs }),
    );
  } catch {
    // storage full or disabled: nothing to do
  }
}

/** Keep the axes valid: no repeated input, and no strike axis in a strategy (each leg has its own). */
function normalizeAxes() {
  if (state.type === 's') {
    if (state.x === 'K') state.x = 'S';
    if (state.y === 'K') state.y = 'T';
    if (state.overlay === 'K') state.overlay = 'none';
  }
  if (state.y === state.x) state.y = state.x === 'T' ? 'S' : 'T';
  if (state.overlay === state.x) state.overlay = 'none';
}

/* ===================== Strategy legs ===================== */

function buildPreset(key) {
  const S = state.p.S;
  const D = Math.max(2, Math.round(state.p.T * 365));
  return PRESETS[key].legs(S, D).map((l) => ({
    type: l.type,
    qty: l.qty,
    K: Math.round(l.K ?? S),
    days: Math.round(l.days ?? D),
  }));
}
function defaultPresetKey() {
  return PRESETS[state.preset]?.legs ? state.preset : 'straddle';
}
function optionLegs() {
  return state.legs.filter((l) => l.type !== 's');
}
function frontDays() {
  const o = optionLegs();
  return o.length ? Math.min(...o.map((l) => l.days)) : Math.round(state.p.T * 365);
}
function sameExpiry() {
  const o = optionLegs();
  return o.every((l) => l.days === o[0].days);
}
/** Time to expiry of an option leg, in years. p.T is the earliest leg's time to expiry. */
function legT(leg, p) {
  return p.T + (leg.days - frontDays()) / 365;
}
/** Raw (unscaled) Greek g of one leg, quantity included. */
function legRaw(leg, g, p) {
  if (leg.type === 's') return leg.qty * (g === 'price' ? p.S : g === 'delta' ? 1 : 0);
  return leg.qty * bsm({ ...p, K: leg.K, T: legT(leg, p) })[leg.type][g];
}
function legLabel(l) {
  const q = (l.qty > 0 ? '+' : '−') + Math.abs(l.qty);
  if (l.type === 's') return `${q} Stock`;
  return `${q} ${l.type === 'c' ? 'Call' : 'Put'} ${l.K} · ${l.days}d`;
}
/** After the T slider moves, shift every option leg so the earliest one matches it; gaps stay the same. */
function syncLegDaysToT() {
  if (state.type !== 's' || !optionLegs().length) return;
  const shift = Math.max(1, Math.round(state.p.T * 365)) - frontDays();
  if (!shift) return;
  state.legs.forEach((l, i) => {
    if (l.type === 's') return;
    l.days += shift;
    const input = document.querySelector(`#legBody tr[data-i="${i}"] [data-f="days"]`);
    if (input) input.value = l.days;
  });
}

/* ===================== Strike from delta ===================== */

/** Read a typed delta: 25 means 0.25, and a put's delta is negative whichever sign was typed. */
function parseDelta(raw, type) {
  let v = Number(raw);
  if (raw === '' || !Number.isFinite(v) || v === 0) return NaN;
  if (Math.abs(v) > 1) v /= 100;
  return type === 'p' ? -Math.abs(v) : Math.abs(v);
}
/**
 * Strike for a typed delta, or an error message. Rounded to 4 decimals: enough to hit the delta to ~1e-6.
 * @returns {{K: number} | {error: string}}
 */
function solveStrike(raw, type, p) {
  const name = type === 'c' ? 'call' : 'put';
  const delta = parseDelta(raw, type);
  if (Number.isNaN(delta)) return { error: 'Type a delta such as 0.25 (or 25).' };
  const K = strikeForDelta(p, type, delta);
  if (!Number.isFinite(K)) {
    const max = Math.exp(-p.q * p.T).toFixed(4);
    const span = type === 'c' ? `0 and ${max}` : `−${max} and 0`;
    return { error: `No strike gives a ${name} delta of ${delta}: it must be between ${span}.` };
  }
  return { K: Math.round(K * 1e4) / 1e4 };
}

/** Greek g for t = 'c', 'p' or 's' (the whole strategy), in the current units. */
function greekValue(g, p, t) {
  const raw = t === 's' ? state.legs.reduce((sum, l) => sum + legRaw(l, g, p), 0) : bsm(p)[t][g];
  return raw * scaleOf(g);
}

/* ===================== Building the controls ===================== */

function buildControls() {
  GREEKS.forEach((g) => greekSel.add(new Option(`${g.name}  (${g.deriv})`, g.key)));
  PKEYS.forEach((k) => {
    const label = `${PARAMS[k].name} ${PARAMS[k].sym}`;
    xSel.add(new Option(label, k));
    ySel.add(new Option(label, k));
  });
  ovSel.add(new Option('Nothing', 'none'));
  PKEYS.forEach((k) => ovSel.add(new Option(`${PARAMS[k].name} ${PARAMS[k].sym}`, k)));
  Object.entries(PRESETS).forEach(([k, v]) => presetSel.add(new Option(v.name, k)));

  PKEYS.forEach((k) => {
    const P = PARAMS[k];
    const row = document.createElement('div');
    row.className = 'sl';
    row.innerHTML = `<label class="nm" for="sl-${k}">${P.sym}<small>${P.name}</small></label>
      <output id="o-${k}" for="sl-${k}"></output>
      <input type="range" id="sl-${k}" min="${P.min}" max="${P.max}" step="${P.step}">`;
    $('sliders').appendChild(row);
    sliders[k] = {
      row,
      input: row.querySelector('input'),
      output: row.querySelector('output'),
      name: row.querySelector('small'),
    };
  });

  GREEKS.forEach((g) => {
    const panel = document.createElement('div');
    panel.className = 'mini';
    panel.tabIndex = 0;
    panel.setAttribute('role', 'button');
    panel.innerHTML = `<div class="t">${g.name}<span></span></div><div class="p" id="mini-${g.key}"></div>`;
    $('grid').appendChild(panel);
    miniPanels[g.key] = panel;
  });
}

function buildLegRows() {
  const colors = cssList('--cat');
  const typeOptions = (sel) =>
    [
      ['c', 'Call'],
      ['p', 'Put'],
      ['s', 'Stock'],
    ]
      .map(([v, n]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${n}</option>`)
      .join('');
  $('legBody').innerHTML = state.legs
    .map((l, i) => {
      const n = i + 1;
      const noOption = l.type === 's' ? 'disabled' : '';
      return `<tr data-i="${i}">
        <td><span class="sw" style="background:${colors[i % colors.length]}"></span>${n}</td>
        <td><select data-f="type" aria-label="Leg ${n} type">${typeOptions(l.type)}</select></td>
        <td><input data-f="qty" type="number" step="1" value="${l.qty}" aria-label="Leg ${n} quantity"></td>
        <td><input data-f="K" type="number" step="any" min="1" value="${l.K}" ${noOption} aria-label="Leg ${n} strike"></td>
        <td><input data-f="delta" type="number" step="0.05" ${noOption} aria-label="Leg ${n} delta per unit; type one to set the strike"></td>
        <td><input data-f="days" type="number" step="1" min="1" value="${l.days}" ${noOption} aria-label="Leg ${n} expiry in days"></td>
        <td class="n" id="lp-${i}"></td>
        <td class="n" id="lv-${i}"></td>
        <td><button class="xbtn" data-del="${i}" type="button" aria-label="Remove leg ${n}">×</button></td>
      </tr>`;
    })
    .join('');
}

/** Put every control in line with `state` and show only the controls that apply to the current view. */
function syncControls() {
  const strat = state.type === 's';
  const twoInputs = state.tab === 'surface' || state.tab === 'heat';

  PKEYS.forEach((k) => {
    sliders[k].input.value = valueToSlider(k, state.p[k]);
    sliders[k].output.textContent = PARAMS[k].fmt(state.p[k]);
  });
  sliders.K.row.hidden = strat;
  sliders.T.name.textContent = strat ? 'Earliest leg expiry' : PARAMS.T.name;

  for (const sel of [xSel, ySel, ovSel]) {
    for (const o of sel.options)
      o.disabled = (strat && o.value === 'K') || (sel === ovSel && o.value === state.x);
  }
  greekSel.value = state.greek;
  xSel.value = state.x;
  ySel.value = state.y;
  ovSel.value = state.overlay;

  document
    .querySelectorAll('#typeSeg button')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.type)));
  document
    .querySelectorAll('.tabs button')
    .forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));

  $('curve').hidden = state.tab !== 'curve';
  $('surface').hidden = !twoInputs;
  $('grid').hidden = state.tab !== 'grid';
  $('greekGrp').hidden = state.tab === 'grid';
  $('ySelGrp').hidden = !twoInputs;
  $('ovGrp').hidden = state.tab !== 'curve';
  $('freezeRow').hidden = state.tab !== 'curve';
  $('unitsChk').checked = state.units;
  $('freezeChk').checked = state.freeze;

  $('modeHint').textContent = MODE_HINTS[state.type];
  $('goLegs').hidden = !strat;
  $('stratGrp').hidden = !strat;
  $('deltaGrp').hidden = strat; // legs have their own Delta column
  $('viewDesc').textContent = VIEW_DESCS[state.tab];

  $('legsCard').hidden = !strat;
  $('bottom').classList.toggle('stack', strat); // the per-leg table needs the full width
  presetSel.value = state.preset;
  $('presetDesc').textContent = PRESETS[state.preset].desc;
  $('showLegsChk').checked = state.showLegs;
  $('addLeg').disabled = state.legs.length >= MAX_LEGS;
}

/** Call after changing `state` from a control. */
function update({ resetY = false } = {}) {
  normalizeAxes();
  if (resetY) frozenY = null;
  syncControls();
  schedule();
}

/** Strategy shortcut: position value against spot, with the payoff at expiry. */
function showPayoff() {
  Object.assign(state, { greek: 'price', x: 'S', tab: 'curve', overlay: 'none' });
  update({ resetY: true });
}

/* ===================== Events ===================== */

function onLegsEdited(rebuild) {
  state.preset = 'custom';
  if (optionLegs().length) state.p.T = frontDays() / 365;
  if (rebuild) buildLegRows();
  update({ resetY: true });
}

function bindEvents() {
  PKEYS.forEach((k) => {
    const { input, output } = sliders[k];
    input.addEventListener('input', () => {
      state.p[k] = sliderToValue(k, +input.value);
      output.textContent = PARAMS[k].fmt(state.p[k]);
      if (k === 'T') syncLegDaysToT();
      schedule();
    });
  });

  document.querySelectorAll('#typeSeg button').forEach((b) =>
    b.addEventListener('click', () => {
      const wasStrategy = state.type === 's';
      state.type = b.dataset.v;
      if (state.type === 'c' || state.type === 'p') $('deltaType').value = state.type;
      if (state.type === 's' && !wasStrategy) {
        if (!state.legs.length) state.legs = buildPreset(defaultPresetKey());
        state.p.T = frontDays() / 365;
        buildLegRows();
        showPayoff(); // the most useful first view of a strategy
        return;
      }
      update({ resetY: true });
    }),
  );

  document.querySelectorAll('.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      state.tab = b.dataset.tab;
      update();
    }),
  );

  greekSel.addEventListener('change', () => {
    state.greek = greekSel.value;
    update({ resetY: true });
  });
  xSel.addEventListener('change', () => {
    state.x = xSel.value;
    update({ resetY: true });
  });
  ySel.addEventListener('change', () => {
    state.y = ySel.value;
    if (state.y === state.x) state.x = state.y === 'S' ? 'T' : 'S'; // swap rather than undo the pick
    update();
  });
  ovSel.addEventListener('change', () => {
    state.overlay = ovSel.value;
    update({ resetY: true });
  });
  $('unitsChk').addEventListener('change', (e) => {
    state.units = e.target.checked;
    update({ resetY: true });
  });
  $('freezeChk').addEventListener('change', (e) => {
    state.freeze = e.target.checked;
    update({ resetY: true });
  });

  $('playBtn').addEventListener('click', () => (playTimer ? stopPlay() : startPlay()));
  $('resetBtn').addEventListener('click', () => {
    stopPlay();
    state.p = { ...DEFAULT_INPUTS };
    if (state.type === 's') {
      state.preset = defaultPresetKey();
      state.legs = buildPreset(state.preset);
      state.p.T = frontDays() / 365;
      buildLegRows();
    }
    update({ resetY: true });
  });

  // strike by delta (single options)
  const setStrikeByDelta = () => {
    const result = solveStrike($('deltaIn').value, $('deltaType').value, state.p);
    deltaError = result.error || '';
    if (result.K !== undefined) {
      const { min, max } = PARAMS.K;
      if (result.K < min || result.K > max)
        deltaError = `That needs K = ${result.K.toFixed(2)}, outside the ${min}–${max} range.`;
      else state.p.K = result.K;
    }
    update({ resetY: true });
  };
  $('deltaBtn').addEventListener('click', setStrikeByDelta);
  $('deltaIn').addEventListener('keydown', (e) => e.key === 'Enter' && setStrikeByDelta());
  $('deltaIn').addEventListener('input', () => {
    deltaError = '';
    schedule();
  });
  $('deltaType').addEventListener('change', () => {
    deltaError = '';
    schedule();
  });

  // strategy card
  $('goLegs').addEventListener('click', () => $('legsCard').scrollIntoView({ behavior: 'smooth' }));
  $('payoffBtn').addEventListener('click', showPayoff);
  presetSel.addEventListener('change', () => {
    state.preset = presetSel.value;
    if (state.preset !== 'custom') {
      state.legs = buildPreset(state.preset);
      state.p.T = frontDays() / 365;
      buildLegRows();
    }
    update({ resetY: true });
  });
  $('addLeg').addEventListener('click', () => {
    if (state.legs.length >= MAX_LEGS) return;
    state.legs.push({ type: 'c', qty: 1, K: Math.round(state.p.S), days: frontDays() });
    onLegsEdited(true);
  });
  $('legBody').addEventListener('input', (e) => {
    const tr = e.target.closest('tr');
    const field = e.target.dataset.f;
    if (!tr || !field || field === 'delta') return;
    const l = state.legs[+tr.dataset.i];
    if (field === 'type') {
      l.type = e.target.value;
      l.K ||= Math.round(state.p.S);
      l.days ||= frontDays();
      return onLegsEdited(true);
    }
    const v = +e.target.value;
    if (e.target.value === '' || !Number.isFinite(v)) return;
    if (field === 'qty') l.qty = v;
    if (field === 'K' && v > 0) l.K = v;
    if (field === 'days' && v >= 1) l.days = Math.round(v);
    onLegsEdited(false);
  });
  $('legBody').addEventListener('change', (e) => {
    if (e.target.dataset.f !== 'delta') return;
    const tr = e.target.closest('tr');
    const l = state.legs[+tr.dataset.i];
    const result = solveStrike(e.target.value, l.type, { ...state.p, T: legT(l, state.p) });
    e.target.setCustomValidity(result.error || '');
    if (result.error) return e.target.reportValidity();
    l.K = result.K;
    tr.querySelector('[data-f="K"]').value = l.K;
    onLegsEdited(false);
  });
  $('legBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    state.legs.splice(+b.dataset.del, 1);
    if (!state.legs.length)
      state.legs.push({ type: 'c', qty: 1, K: Math.round(state.p.S), days: frontDays() });
    onLegsEdited(true);
  });
  $('showLegsChk').addEventListener('change', (e) => {
    state.showLegs = e.target.checked;
    schedule();
  });

  // clicking a table row or a grid panel opens that Greek as a curve
  const openGreek = (key) => {
    state.greek = key;
    if (state.tab === 'grid') state.tab = 'curve';
    update({ resetY: true });
  };
  $('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (tr) openGreek(tr.dataset.k);
  });
  Object.entries(miniPanels).forEach(([key, panel]) => {
    panel.addEventListener('click', () => openGreek(key));
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openGreek(key);
      }
    });
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', schedule);
}

/* ===================== Time-decay animation ===================== */

let playTimer = null;

function stopPlay() {
  if (playTimer) cancelAnimationFrame(playTimer);
  playTimer = null;
  $('playBtn').textContent = '▶ Play time decay';
  saveState();
}

/** Run T down to 1 day: fast while far from expiry, slower near it. */
function startPlay() {
  if (state.p.T <= 2 / 365) state.p.T = 1; // at expiry already: restart from one year
  $('playBtn').textContent = '■ Stop';
  let last = performance.now();
  const step = (now) => {
    const dt = (now - last) / 1000;
    last = now;
    const days = state.p.T * 365;
    const next = Math.max(1, days - Math.max(1, days * 0.6) * dt);
    state.p.T = next / 365;
    syncLegDaysToT();
    sliders.T.input.value = Math.round(next);
    sliders.T.output.textContent = PARAMS.T.fmt(state.p.T);
    render();
    if (next <= 1) return stopPlay();
    playTimer = requestAnimationFrame(step);
  };
  playTimer = requestAnimationFrame(step);
}

/* ===================== Chart helpers ===================== */

function theme() {
  return {
    ink: cssVar('--ink'),
    ink2: cssVar('--ink-2'),
    muted: cssVar('--muted'),
    grid: cssVar('--grid'),
    line: cssVar('--line'),
    panel: cssVar('--panel'),
    call: cssVar('--call'),
    put: cssVar('--put'),
    mark: cssVar('--mark'),
    rampC: cssList('--ramp-c'),
    rampP: cssList('--ramp-p'),
    legs: cssList('--cat'),
    lo: cssVar('--div-lo'),
    mid: cssVar('--div-mid'),
    hi: cssVar('--div-hi'),
    sans: cssVar('--sans'),
    mono: cssVar('--mono'),
    math: cssVar('--math'),
  };
}

const PLOT_CONFIG = {
  displaylogo: false,
  responsive: true,
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
};
const MINI_CONFIG = { displayModeBar: false, responsive: true };

function baseLayout(th, extra) {
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: th.sans, color: th.ink2, size: 12 },
    margin: { l: 64, r: 16, t: 10, b: 48 },
    hoverlabel: {
      bgcolor: th.panel,
      bordercolor: th.line,
      font: { color: th.ink, family: th.mono, size: 12 },
    },
    ...extra,
  };
}
function axis(th, title, pct) {
  return {
    title: { text: title, font: { size: 12, color: th.ink2 } },
    gridcolor: th.grid,
    zerolinecolor: th.line,
    linecolor: th.line,
    tickcolor: th.line,
    tickfont: { color: th.muted, family: th.mono, size: 11 },
    tickformat: pct ? '.0%' : undefined,
    automargin: true,
  };
}
function axis3d(th, title, pct) {
  return {
    title: { text: title, font: { size: 11, color: th.ink2 } },
    gridcolor: th.grid,
    zerolinecolor: th.line,
    linecolor: th.line,
    showbackground: false,
    tickfont: { color: th.muted, family: th.mono, size: 10 },
    tickformat: pct ? '.0%' : undefined,
  };
}
function vline(th, x) {
  return {
    type: 'line',
    xref: 'x',
    yref: 'paper',
    x0: x,
    x1: x,
    y0: 0,
    y1: 1,
    line: { color: th.muted, width: 1, dash: 'dot' },
  };
}
function axisMarker(th, x, text) {
  return {
    x,
    y: 0,
    xref: 'x',
    yref: 'paper',
    text,
    showarrow: false,
    yanchor: 'bottom',
    font: { color: th.muted, size: 11, family: th.math },
  };
}

/** Plotted range for input k, around the current inputs (and the leg strikes in a strategy). */
function range(k) {
  const p = state.p;
  switch (k) {
    case 'S': {
      const strikes = state.type === 's' ? optionLegs().map((l) => l.K) : [p.K];
      if (state.type === 's' && strikes.length) {
        return [
          Math.min(0.6 * Math.min(...strikes), 0.8 * p.S),
          Math.max(1.4 * Math.max(...strikes), 1.2 * p.S),
        ];
      }
      return [Math.min(0.4 * p.K, 0.8 * p.S), Math.max(1.6 * p.K, 1.2 * p.S)];
    }
    case 'K':
      return [Math.min(0.4 * p.S, 0.8 * p.K), Math.max(1.6 * p.S, 1.2 * p.K)];
    case 'T':
      return [1 / 365, Math.max(2, 1.25 * p.T)];
    case 'sig':
      return [0.02, Math.max(1, 1.25 * p.sig)];
    case 'r':
      return [Math.min(-0.02, p.r - 0.02), Math.max(0.12, p.r + 0.02)];
    case 'q':
      return [0, Math.max(0.1, p.q + 0.02)];
  }
}

/** Words for chart titles, e.g. "Call delta", "Call & put delta", "Long straddle: position value". */
function chartSubject(t, g) {
  const greek = t === 's' && g === 'price' ? 'value' : GREEK[g].name.toLowerCase();
  if (t === 's') return `${PRESETS[state.preset].name}: position ${greek}`;
  return `${t === 'b' ? 'Call & put' : TYPE_NAME[t]} ${greek}`;
}
function setTitle(text, deriv) {
  $('chartTitle').innerHTML = `${text}${deriv ? `<span class="d">${deriv}</span>` : ''}`;
}

/* ===================== Curve view ===================== */

/** One line per option type (or per overlay value), plus a dot at the current inputs. */
function curveTraces(g, xk, n, th, small) {
  const xs = linspace(...range(xk), n);
  const types = state.type === 'b' ? ['c', 'p'] : [state.type];
  const ovKey = !small && state.overlay !== 'none' && state.overlay !== xk ? state.overlay : null;
  const ovVals = ovKey ? OVERLAYS[ovKey](state.p[ovKey]) : [null];
  const head = (name) =>
    `${name}<br>${PARAMS[xk].sym} = ${hoverValue(xk, 'x')}<br>${GREEK[g].name} = %{y:.5g}`;
  const traces = [];

  for (const t of types) {
    const color = t === 'p' ? th.put : th.call;
    const ramp = t === 'p' ? th.rampP : th.rampC;
    ovVals.forEach((v, i) => {
      const ys = xs.map((x) => {
        const p = { ...state.p, [xk]: x };
        if (ovKey) p[ovKey] = v;
        return greekValue(g, p, t);
      });
      const name = ovKey
        ? `${types.length > 1 ? `${TYPE_NAME[t]} · ` : ''}${PARAMS[ovKey].sym} = ${PARAMS[ovKey].fmt(v)}`
        : TYPE_NAME[t];
      const current = !ovKey || i === 2; // OVERLAYS put the current value in the middle
      traces.push({
        x: xs,
        y: ys,
        type: 'scatter',
        mode: 'lines',
        name,
        showlegend: !small && (types.length > 1 || !!ovKey || t === 's'),
        line: { color: ovKey ? ramp[i] : color, width: small || !current ? 1.6 : 2.6 },
        hovertemplate: `${head(name)}<extra></extra>`,
      });
    });
    traces.push({
      x: [state.p[xk]],
      y: [greekValue(g, state.p, t)],
      type: 'scatter',
      mode: 'markers',
      showlegend: false,
      hoverinfo: small ? 'skip' : undefined,
      marker: { size: small ? 7 : 10, color, line: { color: th.panel, width: 2 } },
      hovertemplate: `${head(`Current ${TYPE_NAME[t].toLowerCase()}`)}<extra></extra>`,
    });
  }
  return traces;
}

/** Strategy: one dashed line per leg. */
function legTraces(g, xk, xs, th) {
  if (!state.showLegs || state.legs.length < 2 || g === 'price') return [];
  return state.legs.map((l, i) => ({
    x: xs,
    y: xs.map((x) => legRaw(l, g, { ...state.p, [xk]: x }) * scaleOf(g)),
    type: 'scatter',
    mode: 'lines',
    name: legLabel(l),
    line: { color: th.legs[i % th.legs.length], width: 1.3, dash: 'dash' },
    hovertemplate: `${legLabel(l)}<br>${PARAMS[xk].sym} = ${hoverValue(xk, 'x')}<br>%{y:.5g}<extra></extra>`,
  }));
}

/** x values where ys crosses `level`, by linear interpolation. */
function crossings(xs, ys, level) {
  const out = [];
  for (let i = 1; i < xs.length; i++) {
    const a = ys[i - 1] - level;
    const b = ys[i] - level;
    if (a === 0) out.push(xs[i - 1]);
    else if (a * b < 0) out.push(xs[i - 1] + ((xs[i] - xs[i - 1]) * a) / (a - b));
  }
  return out;
}

/** Strategy price vs spot: value at the earliest expiry, today's cost and the break-evens. */
function payoffTraces(xs, th) {
  const expiryName = sameExpiry() ? 'At expiry' : 'At earliest expiry';
  const atExpiry = xs.map((x) => greekValue('price', { ...state.p, S: x, T: 1e-6 }, 's'));
  const cost = greekValue('price', state.p, 's');
  const breakEvens = crossings(xs, atExpiry, cost);
  const traces = [
    {
      x: xs,
      y: atExpiry,
      type: 'scatter',
      mode: 'lines',
      name: expiryName,
      line: { color: th.ink, width: 1.6, dash: 'dot' },
      hovertemplate: `${expiryName}<br>S = %{x:.4g}<br>Value = %{y:.5g}<extra></extra>`,
    },
    {
      x: [xs[0], xs[xs.length - 1]],
      y: [cost, cost],
      type: 'scatter',
      mode: 'lines',
      name: 'Cost today',
      line: { color: th.muted, width: 1 },
      hoverinfo: 'skip',
    },
  ];
  if (breakEvens.length) {
    traces.push({
      x: breakEvens,
      y: breakEvens.map(() => cost),
      type: 'scatter',
      mode: 'markers',
      name: 'Break-even',
      marker: { symbol: 'diamond', size: 9, color: th.ink, line: { color: th.panel, width: 1.5 } },
      hovertemplate: 'Break-even<br>S = %{x:.2f}<extra></extra>',
    });
  }
  return { traces, breakEvens, expiryName };
}

function renderCurve(th) {
  const g = state.greek;
  const xk = state.x;
  const strat = state.type === 's';
  const traces = curveTraces(g, xk, 260, th, false);
  const xs = traces[0].x;
  let payoff = null;
  if (strat) {
    traces.push(...legTraces(g, xk, xs, th));
    if (g === 'price' && xk === 'S') {
      payoff = payoffTraces(xs, th);
      traces.push(...payoff.traces);
    }
  }

  const withLegend = state.type === 'b' || strat || state.overlay !== 'none';
  const layout = baseLayout(th, {
    xaxis: axis(th, axisLabel(xk), PARAMS[xk].pct),
    yaxis: axis(th, `${GREEK[g].name} (${unitOf(g)})`),
    legend: {
      orientation: 'h',
      y: 1.02,
      yanchor: 'bottom',
      x: 0,
      font: { color: th.ink2, size: 12 },
      bgcolor: 'rgba(0,0,0,0)',
    },
    margin: { l: 64, r: 16, t: withLegend ? 44 : 10, b: 48 },
    shapes: [vline(th, state.p[xk])],
    hovermode: 'closest',
  });

  // mark the strike(s) when spot is on the x-axis, and spot when strike is
  if (strat && xk === 'S')
    layout.annotations = [...new Set(optionLegs().map((l) => l.K))].map((k) => axisMarker(th, k, 'K'));
  else if (!strat && xk === 'S') layout.annotations = [axisMarker(th, state.p.K, 'K')];
  else if (!strat && xk === 'K') layout.annotations = [axisMarker(th, state.p.S, 'S')];

  if (state.freeze) {
    if (!frozenY) {
      const all = traces.flatMap((t) => t.y).filter(Number.isFinite);
      const lo = Math.min(...all);
      const hi = Math.max(...all);
      const pad = (hi - lo) * 0.08 || 1;
      frozenY = [lo - pad, hi + pad];
    }
    Object.assign(layout.yaxis, { range: frozenY, autorange: false });
  }

  setTitle(`${chartSubject(state.type, g)} vs ${PARAMS[xk].name}`, GREEK[g].deriv);
  let hint = 'Dot = current inputs.';
  if (state.overlay !== 'none' && state.overlay !== xk)
    hint += ` Thick line = current ${PARAMS[state.overlay].sym}.`;
  if (payoff) {
    const values = payoff.breakEvens.map((x) => x.toFixed(2));
    const list =
      values.length > 1 ? `${values.slice(0, -1).join(', ')} and ${values.at(-1)}` : values.join('');
    hint += list
      ? ` Break-even ${payoff.expiryName.toLowerCase()}: S = ${list}.`
      : ' No break-even in this range.';
  }
  $('chartHint').textContent = hint;

  Plotly.react('curve', traces, layout, PLOT_CONFIG);
}

/* ===================== Surface 3D and Heatmap views ===================== */

function renderSurface(th, heat) {
  const g = state.greek;
  const xk = state.x;
  const yk = state.y;
  const t = state.type === 'b' ? 'c' : state.type; // one surface at a time
  const n = heat ? 90 : 56;
  const xs = linspace(...range(xk), n);
  const ys = linspace(...range(yk), n);
  const z = ys.map((yv) => xs.map((xv) => greekValue(g, { ...state.p, [xk]: xv, [yk]: yv }, t)));

  // clip the color scale to the 1st-99th percentile so near-expiry spikes don't wash it out
  const sorted = z
    .flat()
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.01)];
  const hi = sorted[Math.floor(sorted.length * 0.99)];
  const signed = lo < 0 && hi > 0;
  const lim = Math.max(Math.abs(lo), Math.abs(hi));
  const [cmin, cmax] = signed ? [-lim, lim] : [lo, hi];
  let colorscale;
  if (signed)
    colorscale = [
      [0, th.lo],
      [0.5, th.mid],
      [1, th.hi],
    ];
  else if (hi <= 0)
    colorscale = [
      [0, th.rampC[4]],
      [1, th.rampC[0]],
    ];
  else
    colorscale = [
      [0, th.rampC[0]],
      [1, th.rampC[4]],
    ];

  const hover = `${PARAMS[xk].sym} = ${hoverValue(xk, 'x')}<br>${PARAMS[yk].sym} = ${hoverValue(yk, 'y')}<br>${GREEK[g].name} = %{z:.5g}<extra></extra>`;
  const colorbar = {
    thickness: 10,
    outlinewidth: 0,
    tickfont: { color: th.muted, family: th.mono, size: 10 },
    title: { text: unitOf(g), font: { color: th.ink2, size: 11 }, side: 'right' },
  };
  const cx = state.p[xk];
  const cy = state.p[yk];
  const cz = greekValue(g, state.p, t);
  const currentHover = `Current: ${GREEK[g].name} = ${fmtNum(cz)}<extra></extra>`;

  setTitle(`${chartSubject(t, g)} vs ${PARAMS[xk].name} and ${PARAMS[yk].name}`, GREEK[g].deriv);
  const callOnly = state.type === 'b' ? ' Showing the call; pick Put for the put.' : '';
  $('chartHint').textContent = heat
    ? `Cross = current inputs. Colors clipped to the 1st–99th percentile.${callOnly}`
    : `Dot = current inputs.${callOnly}`;

  if (heat) {
    const surface = {
      type: 'heatmap',
      zsmooth: 'best',
      x: xs,
      y: ys,
      z,
      colorscale,
      colorbar,
      zmin: cmin,
      zmax: cmax,
      hovertemplate: hover,
    };
    const current = {
      x: [cx],
      y: [cy],
      type: 'scatter',
      mode: 'markers',
      marker: { symbol: 'x-thin', size: 14, line: { width: 2.5, color: th.mark } },
      hovertemplate: currentHover,
      showlegend: false,
    };
    const layout = baseLayout(th, {
      xaxis: axis(th, axisLabel(xk), PARAMS[xk].pct),
      yaxis: axis(th, axisLabel(yk), PARAMS[yk].pct),
      margin: { l: 64, r: 10, t: 10, b: 48 },
    });
    Plotly.react('surface', [surface, current], layout, PLOT_CONFIG);
    return;
  }

  const surface = {
    type: 'surface',
    x: xs,
    y: ys,
    z,
    colorscale,
    colorbar,
    cmin,
    cmax,
    hovertemplate: hover,
    showscale: true,
    contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } },
    lighting: { ambient: 0.85, diffuse: 0.4, specular: 0.08 },
  };
  const current = {
    x: [cx],
    y: [cy],
    z: [cz],
    type: 'scatter3d',
    mode: 'markers',
    marker: { size: 5, color: th.mark, line: { color: th.panel, width: 1 } },
    hovertemplate: currentHover,
    showlegend: false,
  };
  const prev = $('surface').layout;
  const camera = prev?.scene?.camera ?? { eye: { x: 1.55, y: -1.55, z: 0.95 } };
  const layout = baseLayout(th, {
    margin: { l: 0, r: 0, t: 0, b: 0 },
    scene: {
      xaxis: axis3d(th, PARAMS[xk].sym, PARAMS[xk].pct),
      yaxis: axis3d(th, PARAMS[yk].sym, PARAMS[yk].pct),
      zaxis: axis3d(th, GREEK[g].name),
      camera,
      aspectmode: 'manual',
      aspectratio: { x: 1.2, y: 1.2, z: 0.8 },
    },
    uirevision: 'keep',
  });
  Plotly.react('surface', [surface, current], layout, PLOT_CONFIG);
}

/* ===================== All Greeks view ===================== */

function renderGrid(th) {
  const xk = state.x;
  setTitle(`All Greeks vs ${PARAMS[xk].name}`);
  $('chartHint').textContent = 'Dot = current inputs.';
  GREEKS.forEach((g) => {
    miniPanels[g.key].querySelector('.t span').textContent = unitOf(g.key);
    const traces = curveTraces(g.key, xk, 120, th, true);
    traces.forEach((t) => {
      if (t.mode === 'lines') t.hovertemplate = `%{y:.4g}<extra>${t.name}</extra>`;
    });
    const layout = baseLayout(th, {
      margin: { l: 44, r: 8, t: 4, b: 24 },
      showlegend: false,
      hovermode: 'x',
      xaxis: { ...axis(th, '', PARAMS[xk].pct), title: null, nticks: 5 },
      yaxis: { ...axis(th, ''), title: null, nticks: 5, tickformat: '.2~g' },
      shapes: [vline(th, state.p[xk])],
    });
    Plotly.react(`mini-${g.key}`, traces, layout, MINI_CONFIG);
  });
}

/* ===================== Greeks table ===================== */

function greekCell(v, bold) {
  const text = bold ? `<b>${fmtNum(v)}</b>` : fmtNum(v);
  return `<td class="n${v < 0 ? ' neg' : ''}">${text}</td>`;
}
function greekRow(g, cells) {
  return `<tr data-k="${g.key}" class="${g.key === state.greek ? 'sel' : ''}">
    <td>${g.name}<span class="d">${g.deriv}</span></td>${cells}<td class="u">${unitOf(g.key)}</td></tr>`;
}

function renderTable() {
  const strat = state.type === 's';
  const R = bsm(state.p);
  // d1 and d2 use the K slider, which a strategy does not use
  $('d12').innerHTML = strat
    ? ''
    : `<i>d</i><sub>1</sub> = ${R.d1.toFixed(4)} · <i>d</i><sub>2</sub> = ${R.d2.toFixed(4)}`;

  if (!strat) {
    const t = $('deltaType').value;
    const name = t === 'c' ? 'call' : 'put';
    $('deltaMsg').classList.toggle('error', !!deltaError);
    $('deltaMsg').textContent =
      deltaError ||
      `At K = ${state.p.K.toFixed(2)}: ${name} delta ${R[t].delta.toFixed(4)}, ${name} price ${R[t].price.toFixed(4)}.`;
    $('tableHead').innerHTML = '<tr><th>Greek</th><th>Call</th><th>Put</th><th>Unit</th></tr>';
    $('tbody').innerHTML = GREEKS.map((g) => {
      const sc = scaleOf(g.key);
      return greekRow(g, greekCell(R.c[g.key] * sc) + greekCell(R.p[g.key] * sc));
    }).join('');
    return;
  }

  const colors = cssList('--cat');
  const legHeads = state.legs
    .map(
      (l, i) =>
        `<th title="${legLabel(l)}"><span class="sw" style="background:${colors[i % colors.length]}"></span>Leg ${i + 1}</th>`,
    )
    .join('');
  $('tableHead').innerHTML = `<tr><th>Greek</th><th>Position</th>${legHeads}<th>Unit</th></tr>`;
  $('tbody').innerHTML = GREEKS.map((g) => {
    const parts = state.legs.map((l) => legRaw(l, g.key, state.p) * scaleOf(g.key));
    let total = parts.reduce((a, b) => a + b, 0);
    // legs that cancel (e.g. the gammas of a 25-delta risk reversal) leave rounding noise: show it as 0
    if (Math.abs(total) < 1e-6 * Math.max(...parts.map(Math.abs))) total = 0;
    return greekRow(g, greekCell(total, true) + parts.map((v) => greekCell(v)).join(''));
  }).join('');

  // price and value columns of the legs table
  state.legs.forEach((l, i) => {
    const unitPrice = l.type === 's' ? state.p.S : legRaw({ ...l, qty: 1 }, 'price', state.p);
    const priceCell = $(`lp-${i}`);
    const valueCell = $(`lv-${i}`);
    if (priceCell) priceCell.textContent = fmtNum(unitPrice);
    const deltaInput = document.querySelector(`#legBody tr[data-i="${i}"] [data-f="delta"]`);
    if (deltaInput && deltaInput !== document.activeElement) {
      deltaInput.value = l.type === 's' ? 1 : legRaw({ ...l, qty: 1 }, 'delta', state.p).toFixed(4);
      deltaInput.setCustomValidity('');
    }
    if (valueCell) valueCell.textContent = fmtNum(unitPrice * l.qty);
  });
  const net = state.legs.reduce((sum, l) => sum + legRaw(l, 'price', state.p), 0);
  $('netHint').textContent =
    net >= 0 ? `Net debit ${net.toFixed(2)} (you pay)` : `Net credit ${(-net).toFixed(2)} (you receive)`;
}

/* ===================== Formula card ===================== */

function renderFormula() {
  const g = GREEK[state.greek];
  const lines = [];
  if (state.type === 's') {
    lines.push(
      `<div><span class="lab">Position</span>${g.name}<sub>position</sub> = Σ<sub><i>i</i></sub> <i>q<sub>i</sub></i> · ${g.name}(<i>K<sub>i</sub></i>, <i>T<sub>i</sub></i>)</div>`,
    );
  }
  if (g.formula.both) lines.push(`<div><span class="lab">Both</span>${g.formula.both}</div>`);
  else
    lines.push(
      `<div><span class="lab">Call</span>${g.formula.call}</div>`,
      `<div><span class="lab">Put</span>${g.formula.put}</div>`,
    );
  lines.push(
    '<div><span class="lab">where</span><i>d</i><sub>1</sub> = [ln(<i>S</i>/<i>K</i>) + (<i>r</i> − <i>q</i> + <i>σ</i>²/2)<i>T</i>] / (<i>σ</i>√<i>T</i>)</div>',
    '<div><span class="lab"></span><i>d</i><sub>2</sub> = <i>d</i><sub>1</sub> − <i>σ</i>√<i>T</i></div>',
  );

  const vars = [
    '<li><b>S</b> spot price</li>',
    '<li><b>K</b> strike</li>',
    '<li><b>T</b> time to expiry (years)</li>',
    '<li><b>σ</b> annualized volatility</li>',
    '<li><b>r</b> continuous risk-free rate</li>',
    '<li><b>q</b> continuous dividend yield</li>',
    '<li><b>N(·)</b> standard normal CDF</li>',
    '<li><b>n(·)</b> standard normal PDF</li>',
    '<li><b>ν</b> vega, <b>Γ</b> gamma</li>',
  ];
  if (state.type === 's')
    vars.push('<li><b>q<sub>i</sub></b> signed quantity of leg <i>i</i> (not the dividend yield)</li>');

  const notes = [];
  if (state.units && g.scale !== 1) notes.push(`Trader units: raw formula × ${g.scaleLabel}.`);
  if (state.type === 's')
    notes.push('Stock legs count as price = <i>S</i>, delta = 1 and 0 for every other Greek.');
  if (g.note) notes.push(g.note);

  $('fx').innerHTML = `<h3>${g.name}<span class="d">${g.deriv}</span></h3>
    <p class="def">${g.def}</p>
    <div class="eq">${lines.join('')}</div>
    <ul class="vars">${vars.join('')}</ul>
    ${notes.map((n) => `<p class="note">${n}</p>`).join('')}
    <p class="intuit"><b>Try this:</b> ${g.tip}</p>
    <p class="src">Sources: <a href="https://en.wikipedia.org/wiki/Greeks_(finance)" target="_blank" rel="noopener">Greeks (finance), Wikipedia</a>
      · J. C. Hull, <i>Options, Futures, and Other Derivatives</i>, chapter “The Greek Letters”.
      Every formula is checked against finite differences in test/greeks.test.js.</p>`;
}

/* ===================== Render loop and start-up ===================== */

let raf = null;
function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = null;
    render();
    saveState();
  });
}

function render() {
  renderTable();
  renderFormula();
  if (!hasPlot) return;
  const th = theme();
  if (state.tab === 'curve') renderCurve(th);
  else if (state.tab === 'surface') renderSurface(th, false);
  else if (state.tab === 'heat') renderSurface(th, true);
  else renderGrid(th);
}

function init(plotly) {
  hasPlot = plotly;
  loadState();
  if (!state.legs.length) state.legs = buildPreset(defaultPresetKey());
  normalizeAxes();
  buildControls();
  bindEvents();
  buildLegRows();
  if (state.type === 'c' || state.type === 'p') $('deltaType').value = state.type;
  syncControls();
  render();
}

// Plotly comes from jsDelivr in index.html; try cdnjs if that failed, and run without charts if both fail.
(function boot() {
  if (window.Plotly) return init(true);
  const s = document.createElement('script');
  s.src = PLOTLY_FALLBACK_URL;
  s.onload = () => init(true);
  s.onerror = () => {
    $('curve').innerHTML =
      '<div class="fallback">The chart library could not load. The table and formulas below still update.</div>';
    init(false);
  };
  document.head.appendChild(s);
})();
