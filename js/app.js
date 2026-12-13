(function boot() {
  if (window.Plotly) return start();
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/plotly.js/2.35.2/plotly.min.js';
  s.onload = start;
  s.onerror = () => {
    document.getElementById('curve').innerHTML =
      '<div class="fallback">The chart library could not load. The table below still updates.</div>';
    startNoPlot();
  };
  document.head.appendChild(s);
})();

let startNoPlot = () => {};
function start() {
  init(true);
}
startNoPlot = () => init(false);

function init(hasPlot) {
  // ---------------- state ----------------
  const state = {
    type: 'c',
    greek: 'delta',
    x: 'S',
    y: 'T',
    ov: 'none',
    tab: 'curve',
    units: true,
    freeze: false,
    p: { S: 100, K: 100, T: 182 / 365, sig: 0.2, r: 0.04, q: 0 },
  };
  state.legs = null;
  state.preset = 'straddle';
  state.showLegs = true;
  const DEF = JSON.parse(JSON.stringify(state.p));
  try {
    const saved = JSON.parse(localStorage.getItem('bsgl') || 'null');
    if (saved) Object.assign(state, saved, { p: Object.assign({}, state.p, saved.p) });
  } catch (e) {}
  function save() {
    try {
      localStorage.setItem(
        'bsgl',
        JSON.stringify({
          type: state.type,
          greek: state.greek,
          x: state.x,
          y: state.y,
          ov: state.ov,
          tab: state.tab,
          units: state.units,
          p: state.p,
          legs: state.legs,
          preset: state.preset,
          showLegs: state.showLegs,
        }),
      );
    } catch (e) {}
  }

  // ---------------- strategy (multi-leg) ----------------
  function buildPreset(key) {
    const S = state.p.S,
      D = Math.max(2, Math.round(state.p.T * 365));
    return PRESETS[key]
      .f(S, D)
      .map(([type, qty, K, days]) => ({
        type,
        qty,
        K: K ? Math.round(K) : Math.round(S),
        days: days ? Math.round(days) : D,
      }));
  }
  if (!state.legs || !state.legs.length)
    state.legs = buildPreset(
      state.preset in PRESETS && state.preset !== 'custom' ? state.preset : 'straddle',
    );
  function optLegs() {
    return state.legs.filter((l) => l.type !== 's');
  }
  function frontDays() {
    const o = optLegs();
    return o.length ? Math.min(...o.map((l) => l.days)) : Math.round(state.p.T * 365);
  }
  function legRaw(leg, g, p) {
    if (leg.type === 's') return leg.qty * (g === 'price' ? p.S : g === 'delta' ? 1 : 0);
    const T = p.T + (leg.days - frontDays()) / 365;
    return leg.qty * bsm(Object.assign({}, p, { K: leg.K, T }))[leg.type][g];
  }
  function legLabel(l) {
    const q = (l.qty > 0 ? '+' : '−') + Math.abs(l.qty);
    return l.type === 's' ? `${q} Stock` : `${q} ${l.type === 'c' ? 'Call' : 'Put'} ${l.K} · ${l.days}d`;
  }

  // ---------------- controls ----------------
  const $ = (id) => document.getElementById(id);
  const greekSel = $('greekSel'),
    xSel = $('xSel'),
    ySel = $('ySel'),
    ovSel = $('ovSel');
  G.forEach((g) => greekSel.add(new Option(`${g.n}  (${g.d})`, g.k)));
  PKEYS.forEach((k) => {
    xSel.add(new Option(`${PARAMS[k].name} ${PARAMS[k].sym}`, k));
    ySel.add(new Option(`${PARAMS[k].name} ${PARAMS[k].sym}`, k));
  });
  Object.entries(OVERLAY).forEach(([k, o]) => ovSel.add(new Option(o.n, k)));

  const slWrap = $('sliders');
  const outs = {},
    ins = {},
    rows = {};
  PKEYS.forEach((k) => {
    const P = PARAMS[k];
    const d = document.createElement('div');
    d.className = 'sl';
    d.innerHTML = `<label class="nm" for="sl-${k}">${P.sym}<small>${P.name}</small></label><output id="o-${k}" for="sl-${k}"></output>
    <input type="range" id="sl-${k}" min="${P.min}" max="${P.max}" step="${P.step}">`;
    slWrap.appendChild(d);
    rows[k] = d;
    ins[k] = d.querySelector('input');
    outs[k] = d.querySelector('output');
    ins[k].addEventListener('input', () => {
      const raw = +ins[k].value;
      state.p[k] = P.sliderToVal ? P.sliderToVal(raw) : raw;
      outs[k].textContent = P.fmt(state.p[k]);
      schedule();
    });
  });
  function syncControls() {
    PKEYS.forEach((k) => {
      const P = PARAMS[k];
      ins[k].value = P.valToSlider ? P.valToSlider(state.p[k]) : state.p[k];
      outs[k].textContent = P.fmt(state.p[k]);
    });
    greekSel.value = state.greek;
    xSel.value = state.x;
    ySel.value = state.y;
    ovSel.value = state.ov;
    document
      .querySelectorAll('#typeSeg button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.type)));
    document
      .querySelectorAll('.tabs button')
      .forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
    $('unitsChk').checked = state.units;
    $('freezeChk').checked = state.freeze;
    $('curve').hidden = state.tab !== 'curve';
    $('surface').hidden = !(state.tab === 'surface' || state.tab === 'heat');
    $('grid').hidden = state.tab !== 'grid';
    $('ySelGrp').hidden = !(state.tab === 'surface' || state.tab === 'heat');
    $('ovGrp').hidden = state.tab === 'surface' || state.tab === 'heat';
    const strat = state.type === 's';
    $('legsCard').hidden = !strat;
    rows.K.hidden = strat;
    rows.T.querySelector('small').textContent = strat ? 'Front leg expiry' : 'Time to expiry';
    [xSel, ySel, ovSel].forEach((sel) =>
      [...sel.options].forEach((o) => {
        if (o.value === 'K') o.disabled = strat;
      }),
    );
    if (strat) {
      if (state.x === 'K') {
        state.x = 'S';
        xSel.value = 'S';
      }
      if (state.y === 'K' || state.y === state.x) {
        state.y = state.x === 'T' ? 'S' : 'T';
        ySel.value = state.y;
      }
      if (state.ov === 'K') {
        state.ov = 'none';
        ovSel.value = 'none';
      }
    }
    $('presetSel').value = state.preset;
    $('showLegsChk').checked = state.showLegs;
  }
  document.querySelectorAll('#typeSeg button').forEach((b) =>
    b.addEventListener('click', () => {
      const wasStrat = state.type === 's';
      state.type = b.dataset.v;
      if (state.type === 's' && !wasStrat) state.p.T = frontDays() / 365;
      syncControls();
      frozenY = null;
      schedule();
    }),
  );

  // leg editor
  const presetSel = $('presetSel');
  Object.entries(PRESETS).forEach(([k, v]) => presetSel.add(new Option(v.n, k)));
  function catColors() {
    return css('--cat')
      .split(',')
      .map((x) => x.trim());
  }
  function buildLegRows() {
    const cols = catColors();
    $('legBody').innerHTML = state.legs
      .map(
        (l, i) => `<tr data-i="${i}">
    <td><span class="sw" style="background:${cols[i % cols.length]}"></span>${i + 1}</td>
    <td><select data-f="type" aria-label="Leg ${i + 1} type"><option value="c"${l.type === 'c' ? ' selected' : ''}>Call</option><option value="p"${l.type === 'p' ? ' selected' : ''}>Put</option><option value="s"${l.type === 's' ? ' selected' : ''}>Stock</option></select></td>
    <td><input data-f="qty" type="number" step="1" value="${l.qty}" aria-label="Leg ${i + 1} quantity"></td>
    <td><input data-f="K" type="number" step="1" min="1" value="${l.K}" ${l.type === 's' ? 'disabled' : ''} aria-label="Leg ${i + 1} strike"></td>
    <td><input data-f="days" type="number" step="1" min="1" value="${l.days}" ${l.type === 's' ? 'disabled' : ''} aria-label="Leg ${i + 1} expiry in days"></td>
    <td class="n" id="lp-${i}"></td><td class="n" id="lv-${i}"></td>
    <td><button class="xbtn" data-del="${i}" type="button" aria-label="Remove leg ${i + 1}">×</button></td></tr>`,
      )
      .join('');
  }
  function legsChanged(structural) {
    state.preset = 'custom';
    const o = optLegs();
    if (o.length) state.p.T = frontDays() / 365;
    if (structural) buildLegRows();
    syncControls();
    frozenY = null;
    schedule();
  }
  $('legBody').addEventListener('input', (e) => {
    const tr = e.target.closest('tr'),
      f = e.target.dataset.f;
    if (!tr || !f) return;
    const l = state.legs[+tr.dataset.i];
    if (f === 'type') {
      l.type = e.target.value;
      if (!l.K) l.K = Math.round(state.p.S);
      if (!l.days) l.days = frontDays();
      return legsChanged(true);
    }
    const v = +e.target.value;
    if (!isFinite(v) || e.target.value === '') return;
    if (f === 'qty') l.qty = v;
    if (f === 'K' && v > 0) l.K = v;
    if (f === 'days' && v >= 1) l.days = Math.round(v);
    legsChanged(false);
  });
  $('legBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    state.legs.splice(+b.dataset.del, 1);
    if (!state.legs.length)
      state.legs.push({ type: 'c', qty: 1, K: Math.round(state.p.S), days: Math.round(state.p.T * 365) });
    legsChanged(true);
  });
  $('addLeg').addEventListener('click', () => {
    if (state.legs.length >= 8) return;
    state.legs.push({ type: 'c', qty: 1, K: Math.round(state.p.S), days: frontDays() });
    legsChanged(true);
  });
  presetSel.addEventListener('change', () => {
    if (presetSel.value === 'custom') return;
    state.legs = buildPreset(presetSel.value);
    const pr = presetSel.value;
    legsChanged(true);
    state.preset = pr;
    presetSel.value = pr;
    save();
  });
  $('showLegsChk').addEventListener('change', (e) => {
    state.showLegs = e.target.checked;
    schedule();
  });
  document.querySelectorAll('.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      state.tab = b.dataset.tab;
      syncControls();
      schedule();
    }),
  );
  greekSel.addEventListener('change', () => {
    state.greek = greekSel.value;
    frozenY = null;
    schedule();
  });
  xSel.addEventListener('change', () => {
    state.x = xSel.value;
    if (state.x === state.y) {
      state.y = state.x === 'T' ? 'S' : 'T';
      ySel.value = state.y;
    }
    frozenY = null;
    schedule();
  });
  ySel.addEventListener('change', () => {
    state.y = ySel.value;
    if (state.x === state.y) {
      state.x = state.y === 'S' ? 'T' : 'S';
      xSel.value = state.x;
    }
    schedule();
  });
  ovSel.addEventListener('change', () => {
    state.ov = ovSel.value;
    frozenY = null;
    schedule();
  });
  $('unitsChk').addEventListener('change', (e) => {
    state.units = e.target.checked;
    frozenY = null;
    schedule();
  });
  $('freezeChk').addEventListener('change', (e) => {
    state.freeze = e.target.checked;
    frozenY = null;
    schedule();
  });
  $('resetBtn').addEventListener('click', () => {
    stopPlay();
    state.p = JSON.parse(JSON.stringify(DEF));
    if (state.type === 's') {
      state.legs = buildPreset(state.preset !== 'custom' ? state.preset : 'straddle');
      state.p.T = frontDays() / 365;
      buildLegRows();
    }
    frozenY = null;
    syncControls();
    schedule();
  });

  // play: time decay from current T down to 1 day
  let playTimer = null;
  function stopPlay() {
    if (playTimer) {
      cancelAnimationFrame(playTimer);
      playTimer = null;
    }
    $('playBtn').textContent = '▶ Play time decay';
  }
  $('playBtn').addEventListener('click', () => {
    if (playTimer) return stopPlay();
    if (state.p.T <= 2 / 365) state.p.T = 365 / 365;
    $('playBtn').textContent = '■ Stop';
    let last = performance.now();
    const step = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      const days = state.p.T * 365;
      const nd = Math.max(1, days - Math.max(1, days * 0.6) * dt); // faster when far, slower near expiry
      state.p.T = nd / 365;
      ins.T.value = Math.round(nd);
      outs.T.textContent = PARAMS.T.fmt(state.p.T);
      render();
      if (nd <= 1) return stopPlay();
      playTimer = requestAnimationFrame(step);
    };
    playTimer = requestAnimationFrame(step);
  });

  // ---------------- math helpers ----------------
  function val(g, p, t) {
    const sc = state.units ? GBY[g].sc : 1;
    if (t === 's') return state.legs.reduce((a, l) => a + legRaw(l, g, p), 0) * sc;
    return bsm(p)[t][g] * sc;
  }
  function range(k) {
    const p = state.p;
    switch (k) {
      case 'S': {
        let Kr = p.K;
        if (state.type === 's') {
          const ks = optLegs().map((l) => l.K);
          if (ks.length) {
            const lo = Math.min(...ks),
              hi = Math.max(...ks);
            return [Math.min(0.6 * lo, 0.8 * p.S), Math.max(1.4 * hi, 1.2 * p.S)];
          }
        }
        return [Math.min(0.4 * Kr, 0.8 * p.S), Math.max(1.6 * Kr, 1.2 * p.S)];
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
  function linspace(a, b, n) {
    const o = [];
    for (let i = 0; i < n; i++) o.push(a + ((b - a) * i) / (n - 1));
    return o;
  }
  function fmtNum(v) {
    if (!isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1000) return v.toFixed(1);
    if (a >= 1) return v.toFixed(4);
    if (a >= 1e-4) return v.toFixed(5);
    return v.toExponential(3);
  }
  function fmtParam(k, v) {
    return PARAMS[k].fmt(v);
  }
  function unitOf(g) {
    return state.units ? GBY[g].u : GBY[g].ru;
  }

  // ---------------- theme ----------------
  function css(n) {
    return getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  }
  function theme() {
    return {
      ink: css('--ink'),
      ink2: css('--ink-2'),
      muted: css('--muted'),
      grid: css('--grid'),
      line: css('--line'),
      panel: css('--panel'),
      call: css('--call'),
      put: css('--put'),
      mark: css('--mark'),
      rampC: css('--ramp-c')
        .split(',')
        .map((s) => s.trim()),
      rampP: css('--ramp-p')
        .split(',')
        .map((s) => s.trim()),
      lo: css('--div-lo'),
      mid: css('--div-mid'),
      hi: css('--div-hi'),
    };
  }
  function baseLayout(th, extra) {
    return Object.assign(
      {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { family: 'IBM Plex Sans, system-ui, sans-serif', color: th.ink2, size: 12 },
        margin: { l: 64, r: 16, t: 10, b: 48 },
        hoverlabel: {
          bgcolor: th.panel,
          bordercolor: th.line,
          font: { color: th.ink, family: 'IBM Plex Mono, monospace', size: 12 },
        },
      },
      extra,
    );
  }
  function axis(th, title, pct) {
    return {
      title: { text: title, font: { size: 12, color: th.ink2 } },
      gridcolor: th.grid,
      zerolinecolor: th.line,
      linecolor: th.line,
      tickcolor: th.line,
      tickfont: { color: th.muted, family: 'IBM Plex Mono, monospace', size: 11 },
      tickformat: pct ? '.0%' : undefined,
      automargin: true,
    };
  }
  const CFG = {
    displaylogo: false,
    responsive: true,
    modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
  };

  // ---------------- curve ----------------
  let frozenY = null;
  function curveTraces(g, xk, n, th, small) {
    const [a, b] = range(xk);
    const xs = linspace(a, b, n);
    const types = state.type === 'b' ? ['c', 'p'] : [state.type];
    const traces = [];
    const ov = small ? 'none' : state.ov;
    const ovVals = ov !== 'none' && ov !== xk ? OVERLAY[ov].vals(state.p[ov]) : null;
    types.forEach((t) => {
      const base = t === 'p' ? th.put : th.call;
      const ramp = t === 'p' ? th.rampP : th.rampC;
      const tname = t === 'c' ? 'Call' : t === 'p' ? 'Put' : 'Position';
      const sets = ovVals ? ovVals.map((v, i) => ({ v, i })) : [{ v: null, i: 2 }];
      sets.forEach(({ v, i }) => {
        const ys = xs.map((x) => {
          const p = Object.assign({}, state.p, { [xk]: x });
          if (v !== null) p[ov] = v;
          return val(g, p, t);
        });
        const cur = v === null || i === 2;
        const label =
          v === null
            ? tname
            : `${types.length > 1 ? tname + ' · ' : ''}${PARAMS[ov].sym} = ${fmtParam(ov, v)}`;
        traces.push({
          x: xs,
          y: ys,
          type: 'scatter',
          mode: 'lines',
          name: label,
          showlegend: !small && (types.length > 1 || !!ovVals || t === 's'),
          line: { color: ovVals ? ramp[i] : base, width: small ? 1.6 : cur ? 2.6 : 1.6 },
          hovertemplate: `${label}<br>${PARAMS[xk].sym} = %{x${PCT[xk] ? ':.2%' : ':.4g'}}<br>${GBY[g].n} = %{y:.5g}<extra></extra>`,
        });
      });
      // current point
      const cx = state.p[xk],
        cy = val(g, state.p, t);
      traces.push({
        x: [cx],
        y: [cy],
        type: 'scatter',
        mode: 'markers',
        showlegend: false,
        hoverinfo: small ? 'skip' : undefined,
        marker: { size: small ? 7 : 10, color: base, line: { color: th.panel, width: 2 } },
        hovertemplate: `Current ${tname}<br>${PARAMS[xk].sym} = %{x${PCT[xk] ? ':.2%' : ':.4g'}}<br>${GBY[g].n} = %{y:.5g}<extra></extra>`,
      });
    });
    if (state.type === 's' && !small) {
      const cols = catColors();
      const fmtx = `%{x${PCT[xk] ? ':.2%' : ':.4g'}}`;
      if (state.showLegs && state.legs.length > 1 && g !== 'price')
        state.legs.forEach((l, i) => {
          const ys = xs.map(
            (x) => legRaw(l, g, Object.assign({}, state.p, { [xk]: x })) * (state.units ? GBY[g].sc : 1),
          );
          traces.push({
            x: xs,
            y: ys,
            type: 'scatter',
            mode: 'lines',
            name: legLabel(l),
            line: { color: cols[i % cols.length], width: 1.3, dash: 'dash' },
            hovertemplate: `${legLabel(l)}<br>${PARAMS[xk].sym} = ${fmtx}<br>%{y:.5g}<extra></extra>`,
          });
        });
      if (g === 'price' && xk === 'S') {
        const ys = xs.map((x) => val('price', Object.assign({}, state.p, { S: x, T: 1e-6 }), 's'));
        traces.push({
          x: xs,
          y: ys,
          type: 'scatter',
          mode: 'lines',
          name: 'At front expiry',
          line: { color: th.ink, width: 1.6, dash: 'dot' },
          hovertemplate: `At front expiry<br>S = %{x:.4g}<br>Value = %{y:.5g}<extra></extra>`,
        });
        const entry = val('price', state.p, 's');
        traces.push({
          x: [xs[0], xs[xs.length - 1]],
          y: [entry, entry],
          type: 'scatter',
          mode: 'lines',
          name: 'Cost today (P&L = 0)',
          line: { color: th.muted, width: 1 },
          hoverinfo: 'skip',
        });
      }
    }
    return traces;
  }
  function renderCurve(th) {
    const g = state.greek,
      xk = state.x;
    const traces = curveTraces(g, xk, 260, th, false);
    const layout = baseLayout(th, {
      xaxis: axis(th, AXLABEL[xk], PCT[xk]),
      yaxis: Object.assign(axis(th, `${GBY[g].n} (${unitOf(g)})`), {}),
      legend: {
        orientation: 'h',
        y: 1.02,
        yanchor: 'bottom',
        x: 0,
        font: { color: th.ink2, size: 12 },
        bgcolor: 'rgba(0,0,0,0)',
      },
      margin: {
        l: 64,
        r: 16,
        t: state.type === 'b' || state.type === 's' || state.ov !== 'none' ? 44 : 10,
        b: 48,
      },
      shapes: [
        {
          type: 'line',
          xref: 'x',
          yref: 'paper',
          x0: state.p[xk],
          x1: state.p[xk],
          y0: 0,
          y1: 1,
          line: { color: th.muted, width: 1, dash: 'dot' },
        },
      ],
      hovermode: 'closest',
    });
    // strike marker when x is S, spot marker when x is K
    const ref = xk === 'S' ? state.p.K : xk === 'K' ? state.p.S : null;
    if (state.type === 's') {
      layout.annotations =
        xk === 'S'
          ? [...new Set(optLegs().map((l) => l.K))].map((k) => ({
              x: k,
              y: 0,
              yref: 'paper',
              xref: 'x',
              text: 'K',
              showarrow: false,
              yanchor: 'bottom',
              font: { color: th.muted, size: 11, family: 'STIX Two Text, serif' },
            }))
          : [];
    } else if (ref !== null)
      layout.annotations = [
        {
          x: ref,
          y: 0,
          yref: 'paper',
          xref: 'x',
          text: xk === 'S' ? 'K' : 'S',
          showarrow: false,
          yanchor: 'bottom',
          font: { color: th.muted, size: 11, family: 'STIX Two Text, serif' },
        },
      ];
    if (state.freeze) {
      if (!frozenY) {
        const all = traces.flatMap((t) => t.y).filter(isFinite);
        const lo = Math.min(...all),
          hi = Math.max(...all);
        const pad = (hi - lo) * 0.08 || 1;
        frozenY = [lo - pad, hi + pad];
      }
      layout.yaxis.range = frozenY;
      layout.yaxis.autorange = false;
    }
    const pre =
      state.type === 's' ? `${PRESETS[state.preset] ? PRESETS[state.preset].n : 'Custom'}: position ` : '';
    $('chartTitle').innerHTML =
      `${pre}${pre ? GBY[g].n.toLowerCase() : GBY[g].n} vs ${PARAMS[xk].name}<span class="d">${GBY[g].d}</span>`;
    $('chartHint').textContent =
      'Dot = current inputs · dotted line = current ' +
      PARAMS[xk].sym +
      (state.ov !== 'none' && state.ov !== xk ? ' · thick line = current ' + PARAMS[state.ov].sym : '');
    Plotly.react('curve', traces, layout, CFG);
  }

  // ---------------- surface / heatmap ----------------
  function renderSurface(th, heat) {
    const g = state.greek,
      xk = state.x,
      yk = state.y;
    const t = state.type === 's' ? 's' : state.type === 'p' ? 'p' : 'c';
    const n = heat ? 90 : 56;
    const xs = linspace(...range(xk), n),
      ys = linspace(...range(yk), n);
    const z = ys.map((yv) =>
      xs.map((xv) => {
        const p = Object.assign({}, state.p, { [xk]: xv, [yk]: yv });
        return val(g, p, t);
      }),
    );
    const flat = z.flat().filter(isFinite);
    // clip extreme tails so near-expiry spikes don't wash out the color scale
    const sorted = flat.slice().sort((a, b) => a - b);
    const qlo = sorted[Math.floor(sorted.length * 0.01)],
      qhi = sorted[Math.floor(sorted.length * 0.99)];
    const signed = qlo < 0 && qhi > 0;
    const cs = signed
      ? [
          [0, th.lo],
          [0.5, th.mid],
          [1, th.hi],
        ]
      : qhi <= 0
        ? [
            [0, th.rampC[4]],
            [1, th.rampC[0]],
          ]
        : [
            [0, th.rampC[0]],
            [1, th.rampC[4]],
          ];
    const lim = Math.max(Math.abs(qlo), Math.abs(qhi));
    const common = {
      x: xs,
      y: ys,
      z,
      colorscale: cs,
      colorbar: {
        thickness: 10,
        outlinewidth: 0,
        tickfont: { color: th.muted, family: 'IBM Plex Mono, monospace', size: 10 },
        title: { text: unitOf(g), font: { color: th.ink2, size: 11 }, side: 'right' },
      },
      hovertemplate: `${PARAMS[xk].sym} = %{x${PCT[xk] ? ':.2%' : ':.4g'}}<br>${PARAMS[yk].sym} = %{y${PCT[yk] ? ':.2%' : ':.4g'}}<br>${GBY[g].n} = %{z:.5g}<extra></extra>`,
    };
    if (signed) {
      common.cmin = -lim;
      common.cmax = lim;
      common.zmin = -lim;
      common.zmax = lim;
    } else {
      common.cmin = qlo;
      common.cmax = qhi;
      common.zmin = qlo;
      common.zmax = qhi;
    }
    const cx = state.p[xk],
      cy = state.p[yk],
      cz = val(g, state.p, t);
    const tlabel = t === 'c' ? 'Call' : t === 'p' ? 'Put' : 'Position';
    $('chartTitle').innerHTML =
      `${tlabel} ${GBY[g].n} over ${PARAMS[xk].sym} × ${PARAMS[yk].sym}<span class="d">${GBY[g].d}</span>`;
    $('chartHint').textContent =
      (state.type === 'b' ? 'Showing the call (pick Put to switch). ' : '') +
      (heat
        ? 'Cross = current inputs. Color clipped to the 1st–99th percentile.'
        : 'Drag to rotate · scroll to zoom · dot = current inputs.');
    if (heat) {
      const tr = Object.assign({ type: 'heatmap', zsmooth: 'best' }, common);
      delete tr.cmin;
      delete tr.cmax;
      const pt = {
        x: [cx],
        y: [cy],
        type: 'scatter',
        mode: 'markers',
        marker: { symbol: 'x-thin', size: 14, line: { width: 2.5, color: th.mark } },
        hovertemplate: `Current: ${GBY[g].n} = ${cz.toPrecision(5)}<extra></extra>`,
        showlegend: false,
      };
      const layout = baseLayout(th, {
        xaxis: axis(th, AXLABEL[xk], PCT[xk]),
        yaxis: axis(th, AXLABEL[yk], PCT[yk]),
        margin: { l: 64, r: 10, t: 10, b: 48 },
      });
      Plotly.react('surface', [tr, pt], layout, CFG);
    } else {
      const tr = Object.assign(
        {
          type: 'surface',
          showscale: true,
          contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } },
          lighting: { ambient: 0.85, diffuse: 0.4, specular: 0.08 },
        },
        common,
      );
      delete tr.zmin;
      delete tr.zmax;
      const pt = {
        x: [cx],
        y: [cy],
        z: [cz],
        type: 'scatter3d',
        mode: 'markers',
        marker: { size: 5, color: th.mark, line: { color: th.panel, width: 1 } },
        hovertemplate: `Current: ${GBY[g].n} = ${cz.toPrecision(5)}<extra></extra>`,
        showlegend: false,
      };
      const ax3 = (title, pct) => ({
        title: { text: title, font: { size: 11, color: th.ink2 } },
        gridcolor: th.grid,
        zerolinecolor: th.line,
        linecolor: th.line,
        backgroundcolor: 'rgba(0,0,0,0)',
        showbackground: false,
        tickfont: { color: th.muted, size: 10 },
        tickformat: pct ? '.0%' : undefined,
      });
      const prev = document.getElementById('surface').layout;
      const camera =
        prev && prev.scene && prev.scene.camera ? prev.scene.camera : { eye: { x: 1.55, y: -1.55, z: 0.95 } };
      const layout = baseLayout(th, {
        margin: { l: 0, r: 0, t: 0, b: 0 },
        scene: {
          xaxis: ax3(PARAMS[xk].sym, PCT[xk]),
          yaxis: ax3(PARAMS[yk].sym, PCT[yk]),
          zaxis: ax3(GBY[g].n),
          camera,
          aspectmode: 'manual',
          aspectratio: { x: 1.2, y: 1.2, z: 0.8 },
        },
        uirevision: 'keep',
      });
      Plotly.react('surface', [tr, pt], layout, CFG);
    }
  }

  // ---------------- grid of all greeks ----------------
  const gridEl = $('grid');
  const miniIds = {};
  G.forEach((g) => {
    const d = document.createElement('div');
    d.className = 'mini';
    d.tabIndex = 0;
    d.setAttribute('role', 'button');
    d.innerHTML = `<div class="t">${g.n}<span></span></div><div class="p" id="mini-${g.k}"></div>`;
    d.addEventListener('click', () => {
      state.greek = g.k;
      state.tab = 'curve';
      syncControls();
      schedule();
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        d.click();
      }
    });
    gridEl.appendChild(d);
    miniIds[g.k] = d;
  });
  function renderGrid(th) {
    $('chartTitle').innerHTML =
      `All Greeks vs ${PARAMS[state.x].name}<span class="d">${PARAMS[state.x].sym}</span>`;
    $('chartHint').textContent = 'Click any panel to open it as the main curve.';
    G.forEach((g) => {
      miniIds[g.k].querySelector('.t span').textContent = unitOf(g.k);
      const traces = curveTraces(g.k, state.x, 120, th, true);
      const layout = baseLayout(th, {
        margin: { l: 44, r: 8, t: 4, b: 24 },
        showlegend: false,
        hovermode: 'x',
        xaxis: Object.assign(axis(th, '', PCT[state.x]), { title: null, nticks: 5 }),
        yaxis: Object.assign(axis(th, ''), { title: null, nticks: 5, tickformat: '.2~g' }),
        shapes: [
          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: state.p[state.x],
            x1: state.p[state.x],
            y0: 0,
            y1: 1,
            line: { color: th.muted, width: 1, dash: 'dot' },
          },
        ],
      });
      traces.forEach((t) => {
        if (t.mode === 'lines') t.hovertemplate = `%{y:.4g}<extra>${t.name}</extra>`;
      });
      Plotly.react('mini-' + g.k, traces, layout, { displayModeBar: false, responsive: true });
    });
  }

  // ---------------- table + formula ----------------
  function renderTable() {
    const R = bsm(state.p);
    $('d12').innerHTML =
      `<span style="font-family:var(--math)"><i>d</i><sub>1</sub> = ${R.d1.toFixed(4)} · <i>d</i><sub>2</sub> = ${R.d2.toFixed(4)}</span>`;
    const sc = (k) => (state.units ? GBY[k].sc : 1);
    const thead = document.querySelector('.bottom table thead tr');
    if (state.type === 's') {
      const cols = catColors();
      thead.innerHTML = `<th>Greek</th><th>Position</th>${state.legs.map((l, i) => `<th title="${legLabel(l)}"><span class="sw" style="background:${cols[i % cols.length]}"></span>Leg ${i + 1}</th>`).join('')}<th>Unit</th>`;
      $('tbody').innerHTML = G.map((g) => {
        const parts = state.legs.map((l) => legRaw(l, g.k, state.p) * sc(g.k));
        const tot = parts.reduce((a, b) => a + b, 0);
        return `<tr data-k="${g.k}" class="${g.k === state.greek ? 'sel' : ''}"><td>${g.n}<span class="sym">${g.d}</span></td>
        <td class="n${tot < 0 ? ' neg' : ''}"><b>${fmtNum(tot)}</b></td>${parts.map((v) => `<td class="n${v < 0 ? ' neg' : ''}">${fmtNum(v)}</td>`).join('')}<td class="u">${unitOf(g.k)}</td></tr>`;
      }).join('');
      state.legs.forEach((l, i) => {
        const up = l.type === 's' ? state.p.S : legRaw(Object.assign({}, l, { qty: 1 }), 'price', state.p);
        const e1 = $('lp-' + i),
          e2 = $('lv-' + i);
        if (e1) e1.textContent = fmtNum(up);
        if (e2) e2.textContent = fmtNum(up * l.qty);
      });
      const net = val('price', Object.assign({}, state.p), 's') / (state.units ? GBY.price.sc : 1);
      $('netHint').textContent =
        net >= 0 ? `Net debit ${net.toFixed(2)} (you pay)` : `Net credit ${(-net).toFixed(2)} (you receive)`;
      return;
    }
    thead.innerHTML = '<th>Greek</th><th>Call</th><th>Put</th><th>Unit</th>';
    $('tbody').innerHTML = G.map((g) => {
      const c = R.c[g.k] * sc(g.k),
        p = R.p[g.k] * sc(g.k);
      return `<tr data-k="${g.k}" class="${g.k === state.greek ? 'sel' : ''}"><td>${g.n}<span class="sym">${g.d}</span></td>
      <td class="n${c < 0 ? ' neg' : ''}">${fmtNum(c)}</td><td class="n${p < 0 ? ' neg' : ''}">${fmtNum(p)}</td><td class="u">${unitOf(g.k)}</td></tr>`;
    }).join('');
  }
  $('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    state.greek = tr.dataset.k;
    greekSel.value = state.greek;
    frozenY = null;
    if (state.tab === 'grid') state.tab = 'curve';
    syncControls();
    schedule();
  });

  function renderFormula() {
    const g = GBY[state.greek];
    const lines =
      (state.type === 's'
        ? `<div><span class="lab">Book</span>${g.n}<sub>position</sub> = Σ<sub><i>i</i></sub> <i>q<sub>i</sub></i> · ${g.n}(<i>K<sub>i</sub></i>, <i>T<sub>i</sub></i>) &nbsp;<span style="font-family:var(--sans);font-size:12px;color:var(--muted)">(stock leg: Δ = 1, others 0)</span></div>`
        : '') +
      (g.f.b
        ? `<div><span class="lab">C & P</span>${g.f.b}</div>`
        : `<div><span class="lab">Call</span>${g.f.c}</div><div><span class="lab">Put</span>${g.f.p}</div>`);
    const scaleNote =
      state.units && g.sc !== 1
        ? `<p class="note">Trader units: raw formula × ${g.sc === 0.01 ? '1/100' : g.sc === 1 / 365 ? '1/365' : g.sc === 1e-4 ? '1/10,000' : g.sc === 1e-6 ? '1/1,000,000' : '1/(100·365)'}.</p>`
        : '';
    const signNote =
      g.k === 'veta' || g.k === 'color'
        ? `<p class="note">Sign: shown as ∂/∂t (calendar decay), consistent with theta and charm. Wikipedia states veta and color as ∂/∂τ, which flips the sign (自己推理, checked numerically by finite differences).</p>`
        : '';
    $('fx').innerHTML =
      `<h3>${g.n} <span style="font-family:var(--math);font-weight:400;color:var(--ink-2)">${g.d}</span></h3>
    <p class="def">${g.def}</p>
    <div class="eq">${lines}
      <div><span class="lab">where</span><i>d</i><sub>1</sub> = [ln(<i>S</i>/<i>K</i>) + (<i>r</i> − <i>q</i> + <i>σ</i>²/2)<i>T</i>] / (<i>σ</i>√<i>T</i>), &nbsp; <i>d</i><sub>2</sub> = <i>d</i><sub>1</sub> − <i>σ</i>√<i>T</i></div>
    </div>
    <ul class="vars">
      <li><b>S</b> spot price</li><li><b>K</b> strike</li><li><b>T</b> time to expiry (years)</li>
      <li><b>σ</b> annualized volatility</li><li><b>r</b> continuous risk-free rate</li><li><b>q</b> continuous dividend yield</li>
      <li><b>N(·)</b> standard normal CDF</li>${state.type === 's' ? '<li><b>q<sub>i</sub></b> signed quantity of leg <i>i</i> (not the dividend yield)</li>' : ''}<li><b>n(·)</b> standard normal PDF</li><li><b>ν</b> vega, <b>Γ</b> gamma</li>
    </ul>
    ${scaleNote}${signNote}
    <p class="intuit">${g.why}</p>
    <p class="src">Source: <a href="https://en.wikipedia.org/wiki/Greeks_(finance)" target="_blank" rel="noopener">Greeks (finance), Wikipedia</a> · Hull, <i>Options, Futures, and Other Derivatives</i>, ch. 19. Every formula here was checked against finite differences.</p>`;
  }

  // ---------------- render loop ----------------
  let raf = null;
  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      render();
      save();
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
  // re-render on theme changes
  new MutationObserver(() => schedule()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => schedule());
  } catch (e) {}

  buildLegRows();
  syncControls();
  render();
}
