# Scientific workflows and backend readiness

The workbench exposes task recipes and backend inspection through the same
registry that executes image and optional structure tools. The SAED task also
has an interactive Panel workflow. All calculations use the existing provider,
immutable scientific objects and original request journals.

## Find a task and inspect its backend

An MCP client can read:

```json
{"name":"science_workflows","arguments":{"workflow":"saed_measurement","probe_dependencies":true}}
```

```json
{"name":"science_capabilities","arguments":{"capability":"all","probe_dependencies":true}}
```

Without `probe_dependencies:true`, these tools inspect registration only. Each
capability lists actual registered/missing tools, the configured Python,
import/version checks, requirements and remaining limitations. The workflow
report lists existing steps and their required arguments; it does not submit
them or create a second execution framework.

| Status | Meaning |
| --- | --- |
| `registered_not_probed` | Required tools are registered; Python has not been checked |
| `dependencies_checked` | Required imports, callables and declared versions passed in the configured environment |
| `not_registered` / `not_configured` | A provider/tool or its explicit configuration is missing |
| `dependencies_unavailable` | Missing/broken module, incompatible version, probe timeout or unavailable Python |
| `external_cli_only` / `external_cli_dependencies_checked` | Bundled standalone diagnostic CLI, with unchecked/checked dependencies; no managed provider execution |
| `not_connected` | No implemented provider connection for the advertised scientific engine |

A successful dependency probe does not execute a solver, qualify a specimen or
certify numerical accuracy. Workflow readiness covers required base steps;
optional file formats and candidate models have their own capability rows.

The image Python is `MICROSCOPY_PYTHON`. Enabling structure tools requires an
absolute `MICROSCOPY_STRUCTURE_WORKSPACE`; their Python is
`MICROSCOPY_STRUCTURE_PYTHON`, falling back to the image Python. Optional HCP
indexing in `image_saed` needs ASE **in the image Python**. Standalone PtyRAD
diagnostic inspection uses an explicitly selected `MICROSCOPY_PTYRAD_PYTHON`.
No inspection installs a dependency or changes a scientific workspace.

From a built checkout, `npm run doctor -- saed` reads the same capability report.
The [headless CLI](CLI.md) also provides `doctor --capability` and
`workflows --workflow`, with explicit absolute workspace and Python paths.
The packaged runtime retains the `doctor` command.

## Current task routes

| Workflow ID | Existing chain | User decisions still required |
| --- | --- | --- |
| `real_space_measurement` | Open/frame → calibration → measurement/statistics/profile → export | Scientific plane, target/reference geometry, scale source |
| `roi_fft` | Exact ROI FFT → peaks → distances/angles → revision/export | ROI, window/mean subtraction, reflection selection |
| `saed_measurement` | Reciprocal image → scale/centre → spots → finite indexing → review/export | Independent scale/centre, point corrections, explicit candidate models |
| `gpa_topology` | Qualified FFT → GPA → saved field/read → optional topology | Reflections, masks, reference, fixed-g/contour assumptions |
| `stem_column_observation` | Column candidates → anchor revision → raw target/reference evidence → optional S2 | Acquisition/context, references, fixed geometry/count assumptions for S2 |
| `cif_comparison` | CIF → supplied orientation → kinematic diffraction → measured-vector comparison | Structure, UVW, voltage, parity, correspondence and unmatched evidence |
| `scan_diffraction` | Bounded 4D scan ROI → measured detector mean → reciprocal measurement | Storage layout, detector/scan axes, ROI, independent detector calibration |
| `ptyrad_diagnostics` | Bundled standalone diagnostic scripts | Explicit external Python, original dataset or phase-stack inputs |

The catalog makes the existing tools discoverable together. It does not add a
dedicated UI for every optional model. In particular, STEM S2 retains the
existing explicit tool contract and fixed geometry; it does not become an
automatic atom/occupancy classifier.

## SAED in the Panel

1. Open the original TIFF or a supported scientific DM plane. Use the existing
   **衍射标定** controls to declare a reciprocal-space image and apply an
   independently sourced signed inverse-length scale. A raw screenshot or
   unknown scale does not establish physical d-spacing.
2. Supply a sourced centre, or explicitly select automatic centre estimation in
   the SAED dialog. Automatic centres remain conditional candidates and do not
   overwrite the image's active calibration.
3. Open the SAED analysis dialog. Choose automatic spots or enter/reuse a point
   table in source-array pixels. Existing point annotations can be brought into
   the table and revised with the normal annotation tools.
4. Enable indexing only when wanted, selecting the finite `FCC`, `BCC`, `P`
   and/or `HCP` models to compare. Candidate HKLs/zones, residuals, unmatched
   points and ambiguity remain visible. Geometric compatibility is not a
   chemical phase identification.
5. Review spot/d/angle tables and the saved overlay. A revision creates a new
   immutable result linked through `previous_result_id`; it does not alter the
   earlier report. Export the selected result, then explicitly save the
   analysis workspace to retain the run history on reopen.

The Panel saves `saed_study` as exact original requests and result-manifest
references in the existing analysis snapshot. Reopening reads and validates
those saved results without running detection/indexing again. Changing the
selected source/calibration/display wrapper marks prior results as historical.
Unknown writes retain their original ID and expose query-only recovery before
another analysis/export can begin. Closing or saving uses the existing
workspace ownership, savepoint and recovery rules.

## SAED tool contract

`image_saed` accepts a declared reciprocal **scalar** image. It reuses the
existing spot detector and bounded crystallographic indexers directly; it does
not FFT an experimental diffraction image or require a native capture file.

```json
{
  "object_id": "EXACT_32_HEX_RECIPROCAL_VIEW_ID",
  "source_text": "Independent scale and centre source; explicit model hypothesis",
  "center": {"mode": "stored"},
  "spots": [
    {"id": "A", "xy": [68, 48]},
    {"id": "B", "xy": [48, 68]},
    {"id": "C", "xy": [68, 68]}
  ],
  "indexing": {"enabled": true, "models": ["P"], "max_index": 1},
  "request_id": "saed-review-001"
}
```

The coordinates above only illustrate the format; replace them with the actual
selected reflections and the exact returned image ID. `spots:"auto"` invokes
the existing detector. `center.mode` is `stored` by default; `auto` is explicit,
and `explicit` requires `xy` and `source_text`. Automatic centre estimation
requires automatic spots; manual point revisions use an explicit or saved
centre. Indexing defaults to disabled.
The MCP schema exposes all finite detection and indexing bounds.

Automatic detection retains at most 32 spots; the provider and Panel accept at
most 128 supplied spots. Indexing accepts
3–12 noncollinear selected reflections. More points remain measured evidence
with `NEEDS_REVIEW`; they are not silently truncated into an indexing claim.
Missing independent scale, missing/unreliable centre, flat patterns,
underdetermined geometry and missing optional model dependencies also retain
review reasons. Unknown uncertainty remains unknown.

`image_info` reads a saved report, `image_result` queries its original request,
and `image_export` exports the selected immutable evidence. The export includes
`report.json`, full `geometry.json`, `spots.csv`, `angles.csv`, display overlay
and provider provenance. The signed XY metric is preserved; candidate lattice
parameters never update the experimental scale. Raw source arrays remain
unchanged.

## Explicit remaining boundaries

The unified inventory reports the PtyRAD GPU reconstruction engine and
phase-field PDE solver as `not_connected`. Bundled PtyRAD diagnostics and
bounded scan-ROI detector means remain available through their existing routes;
neither is a GPU reconstruction runner. This change does not add powder-ring
indexing, standard-ring camera-constant fitting, elliptical-distortion fitting,
unbounded phase search or dynamical diffraction. These require separate
scientific implementation and validation.
