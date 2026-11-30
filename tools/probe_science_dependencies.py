"""Bounded import inspection only; never opens specimen data or runs a solver.

The caller chooses the same Python as the real provider and supplies disposable
cache directories. Local worker imports are inspected but their execute/main
functions are never called. Readiness is distinct from input qualification.
"""
from __future__ import annotations

from contextlib import redirect_stdout
from importlib import import_module, metadata
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

# Distribution, module, required callable(s), requirements file. Import the
# actual submodule, not only its package; partially broken installs stay red.
IMAGE = (
    ("numpy", "numpy", ("asarray", "load"), "requirements-images.txt"),
    ("numpy", "numpy.fft", ("fft2",), "requirements-images.txt"),
    ("Pillow", "PIL.Image", ("open",), "requirements-images.txt"),
    ("tifffile", "tifffile", ("TiffFile",), "requirements-images.txt"),
    ("scipy", "scipy.ndimage", ("gaussian_filter", "maximum_filter"), "requirements-images.txt"),
    (None, "tools.image_workspace", ("execute",), None),
)
STRUCTURE = (
    ("numpy", "numpy", ("asarray",), "requirements-structure-tools.txt"),
    ("scipy", "scipy.spatial.transform", ("Rotation",), "requirements-structure-tools.txt"),
    ("ase", "ase.io", ("read",), "requirements-structure-tools.txt"),
    ("Pillow", "PIL.Image", ("open",), "requirements-structure-tools.txt"),
    ("tifffile", "tifffile", ("TiffFile",), "requirements-structure-tools.txt"),
    (None, "crystallography.structure_tools", ("execute",), None),
)
SPECS = {
    "image": IMAGE,
    "dm_import": IMAGE + (("rosettasciio", "rsciio.digitalmicrograph", ("file_reader",), "requirements-dm4.txt"),),
    "saed": IMAGE + ((None, "crystallography.detection", ("detect_spots",), None),),
    "saed_hcp": IMAGE + (("ase", "ase.cell", ("Cell",), "requirements-crystallography.txt"),),
    "gpa": IMAGE + (("scikit-image", "skimage.restoration", ("unwrap_phase",), "requirements-gpa.txt"),),
    "stem_s2": IMAGE + ((None, "tools.image_column_model", ("gaussian_pixels",), None),),
    "structure": STRUCTURE,
    "structure_view": STRUCTURE + (("matplotlib", "matplotlib.pyplot", ("subplots",), "requirements-structure-tools.txt"),
                                    ("ase", "ase.visualize.plot", ("plot_atoms",), "requirements-structure-tools.txt")),
    "structure_simulation": STRUCTURE + (
        ("diffsims", "diffsims.generators.diffraction_generator", ("DiffractionGenerator",), "requirements-structure-tools.txt"),
        ("diffpy.structure", "diffpy.structure", ("Atom", "Lattice", "Structure"), None),
        ("transforms3d", "transforms3d.euler", ("euler2mat",), None),
    ),
    "scan_hdf5": IMAGE + (("h5py", "h5py", ("File",), None),),
    "scan_dm": IMAGE + (("ncempy", "ncempy.io.dm", ("fileDM",), None),),
    "ptyrad_cli": (
        ("numpy", "numpy", ("load",), None),
        ("scipy", "scipy.ndimage", ("gaussian_filter", "map_coordinates"), None),
        ("scipy", "scipy.optimize", ("least_squares",), None),
        ("scipy", "scipy.signal", ("find_peaks",), None),
    ),
}


def _normal(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def requirement(distribution, filename, seen=None):
    """Use the checked-in dependency policy instead of a second version list."""
    if distribution is None or filename is None:
        return None
    seen = set() if seen is None else seen
    if filename in seen:
        raise ValueError("recursive requirements include")
    seen.add(filename)
    inherited = []
    for raw in (ROOT / filename).read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line.startswith("-r "):
            inherited.append(line[3:].strip())
            continue
        match = re.fullmatch(r"([A-Za-z0-9_.-]+)\s*((?:(?:==|>=|<)\d+(?:\.\d+)*(?:,|$))+)", line)
        if match and _normal(match.group(1)) == _normal(distribution):
            return match.group(2)
    for included in inherited:
        found = requirement(distribution, included, seen.copy())
        if found is not None:
            return found
    raise ValueError("dependency policy missing for " + distribution + " in " + filename)


def compatible(actual, constraint):
    if constraint is None:
        return True
    # Qualified requirements use normal releases; unknown/prerelease versions
    # are reported conservatively rather than silently accepted.
    if re.fullmatch(r"\d+(?:\.\d+)*", actual) is None:
        return False
    parts = tuple(map(int, actual.split(".")))
    for clause in constraint.split(","):
        match = re.fullmatch(r"(==|>=|<)(\d+(?:\.\d+)*)", clause)
        if match is None:
            return False
        op, expected = match.groups()
        other = tuple(map(int, expected.split(".")))
        size = max(len(parts), len(other))
        left, right = parts + (0,) * (size-len(parts)), other + (0,) * (size-len(other))
        if not {"==": left == right, ">=": left >= right, "<": left < right}[op]:
            return False
    return True


def inspect(groups):
    if not groups or len(groups) > len(SPECS) or len(set(groups)) != len(groups) or any(g not in SPECS for g in groups):
        raise ValueError("unsupported or duplicate dependency group")
    cache, result = {}, {}
    for group in groups:
        checks = []
        for spec in SPECS[group]:
            if spec not in cache:
                distribution, module_name, symbols, policy = spec
                check = {"module": module_name, "distribution": distribution, "required_symbols": list(symbols),
                         "requirements_file": policy, "version": None, "constraint": None, "status": "unavailable"}
                try:
                    check["constraint"] = requirement(distribution, policy)
                    check["version"] = metadata.version(distribution) if distribution is not None else None
                    with redirect_stdout(sys.stderr):
                        imported = import_module(module_name)
                    for symbol in symbols:
                        if not callable(getattr(imported, symbol, None)):
                            raise ImportError("missing callable " + module_name + "." + symbol)
                    check["status"] = "available" if compatible(check["version"], check["constraint"]) else "version_mismatch"
                    if check["status"] == "version_mismatch":
                        check["reason"] = "Import succeeded, but version differs from the checked-in runtime policy; no execution was tested"
                except Exception as exc:
                    check["reason"] = (type(exc).__name__ + ": " + str(exc))[:300]
                cache[spec] = check
            checks.append(cache[spec])
        result[group] = {"ok": all(c["status"] == "available" for c in checks), "checks": checks}
    return {"schema_version": 1, "python_executable": sys.executable, "python_version": sys.version.split()[0],
            "groups": result, "scope": "imports_and_declared_versions_only", "scientific_execution": False}


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("supply one comma-separated group argument")
        print(json.dumps(inspect(sys.argv[1].split(",")), allow_nan=False, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"schema_version": 1, "error": (type(exc).__name__ + ": " + str(exc))[:300]}))
        raise SystemExit(1)
