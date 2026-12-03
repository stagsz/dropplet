// Reference tests for www/calc.js. Expected values come from published sources, not from the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const PK = createRequire(import.meta.url)("../www/calc.js");
const near = (got, want, relTol, msg) =>
  assert.ok(Math.abs(got - want) <= Math.abs(want) * relTol, `${msg}: got ${got}, want ${want} ±${relTol * 100}%`);
const mod = id => PK.modules.find(m => m.id === id);
const kpi = (r, label) => parseFloat(r.kpis.find(k => k[0] === label)[1]);

// IAPWS-IF97 Table 35 verification values (saturation pressure, MPa)
test("water vapour pressure matches IAPWS-IF97 check values", () => {
  near(PK.waterVapourPressure(300 - 273.15), 0.353658941e-2 * 1000, 1e-6, "300 K");
  near(PK.waterVapourPressure(500 - 273.15), 0.263889776e1 * 1000, 1e-6, "500 K");
  near(PK.waterVapourPressure(600 - 273.15), 0.123443146e2 * 1000, 1e-6, "600 K");
  near(PK.waterVapourPressure(100), 101.418, 1e-3, "100 °C");
});

// Colebrook-White solved independently by fixed-point iteration
function colebrook(Re, rr) {
  let x = 0.02;
  for (let i = 0; i < 100; i++) x = Math.pow(-2 * Math.log10(rr / 3.7 + 2.51 / (Re * Math.sqrt(x))), -2);
  return x;
}
test("turbulent friction factor matches Colebrook-White within 0.1%", () => {
  for (const [Re, rr] of [[1e4, 0], [1.725e5, 4.4e-4], [1e6, 1e-3], [1e7, 1e-5], [5e3, 0.01]])
    near(PK.frictionFactor(Re, rr, 1), colebrook(Re, rr), 1e-3, `Re=${Re} e/D=${rr}`);
});
test("laminar friction factor is 64/Re", () => near(PK.frictionFactor(1000, 1e-4, 1), 0.064, 1e-12, "Re=1000"));
test("transitional flow is flagged", () => {
  const r = mod("line").calc({ phase: "Liquid", Q: 0.2, D: 25, L: 10, rho: 998, mu: 1, eps: 0.045 });
  assert.ok(r.flags.some(f => /transition/i.test(f[1])), "expected transitional-flow flag at Re≈2800");
});

test("air density at 0 °C, 1 atm is 1.293 kg/m3", () =>
  near(kpi(mod("gas").calc({ P: 101.325, T: 0, MW: 28.96, Z: 1, Qn: 1000 }), "Density"), 1.2923, 1e-3, "air"));

test("pump hydraulic power = rho·g·Q·H", () => {
  const r = mod("pump").calc({ Q: 36, rho: 1000, Ps: 101.325, Pd: 101.325, zs: 0, zd: 10, hs: 0, hd: 0, T: 20, Pv: 0, eta: 100 });
  near(kpi(r, "Differential head"), 10, 1e-6, "head");
  near(kpi(r, "Hydraulic power"), 1000 * 9.80665 * 0.01 * 10 / 1000, 1e-2, "power");
});

test("Souders-Brown velocity", () =>
  near(kpi(mod("vsep").calc({ Qg: 3000, rhog: 5, Ql: 10, rhol: 850, K: 0.07, tr: 5 }), "Max gas velocity"), 0.07 * 13, 1e-2, "vmax"));

test("tank geometry closes: pi/4·D²·H = gross volume", () => {
  const r = mod("tank").calc({ V: 100, HD: 1.2, fb: 10, dead: 5, rho: 1000 });
  const D = kpi(r, "Diameter"), H = kpi(r, "Height");
  near(Math.PI / 4 * D * D * H, 100 / 0.85, 1e-2, "volume");
});
