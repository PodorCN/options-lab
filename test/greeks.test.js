// Checks every closed-form Greek in js/bsm.js against a central finite difference
// of a lower-order one, for calls and puts, over a spread of inputs.
// Run with: node --test

const test = require('node:test');
const assert = require('node:assert/strict');
const { bsm, ncdf } = require('../js/bsm.js');

const CASES = [
  { S: 100, K: 100, T: 0.5, sig: 0.2, r: 0.04, q: 0 }, // at the money
  { S: 80, K: 100, T: 1, sig: 0.35, r: 0.03, q: 0.02 }, // out of the money call, with dividends
  { S: 130, K: 100, T: 0.25, sig: 0.25, r: 0.08, q: 0.01 }, // deep in the money call, high rate
  { S: 100, K: 110, T: 3, sig: 0.15, r: -0.01, q: 0.03 }, // long-dated, negative rate
  { S: 95, K: 100, T: 0.05, sig: 0.6, r: 0.05, q: 0 }, // short-dated, high vol
];

// [greek, lower-order greek it is the derivative of, input to bump, sign]
// Sign -1 for the calendar-time Greeks: ∂/∂t = −∂/∂T.
const RELATIONS = [
  ['delta', 'price', 'S', 1],
  ['gamma', 'delta', 'S', 1],
  ['speed', 'gamma', 'S', 1],
  ['vega', 'price', 'sig', 1],
  ['vanna', 'delta', 'sig', 1],
  ['vomma', 'vega', 'sig', 1],
  ['ultima', 'vomma', 'sig', 1],
  ['zomma', 'gamma', 'sig', 1],
  ['theta', 'price', 'T', -1],
  ['charm', 'delta', 'T', -1],
  ['veta', 'vega', 'T', -1],
  ['color', 'gamma', 'T', -1],
  ['rho', 'price', 'r', 1],
  ['epsilon', 'price', 'q', 1],
  ['dualDelta', 'price', 'K', 1],
  ['dualGamma', 'dualDelta', 'K', 1],
];

/** Central difference of `of` with respect to input `by`, with a step relative to the input. */
function finiteDiff(p, type, of, by) {
  const h = Math.max(Math.abs(p[by]), 1) * 1e-5;
  const up = bsm({ ...p, [by]: p[by] + h })[type][of];
  const down = bsm({ ...p, [by]: p[by] - h })[type][of];
  return (up - down) / (2 * h);
}

for (const [greek, of, by, sign] of RELATIONS) {
  test(`${greek} = ${sign < 0 ? '−' : ''}∂${of}/∂${by}`, () => {
    for (const p of CASES) {
      for (const type of ['c', 'p']) {
        const exact = bsm(p)[type][greek];
        const approx = sign * finiteDiff(p, type, of, by);
        const tol = 1e-4 * Math.max(1, Math.abs(exact));
        assert.ok(
          Math.abs(exact - approx) <= tol,
          `${type} ${greek} at ${JSON.stringify(p)}: formula ${exact}, finite difference ${approx}`,
        );
      }
    }
  });
}

test('put-call parity: C − P = S e^(−qT) − K e^(−rT)', () => {
  for (const p of CASES) {
    const { c, p: put } = bsm(p);
    const parity = p.S * Math.exp(-p.q * p.T) - p.K * Math.exp(-p.r * p.T);
    assert.ok(Math.abs(c.price - put.price - parity) < 1e-9);
  }
});

test('normal CDF matches known values', () => {
  const known = [
    [0, 0.5],
    [1, 0.8413447460685429],
    [-1.96, 0.024997895148220435],
    [3, 0.9986501019683699],
  ];
  for (const [x, want] of known)
    assert.ok(Math.abs(ncdf(x) - want) < 2e-7, `N(${x}) = ${ncdf(x)}, want ${want}`);
});
