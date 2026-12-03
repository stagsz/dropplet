// Isothermal compressible gas flow in the Line Sizing module.
// Reference: direct numerical integration of the 1-D isothermal momentum equation with friction and
// acceleration, dP/dx = -(f·G²·c²/(2·D·P)) / (1 - G²·c²/P²), c² = P/rho (constant), RK4 in 20 000 steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const PK = createRequire(import.meta.url)("../www/calc.js");
const line = PK.modules.find(m => m.id === "line");
const kpi = (r, l) => parseFloat(r.kpis.find(k => k[0] === l)[1]);
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= Math.abs(want) * tol, `${msg}: got ${got}, want ${want}`);

function integrate({ Q, D, L, rho, mu, eps, P1 }) {
  const Dm = D / 1000, A = Math.PI * Dm * Dm / 4, G = rho * Q / 3600 / A, c2 = P1 * 1000 / rho;
  const f = PK.frictionFactor(G * Dm / (mu / 1000), eps / 1000, Dm);
  const d = P => -(f * G * G * c2 / (2 * Dm * P)) / (1 - G * G * c2 / (P * P));
  let P = P1 * 1000; const n = 20000, h = L / n;
  for (let i = 0; i < n; i++) {
    const k1 = d(P), k2 = d(P + h * k1 / 2), k3 = d(P + h * k2 / 2), k4 = d(P + h * k3);
    P += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
  }
  return P / 1000;
}
const base = { phase: "Gas", Q: 1200, D: 102.3, L: 200, rho: 5, mu: 0.012, eps: 0.045, P1: 420 };

test("high pressure drop (~40% of inlet) matches numerical integration within 0.2%", () => {
  const r = line.calc(base), ref = integrate(base);
  assert.ok(ref < 0.7 * base.P1 && ref > 0.4 * base.P1, `case should be strongly compressible, ref P2=${ref}`);
  near(kpi(r, "Outlet pressure"), ref, 2e-3, "P2");
  near(kpi(r, "Pressure drop"), base.P1 - ref, 5e-3, "dP");
});

test("small pressure drop agrees with incompressible Darcy within 1%", () => {
  const v = { ...base, Q: 300, L: 20 }, r = line.calc(v);
  const Dm = v.D / 1000, u = v.Q / 3600 / (Math.PI * Dm * Dm / 4);
  const f = PK.frictionFactor(v.rho * u * Dm / (v.mu / 1000), v.eps / 1000, Dm);
  near(kpi(r, "Pressure drop"), f * v.L / Dm * v.rho * u * u / 2 / 1000, 1e-2, "dP");
});

test("choked line is flagged instead of returning a number", () => {
  const r = line.calc({ ...base, L: 5000 });
  assert.ok(r.flags.some(f => /choked/i.test(f[1])), "expected choked-flow flag");
  assert.equal(r.kpis.find(k => k[0] === "Outlet pressure")[1], "-");
});

test("liquid results unchanged", () => {
  const r = line.calc({ ...base, phase: "Liquid", Q: 50, rho: 998, mu: 1 });
  near(kpi(r, "Velocity"), 50 / 3600 / (Math.PI * 0.1023 ** 2 / 4), 1e-2, "u");
});

test("outlet rho·v² uses outlet density (rho1·P2/P1)", () => {
  const r = line.calc(base), P2 = kpi(r, "Outlet pressure"), u2 = kpi(r, "Outlet velocity");
  near(kpi(r, "rho·v² at outlet"), base.rho * P2 / base.P1 * u2 * u2, 1e-2, "rho2·u2²");
});
