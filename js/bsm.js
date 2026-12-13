// Black-Scholes-Merton engine with continuous dividend yield q.
// Pure math: no DOM. Loaded by index.html as a classic script, and by test/ through module.exports.

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal PDF n(x). */
function npdf(x) {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

// Coefficients of the Chebyshev fit for erfc in Numerical Recipes ("erfcc"), lowest power first.
// Fractional error below 1.2e-7 everywhere.
const ERFC_COEFS = [
  -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587,
  -0.82215223, 0.17087277,
];

/** Standard normal CDF N(x), via N(x) = erfc(-x / sqrt 2) / 2. */
function ncdf(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * z);
  let poly = 0;
  for (let i = ERFC_COEFS.length - 1; i >= 0; i--) poly = poly * t + ERFC_COEFS[i];
  const erfc = t * Math.exp(-z * z + poly);
  return x >= 0 ? 1 - 0.5 * erfc : 0.5 * erfc;
}

// Acklam's rational approximation of the inverse normal CDF (relative error about 1e-9).
const INV_A = [
  -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
  2.506628277459239,
];
const INV_B = [
  -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572,
];
const INV_C = [
  -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
  2.938163982698783,
];
const INV_D = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];

/** Polynomial with coefficients highest power first. */
function horner(coefs, x) {
  return coefs.reduce((acc, c) => acc * x + c, 0);
}

/** Inverse standard normal CDF: the x with N(x) = p, for 0 < p < 1 (NaN otherwise). */
function ncdfInv(p) {
  if (!(p > 0 && p < 1)) return NaN;
  const tail = 0.02425;
  let x;
  if (p < tail || p > 1 - tail) {
    const u = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p)));
    x = horner(INV_C, u) / (horner(INV_D, u) * u + 1);
    if (p > 1 - tail) x = -x;
  } else {
    const u = p - 0.5;
    const w = u * u;
    x = (horner(INV_A, w) * u) / (horner(INV_B, w) * w + 1);
  }
  // two Newton steps against ncdf, so that ncdf(ncdfInv(p)) matches p as closely as ncdf allows
  for (let i = 0; i < 2; i++) x -= (ncdf(x) - p) / npdf(x);
  return x;
}

/**
 * Strike whose BSM spot delta (∂V/∂S) equals `delta`, all other inputs fixed.
 * Calls need 0 < delta < e^(−qT), puts −e^(−qT) < delta < 0; otherwise no strike reaches it and this returns NaN.
 * From Δ_C = e^(−qT) N(d1) and Δ_P = −e^(−qT) N(−d1), then solving d1 for K.
 */
function strikeForDelta(p, type, delta) {
  const T = Math.max(p.T, 1e-6);
  const s = Math.max(p.sig, 1e-6);
  const z = ncdfInv((type === 'c' ? delta : -delta) * Math.exp(p.q * T)); // N(d1) for calls, N(−d1) for puts
  const d1 = type === 'c' ? z : -z;
  return p.S * Math.exp(-d1 * s * Math.sqrt(T) + (p.r - p.q + 0.5 * s * s) * T);
}

/**
 * All Greeks for a call and a put.
 * @param {{S:number, K:number, T:number, sig:number, r:number, q:number}} p  T in years; sig, r, q as decimals
 * @returns {{c: object, p: object, d1: number, d2: number}}  raw (unscaled) values, keyed like GREEKS in meta.js
 */
function bsm(p) {
  // clamp so the formulas stay finite at the edges of the sliders
  const S = Math.max(p.S, 1e-8);
  const K = Math.max(p.K, 1e-8);
  const T = Math.max(p.T, 1e-6);
  const s = Math.max(p.sig, 1e-6);
  const { r, q } = p;

  const sT = Math.sqrt(T);
  const vs = s * sT; // sigma * sqrt(T)
  const d1 = (Math.log(S / K) + (r - q + 0.5 * s * s) * T) / vs;
  const d2 = d1 - vs;
  const eq = Math.exp(-q * T); // dividend discount
  const er = Math.exp(-r * T); // rate discount
  const Nd1 = ncdf(d1);
  const Nd2 = ncdf(d2);
  const Nm1 = ncdf(-d1);
  const Nm2 = ncdf(-d2);
  const nd1 = npdf(d1);
  const nd2 = npdf(d2);

  // same for calls and puts
  const gamma = (eq * nd1) / (S * vs);
  const vega = S * eq * nd1 * sT;
  const vanna = (-eq * nd1 * d2) / s;
  const vomma = (vega * d1 * d2) / s;
  const veta = S * eq * nd1 * sT * (q + ((r - q) * d1) / vs - (1 + d1 * d2) / (2 * T));
  const speed = (-gamma / S) * (d1 / vs + 1);
  const zomma = (gamma * (d1 * d2 - 1)) / s;
  const color = ((eq * nd1) / (2 * S * T * vs)) * (2 * q * T + 1 + ((2 * (r - q) * T - d2 * vs) / vs) * d1);
  const ultima = (-vega / (s * s)) * (d1 * d2 * (1 - d1 * d2) + d1 * d1 + d2 * d2);
  const dualGamma = (er * nd2) / (K * vs);
  // shared terms of theta and charm
  const thetaCommon = (-S * eq * nd1 * s) / (2 * sT);
  const charmCommon = (eq * nd1 * (2 * (r - q) * T - d2 * vs)) / (2 * T * vs);

  const call = {
    price: S * eq * Nd1 - K * er * Nd2,
    delta: eq * Nd1,
    gamma,
    vega,
    theta: thetaCommon - r * K * er * Nd2 + q * S * eq * Nd1,
    rho: K * T * er * Nd2,
    epsilon: -S * T * eq * Nd1,
    vanna,
    charm: q * eq * Nd1 - charmCommon,
    vomma,
    veta,
    speed,
    zomma,
    color,
    ultima,
    dualDelta: -er * Nd2,
    dualGamma,
  };
  const put = {
    price: K * er * Nm2 - S * eq * Nm1,
    delta: -eq * Nm1,
    gamma,
    vega,
    theta: thetaCommon + r * K * er * Nm2 - q * S * eq * Nm1,
    rho: -K * T * er * Nm2,
    epsilon: S * T * eq * Nm1,
    vanna,
    charm: -q * eq * Nm1 - charmCommon,
    vomma,
    veta,
    speed,
    zomma,
    color,
    ultima,
    dualDelta: er * Nm2,
    dualGamma,
  };
  return { c: call, p: put, d1, d2 };
}

if (typeof module !== 'undefined') module.exports = { bsm, ncdf, ncdfInv, npdf, strikeForDelta };
