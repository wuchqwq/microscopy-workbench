"""Independent geometry and immutable-provider checks for the SAED adapter.

Public analytic arrays only. No native capture, specimen, model client or GUI.
"""
import copy
import builtins
import importlib.util
import json
import math
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import tifffile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools import image_workspace as worker
from tools import image_saed as saed
from crystallography import detection, indexing
from preview_test_support import acknowledge_received_previews


class SaedProvider(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="saed-provider-")
        self.root = Path(self.temp.name)
        self.workspace = self.root / "workspace"
        self.serial = 0
        yy, xx = np.indices((96, 96))
        values = np.zeros((96, 96), dtype=np.float32)
        self.truth = [[68., 48.], [28., 48.], [48., 68.], [48., 28.], [68., 68.], [28., 28.]]
        for x, y in self.truth:
            values += (100*np.exp(-((xx-x)**2+(yy-y)**2)/(2*1.1**2))).astype(np.float32)
        values += (1000*np.exp(-((xx-48)**2+(yy-48)**2)/(2*1.1**2))).astype(np.float32)
        self.input = self.root / "public-diffraction.tiff"
        tifffile.imwrite(self.input, values, photometric="minisblack", metadata=None)
        self.input_hash = worker.sha_file(self.input)
        opened = self.call("open", source_path=str(self.input))
        self.frame = self.call("frame", object_id=opened["object_id"], frame_index=0)
        self.scaled = self.call("calibrate", object_id=self.frame["object_id"], scope="image",
            coordinate_domain="reciprocal_space", declare_reciprocal=True,
            xy_scale={"x": .025, "y": .025, "unit": "1/nm"},
            source_text="Independent analytic fixture reciprocal scale; not specimen calibration")
        self.centered = self.call("centre", object_id=self.scaled["object_id"], center_xy=[48., 48.],
            coordinate_space="source_array_indices", source_text="Independent analytic fixture centre")

    def tearDown(self):
        self.temp.cleanup()

    def call(self, action, ok=True, **parameters):
        self.serial += 1
        request = dict(workspace=str(self.workspace), action=action, **parameters)
        if action not in ("get", "result"):
            request.setdefault("request_id", "saed-test-"+str(self.serial))
        response = worker.execute(request)
        self.assertEqual(response["ok"], ok, response)
        if not ok:
            return response
        acknowledge_received_previews(worker, self.workspace, response["result"])
        return response["result"]

    def analyse(self, obj=None, **parameters):
        return self.call("saed", object_id=(obj or self.centered)["object_id"],
                         source_text="Public independent analytic SAED fixture", **parameters)

    @staticmethod
    def spots(points):
        return [{"id": "s"+str(i+1), "xy": list(point)} for i, point in enumerate(points)]

    def test_exact_signed_metric_units_and_fixed_scale_index_candidates(self):
        points = self.spots([[68., 48.], [48., 68.], [68., 68.]])
        result = self.analyse(spots=points, indexing={"enabled": True, "models": ["P"], "max_index": 1,
                             "relative_tolerance": 1e-6, "angle_tolerance_deg": .001})
        self.assertEqual(result["analysis_status"], "COMPLETE")
        report = result["report"]
        measured = report["measurement"]["spots"]
        self.assertEqual(measured[0]["g_xy_cycles_per_nm"], [.5, 0.])
        self.assertEqual(measured[0]["d_nm"], 2.)
        self.assertAlmostEqual(measured[2]["d_nm"], math.sqrt(2))
        self.assertEqual([a["angle_deg"] for a in report["measurement"]["angles"]], [90., 45., 45.])
        self.assertTrue(all(s["uncertainty_status"] == "UNKNOWN" for s in measured))
        candidates = report["indexing"]["model_results"][0]["candidates"]
        self.assertTrue(any(math.isclose(c["lattice_parameter_nm"], 2.) and
                            sorted(abs(v) for v in c["zone_axis_uvw"]) == [0, 0, 1] and
                            c["rms_relative_vector_residual"] < 1e-10 for c in candidates))
        self.assertFalse(report["chemical_phase_identified"])
        self.assertEqual(result["xy_calibration"], self.centered["xy_calibration"])
        self.assertEqual(worker.sha_file(self.input), self.input_hash)
        self.assertEqual(sum(json.loads(p.read_text())["kind"] == "fft" for p in (self.workspace/"objects").glob("*/object.json")), 0)
        # Unequal signed X/Y and Angstrom conversion have an independent oracle.
        signed = self.call("calibrate", object_id=self.centered["object_id"], scope="image",
            coordinate_domain="reciprocal_space", xy_scale={"x": .0025, "y": -.005, "unit": "1/angstrom"},
            source_text="Analytic signed anisotropic reciprocal scale")
        check = self.analyse(signed, spots=self.spots([[68., 48.], [68., 68.]]))["report"]["measurement"]
        self.assertEqual(check["spots"][1]["g_xy_cycles_per_nm"], [.5, -1.])
        self.assertAlmostEqual(check["spots"][1]["d_nm"], 1/math.sqrt(1.25))
        self.assertAlmostEqual(check["angles"][0]["angle_deg"], math.degrees(math.atan(2)))

    def test_auto_center_and_crop_source_coordinates_without_applying_center(self):
        cropped = self.call("view", object_id=self.scaled["object_id"], rect=[10, 12, 86, 84], max_size=128)
        before = worker.sha_file(self.workspace/"objects"/self.scaled["object_id"]/"object.json")
        result = self.analyse(cropped, center={"mode": "auto"}, detection={"max_spots": 12})
        report = result["report"]
        self.assertEqual(report["center"]["status"], "geometric_candidate")
        np.testing.assert_allclose(report["center"]["xy"], [48., 48.], atol=1e-7)
        self.assertIsNone(report["center"]["sigma_px"])
        self.assertFalse(report["center"]["applied_to_image"])
        self.assertEqual(report["detection"]["array_origin_source_xy"], [10, 12])
        self.assertEqual(len(report["spots"]), 6)
        for truth in self.truth:
            self.assertLess(min(math.dist(truth, s["xy"]) for s in report["spots"]), 1e-7)
        self.assertNotIn("dc_index_xy", result["xy_calibration"])
        self.assertEqual(worker.sha_file(self.workspace/"objects"/self.scaled["object_id"]/"object.json"), before)

    def test_missing_scale_center_and_nonidentifiable_geometry_keep_evidence(self):
        absent = self.analyse(self.scaled)
        self.assertEqual(absent["analysis_status"], "NEEDS_REVIEW")
        self.assertIsNone(absent["report"]["center"]["xy"])
        self.assertIsNone(absent["report"]["detection"])
        withdrawn = self.call("calibrate", object_id=self.centered["object_id"], scope="image",
            coordinate_domain="reciprocal_space", xy_scale=None, source_text="Withdraw fixture calibration")
        unscaled = self.analyse(withdrawn, indexing={"enabled": True, "models": ["P"]})
        self.assertEqual(unscaled["analysis_status"], "NEEDS_REVIEW")
        self.assertGreaterEqual(len(unscaled["report"]["spots"]), 3)
        self.assertTrue(all(s["d_nm"] is None and s["g_xy_cycles_per_nm"] is None for s in unscaled["report"]["measurement"]["spots"]))
        self.assertIsNone(unscaled["report"]["indexing"])
        collinear = self.analyse(spots=self.spots([[58., 48.], [68., 48.], [78., 48.]]),
            indexing={"enabled": True, "models": ["P"], "max_index": 1})
        self.assertEqual(collinear["analysis_status"], "NEEDS_REVIEW")
        self.assertEqual(len(collinear["report"]["measurement"]["spots"]), 3)
        self.assertEqual(collinear["report"]["indexing"]["model_results"][0]["status"], "not_completed")
        many = self.spots([[50.+i, 58.+(i % 3)] for i in range(13)])
        over = self.analyse(spots=many, indexing={"enabled": True, "models": ["P"]})
        self.assertEqual(over["analysis_status"], "NEEDS_REVIEW")
        self.assertEqual(len(over["report"]["measurement"]["spots"]), 13)
        self.assertIsNone(over["report"]["indexing"])

    def test_flat_pattern_returns_review_not_a_forced_peak_or_midpoint(self):
        flat = self.root/"flat.tif"
        tifffile.imwrite(flat, np.ones((32, 32), dtype=np.float32), metadata=None)
        opened = self.call("open", source_path=str(flat))
        frame = self.call("frame", object_id=opened["object_id"], frame_index=0)
        scaled = self.call("calibrate", object_id=frame["object_id"], scope="image", declare_reciprocal=True,
            coordinate_domain="reciprocal_space", xy_scale={"x": .05, "y": .05, "unit": "1/nm"}, source_text="Analytic flat diffraction fixture")
        result = self.analyse(scaled, center={"mode": "auto"})
        self.assertEqual(result["analysis_status"], "NEEDS_REVIEW")
        self.assertIsNone(result["report"]["center"]["xy"])
        self.assertEqual(result["report"]["spots"], [])
        self.assertIsNone(result["report"]["measurement"])
        self.assertTrue(result["report"]["detection"]["diagnostics"]["reasons"])

    def test_maximum_explicit_table_can_be_read_without_search(self):
        points = self.spots([[4.+5*(i % 16), 4.+5*(i // 16)] for i in range(128)])
        result = self.analyse(spots=points)
        self.assertEqual(len(result["report"]["measurement"]["spots"]), 128)
        self.assertEqual(len(result["report"]["measurement"]["angles"]), 128*127//2)
        self.assertEqual(self.call("get", object_id=result["object_id"])["object_id"], result["object_id"])

    def test_optional_hcp_import_failure_preserves_other_model_and_geometry(self):
        original_import = builtins.__import__
        def missing_hcp(name, *args, **kwargs):
            if name == "crystallography.hexagonal":
                raise ImportError("Public fixture: optional ASE cannot load")
            return original_import(name, *args, **kwargs)
        with patch("builtins.__import__", side_effect=missing_hcp):
            result = self.analyse(spots=self.spots([[68., 48.], [48., 68.], [68., 68.]]),
                indexing={"enabled": True, "models": ["P", "HCP"], "max_index": 1})
            self.assertEqual(result["analysis_status"], "NEEDS_REVIEW")
            rows = result["report"]["indexing"]["model_results"]
            self.assertEqual([r["status"] for r in rows], ["completed", "unavailable"])
            self.assertTrue(rows[0]["candidates"])
            self.assertEqual(len(result["report"]["measurement"]["spots"]), 3)
            self.assertEqual(self.call("get", object_id=result["object_id"])["object_id"], result["object_id"])

    def test_invalid_domains_coordinates_and_settings_refused(self):
        self.call("saed", ok=False, object_id=self.frame["object_id"], source_text="Unknown image must not be reinterpreted")
        spatial = self.call("calibrate", object_id=self.frame["object_id"], scope="image",
            xy_scale={"x": .1, "y": .1, "unit": "nm"}, source_text="Known spatial fixture")
        self.call("saed", ok=False, object_id=spatial["object_id"], source_text="Known real-space image")
        fft = self.call("fft", object_id=spatial["object_id"], rect=[0, 0, 8, 8], window="none", subtract_mean=True)
        self.call("saed", ok=False, object_id=fft["object_id"], source_text="FFT is a different domain")
        for bad in [dict(spots=self.spots([[96., 5.]])), dict(center={"mode": "explicit", "xy": [-1., 48.]}),
                    dict(center={"mode": "auto", "sigma_px": [0., 0.]}), dict(center={"mode": "stored", "xy": [48., 48.]}),
                    dict(center={"mode": "auto"}, spots=self.spots([[68., 48.]])),
                    dict(indexing={"enabled": True}), dict(indexing={"enabled": True, "models": ["HCP"], "c_over_a": 5.}),
                    dict(detection={"min_distance": 2.5}), dict(detection={"max_spots": 33})]:
            self.call("saed", ok=False, object_id=self.centered["object_id"], source_text="Explicit negative fixture", **bad)

    def test_read_recovery_export_and_revisions_do_not_rerun_engines(self):
        result = self.analyse(spots=self.spots([[68., 48.], [48., 68.], [68., 68.]]),
            indexing={"enabled": True, "models": ["P"], "max_index": 1})
        directory = self.workspace/"objects"/result["object_id"]
        original = {p.name: worker.sha_file(p) for p in directory.iterdir()}
        with patch.object(detection, "detect_spots", side_effect=AssertionError("detector replay")), \
             patch.object(indexing, "index_cubic", side_effect=AssertionError("indexer replay")):
            self.assertEqual(self.call("get", object_id=result["object_id"])["report"], result["report"])
            self.assertEqual(self.call("result", query_request_id=result["request_id"])["object_id"], result["object_id"])
            exported = self.call("export", object_id=result["object_id"], output_dir=str(self.root/"export"))
            self.assertTrue({"report.json", "geometry.json", "spots.csv", "angles.csv", "overlay.svg", "preview.png"} <= set(exported["exported_files_sha256"]))
        revised = self.analyse(previous_result_id=result["object_id"], center={"mode": "explicit", "xy": [47.5, 48.]},
            spots=self.spots([[68., 48.], [48., 68.]]))
        self.assertEqual(revised["history"][0]["object_id"], result["object_id"])
        self.assertEqual(self.call("get", object_id=revised["object_id"])["history"], revised["history"])
        self.assertEqual({p.name: worker.sha_file(p) for p in directory.iterdir()}, original)
        self.assertEqual(worker.sha_file(self.input), self.input_hash)
        conflict = self.call("saed", ok=False, request_id=result["request_id"], object_id=self.centered["object_id"],
                             source_text="Different parameters must not reuse a request")
        self.assertEqual(conflict["error"]["code"], "REQUEST_CONFLICT")

    def test_source_payload_and_coherent_geometry_tampering_are_rejected(self):
        result = self.analyse(spots=self.spots([[68., 48.], [48., 68.]]))
        source = self.workspace/"objects"/self.frame["object_id"]/"data.npy"
        raw = source.read_bytes()
        try:
            source.write_bytes(raw+b"tampered")
            self.assertEqual(self.call("get", ok=False, object_id=result["object_id"])["error"]["code"], "CORRUPT_OBJECT")
            self.assertEqual(self.call("result", ok=False, query_request_id=result["request_id"])["error"]["code"], "CORRUPT_OBJECT")
        finally:
            source.write_bytes(raw)
        # Updating an owning manifest and journal cannot make a false physical
        # d-spacing agree with the exact original scale and point anchors.
        directory = self.workspace/"objects"/result["object_id"]
        meta = json.loads((directory/"object.json").read_text())
        report = copy.deepcopy(meta["report"])
        report["measurement"]["spots"][0]["d_nm"] = 999.
        (directory/"report.json").write_bytes(worker.canonical(report)+b"\n")
        meta["report"] = report
        meta["files_sha256"]["report.json"] = worker.sha_file(directory/"report.json")
        (directory/"object.json").write_bytes(worker.canonical(meta)+b"\n")
        journal_path = self.workspace/"requests"/(result["request_id"]+".json")
        journal = json.loads(journal_path.read_text())
        journal["object_manifest_sha256"] = worker.sha_file(directory/"object.json")
        journal["response"] = {"ok": True, "state": "completed", "backend": worker.BACKEND, "request_id": result["request_id"], **meta}
        journal_path.write_bytes(worker.canonical(journal)+b"\n")
        refused = self.call("get", ok=False, object_id=result["object_id"])
        self.assertEqual(refused["error"]["code"], "CORRUPT_OBJECT")

    @unittest.skipUnless(importlib.util.find_spec("ase"), "HCP metric requires optional ASE")
    def test_hcp_uses_existing_hexagonal_metric_and_retains_ratio_assumption(self):
        # A 2 nm basal cell gives b1=(.5,.5/sqrt(3)),
        # b2=(0,1/sqrt(3)) and b1-b2, all |h,k,i,l| <= 1.
        points = self.spots([[68., 48.+20/math.sqrt(3)], [48., 48.+40/math.sqrt(3)], [68., 48.-20/math.sqrt(3)]])
        result = self.analyse(spots=points, indexing={"enabled": True, "models": ["HCP"], "max_index": 1,
            "c_over_a": 1.6, "relative_tolerance": 1e-6, "angle_tolerance_deg": .001})
        row = result["report"]["indexing"]["model_results"][0]
        self.assertEqual(row["status"], "completed")
        self.assertTrue(any(math.isclose(c["lattice_parameter_a_nm"], 2.) and c["c_over_a"] == 1.6 for c in row["candidates"]))
        for candidate in row["candidates"]:
            self.assertFalse(candidate["chemical_phase_identified"])
            self.assertIn("zone_axis_uvtw", candidate)
            self.assertTrue(all(sum(s["hkil"][:3]) == 0 for s in candidate["observations"] if s["matched"]))


if __name__ == "__main__":
    unittest.main()
