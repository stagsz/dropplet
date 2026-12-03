// Wet scrubber removal prediction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const PK = createRequire(import.meta.url)("../www/calc.js");
const scrub = PK.modules.find(m => m.id === "scrub");
const kpi = (r, l) => parseFloat(r.kpis.find(k => k[0] === l)[1]);
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= Math.abs(want) * tol, `${msg}: got ${got}, want ${want}`);

test("air viscosity at 20 °C is 1.81e-5 Pa·s (Sutherland)", () => near(PK.airViscosity(20), 1.813e-5, 1e-2, "mu"));
test("Cunningham slip factor for 1 µm at 20 °C, 1 atm ≈ 1.168", () => near(PK.cunningham(1e-6, 20, 101.325), 1.168, 1.5e-2, "C"));
test("Nukiyama-Tanasawa: water, 100 m/s throat, L/G 1 L/m3 → 78.4 µm", () =>
  near(PK.venturiDropSize(100, 1) * 1e6, 78.45, 1e-2, "dd"));

const ven = { type: "Venturi", pol: "Particulate", Q: 17000, T: 60, Cin: 2500, eff: 95, LG: 1.0, head: 35, etap: 71,
  u: 1.8, Hp: 3, dp: 6000, etaf: 78, hrs: 8000, price: 0.12, mu: 1.5, wprice: 1.5,
  vth: 100, d50: 1, sg: 1.0, rhop: 2000, fC: 0.25, HOG: 0.5, P: 101.325 };

test("Calvert grade penetration falls with particle size, throat velocity and L/G", () => {
  const pt = (d, vth, LG) => PK.calvertPenetration(d * 1e-6, vth, LG, 2000, 0.25, 60, 101.325);
  assert.ok(pt(0.3, 100, 1) > pt(1, 100, 1) && pt(1, 100, 1) > pt(3, 100, 1), "size");
  assert.ok(pt(1, 60, 1) > pt(1, 100, 1), "velocity");
  assert.ok(pt(1, 100, 0.5) > pt(1, 100, 1.5), "L/G");
  assert.ok(pt(0.01, 100, 1) > 0.9, "very fine particles mostly pass");
});

// Hand calculation (Calvert, f=0.25, rho_p=2000, 60 °C, 1 atm): mu=1.999e-5, lambda=0.0765 µm, C=1.192,
// dd=78.45 µm, Kpo=16.90, F=-0.1239, exponent=-1.768 -> Pt=0.171 -> 82.9 %
test("venturi grade efficiency for 1 µm matches hand calculation (82.9%)", () =>
  near(100 * (1 - PK.calvertPenetration(1e-6, 100, 1, 2000, 0.25, 60, 101.325)), 82.9, 1e-2, "eta"));

test("monodisperse (σg = 1) overall efficiency equals grade efficiency at d50", () => {
  const r = scrub.calc(ven), e = 100 * (1 - PK.calvertPenetration(1e-6, 100, 1, 2000, 0.25, 60, 101.325));
  near(kpi(r, "Predicted removal"), e, 1e-3, "overall vs grade");
});

test("wider distribution with same d50 changes the overall efficiency and stays in 0–100%", () => {
  const e1 = kpi(scrub.calc(ven), "Predicted removal"), e2 = kpi(scrub.calc({ ...ven, sg: 2.5 }), "Predicted removal");
  assert.ok(e2 !== e1 && e2 > 0 && e2 < 100, `${e1} vs ${e2}`);
});

test("packed bed soluble gas: η = 1 − exp(−Z/HOG)", () => {
  const r = scrub.calc({ ...ven, type: "Packed bed", pol: "Soluble gas", u: 1.8, LG: 2.5, dp: 1200 });
  near(kpi(r, "Predicted removal"), 100 * (1 - Math.exp(-3 / 0.5)), 1e-3, "eta");
});

test("predicted removal drives outlet loading", () => {
  const r = scrub.calc({ ...ven, type: "Packed bed", pol: "Soluble gas" }), e = kpi(r, "Predicted removal");
  near(kpi(r, "Outlet loading"), 2500 * (1 - e / 100), 2e-2, "Cout");
});

test("unmodelled combination falls back to the target and says so", () => {
  const r = scrub.calc({ ...ven, type: "Spray tower", pol: "Particulate", u: 1.8, LG: 2.5, dp: 1200 });
  assert.ok(r.flags.some(f => /not predicted/i.test(f[1])));
  near(kpi(r, "Outlet loading"), 125, 1e-2, "uses 95% target");
});
