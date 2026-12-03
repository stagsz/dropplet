// Every calculator input must have help text, and help must not refer to inputs that no longer exist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const PK = createRequire(import.meta.url)("../www/calc.js");

for (const m of PK.modules) test(`help covers every input of ${m.id}`, () => {
  const keys = m.inputs.map(i => i[0]);
  for (const k of keys) assert.ok(typeof m.help?.[k] === "string" && m.help[k].length > 20, `${m.id}.${k} has no help`);
  for (const k of Object.keys(m.help || {})) assert.ok(keys.includes(k), `${m.id}.help.${k} is not an input`);
});
