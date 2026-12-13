// Static definitions used by the UI: model inputs, Greeks, overlays and strategy presets.
// Nothing here touches the DOM. Text fields that end up in the page (def, tip, note, formula) are HTML.

const pctToValue = (pct) => pct / 100;
const valueToPct = (v) => v * 100;

/**
 * Model inputs, in sidebar order.
 * Sliders work in display units (days, %); `toValue` / `toSlider` convert to model units (years, decimals).
 * `init` is the starting slider position.
 */
const PARAMS = {
  S: { name: 'Spot', sym: 'S', min: 10, max: 300, step: 0.5, init: 100, fmt: (v) => v.toFixed(2) },
  K: { name: 'Strike', sym: 'K', min: 10, max: 300, step: 0.5, init: 100, fmt: (v) => v.toFixed(2) },
  T: {
    name: 'Time to expiry',
    sym: 'T',
    unit: 'years',
    min: 1,
    max: 1825,
    step: 1,
    init: 182,
    toValue: (days) => days / 365,
    toSlider: (v) => Math.round(v * 365),
    fmt: (v) => `${Math.round(v * 365)} d · ${v.toFixed(2)} y`,
  },
  sig: {
    name: 'Volatility',
    sym: 'σ',
    pct: true,
    min: 1,
    max: 150,
    step: 0.5,
    init: 20,
    toValue: pctToValue,
    toSlider: valueToPct,
    fmt: (v) => `${(v * 100).toFixed(1)}%`,
  },
  r: {
    name: 'Risk-free rate',
    sym: 'r',
    pct: true,
    min: -2,
    max: 15,
    step: 0.05,
    init: 4,
    toValue: pctToValue,
    toSlider: valueToPct,
    fmt: (v) => `${(v * 100).toFixed(2)}%`,
  },
  q: {
    name: 'Dividend yield',
    sym: 'q',
    pct: true,
    min: 0,
    max: 10,
    step: 0.05,
    init: 0,
    toValue: pctToValue,
    toSlider: valueToPct,
    fmt: (v) => `${(v * 100).toFixed(2)}%`,
  },
};
const PKEYS = Object.keys(PARAMS);

/**
 * Overlay families for the Curve view: five values of one more input.
 * The middle value (index 2) is always the current one; it is drawn thick.
 */
const OVERLAYS = {
  S: (v) => [0.8, 0.9, 1, 1.1, 1.2].map((m) => v * m),
  K: (v) => [0.8, 0.9, 1, 1.1, 1.2].map((m) => v * m),
  T: (v) => [0.25, 0.5, 1, 1.5, 2].map((m) => v * m),
  sig: (v) => [0.5, 0.75, 1, 1.5, 2].map((m) => v * m),
  r: (v) => [-0.02, -0.01, 0, 0.01, 0.02].map((d) => v + d),
  q: (v) => [-0.02, -0.01, 0, 0.01, 0.02].map((d) => Math.max(0, v + d)),
};

/**
 * The Greeks, in table order. Keys match the objects returned by bsm().
 *   deriv      derivative notation shown next to the name
 *   scale      factor from the raw formula to trader units; scaleLabel says the same in words
 *   unit       unit in trader units; rawUnit is the unit of the raw formula
 *   formula    HTML; `both` when calls and puts share it, else `call` and `put`
 *   tip        something to try in the app
 */
const GREEKS = [
  {
    key: 'price',
    name: 'Price',
    deriv: 'V',
    scale: 1,
    unit: '$',
    rawUnit: '$',
    def: 'Option premium: what the option is worth today.',
    formula: {
      call: '<i>C</i> = <i>S</i>e<sup>−<i>qT</i></sup><i>N</i>(<i>d</i><sub>1</sub>) − <i>K</i>e<sup>−<i>rT</i></sup><i>N</i>(<i>d</i><sub>2</sub>)',
      put: '<i>P</i> = <i>K</i>e<sup>−<i>rT</i></sup><i>N</i>(−<i>d</i><sub>2</sub>) − <i>S</i>e<sup>−<i>qT</i></sup><i>N</i>(−<i>d</i><sub>1</sub>)',
    },
    tip: 'Set the X-axis to Volatility σ: calls and puts both gain value from volatility. Then set it to Time to expiry T with a high rate <i>r</i>: a deep in-the-money European put can be worth less with more time.',
  },
  {
    key: 'delta',
    name: 'Delta',
    deriv: '∂V/∂S',
    scale: 1,
    unit: 'per $1 S',
    rawUnit: 'per $1 S',
    def: 'Price change per $1 move in spot; also the number of shares that hedge one option.',
    formula: {
      call: 'Δ<sub>C</sub> = e<sup>−<i>qT</i></sup><i>N</i>(<i>d</i><sub>1</sub>)',
      put: 'Δ<sub>P</sub> = −e<sup>−<i>qT</i></sup><i>N</i>(−<i>d</i><sub>1</sub>)',
    },
    tip: 'With the X-axis on Spot S, press Play time decay: the S-shaped curve sharpens into a step at the strike as expiry nears.',
  },
  {
    key: 'gamma',
    name: 'Gamma',
    deriv: '∂²V/∂S²',
    scale: 1,
    unit: 'Δ per $1 S',
    rawUnit: 'Δ per $1 S',
    def: 'Change in delta per $1 move in spot. Same for calls and puts.',
    formula: { both: 'Γ = e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>) / (<i>Sσ</i>√<i>T</i>)' },
    tip: 'Short-dated at-the-money gamma explodes: put Spot S on the X-axis, leave Freeze y-axis off and press Play time decay.',
  },
  {
    key: 'vega',
    name: 'Vega',
    deriv: '∂V/∂σ',
    scale: 0.01,
    scaleLabel: '1/100',
    unit: 'per 1 vol pt',
    rawUnit: 'per 1.00 σ',
    def: 'Price change per 1 volatility point. Same for calls and puts.',
    formula: { both: 'ν = <i>S</i>e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>)√<i>T</i>' },
    tip: 'The opposite of gamma in time: vega grows with √<i>T</i>, so long-dated options carry the most vega. Put Time to expiry T on the X-axis.',
  },
  {
    key: 'theta',
    name: 'Theta',
    deriv: '∂V/∂t',
    scale: 1 / 365,
    scaleLabel: '1/365',
    unit: 'per day',
    rawUnit: 'per year',
    def: 'Price change per day that passes, all else fixed.',
    formula: {
      call: 'Θ<sub>C</sub> = −<i>S</i>e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>)<i>σ</i>/(2√<i>T</i>) − <i>rK</i>e<sup>−<i>rT</i></sup><i>N</i>(<i>d</i><sub>2</sub>) + <i>qS</i>e<sup>−<i>qT</i></sup><i>N</i>(<i>d</i><sub>1</sub>)',
      put: 'Θ<sub>P</sub> = −<i>S</i>e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>)<i>σ</i>/(2√<i>T</i>) + <i>rK</i>e<sup>−<i>rT</i></sup><i>N</i>(−<i>d</i><sub>2</sub>) − <i>qS</i>e<sup>−<i>qT</i></sup><i>N</i>(−<i>d</i><sub>1</sub>)',
    },
    tip: 'Pick Put, set <i>r</i> to 8% and put Spot S on the X-axis: deep in-the-money put theta turns positive, because the <i>rK</i>e<sup>−<i>rT</i></sup><i>N</i>(−<i>d</i><sub>2</sub>) term wins.',
  },
  {
    key: 'rho',
    name: 'Rho',
    deriv: '∂V/∂r',
    scale: 0.01,
    scaleLabel: '1/100',
    unit: 'per 1% r',
    rawUnit: 'per 1.00 r',
    def: 'Price change per 1 percentage-point rise in the risk-free rate.',
    formula: {
      call: 'ρ<sub>C</sub> = <i>KT</i>e<sup>−<i>rT</i></sup><i>N</i>(<i>d</i><sub>2</sub>)',
      put: 'ρ<sub>P</sub> = −<i>KT</i>e<sup>−<i>rT</i></sup><i>N</i>(−<i>d</i><sub>2</sub>)',
    },
    tip: 'Rho scales with <i>T</i>: it barely matters for 1-month options and dominates long-dated ones. Put Time to expiry T on the X-axis.',
  },
  {
    key: 'epsilon',
    name: 'Epsilon (Psi)',
    deriv: '∂V/∂q',
    scale: 0.01,
    scaleLabel: '1/100',
    unit: 'per 1% q',
    rawUnit: 'per 1.00 q',
    def: 'Price change per 1 percentage-point rise in the dividend yield.',
    formula: {
      call: 'ψ<sub>C</sub> = −<i>ST</i>e<sup>−<i>qT</i></sup><i>N</i>(<i>d</i><sub>1</sub>)',
      put: 'ψ<sub>P</sub> = <i>ST</i>e<sup>−<i>qT</i></sup><i>N</i>(−<i>d</i><sub>1</sub>)',
    },
    tip: 'The mirror image of rho: a higher dividend yield lowers the forward price, which hurts calls and helps puts. Pick Call & Put to see both.',
  },
  {
    key: 'vanna',
    name: 'Vanna',
    deriv: '∂²V/∂S∂σ',
    scale: 0.01,
    scaleLabel: '1/100',
    unit: 'Δ per 1 vol pt',
    rawUnit: 'Δ per 1.00 σ',
    def: 'Change in delta per 1 vol point; equivalently, change in vega per $1 move in spot.',
    formula: {
      both: 'Vanna = −e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>) <i>d</i><sub>2</sub> / <i>σ</i>',
    },
    tip: 'Put Spot S on the X-axis: the sign flips where <i>d</i><sub>2</sub> = 0, near the strike. Positive below it (out-of-the-money calls), negative above it.',
  },
  {
    key: 'charm',
    name: 'Charm',
    deriv: '∂Δ/∂t',
    scale: 1 / 365,
    scaleLabel: '1/365',
    unit: 'Δ per day',
    rawUnit: 'Δ per year',
    def: 'Delta drift per day with spot unchanged ("delta bleed").',
    formula: {
      call: 'Charm<sub>C</sub> = <i>q</i>e<sup>−<i>qT</i></sup><i>N</i>(<i>d</i><sub>1</sub>) − e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>) · [2(<i>r</i>−<i>q</i>)<i>T</i> − <i>d</i><sub>2</sub><i>σ</i>√<i>T</i>] / (2<i>Tσ</i>√<i>T</i>)',
      put: 'Charm<sub>P</sub> = −<i>q</i>e<sup>−<i>qT</i></sup><i>N</i>(−<i>d</i><sub>1</sub>) − e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>) · [2(<i>r</i>−<i>q</i>)<i>T</i> − <i>d</i><sub>2</sub><i>σ</i>√<i>T</i>] / (2<i>Tσ</i>√<i>T</i>)',
    },
    tip: 'Out-of-the-money deltas drift toward 0 and in-the-money deltas toward ±1 as time passes. The drift grows near expiry: press Play time decay.',
  },
  {
    key: 'vomma',
    name: 'Vomma (Volga)',
    deriv: '∂²V/∂σ²',
    scale: 1e-4,
    scaleLabel: '1/10,000',
    unit: 'vega per 1 vol pt',
    rawUnit: 'vega per 1.00 σ',
    def: 'Change in vega per 1 vol point: the convexity of price in volatility.',
    formula: { both: 'Vomma = ν · <i>d</i><sub>1</sub><i>d</i><sub>2</sub> / <i>σ</i>' },
    tip: 'Put Spot S on the X-axis: near zero at the money, positive in the wings. This is one reason out-of-the-money options carry a vol-of-vol premium.',
  },
  {
    key: 'veta',
    name: 'Veta',
    deriv: '∂ν/∂t',
    scale: 1e-2 / 365,
    scaleLabel: '1/(100 × 365)',
    unit: 'vega per day',
    rawUnit: 'vega per year',
    def: 'Change in vega (per 1 vol point) per day that passes.',
    formula: {
      both: 'Veta = <i>S</i>e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>)√<i>T</i> · [<i>q</i> + (<i>r</i>−<i>q</i>)<i>d</i><sub>1</sub>/(<i>σ</i>√<i>T</i>) − (1 + <i>d</i><sub>1</sub><i>d</i><sub>2</sub>)/(2<i>T</i>)]',
    },
    tip: 'Usually negative: vega bleeds away with time, fastest for short-dated at-the-money options.',
    note: 'Sign: shown as ∂/∂<i>t</i> (calendar time passing), like theta and charm. Wikipedia writes veta as ∂/∂<i>τ</i> (<i>τ</i> = time to expiry), which flips the sign. The version here is checked against finite differences in test/.',
  },
  {
    key: 'speed',
    name: 'Speed',
    deriv: '∂³V/∂S³',
    scale: 1,
    unit: 'Γ per $1 S',
    rawUnit: 'Γ per $1 S',
    def: 'Change in gamma per $1 move in spot.',
    formula: { both: 'Speed = −(Γ / <i>S</i>) · [<i>d</i><sub>1</sub>/(<i>σ</i>√<i>T</i>) + 1]' },
    tip: 'Zero near the gamma peak, positive below it and negative above it. Compare it with Gamma, both with Spot S on the X-axis.',
  },
  {
    key: 'zomma',
    name: 'Zomma',
    deriv: '∂Γ/∂σ',
    scale: 0.01,
    scaleLabel: '1/100',
    unit: 'Γ per 1 vol pt',
    rawUnit: 'Γ per 1.00 σ',
    def: 'Change in gamma per 1 vol point.',
    formula: { both: 'Zomma = Γ · (<i>d</i><sub>1</sub><i>d</i><sub>2</sub> − 1) / <i>σ</i>' },
    tip: 'Higher volatility flattens gamma: at-the-money gamma falls and wing gamma rises.',
  },
  {
    key: 'color',
    name: 'Color',
    deriv: '∂Γ/∂t',
    scale: 1 / 365,
    scaleLabel: '1/365',
    unit: 'Γ per day',
    rawUnit: 'Γ per year',
    def: 'Change in gamma per day that passes.',
    formula: {
      both: 'Color = e<sup>−<i>qT</i></sup><i>n</i>(<i>d</i><sub>1</sub>) / (2<i>STσ</i>√<i>T</i>) · [2<i>qT</i> + 1 + (2(<i>r</i>−<i>q</i>)<i>T</i> − <i>d</i><sub>2</sub><i>σ</i>√<i>T</i>) <i>d</i><sub>1</sub>/(<i>σ</i>√<i>T</i>)]',
    },
    tip: 'At-the-money gamma rises each day toward expiry; the far wings lose gamma.',
    note: 'Sign: shown as ∂/∂<i>t</i> (calendar time passing), like theta and charm. Wikipedia writes color as ∂/∂<i>τ</i> (<i>τ</i> = time to expiry), which flips the sign. The version here is checked against finite differences in test/.',
  },
  {
    key: 'ultima',
    name: 'Ultima',
    deriv: '∂³V/∂σ³',
    scale: 1e-6,
    scaleLabel: '1/1,000,000',
    unit: 'vomma per 1 vol pt',
    rawUnit: 'vomma per 1.00 σ',
    def: 'Change in vomma per 1 vol point.',
    formula: {
      both: 'Ultima = −(ν / <i>σ</i>²) · [<i>d</i><sub>1</sub><i>d</i><sub>2</sub>(1 − <i>d</i><sub>1</sub><i>d</i><sub>2</sub>) + <i>d</i><sub>1</sub>² + <i>d</i><sub>2</sub>²]',
    },
    tip: 'Third-order sensitivity to volatility; mainly of interest to vol-of-vol traders.',
  },
  {
    key: 'dualDelta',
    name: 'Dual Delta',
    deriv: '∂V/∂K',
    scale: 1,
    unit: 'per $1 K',
    rawUnit: 'per $1 K',
    def: 'Price change per $1 change in strike. For a call, minus the dual delta is e<sup>−<i>rT</i></sup> × the risk-neutral probability that <i>S</i><sub><i>T</i></sub> &gt; <i>K</i>.',
    formula: {
      call: '∂<i>C</i>/∂<i>K</i> = −e<sup>−<i>rT</i></sup><i>N</i>(<i>d</i><sub>2</sub>)',
      put: '∂<i>P</i>/∂<i>K</i> = e<sup>−<i>rT</i></sup><i>N</i>(−<i>d</i><sub>2</sub>)',
    },
    tip: 'Put Strike K on the X-axis: for a call the curve is minus the discounted risk-neutral probability of finishing in the money.',
  },
  {
    key: 'dualGamma',
    name: 'Dual Gamma',
    deriv: '∂²V/∂K²',
    scale: 1,
    unit: 'dual Δ per $1 K',
    rawUnit: 'dual Δ per $1 K',
    def: 'Second derivative in strike: the discounted risk-neutral density of <i>S</i><sub><i>T</i></sub> at <i>K</i> (Breeden–Litzenberger).',
    formula: {
      both: '∂²<i>V</i>/∂<i>K</i>² = e<sup>−<i>rT</i></sup><i>n</i>(<i>d</i><sub>2</sub>) / (<i>Kσ</i>√<i>T</i>)',
    },
    tip: 'Put Strike K on the X-axis: the curve is the lognormal density of <i>S</i><sub><i>T</i></sub>. Raise σ or <i>T</i> and watch it spread.',
  },
];
const GREEK = Object.fromEntries(GREEKS.map((g) => [g.key, g]));

/* ---------------- strategy presets ---------------- */

/** One leg. type: 'c' call, 'p' put, 's' stock. qty > 0 buys, < 0 sells. Stock legs ignore K and days. */
const leg = (type, qty, K, days) => ({ type, qty, K, days });
const stock = (qty) => ({ type: 's', qty });

/** Each preset builds its legs around spot S with front expiry D days. */
const PRESETS = {
  longCall: {
    name: 'Long call',
    desc: 'Buy one call. Profits if spot rises above strike + premium; the most you can lose is the premium.',
    legs: (S, D) => [leg('c', 1, S, D)],
  },
  longPut: {
    name: 'Long put',
    desc: 'Buy one put. Profits if spot falls below strike − premium; the most you can lose is the premium.',
    legs: (S, D) => [leg('p', 1, S, D)],
  },
  coveredCall: {
    name: 'Covered call',
    desc: 'Own the stock and sell an out-of-the-money call. Collects premium but caps the upside at the call strike.',
    legs: (S, D) => [stock(1), leg('c', -1, S * 1.05, D)],
  },
  protPut: {
    name: 'Protective put',
    desc: 'Own the stock and buy an out-of-the-money put: insurance that caps the loss below the put strike.',
    legs: (S, D) => [stock(1), leg('p', 1, S * 0.95, D)],
  },
  collar: {
    name: 'Collar',
    desc: 'Own the stock, buy a put below and sell a call above. The call premium pays for the put; gains and losses are both capped.',
    legs: (S, D) => [stock(1), leg('p', 1, S * 0.95, D), leg('c', -1, S * 1.05, D)],
  },
  bullCall: {
    name: 'Bull call spread',
    desc: 'Buy a call and sell a higher-strike call. A cheaper bet on a moderate rise; profit and loss are both capped.',
    legs: (S, D) => [leg('c', 1, S, D), leg('c', -1, S * 1.1, D)],
  },
  bearPut: {
    name: 'Bear put spread',
    desc: 'Buy a put and sell a lower-strike put. A cheaper bet on a moderate fall; profit and loss are both capped.',
    legs: (S, D) => [leg('p', 1, S, D), leg('p', -1, S * 0.9, D)],
  },
  straddle: {
    name: 'Long straddle',
    desc: 'Buy a call and a put at the same strike. Profits from a large move either way; loses if spot stays near the strike.',
    legs: (S, D) => [leg('c', 1, S, D), leg('p', 1, S, D)],
  },
  shortStraddle: {
    name: 'Short straddle',
    desc: 'Sell a call and a put at the same strike. Keeps the premium if spot stays near the strike; losses can be very large on a big move.',
    legs: (S, D) => [leg('c', -1, S, D), leg('p', -1, S, D)],
  },
  strangle: {
    name: 'Long strangle',
    desc: 'Buy an out-of-the-money call and an out-of-the-money put. Cheaper than a straddle, but needs a bigger move to profit.',
    legs: (S, D) => [leg('c', 1, S * 1.05, D), leg('p', 1, S * 0.95, D)],
  },
  butterfly: {
    name: 'Long call butterfly',
    desc: 'Buy one low-strike and one high-strike call, sell two at the middle strike. Profits most if spot ends at the middle; small, capped risk.',
    legs: (S, D) => [leg('c', 1, S * 0.9, D), leg('c', -2, S, D), leg('c', 1, S * 1.1, D)],
  },
  condor: {
    name: 'Short iron condor',
    desc: 'Sell an out-of-the-money put spread and call spread. Keeps the premium if spot stays between the short strikes; the long wings cap the loss.',
    legs: (S, D) => [
      leg('p', 1, S * 0.9, D),
      leg('p', -1, S * 0.95, D),
      leg('c', -1, S * 1.05, D),
      leg('c', 1, S * 1.1, D),
    ],
  },
  calendar: {
    name: 'Call calendar spread',
    desc: 'Sell a near-dated call and buy a later-dated call at the same strike. Profits if spot stays near the strike while the near leg decays faster.',
    legs: (S, D) => [leg('c', -1, S, D), leg('c', 1, S, D * 2)],
  },
  riskRev: {
    name: 'Risk reversal',
    desc: 'Buy an out-of-the-money call and sell an out-of-the-money put. Behaves like owning the stock away from the strikes, for little upfront cost.',
    legs: (S, D) => [leg('c', 1, S * 1.05, D), leg('p', -1, S * 0.95, D)],
  },
  ratio: {
    name: '1×2 call ratio spread',
    desc: 'Buy one call and sell two higher-strike calls. Profits from a moderate rise to the short strike; the loss is unlimited if spot rises far beyond it.',
    legs: (S, D) => [leg('c', 1, S, D), leg('c', -2, S * 1.1, D)],
  },
  custom: {
    name: 'Custom',
    desc: 'Your own combination of legs. Pick a preset above to start from a known strategy.',
    legs: null,
  },
};
