# SAED workflow and backend discovery acceptance

Date: 2026-11-30. Base: `71fab0987e045db5a136425938bab84e51b1358e`.
Scope: DM-free scalar diffraction, existing numerical engines, shared provider
records, Panel/CLI/MCP task entry and read-only backend discovery.

## Implemented behavior

- `image_saed` adapts existing spot/geometry/finite cubic and HCP indexers to
  scientific reciprocal scalar objects without FFT/native-capture conversion.
- The Panel connects detection, explicit centre/point/model revision, saved
  results, export, analysis save/reopen and original-request recovery.
- `science_capabilities` reports 20 current connections; `science_workflows`
  describes 8 task chains over actual registered tools. Image, structure and
  standalone diagnostic Python environments are inspected separately.
- CLI task/tool entries and five bundled scientific Skills use these routes;
  the Skills archive is regenerated reproducibly.

## Local verification

Environment: Linux x86-64, Node 24.22.3, Python 3.12.14; NumPy 2.5.4,
Pillow 12.3.0, tifffile 2026.11.26, SciPy 1.18.1, ASE 3.30.0.
Only generated public analytic patterns and disposable workspaces were used.

| Check | Result and evidence scope |
| --- | --- |
| `npm run build` | PASS; shared/browser/runtime TypeScript and standalone copied assets |
| `python -B -m unittest discover -s tests -p test_image_saed.py -v` | 10 PASS; independent d/angle oracle, signed axes and units, auto/crop coordinates, 128 points, HCP, missing prerequisites/dependency, source corruption, immutable history and read/export without solver replay |
| Targeted Node regressions listed below | 492 PASS, 0 failed/skipped; new discovery/SAED/CLI contracts plus existing UI, savepoints, registry and packaging |
| `node --test dist/tests/compiled-baseline-compat.test.mjs` | 5 PASS; frozen legacy Git baseline, real relocated runtime/MCP/Python/Panel, no FFT replay; named additive tool allowance only |
| `npm run test:saed` with the selected image Python | PASS; real stdio → worker → Panel HTTP → save → CLI saved-state inspection → reopen → export → historical-source label |
| `python tools/build_skills_npm.py --check` | PASS; committed archive matches its current linked Skill resources |
| `git diff --check` | PASS |

The real SAED smoke uses three explicit reflections on a 96×96 analytic pattern
with independently declared scale 0.025 nm⁻¹/pixel and centre (48,48). It checks
2 nm and √2 nm spacings, a 90° angle and a compatible primitive candidate.
After save/reopen/export there remains exactly one SAED result and no FFT
object. The original input and result manifest hashes remain unchanged. A new
display wrapper marks the older analysis as historical instead of relabelling
it as the new source.

Targeted Node command (after build):

```bash
node --test --test-concurrency=2 \
  dist/tests/saed-cli-contract.test.mjs \
  dist/tests/science-capabilities-contract.test.mjs \
  dist/tests/saed-workflow-contract.test.mjs \
  dist/tests/saed-workflow-ui.test.mjs \
  dist/tests/workbench-cli.test.mjs \
  dist/tests/analysis-workspace.test.mjs \
  dist/tests/analysis-workspace-panel.test.mjs \
  dist/tests/image-panel-ui.test.mjs \
  dist/tests/static-ui-entrypoints.test.mjs \
  dist/tests/runtime-registry.test.mjs \
  dist/tests/standalone-boundary.test.mjs \
  dist/tests/plugin-package.test.mjs \
  dist/tests/packaged-entrypoints.test.mjs
```

Set `MICROSCOPY_PYTHON` to the intended independent environment for real
dependency checks and the smoke. The Python HCP truth test uses ASE in that
environment, not a separately configured structure environment.

## Browser and CI scope

The optional `MICROSCOPY_SAED_BROWSER_TEST=1 npm run test:saed` check opens
the new dialog in real Chromium at widths 1280 and 760, reads the saved result,
copies spots for manual revision, changes explicit controls, checks rendering
and closes without submitting another scientific operation.

Local Chromium execution was blocked by the environment: the installed launcher
had no browser binary, and the attempted isolated Playwright browser download
was rejected by the network. This is **not a local browser PASS**. The existing
Chromium CI job now runs this check with its installed Playwright browser; the
PR's exact-head checks are the authority for that run. The science-boundary CI
job also runs the ten Python tests and real transport/save/reopen/export smoke.

Existing Node 22/24 and platform jobs remain enabled. Local Linux success is not
an actual Windows/macOS desktop, clean-install or experimental qualification.

## Scientific and product boundaries

- Dependencies checked means import/callable/version readiness, not specimen
  qualification or execution. GPA absence was correctly reported in the local
  image environment; it was not labelled ready just because the core imported.
- Automatic centre/spot candidates and finite HKL/zone matches remain
  conditional. Missing/withdrawn scale, unknown uncertainty, excess indexing
  points, flat patterns, non-identifiability and optional model failure retain
  evidence or `NEEDS_REVIEW`, rather than an invented phase or d-spacing.
- PtyRAD GPU dispatch and a material phase-field PDE solver remain explicitly
  `not_connected`; standalone diagnostics are a separate capability.
- Standard-ring camera-constant fitting, elliptical distortion correction,
  powder indexing, unrestricted structure search and experimental accuracy are
  outside this increment. No new physics engine or automatic model framework
  is introduced.
