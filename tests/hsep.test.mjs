// Horizontal separator: droplet settling + level bands (Arnold & Stewart / GPSA method).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const PK = createRequire(import.meta.url)("../www/calc.js");
const hsep = PK.modules.find(m => m.id === "hsep");
const kpi = (r, l) => parseFloat(r.kpis.find(k => k[0] === l)[1]);
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= Math.abs(want) * tol, `${msg}: got ${got}, want ${want}`);
// Independent circular-segment area (liquid depth h in a circle of diameter D)
const seg = (h, D) => { const r = D / 2, x = Math.min(Math.max(h, 0), D); return r * r * Math.acos((r - x) / r) - (r - x) * Math.sqrt(2 * r * x - x * x); };

test("segment area: half, full, and quarter-depth (0.1955·πD²/4... = 0.15355·D²)", () => {
  near(PK.segmentArea(1, 2), Math.PI / 2, 1e-9, "half");
  near(PK.segmentArea(2, 2), Math.PI, 1e-9, "full");
  near(PK.segmentArea(0.25, 1), 0.153546, 1e-4, "h/D=0.25");
});

test("droplet terminal velocity: Stokes limit for 10 µm water drop in air", () => {
  const d = 10e-6, rl = 1000, rg = 1.2, mu = 1.8e-5;
  near(PK.dropletVt(d, rl, rg, mu), 9.80665 * d * d * (rl - rg) / (18 * mu), 2e-2, "Stokes");
});

test("droplet terminal velocity satisfies drag balance with Cd = 24/Re + 3/√Re + 0.34", () => {
  for (const [d, rl, rg, mu] of [[150e-6, 850, 5, 1.2e-5], [500e-6, 1000, 30, 1.5e-5], [2e-3, 700, 60, 1.4e-5]]) {
    const vt = PK.dropletVt(d, rl, rg, mu), Re = rg * vt * d / mu, Cd = 24 / Re + 3 / Math.sqrt(Re) + 0.34;
    near(vt, Math.sqrt(4 * 9.80665 * d * (rl - rg) / (3 * rg * Cd)), 1e-6, `d=${d}`);
  }
});

const base = { Qg: 3000, rhog: 5, mug: 0.012, Ql: 30, rhol: 850, dp: 150, K: 0.15, th: 5, ts: 3, hLL: 0.3 };
const cases = [base, { ...base, Ql: 5 }, { ...base, Qg: 20000, Ql: 5 }, { ...base, Ql: 120 }];

test("selected vessel meets every design constraint (checked with independent geometry)", () => {
  for (const v of cases) {
    const r = hsep.calc(v), D = kpi(r, "Diameter"), L = kpi(r, "Effective length");
    const HLL = kpi(r, "High liquid level"), hg = D - HLL, A = Math.PI * D * D / 4;
    const Vliq = (seg(HLL, D) - seg(v.hLL, D)) * L, need = v.Ql / 60 * (v.th + v.ts);
    assert.ok(Vliq >= need * 0.98, `liquid volume ${Vliq} < ${need} for ${JSON.stringify(v)}`);
    assert.ok(hg >= Math.max(0.3, 0.2 * D) - 1e-3, `gas space ${hg}`);
    const ug = v.Qg / 3600 / (A - seg(HLL, D)), vt = PK.dropletVt(v.dp * 1e-6, v.rhol, v.rhog, v.mug / 1000);
    assert.ok(L / ug >= hg / vt * 0.98, `settling: gas time ${L / ug} < drop time ${hg / vt}`);
    assert.ok(ug <= v.K * Math.sqrt((v.rhol - v.rhog) / v.rhog) * 1.001, `re-entrainment ug=${ug}`);
    const LD = L / D; assert.ok(LD >= 2.99 && LD <= 5.01, `L/D ${LD}`);
  }
});

test("larger liquid load makes the liquid section govern; larger gas load makes gas govern", () => {
  assert.match(hsep.calc({ ...base, Ql: 120 }).kpis.find(k => k[0] === "Governing")[1], /^Liquid/);
  assert.match(hsep.calc({ ...base, Qg: 20000, Ql: 5 }).kpis.find(k => k[0] === "Governing")[1], /^Gas/);
});

test("gas-dominated service keeps a low liquid level, not a flooded drum", () => {
  const r = hsep.calc({ ...base, Qg: 20000, Ql: 5 }), D = kpi(r, "Diameter"), HLL = kpi(r, "High liquid level");
  assert.ok(HLL / D <= 0.5, `HLL/D=${HLL / D} for a gas-dominated drum`);
  // Same gas load with an empty-as-possible drum: D must not exceed the half-full re-entrainment diameter
  const vmax = base.K * Math.sqrt((base.rhol - base.rhog) / base.rhog);
  assert.ok(D <= Math.sqrt(8 * 20000 / 3600 / (Math.PI * vmax)) + 0.05, `D=${D} larger than half-full gas-limited size`);
});
