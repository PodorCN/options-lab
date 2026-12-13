# Options Lab: Black-Scholes Greeks

Interactive Black-Scholes-Merton explorer. Static page, no build step.

**Live:** https://podorcn.github.io/options-lab/

## How to use

The sidebar works top to bottom:

1. **Position**: what is being priced.
   - **Call** or **Put**: one European option.
   - **Call & Put**: both, drawn together to compare.
   - **Strategy**: several legs held together (see below).
2. **What to plot**: the Greek, and which input goes on the X-axis. Only the controls that apply to the current view are shown.
3. **Inputs**: the sliders for spot S, strike K, time to expiry T, volatility σ, rate r and dividend yield q. **Play time decay** runs T down to one day.
   **Set strike by delta** solves for the strike K that gives a call or put a chosen delta (BSM spot delta, ∂V/∂S) and shows that option's price.

The tabs above the chart pick the view:

| View           | Shows                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Curve**      | One Greek against the X-axis input. **Overlay** adds four more curves, each with a different value of one more input. |
| **Surface 3D** | One Greek over two inputs (X-axis and Y-axis).                                                                        |
| **Heatmap**    | The same surface seen from above.                                                                                     |
| **All Greeks** | Every Greek against the X-axis input. Click a panel to open it in Curve.                                              |

The table under the chart lists every Greek at the current inputs; click a row to plot it. The card next to it shows that Greek's formula, its variables and something to try.

### Strategy mode

1. Pick a **strategy** in the sidebar, under Position, (spreads, straddle, strangle, butterfly, iron condor, calendar, collar, risk reversal, ratio, …) or build your own with **+ Add leg**. Each preset has a one-line description.
2. Edit each leg's type (call, put or stock), quantity (+ buy, − sell), strike and days to expiry. To pick a strike by delta, type the delta (0.25 or 25) in the leg's **Delta** column and press Enter.
3. **Show payoff** plots the position value against spot: today (solid), at expiry (dotted) and today's cost (flat line), with the break-evens marked. Every other Greek is the sum over legs of quantity × that leg's Greek; the table breaks it down by leg.

The S, σ, r and q sliders apply to every leg. The T slider sets the earliest leg's expiry, and later legs keep their gap in days.

## Model

Black-Scholes-Merton with continuous dividend yield q. Formulas follow Hull, _Options, Futures, and Other Derivatives_, and Wikipedia's _Greeks (finance)_. Theta, charm, veta and color use calendar-time decay (∂/∂t = −∂/∂T).

Trader units (on by default) scale the raw formulas to per day, per 1 vol point and per 1 percentage point of rate or yield.

## Development

| Path                  | Contents                                                                   |
| --------------------- | -------------------------------------------------------------------------- |
| `index.html`          | Page markup                                                                |
| `css/style.css`       | Styles; design tokens (colors, font sizes, radii) at the top               |
| `js/bsm.js`           | Black-Scholes-Merton engine (pure math)                                    |
| `js/meta.js`          | Inputs, Greeks (names, units, formulas, descriptions) and strategy presets |
| `js/app.js`           | UI and charts                                                              |
| `test/greeks.test.js` | Checks every Greek against finite differences, plus put-call parity        |

Open `index.html` in a browser to run it. Charts use [Plotly.js](https://plotly.com/javascript/) 2.35.2 from a CDN.

Tests (Node 18 or later):

```bash
node --test
```

Formatting:

```bash
npx prettier --write .
```

## License

MIT
