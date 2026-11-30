# Connected scientific tasks

Read `science_capabilities` and `science_workflows` from the current microscopy
provider, when advertised. The first probes actual tools and configured Python
dependencies; the second returns task inputs, ordered existing-tool steps,
outputs and recovery. Neither tool runs analysis, creates a workspace result,
installs packages, or qualifies a sample. With `probe_dependencies:false`, treat
dependencies as untested; use `probe_dependencies:true` when checking backend
availability (omitting it only inspects registration). On older providers, inspect the actual catalog and
state the missing discovery interface rather than inventing its results.

Choose only the requested task. Keep each scientific result/request ID and
provider scope internally; report measured quantities and remaining conditions
to the researcher. Follow a live call's scientific refusal even if environment
discovery was ready.

## SAED

1. Open the supplied scalar original with `image_open` and select its frame.
   Inspect domain, axes and the existing independent calibration. For an unknown
   scalar, an explicitly sourced `image_calibrate` reciprocal declaration may
   establish the domain; never relabel a known real-space image.
2. Keep signed reciprocal scale fixed. Use `image_center` for an explicit sourced
   centre revision, or request `image_saed`'s conditional automatic centre. The
   latter belongs only to that analysis and never silently updates calibration.
3. Call `image_saed` with `object_id`, `source_text`, and a saved `request_id`.
   `center.mode:"stored"` uses the saved centre; `"auto"` requests Friedel-pair
   detection; `"explicit"` needs source-pixel `xy` and a centre source statement.
   `spots:"auto"` detects scalar-image candidates; alternatively supply a full
   selected list of `{id,xy}` with optional caller-supplied `sigma_px`.
   Automatic centre estimation requires automatic spots. For a revised manual
   point table, explicitly accept a candidate as a sourced `explicit` centre or
   use the saved centre; do not silently change the centre policy.
4. Measurement-only is the default. For finite indexing, explicitly set
   `indexing:{enabled:true,models:[...]}` using only justified FCC/BCC/P/HCP
   hypotheses and stated search bounds. Indexing needs 3..12 noncollinear
   reflections and independent physical scale; do not silently trim a larger
   detected set or fit the experimental scale to a preferred candidate.
5. Inspect `analysis_status`, review reasons, centre/spot provenance, all
   measured vectors/d/angles, compatible candidates and unmatched reflections.
   Detection thresholds and matching tolerances are not statistical confidence.
   Missing uncertainty stays unknown; automatic spots/centre remain conditional.
6. Read a saved result with `image_info`, recover with `image_result` and the
   original request ID, and export with `image_export`. For an intentional
   correction, use a new request and `previous_result_id`; retain the old result.
   The Panel's SAED result card saves exact result references with the workspace.
   Reopening or exporting a result must not rerun detection or indexing.

For a supplied generic CIF and projection, continue with `structure_open`,
`structure_orient`, `structure_simulate` and saved DC-to-peak measurements for
`structure_compare`/`structure_compare_batch`. `image_saed` is a finite metric
candidate route, not a universal CIF search or dynamical diffraction simulation.
The older `python -m crystallography` native-capture workflow is not required
for current image objects and must not be fed a relabelled TIFF/capture.

## HRTEM, GPA and topology

Start with source-bound ROI/FFT/measurements when these answer the question.
For requested single-domain GPA, retain the explicit source-domain and reference
assumptions, g vectors, mask and saved source FFT. Use `image_gpa_read` for exact
samples and `image_gpa_view` for display; only qualified saved wrapped-phase
bands enter `image_topology`. Export the actual arrays/masks and retain original
request recovery. Phase closure or conditional displacement is not a unique
material strain/defect interpretation.

## STEM site evidence

Use `image_column_candidates` only with its declared HAADF premise, then
`image_statistics`/`image_profile` for raw observations and matched reference
ROIs. Use `image_column_fit` only when supplied geometry, shared width and the
count model satisfy its current contract. It fixes positions/widths and does
not identify occupancy, elements or unresolved pairs. Read/export the result
by its provider ID; the existing site-review/continuation route prepares the
next justified operation. Do not claim a dedicated S2 Panel save slot exists.

## 4D-STEM and reconstruction

Use `image_import_diffraction_roi` with an explicit dataset/layout and scan ROI
to obtain a measured detector mean; scan coordinates and detector coordinates
stay separate. Calibrate that reciprocal image before physical geometry.
NPY, HDF5 and DM require their actual selected readers; success in one format
does not qualify another. A mean pattern is not the full reconstruction input.

PtyRAD diagnostics use the existing separately configured Skill CLI. The current
workbench has no managed GPU-reconstruction runner or material phase-field PDE
solver. Report those missing execution adapters explicitly; do not relabel GPA,
dependency imports or CPU diagnostics as either computation. No discovery call
starts a reconstruction or changes its settings/checkpoints.
