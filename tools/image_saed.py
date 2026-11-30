"""SAED observations on existing immutable reciprocal scalar image objects.

The saved image's signed scale is authoritative. This adapter reuses the
crystallography detector, selected-point geometry and bounded indexers; it
never imports a native capture, computes an FFT, or changes an image centre.
Reading a result verifies saved evidence without rerunning detection/indexing.
"""
import base64
import copy
import csv
import hashlib
import html
import io
import math
from pathlib import Path
import sys

import numpy as np

FIELDS = {"saed": {"object_id", "source_text", "center", "spots", "detection", "indexing", "previous_result_id"}}
VERSION = 1
MAX_HISTORY = 8
MAX_REPORT_BYTES = 1400 * 1024
DETECTION_DEFAULTS = dict(max_spots=12, min_distance=3, threshold_rel=.1,
                          exclude_radius=2, center_tolerance_px=1.)
INDEX_DEFAULTS = dict(enabled=False, max_index=3, relative_tolerance=.03,
                      angle_tolerance_deg=2., max_candidates=20, max_unmatched=0)
CALIBRATION_POLICY = "independent_wrapper_scale_fixed; candidate lattice fitting never recalibrates the image"
LIMITATIONS = [
    "Automatic spots and a Friedel centre are conditional geometric candidates, not independently verified reflections or direct-beam identity",
    "Only the selected reciprocal scalar array is analysed; no FFT, native capture or intensity-to-count conversion is performed",
    "The original signed XY scale and saved centre remain unchanged; an analysis centre is local to this result",
    "Unknown centre, localization or scale uncertainty remains unknown; geometric residuals are not confidence intervals",
    "FCC/BCC/P/HCP searches are bounded metric/centring hypotheses, not a unique chemical phase, stacking or dynamical-scattering interpretation",
    "More than twelve selected spots are retained but are not silently truncated for indexing",
]


def _import_root():
    # The worker is also invoked as tools/image_workspace.py, with tools rather
    # than the checkout root on sys.path. This is the same local import boundary
    # used by other optional structure adapters; no external installation path.
    root = str(Path(__file__).resolve().parents[1])
    if root not in sys.path:
        sys.path.insert(0, root)


def _modules():
    _import_root()
    from crystallography import detection, geometry, indexing
    return detection, geometry, indexing


def _text(value, maximum=2000):
    return type(value) is str and 1 <= len(value.strip()) <= maximum


def _point(value, api, nonnegative=False):
    return (type(value) is list and len(value) == 2 and all(api.number(x) for x in value)
            and (not nonnegative or all(x >= 0 for x in value)))


def _parameters(request, api):
    api.need(_text(request.get("source_text")), "SAED requires the actual bounded source_text")
    center = copy.deepcopy(request.get("center", {"mode": "stored"}))
    api.need(type(center) is dict and set(center) <= {"mode", "xy", "sigma_px", "source_text"}
             and center.get("mode") in ("stored", "auto", "explicit"), "Choose a stored, auto or explicit SAED centre")
    api.need("source_text" not in center or _text(center["source_text"]), "Invalid centre source_text")
    api.need("sigma_px" not in center or _point(center["sigma_px"], api, True), "Centre sigma_px must be two nonnegative finite values")
    if center["mode"] == "explicit":
        api.need(_point(center.get("xy"), api), "Explicit centre requires source-array XY coordinates")
    else:
        api.need("xy" not in center, "Only explicit centre mode accepts xy; stored/auto centres cannot be silently overridden")
    api.need(center["mode"] != "auto" or "sigma_px" not in center,
             "Automatic centre uncertainty is unknown; a pair residual is not a supplied localization sigma")
    spots = copy.deepcopy(request.get("spots", "auto"))
    if type(spots) is str:
        api.need(spots == "auto", "spots must be auto or a bounded explicit point table")
    else:
        api.need(type(spots) is list and 1 <= len(spots) <= 128, "Provide 1..128 source-array spots")
        identifiers, positions = set(), set()
        for spot in spots:
            api.need(type(spot) is dict and set(spot) <= {"id", "xy", "sigma_px"}
                     and _text(spot.get("id"), 64) and not any(ord(c) < 32 for c in spot["id"])
                     and _point(spot.get("xy"), api), "Each spot needs a unique bounded id and finite source-array xy")
            api.need(spot["id"] not in identifiers and tuple(spot["xy"]) not in positions,
                     "Spot IDs and positions must be distinct")
            identifiers.add(spot["id"]); positions.add(tuple(spot["xy"]))
            api.need("sigma_px" not in spot or spot["sigma_px"] is None or _point(spot["sigma_px"], api, True),
                     "Spot sigma_px must be two nonnegative finite values or unknown")
            spot.setdefault("sigma_px", None)
    api.need(center["mode"] != "auto" or spots == "auto",
             "Automatic centre requires automatic spots; use an explicit/stored centre with a supplied point table")
    supplied = request.get("detection", {})
    api.need(type(supplied) is dict and set(supplied) <= set(DETECTION_DEFAULTS), "Unknown SAED detection parameter")
    detection = {**DETECTION_DEFAULTS, **supplied}
    api.need(api.integer(detection["max_spots"], 2, 32) and api.integer(detection["min_distance"], 1, 64)
             and api.number(detection["threshold_rel"]) and 0 < detection["threshold_rel"] < 1
             and api.number(detection["exclude_radius"]) and 0 <= detection["exclude_radius"] <= 4096
             and api.number(detection["center_tolerance_px"]) and 0 < detection["center_tolerance_px"] <= 8,
             "Detection parameters exceed the existing bounded detector contract")
    supplied = request.get("indexing", {})
    fields = set(INDEX_DEFAULTS) | {"models", "c_over_a", "c_over_a_candidates"}
    api.need(type(supplied) is dict and set(supplied) <= fields, "Unknown SAED indexing parameter")
    indexing = {**INDEX_DEFAULTS, **copy.deepcopy(supplied)}
    api.need(type(indexing["enabled"]) is bool, "indexing.enabled must be boolean")
    models = indexing.get("models", [])
    api.need(type(models) is list and all(type(model) is str for model in models)
             and len(set(models)) == len(models) and len(models) <= 4
             and set(models) <= {"FCC", "BCC", "P", "HCP"}
             and (not indexing["enabled"] or len(models) > 0),
             "Enabled indexing requires explicit distinct FCC/BCC/P/HCP models")
    indexing["models"] = models
    api.need(api.integer(indexing["max_index"], 1, 4) and api.integer(indexing["max_candidates"], 1, 100)
             and api.integer(indexing["max_unmatched"], 0, 9)
             and api.number(indexing["relative_tolerance"]) and 1e-6 <= indexing["relative_tolerance"] <= .15
             and api.number(indexing["angle_tolerance_deg"]) and .001 <= indexing["angle_tolerance_deg"] <= 10,
             "Indexing parameters exceed the existing bounded search contract")
    api.need(not ("c_over_a" in indexing and "c_over_a_candidates" in indexing), "Choose one c/a value or a finite grid, never both")
    if "c_over_a" in indexing:
        api.need(api.number(indexing["c_over_a"]) and .5 <= indexing["c_over_a"] <= 4, "c_over_a must be within [0.5,4]")
    if "c_over_a_candidates" in indexing:
        ratios = indexing["c_over_a_candidates"]
        api.need(type(ratios) is list and 1 <= len(ratios) <= 13 and
                 all(api.number(r) and .5 <= r <= 4 for r in ratios) and len(set(ratios)) == len(ratios),
                 "c_over_a_candidates requires 1..13 distinct values within [0.5,4]")
    api.need(not ({"c_over_a", "c_over_a_candidates"} & set(indexing)) or "HCP" in models,
             "c/a settings require an explicitly selected HCP model")
    # Preserve the existing companion's finite default grid; it is frozen in
    # the report, not a continuously fitted or silently universal HCP ratio.
    if "HCP" in models and not ({"c_over_a", "c_over_a_candidates"} & set(indexing)):
        indexing["c_over_a_candidates"] = [1.50, 1.55, 1.58, 1.60, math.sqrt(8/3), 1.65, 1.70, 1.75, 1.80, 1.85, 1.90]
    return {"center": center, "spots": spots, "detection": detection, "indexing": indexing,
            "source_text": request["source_text"]}


def _reference(workspace, ident, api):
    record, directory = workspace.object(ident)
    journal = workspace.root / "requests" / (record["request_id"] + ".json")
    return {"object_id": ident, "manifest_sha256": api.sha_file(directory / "object.json"),
            "request_id": record["request_id"], "request_sha256": api.sha_file(journal)}


def _prepare(workspace, request, api):
    params = _parameters(request, api)
    operand = api.numeric.NumericReader().operand(workspace, {"object_id": request["object_id"]})
    parent, values, bounds = operand["parent"], operand["values"], operand["bounds"]
    api.need(not operand["spectral"] and operand["coordinate_space"] == "source_array_indices"
             and parent.get("array_domain") == "reciprocal" and values.dtype.kind in "fiu",
             "SAED requires an explicitly reciprocal scalar image; unknown/spatial/FFT inputs cannot be reinterpreted")
    api.need((parent.get("scientific_semantics") or {}).get("status") != "tracked_fourier"
             and (parent.get("scientific_context") or {}).get("status") != "tracked_fourier",
             "A tracked Fourier scalar is not a directly observed diffraction pattern")
    api.need(values.nbytes <= 16*1024*1024 and values.size <= 4*1024*1024,
             "SAED retains the existing detector's 16 MiB / 4M-pixel input budget", "BUDGET_EXCEEDED")
    def in_bounds(point):
        return bounds[0] <= point[0] <= bounds[2]-1 and bounds[1] <= point[1] <= bounds[3]-1
    if params["center"]["mode"] == "explicit":
        api.need(in_bounds(params["center"]["xy"]), "Explicit centre must lie within this source-array view; no clipping")
    if params["spots"] != "auto":
        api.need(all(in_bounds(spot["xy"]) for spot in params["spots"]), "Every spot must lie within this source-array view; no clipping")
    record = parent.get("xy_calibration")
    api.need(record is None or record.get("coordinate_domain") == "reciprocal_space",
             "SAED source calibration must remain reciprocal")
    previous = request.get("previous_result_id")
    history = []
    if previous is not None:
        old, _ = workspace.object(previous)
        api.need(old.get("kind") == "saed" and old.get("scientific_grid_identity") == operand["scientific_grid_identity"],
                 "A SAED revision must use the same original scientific grid; a different source starts a separate analysis")
        history = [_reference(workspace, previous, api), *copy.deepcopy(old.get("history", []))]
        api.need(len(history) <= MAX_HISTORY and len({h["object_id"] for h in history}) == len(history),
                 "SAED history budget exceeded; old evidence cannot be discarded to force a revision", "BUDGET_EXCEEDED")
    return operand, params, _reference(workspace, request["object_id"], api), history


def _mapping(record, geometry, api):
    if not record or record.get("status") != "active":
        mapping = geometry.calibration_map({"mode": "relative", "isotropic_pixel_geometry_confirmed": False})
        mapping["unit"] = "pixels"
        return mapping
    # workspace.object already verifies the persisted normalized calibration.
    # Its uncertainty_convention and null uncertainties are output metadata,
    # not fields accepted by the raw calibration-request parser.
    saved = record["xy_scale"]
    raw = {axis: saved[axis] for axis in ("x", "y", "unit")}
    raw.update({field: saved[field] for field in ("uncertainty_x", "uncertainty_y")
                if saved.get(field) is not None})
    scale = api.calibration.validated_scale(raw, "reciprocal_space")
    _, unit = api.calibration.unit_kind(scale["unit"])
    factor = 1e-9 / api.calibration.UNITS[unit]
    signed = [scale[axis]*factor for axis in ("x", "y")]
    api.need(all(api.number(value) and value != 0 for value in signed), "Reciprocal scale conversion exceeds finite nonzero resolution")
    # Image calibration has no scale covariance contract. Preserve any supplied
    # marginal uncertainties, but do not assume their covariance to report an
    # uncertainty interval. A future explicit covariance adapter can add one.
    mapping = geometry.calibration_map({"mode": "explicit", "scale_xy": signed,
        "zero_xy": [0., 0.], "unit": "1/nm", "convention": "cycles_per_length",
        "basis": "Unchanged selected workbench reciprocal calibration " + record["calibration_id"]})
    mapping["calibration_dependency"] = api.calibration.dependency(record)
    mapping["supplied_marginal_scale_uncertainty"] = {a: scale.get("uncertainty_"+a) for a in ("x", "y")}
    mapping["uncertainty_policy"] = "scale covariance/localization not established; propagated uncertainty remains unknown"
    return mapping


def _select(operand, params, api):
    detector, _, _ = _modules()
    bounds = operand["bounds"]; origin = bounds[:2]
    record = operand["parent"].get("xy_calibration")
    policy = params["center"]
    xy = (record or {}).get("dc_index_xy") if policy["mode"] == "stored" else policy.get("xy")
    if xy is not None:
        api.need(_point(xy, api), "Saved centre is not a finite source-array point", "CORRUPT_OBJECT")
    centre = dict(mode=policy["mode"], xy=copy.deepcopy(xy), sigma_px=policy.get("sigma_px"),
                  status="unresolved" if xy is None else "stored_declaration" if policy["mode"] == "stored" else "caller_declared",
                  source_text=policy.get("source_text", params["source_text"]), applied_to_image=False)
    detection = None
    reasons = []
    if policy["mode"] == "stored" and xy is None:
        reasons.append("MISSING_STORED_CENTER: explicitly choose automatic centre estimation or supply a centre")
    spots = [] if params["spots"] == "auto" else copy.deepcopy(params["spots"])
    if params["spots"] == "auto" and (xy is not None or policy["mode"] == "auto"):
        local_center = None if xy is None else [xy[i]-origin[i] for i in range(2)]
        detection = detector.detect_spots(operand["values"], center_xy=local_center, **params["detection"])
        detection["array_origin_source_xy"] = list(origin)
        detection["coordinate_convention"] = "array-local XY; add array_origin_source_xy for source_array_indices"
        if policy["mode"] == "auto":
            found = detection["center_xy"]
            centre.update(xy=None if found is None else [found[i]+origin[i] for i in range(2)],
                          status="unresolved" if found is None else "geometric_candidate", sigma_px=None)
        spots = [dict(spot, xy=[spot["xy"][i]+origin[i] for i in range(2)]) for spot in detection["spots"]]
        if detection["status"] != "READY":
            reasons.extend("DETECTION_"+reason for reason in detection["diagnostics"]["reasons"])
            if not detection["diagnostics"]["reasons"]:
                reasons.append("DETECTION_NEEDS_REVIEW")
    if not spots:
        reasons.append("NO_SELECTED_SPOTS")
    return centre, spots, detection, reasons


def _measure(centre, spots, mapping, geometry, api):
    if centre["xy"] is None or not spots:
        return None
    selected_mapping = copy.deepcopy(mapping)
    if selected_mapping["calibrated"]:
        selected_mapping["zero_xy"] = [-c*s for c, s in zip(centre["xy"], selected_mapping["scale_xy"])]
    return geometry.measure_geometry(centre["xy"], spots, selected_mapping, centre["sigma_px"])


def _index(measurement, spec, api):
    _, geometry, cubic = _modules()
    vectors = [spot["g_xy_cycles_per_nm"] for spot in measurement["spots"]]
    api.need(spec["max_unmatched"] <= len(vectors)-3, "max_unmatched must leave at least three selected reflections")
    common = {k: spec[k] for k in ("max_index", "relative_tolerance", "angle_tolerance_deg", "max_candidates", "max_unmatched")}
    rows, reasons = [], []
    for model in spec["models"]:
        if model == "HCP":
            try:
                from crystallography.hexagonal import index_hcp
            except ImportError as error:
                # Missing or broken optional ASE must not discard already
                # measured geometry or the other completed model searches.
                rows.append(dict(requested_model=model, status="unavailable", candidates=[],
                                 reason="Optional HCP dependency unavailable: " + str(error)))
                reasons.append("MODEL_UNAVAILABLE_"+model)
                continue
        try:
            if model == "HCP":
                extra = {k: spec[k] for k in ("c_over_a", "c_over_a_candidates") if k in spec}
                result = index_hcp(vectors, calibrated=True, **common, **extra)
            else:
                result = cubic.index_cubic(vectors, calibrated=True, centerings=[{"FCC": "F", "BCC": "I", "P": "P"}[model]], **common)
            rows.append(dict(result, requested_model=model, status="completed"))
        except geometry.NonIdentifiableGeometry as error:
            rows.append(dict(requested_model=model, status="not_completed", candidates=[], reason=str(error)))
            reasons.append("NON_IDENTIFIABLE_GEOMETRY_"+model)
        except ValueError as error:
            if "budget" not in str(error).lower():
                raise
            rows.append(dict(requested_model=model, status="not_completed", candidates=[], reason=str(error)))
            reasons.append("SEARCH_BUDGET_EXCEEDED_"+model)
    compatible = [row["requested_model"] for row in rows if row["status"] == "completed" and row["candidates"]]
    if not compatible:
        reasons.append("NO_COMPATIBLE_CANDIDATE_IN_COMPLETED_BOUNDED_SEARCH")
    return {"model_results": rows, "compatible_models": compatible, "chemical_phase_identified": False,
            "comparison_policy": "Same frozen physical vectors and fixed image scale for each requested finite model; fitted lattice parameters are hypotheses, not calibration updates",
            "all_requested_models_completed": all(row["status"] == "completed" for row in rows)}, reasons


def _compact_measurement(measurement):
    if measurement is None:
        return None
    result = copy.deepcopy(measurement)
    # Full diagnostics are retained in geometry.json. Compact pair rows keep a
    # 128-point table below the existing immutable-object JSON budget.
    result["angles"] = [{k: row[k] for k in ("from", "to", "angle_deg", "sigma_deg", "uncertainty_status")}
                         for row in measurement["angles"]]
    result["full_geometry_file"] = "geometry.json"
    return result


def _tables(directory, measurement, spots, api):
    rows = measurement["spots"] if measurement is not None else spots
    stream = io.StringIO(newline=""); writer = csv.writer(stream)
    writer.writerow(["id", "source_x", "source_y", "gx_cycles_per_nm", "gy_cycles_per_nm", "d_nm", "d_sigma_nm", "uncertainty_status"])
    for row in rows:
        writer.writerow([row["id"], *row["xy"], *(row.get("g_xy_cycles_per_nm") or [None, None]),
                         row.get("d_nm"), row.get("d_sigma_nm"), row.get("uncertainty_status", "UNKNOWN")])
    api.write_new(directory / "spots.csv", stream.getvalue().encode("utf-8"))
    stream = io.StringIO(newline=""); writer = csv.writer(stream)
    writer.writerow(["from", "to", "angle_deg", "sigma_deg", "uncertainty_status"])
    for row in (measurement or {}).get("angles", []):
        writer.writerow([row[k] for k in ("from", "to", "angle_deg", "sigma_deg", "uncertainty_status")])
    api.write_new(directory / "angles.csv", stream.getvalue().encode("utf-8"))


def _overlay(operand, centre, spots, directory, api):
    from PIL import ImageDraw
    parent, values = operand["parent"], operand["values"]
    settings = api.display_options({"max_size": 1024}, [values], parent.get("display"))
    base = api.render(values, settings, (1024, 1024)).convert("RGB")
    output = base.copy(); draw = ImageDraw.Draw(output)
    origin = operand["bounds"][:2]; h, w = values.shape
    # Pixel-centre affine map, independent of any physical scale or axis parity.
    def position(point):
        return [(point[0]-origin[0]+.5)*base.width/w-.5, (point[1]-origin[1]+.5)*base.height/h-.5]
    encoded = io.BytesIO(); base.save(encoded, format="PNG")
    pieces = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">' % (base.width, base.height, base.width, base.height),
              '<title>Display-only SAED candidate positions; scientific coordinates in report.json</title>',
              '<image width="%d" height="%d" href="data:image/png;base64,%s"/>' % (base.width, base.height, base64.b64encode(encoded.getvalue()).decode("ascii"))]
    for i, spot in enumerate(spots):
        x, y = position(spot["xy"])
        draw.ellipse([x-4, y-4, x+4, y+4], outline="#ffb347", width=1)
        draw.text((x+5, y-5), str(i+1), fill="#ffb347")
        pieces.append('<circle cx="%.9g" cy="%.9g" r="4" fill="none" stroke="#ffb347"/><text x="%.9g" y="%.9g" font-size="11" fill="#ffb347">%s</text>' % (x, y, x+5, y-5, html.escape(spot["id"])))
    if centre["xy"] is not None:
        x, y = position(centre["xy"])
        draw.line([x-6, y, x+6, y], fill="#00ffff", width=1); draw.line([x, y-6, x, y+6], fill="#00ffff", width=1)
        pieces.append('<path d="M %.9g %.9g h 12 M %.9g %.9g v 12" stroke="#00ffff"/>' % (x-6, y, x, y-6))
    pieces.append('</svg>')
    api.save_png(directory / "preview.png", output)
    api.write_new(directory / "overlay.svg", "\n".join(pieces).encode("utf-8"))
    return {**settings, "overlay_coordinate_space": "source_array_indices", "scientific_data_changed": False}


def action(workspace, request, metadata, directory, api):
    operand, params, reference, history = _prepare(workspace, request, api)
    detector, geometry, _ = _modules()
    centre, spots, detection, reasons = _select(operand, params, api)
    record = operand["parent"].get("xy_calibration")
    mapping = _mapping(record, geometry, api)
    measurement = _measure(centre, spots, mapping, geometry, api)
    if not mapping["calibrated"]:
        reasons.append("MISSING_ACTIVE_RECIPROCAL_SCALE: detection retained; no absolute d-spacing or indexing")
    indexed = None
    if params["indexing"]["enabled"]:
        if measurement is None or not mapping["calibrated"]:
            reasons.append("INDEXING_REQUIRES_CENTER_SPOTS_AND_INDEPENDENT_SCALE")
        elif not 3 <= len(spots) <= 12:
            reasons.append("INDEXING_REQUIRES_3_TO_12_SELECTED_SPOTS: all selected observations retained")
        else:
            indexed, index_reasons = _index(measurement, params["indexing"], api)
            reasons.extend(index_reasons)
    reasons = list(dict.fromkeys(reasons))
    status = "NEEDS_REVIEW" if reasons else "COMPLETE"
    report = dict(schema_version=VERSION, input_object_id=request["object_id"], source_ref=reference,
                  scientific_grid_identity=operand["scientific_grid_identity"], xy_calibration=record,
                  parameters=params, center=centre, spots=spots, detection=detection,
                  measurement=_compact_measurement(measurement), indexing=indexed,
                  analysis_status=status, review_reasons=reasons, calibration_policy=CALIBRATION_POLICY,
                  chemical_phase_identified=False, calibration_modified=False, dm_called=False, fft_computed=False,
                  numeric_provenance={"numpy": np.__version__, "scipy": detector.scipy.__version__,
                      "adapter_sha256": api.sha_file(Path(__file__)),
                      "detector_sha256": api.sha_file(Path(detector.__file__)),
                      "geometry_sha256": api.sha_file(Path(geometry.__file__)),
                      "indexer_sha256": {name: api.sha_file(Path(__file__).resolve().parents[1]/"crystallography"/name) for name in ("indexing.py", "hexagonal.py")}},
                  limitations=LIMITATIONS)
    api.need(len(api.canonical(report)) <= MAX_REPORT_BYTES, "SAED report exceeds immutable JSON budget; reduce explicit candidate display limit or observation count", "BUDGET_EXCEEDED")
    geometry_json = api.canonical(measurement)+b"\n"
    api.need(len(geometry_json) <= api.MAX_JSON_BYTES, "SAED full geometry exceeds JSON readback budget; reduce observation count or label length", "BUDGET_EXCEEDED")
    display = _overlay(operand, centre, spots, directory, api)
    api.write_new(directory / "report.json", api.canonical(report)+b"\n")
    api.write_new(directory / "geometry.json", geometry_json)
    _tables(directory, measurement, spots, api)
    # The selected wrapper is rechecked after computation, without substituting
    # a newly selected source or accepting modified evidence under old IDs.
    api.need(_reference(workspace, request["object_id"], api) == reference, "SAED source changed during computation", "CORRUPT_OBJECT")
    metadata.update(saed_version=VERSION, parent_object_id=request["object_id"], source_ref=reference,
                    scientific_grid_identity=operand["scientific_grid_identity"], xy_calibration=record,
                    calibration_dependency=api.calibration.dependency(record),
                    display_calibration_id=record["calibration_id"] if record else None,
                    user_context=operand["user_context"], analysis_status=status, review_reasons=reasons,
                    report=report, history=history, display=display,
                    scientific_data_changed=False, chemical_phase_identified=False)
    return metadata


def validate_references(workspace, record, api):
    """Validate inputs and saved algebra, never replay localization or search."""
    stack = getattr(workspace, "_saed_validation_stack", set())
    api.need(record["object_id"] not in stack and len(stack) < MAX_HISTORY+1, "SAED history cycle or budget exceeded", "CORRUPT_OBJECT")
    previous_stack = stack
    workspace._saed_validation_stack = stack | {record["object_id"]}
    try:
        api.need(record.get("saed_version") == VERSION, "Unsupported SAED result version", "CORRUPT_OBJECT")
        journal = api.read_json(workspace.root / "requests" / (record["request_id"]+".json"))
        request = journal.get("parameters")
        api.need(type(request) is dict and request.get("action") == "saed" and
                 request.get("request_id") == record["request_id"] and request.get("workspace") == str(workspace.root) and
                 request.get("object_id") == record.get("parent_object_id") and
                 set(request) <= FIELDS["saed"] | {"action", "workspace", "request_id"} and
                 journal.get("parameters_sha256") == hashlib.sha256(api.canonical(request)).hexdigest(),
                 "SAED original request identity changed", "CORRUPT_OBJECT")
        operand, params, reference, history = _prepare(workspace, request, api)
        directory = workspace.root / "objects" / record["object_id"]
        report = api.read_json(directory / "report.json")
        api.need(report == record.get("report") and report.get("parameters") == params and
                 report.get("source_ref") == record.get("source_ref") == reference and
                 report.get("input_object_id") == request["object_id"] and
                 record.get("history") == history and
                 record.get("scientific_grid_identity") == report.get("scientific_grid_identity") == operand["scientific_grid_identity"] and
                 record.get("xy_calibration") == report.get("xy_calibration") == operand["parent"].get("xy_calibration") and
                 record.get("calibration_dependency") == api.calibration.dependency(record.get("xy_calibration")),
                 "SAED saved source, scale, grid, parameters or report changed", "CORRUPT_OBJECT")
        api.need(report.get("calibration_policy") == CALIBRATION_POLICY and report.get("limitations") == LIMITATIONS and
                 report.get("chemical_phase_identified") is False and record.get("chemical_phase_identified") is False and
                 report.get("calibration_modified") is False and report.get("fft_computed") is False and
                 report.get("dm_called") is False and record.get("scientific_data_changed") is False,
                 "SAED scientific scope changed", "CORRUPT_OBJECT")
        centre, spots = report.get("center"), report.get("spots")
        api.need(type(centre) is dict and centre.get("mode") == params["center"]["mode"] and
                 centre.get("applied_to_image") is False and type(spots) is list,
                 "Invalid saved SAED centre/spot selection", "CORRUPT_OBJECT")
        if params["spots"] != "auto":
            api.need(spots == params["spots"], "Saved explicit SAED spots changed", "CORRUPT_OBJECT")
        detection = report.get("detection")
        if detection is not None:
            origin = operand["bounds"][:2]
            expected_spots = [dict(spot, xy=[spot["xy"][i]+origin[i] for i in range(2)]) for spot in detection["spots"]]
            api.need(params["spots"] == "auto" and spots == expected_spots and detection.get("array_origin_source_xy") == origin,
                     "Saved SAED detection mapping changed", "CORRUPT_OBJECT")
            if centre["mode"] == "auto":
                found = detection["center_xy"]
                api.need(centre["xy"] == (None if found is None else [found[i]+origin[i] for i in range(2)]) and centre["sigma_px"] is None,
                         "Saved automatic centre changed", "CORRUPT_OBJECT")
        if centre["mode"] in ("stored", "explicit"):
            expected = (record.get("xy_calibration") or {}).get("dc_index_xy") if centre["mode"] == "stored" else params["center"]["xy"]
            api.need(centre["xy"] == expected and centre["sigma_px"] == params["center"].get("sigma_px"), "Saved declared centre changed", "CORRUPT_OBJECT")
        _import_root()
        from crystallography import geometry
        # Only closed-form selected-point geometry is checked here. Optional
        # ASE and both search/detector functions are never needed on readback.
        measurement = _measure(centre, spots, _mapping(record.get("xy_calibration"), geometry, api), geometry, api)
        api.need(api.read_json(directory / "geometry.json") == measurement and report.get("measurement") == _compact_measurement(measurement),
                 "Saved SAED geometry contradicts its frozen points and scale", "CORRUPT_OBJECT")
        indexed = report.get("indexing")
        if indexed is not None:
            api.need(params["indexing"]["enabled"] and measurement is not None and measurement["calibration"]["calibrated"] and
                     3 <= len(spots) <= 12 and indexed.get("chemical_phase_identified") is False and
                     [row.get("requested_model") for row in indexed["model_results"]] == params["indexing"]["models"],
                     "Saved SAED indexing scope changed", "CORRUPT_OBJECT")
            for row in indexed["model_results"]:
                api.need(row.get("status") in ("completed", "unavailable", "not_completed"), "Unknown saved model execution status", "CORRUPT_OBJECT")
                if row["status"] == "completed":
                    api.need(row.get("calibrated") is True and row.get("input_vectors") == [s["g_xy_cycles_per_nm"] for s in measurement["spots"]] and
                             all(c.get("chemical_phase_identified") is False for c in row["candidates"]),
                             "Saved model used different physical observations or phase semantics", "CORRUPT_OBJECT")
        reasons = report.get("review_reasons")
        api.need(type(reasons) is list and record.get("review_reasons") == reasons and
                 record.get("analysis_status") == report.get("analysis_status") == ("NEEDS_REVIEW" if reasons else "COMPLETE"),
                 "Saved SAED completion/review status changed", "CORRUPT_OBJECT")
        return record
    finally:
        workspace._saed_validation_stack = previous_stack
