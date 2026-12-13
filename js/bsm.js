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

if (typeof module !== 'undefined') module.exports = { bsm, ncdf, npdf };
