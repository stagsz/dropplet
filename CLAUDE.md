# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ProcessKit: offline process-engineering screening calculators. One web app (`www/`) ships three ways: as an installable PWA (Windows/iPhone via browser), and as a native iOS app through Capacitor 7 (`ios/App`).

## Commands

- `npm test` — all reference tests (`node --test "tests/**/*.test.mjs"`). Single file: `node --test tests/hsep.test.mjs`. Single test: add `--test-name-pattern "segment area"`.
- `npm run serve` — serve `www/` on http://localhost:8080 (needed for the service worker; `file://` skips it).
- iOS (Mac only, Xcode 16+, CocoaPods): `npm install`, `npx cap sync ios` after every `www/` change, `npx cap open ios`. App Store steps and review-risk notes are in `README.md`.

No build step, bundler, or lint: `www/` is served as-is.

## Architecture

- `www/calc.js` — all engineering math, no DOM. A UMD-style wrapper exports `{modules, frictionFactor, waterVapourPressure, segmentArea, dropletVt, airViscosity, cunningham, venturiDropSize, calvertPenetration, ...}` to `window.PK` in the browser and `module.exports` in Node (tests `require` it).
- Each calculator is an entry in `modules`: `{id, name, desc, inputs, calc(v)}`. `inputs` rows are `[key, label, unit, default]`; a default of `{options:[...]}` renders a select. `calc` returns `{kpis:[[label, formattedValue, unit]], flags:[["good"|"bad", text]], note}`. KPI values are pre-formatted strings via `fmt` (`"-"` for non-finite), so tests `parseFloat` them by label — renaming a KPI label breaks tests.
- `www/index.html` — generic renderer and router (`#<module id>`), saves inputs to `localStorage` under `pk:<id>`; saved values override defaults, so removed/renamed input keys leave stale data harmlessly. Uses Capacitor Share/Filesystem when `Capacitor.isNativePlatform()`, browser clipboard/download otherwise; the service worker is registered only outside the native shell.
- `www/sw.js` — cache-first offline cache. **Bump `VERSION` (`pk-vN`) whenever any file in `www/` changes**, or installed PWAs keep serving the old copy. New files in `www/` must also be added to its `FILES` list.

## Accuracy conventions

The goal of ongoing work is calculation accuracy. Tests in `tests/` use expected values from independent sources — published check values (IAPWS-IF97 table, Cunningham tables), hand calculations documented in comments, or independent numerical solutions (e.g. RK4 integration for compressible flow, separate segment-area geometry). Never derive expected values by running `calc.js`. Write the failing test first, and when a test fails, decide whether the reference or the code is wrong before changing either.

Every module states its method and validity limits in `note`, and uses `flags` for out-of-range inputs; where no reliable model exists (e.g. scrubber particulate in spray/packed towers), it falls back to the user's target and flags "not predicted" rather than inventing a prediction.

Known remaining gaps: no input validation (zero/negative inputs just yield `"-"`); vertical separator height uses fixed allowances; liquid properties in the scrubber are fixed to water.
