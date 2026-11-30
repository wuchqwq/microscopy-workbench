#!/usr/bin/env python3
"""Assemble a native desktop distribution from explicit, prepared local inputs.

This tool never downloads, installs dependencies, signs code or publishes. The
caller supplies a relocatable Python with the release dependencies installed,
official Electron/Node trees and the compiled runtime from the reviewed source.
Native GUI acceptance and signing/notarization are separate release steps.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile

from desktop_windows_branding import brand_windows_executable, icon_frames


SKILLS = {"crystallography-compare", "microscopy-automation", "microscopy-observe-revise",
          "microscopy-router", "ptyrad-reconstruction"}
GROUPS = ("image", "dm_import", "saed", "saed_hcp", "gpa", "stem_s2", "structure",
          "structure_view", "structure_simulation", "scan_hdf5", "scan_dm", "ptyrad_cli")
MACHO = {b"\xce\xfa\xed\xfe": "<", b"\xcf\xfa\xed\xfe": "<",
         b"\xfe\xed\xfa\xce": ">", b"\xfe\xed\xfa\xcf": ">"}
FAT = {b"\xca\xfe\xba\xbe": (">", 20), b"\xbe\xba\xfe\xca": ("<", 20),
       b"\xca\xfe\xba\xbf": (">", 32), b"\xbf\xba\xfe\xca": ("<", 32)}
CPU = {0x01000007: "x64", 0x0100000c: "arm64", 7: "ia32", 12: "arm"}
PE_CPU = {0x8664: "x64", 0xaa64: "arm64", 0x14c: "ia32"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(file):
    digest = hashlib.sha256()
    with Path(file).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(file, value):
    with Path(file).open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(value, stream, ensure_ascii=True, allow_nan=False, sort_keys=True, indent=2)
        stream.write("\n")


def ordinary_directory(value):
    path = Path(value)
    require(path.is_absolute() and path.is_dir() and not path.is_symlink(),
            "An explicit ordinary absolute directory is required: " + str(path))
    return path.resolve()


def check_tree(root, allow_links=True):
    """Only relative internal links survive moving a complete input tree."""
    root = Path(root).resolve()
    for file in root.rglob("*"):
        if file.is_symlink():
            require(allow_links and not os.path.isabs(os.readlink(file)),
                    "Absolute or forbidden payload link: " + str(file))
            try:
                actual = file.resolve(strict=True)
            except (OSError, RuntimeError) as error:
                raise ValueError("Broken or cyclic payload link: " + str(file)) from error
            require(actual.is_relative_to(root), "Payload link escapes its input: " + str(file))
        else:
            require(file.is_dir() or file.is_file(), "Nonordinary payload entry: " + str(file))


def native_architectures(file):
    """Read Mach-O (including universal slices) or PE headers without execution."""
    file = Path(file)
    with file.open("rb") as stream:
        head = stream.read(64)
        magic = head[:4]
        if magic in MACHO:
            minimum = 32 if magic in (b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf") else 28
            require(len(head) >= minimum, "Truncated Mach-O header: " + str(file))
            machine = struct.unpack(MACHO[magic]+"I", head[4:8])[0]
            require(machine in CPU, "Unknown Mach-O CPU: " + str(file))
            return "darwin", {CPU[machine]}
        if magic in FAT:
            endian, stride = FAT[magic]
            require(len(head) >= 8, "Truncated universal Mach-O header")
            count = struct.unpack(endian+"I", head[4:8])[0]
            require(1 <= count <= 16, "Invalid universal Mach-O slice count")
            stream.seek(8)
            table = stream.read(count*stride)
            require(len(table) == count*stride, "Truncated universal Mach-O table")
            arches = set()
            for index in range(count):
                entry = table[index*stride:(index+1)*stride]
                machine = struct.unpack(endian+"I", entry[:4])[0]
                offset, size = struct.unpack(endian+("QQ" if stride == 32 else "II"), entry[8:24] if stride == 32 else entry[8:16])
                require(machine in CPU and offset >= 8+count*stride and size >= 28 and
                        offset+size <= file.stat().st_size, "Invalid universal Mach-O slice")
                stream.seek(offset)
                thin = stream.read(8)
                require(thin[:4] in MACHO and struct.unpack(MACHO[thin[:4]]+"I", thin[4:8])[0] == machine,
                        "Universal Mach-O slice contradicts its architecture table")
                require(size >= (32 if machine & 0x01000000 else 28), "Truncated universal Mach-O slice header")
                arches.add(CPU[machine])
            return "darwin", arches
        if head[:2] == b"MZ":
            require(len(head) == 64, "Truncated DOS/PE header: " + str(file))
            offset = struct.unpack("<I", head[60:64])[0]
            require(64 <= offset <= 1024*1024 and offset+6 <= file.stat().st_size, "Invalid PE header offset")
            stream.seek(offset)
            header = stream.read(6)
            require(header[:4] == b"PE\0\0", "Invalid PE signature: " + str(file))
            machine = struct.unpack("<H", header[4:6])[0]
            require(machine in PE_CPU, "Unknown PE machine type: " + str(file))
            return "win32", {PE_CPU[machine]}
    return None


def require_architecture(file, platform, arch):
    observed = native_architectures(file)
    require(observed is not None and observed[0] == platform and arch in observed[1],
            "Native architecture mismatch: " + str(file) + " requires " + platform + "/" + arch)
    return sorted(observed[1])


def architecture_inventory(root, platform, arch):
    rows = {}
    for file in sorted(root.rglob("*")):
        if not file.is_file() or file.is_symlink():
            continue
        relative = file.relative_to(root).as_posix()
        # pip's distlib ships foreign-architecture PE launchers as installer
        # data, also on macOS. They are not runtime executables or extensions.
        if "/site-packages/pip/_vendor/distlib/" in relative or "/site-packages/setuptools/" in relative and file.suffix == ".exe":
            continue
        observed = native_architectures(file)
        if observed is not None:
            require(observed[0] == platform and arch in observed[1], "Mixed native payload architecture: " + relative)
            rows[relative] = {"architectures": sorted(observed[1]), "pre_sign_sha256": sha256(file)}
    require(rows, "No native runtime binaries were assembled")
    return rows


def _skip_cache(_directory, names):
    return [name for name in names if name in {"__pycache__", ".pytest_cache"} or name.endswith((".pyc", ".pyo"))]


def copy_tree(source, destination):
    shutil.copytree(source, destination, symlinks=True, ignore=_skip_cache)


def copy_file(source, destination):
    require(Path(source).is_file() and not Path(source).is_symlink(), "Required ordinary file missing: " + str(source))
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def copy_markdown(source, destination):
    """Keep Skill-linked documentation without historical image/trace archives."""
    for file in sorted(source.rglob("*")):
        if file.is_file() and file.suffix.lower() in (".md", ".markdown"):
            copy_file(file, destination/file.relative_to(source))


def _run_json(argv, cwd, env, timeout=180):
    result = subprocess.run([str(value) for value in argv], cwd=cwd, env=env, capture_output=True,
                            text=True, encoding="utf-8", errors="replace", timeout=timeout, check=False)
    require(result.returncode == 0, "Bundled runtime probe failed: " + result.stderr[-4000:])
    require(len(result.stdout) <= 2*1024*1024, "Bundled runtime probe exceeded JSON budget")
    try:
        return json.loads(result.stdout)
    except ValueError as error:
        raise ValueError("Bundled runtime returned invalid probe JSON: " + result.stdout[-500:]) from error


PYTHON_PROBE = r'''
import importlib.metadata as metadata, json, pathlib, platform, sys
root=pathlib.Path(sys.argv[1]).resolve()
def inside(value):
    return pathlib.Path(value).resolve().is_relative_to(root)
assert inside(sys.executable) and inside(sys.prefix), "Python points outside the relocated payload"
assert all(inside(p) for p in sys.path), "Python imports depend on external developer paths"
assert sys.version_info[:2] == (3,13), "The declared bundled Python layout requires Python 3.13"
components=[]
for d in metadata.distributions():
    assert not d.read_text('direct_url.json'), "Direct/local Python installation requires separate review: "+d.metadata['Name']+"=="+d.version
    components.append({'name':d.metadata['Name'],'version':d.version,'license_expression':d.metadata.get('License-Expression')})
import numpy as np, tifffile
samples=pathlib.Path(sys.argv[2]); y,x=np.mgrid[:64,:64]
tifffile.imwrite(samples/'PUBLIC-SYNTHETIC-intensity-64.tiff',(100+200*(x>=32)+20*(y%2)).astype(np.uint16),metadata=None,photometric='minisblack')
yy,xx=np.indices((96,96)); values=np.zeros((96,96),dtype=np.float32)
spots=[[68.,48.],[28.,48.],[48.,68.],[48.,28.],[68.,68.],[28.,28.]]
for px,py in spots: values+=(100*np.exp(-((xx-px)**2+(yy-py)**2)/(2*1.1**2))).astype(np.float32)
values+=(1000*np.exp(-((xx-48)**2+(yy-48)**2)/(2*1.1**2))).astype(np.float32)
tifffile.imwrite(samples/'PUBLIC-SYNTHETIC-SAED-96.tiff',values,metadata=None,photometric='minisblack')
print(json.dumps({'version':platform.python_version(),'machine':platform.machine(),'platform':sys.platform,
 'components':sorted(components,key=lambda row:row['name'].lower()),'python_paths_inside_payload':True}))
'''


def native_probes(app, platform, arch, paths):
    """Execute copied runtimes in an isolated cwd, never a checkout/venv."""
    with tempfile.TemporaryDirectory(prefix="microscopy-bundle-probe-") as temporary:
        temporary = Path(temporary)
        env = {key: value for key, value in os.environ.items() if key not in {
            "PYTHONHOME", "PYTHONPATH", "NODE_OPTIONS", "NODE_PATH", "ELECTRON_RUN_AS_NODE",
            "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "DYLD_FALLBACK_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES"}}
        env.update(PYTHONNOUSERSITE="1", PYTHONDONTWRITEBYTECODE="1", MPLBACKEND="Agg",
                   MPLCONFIGDIR=str(temporary/"matplotlib"), NUMBA_CACHE_DIR=str(temporary/"numba"))
        if platform == "darwin":
            env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin"
        else:
            system = Path(env.get("SystemRoot", r"C:\Windows"))
            env["PATH"] = str(system/"System32") + os.pathsep + str(system)
        node = _run_json([app/paths["node_path"], "-p", "JSON.stringify({version:process.version,platform:process.platform,architecture:process.arch})"], temporary, env)
        require(node.get("platform") == platform and node.get("architecture") == arch,
                "Copied Node does not execute as the requested native target")
        require(re.fullmatch(r"v(?:22|24)\.\d+\.\d+", node.get("version", "")), "Bundled Node must use supported 22.x or 24.x")
        require(not node["version"].startswith("v22.") or int(node["version"].split(".")[1]) >= 12,
                "Bundled desktop Node 22 requires 22.12+")
        python = _run_json([app/paths["python_path"], "-I", "-B", "-c", PYTHON_PROBE,
                            app/"runtimes/python", app/"examples"], temporary, env)
        aliases = {"arm64": {"arm64", "aarch64"}, "x64": {"x86_64", "amd64"}}
        require(python.get("platform") == platform and python.get("machine", "").lower() in aliases[arch],
                "Copied Python does not execute as the requested native target")
        dependencies = _run_json([app/paths["python_path"], "-I", "-B", app/"runtime/tools/probe_science_dependencies.py",
                                  ",".join(GROUPS)], temporary, env)
        require(dependencies.get("scope") == "imports_and_declared_versions_only" and
                set(dependencies.get("groups", {})) == set(GROUPS) and
                all(row.get("ok") is True for row in dependencies["groups"].values()),
                "Release dependency import/policy probe failed: " + json.dumps(dependencies, ensure_ascii=True)[-6000:])
        # The live absolute path was checked by the probe, but must not be saved
        # as a future path dependency on the temporary assembly directory.
        dependencies["python_executable"] = paths["python_path"]
        return {"node": node, "python": python, "dependencies": dependencies}


def _check_host(platform):
    require(sys.platform == platform, "Assemble and probe on the target native platform; cross-platform binaries are not qualified by copying")


def assemble(args):
    require(args.platform == "darwin" or args.arch == "x64", "The Windows desktop resolver currently supports only x64")
    _check_host(args.platform)
    runtime, electron, node, python = [ordinary_directory(value) for value in
                                      (args.runtime, args.electron_dist, args.node_root, args.python_root)]
    materials = ordinary_directory(args.third_party_materials) if args.third_party_materials else None
    for source in (runtime, electron, node, python):
        check_tree(source)
    if materials is not None:
        check_tree(materials, allow_links=False)
    output = Path(args.output)
    require(output.is_absolute() and output.parent.is_dir() and not output.exists() and not output.is_symlink(),
            "Output must be a NEW absolute path under an existing directory")
    output = output.parent.resolve()/output.name
    require((args.platform == "darwin") == (output.suffix.lower() == ".app"), "macOS output requires .app; Windows output requires an ordinary folder")
    require(not any(output.is_relative_to(source) for source in (runtime, electron, node, python, materials) if source),
            "Output cannot be inside a build input")
    require(re.fullmatch(r"[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z][A-Za-z0-9-]*){2,}", args.bundle_id), "Invalid reverse-DNS bundle ID")
    require(args.product_name.strip() == args.product_name and 1 <= len(args.product_name) <= 80 and
            not any(ord(c) < 32 or c in '<>:"/\\|?*' for c in args.product_name), "Invalid portable product name")
    require(args.source_sha is None or re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", args.source_sha), "Invalid source commit SHA")
    package = json.loads((runtime/"package.json").read_text(encoding="utf-8"))
    version = package["version"]
    require(type(version) is str and re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version), "Runtime package requires an explicit version")
    require(args.version is None or args.version == version, "Requested release version differs from compiled runtime")
    required = ("tools/desktop_bundle_entry.mjs", "lib/desktop_bundle.mjs", "tools/probe_science_dependencies.py",
                "tools/image_workspace.py", "server.mjs", "science-server.mjs", "ui/image-panel/index.html",
                "crystallography/hexagonal.py", "requirements-desktop.txt", "LICENSE")
    for name in required:
        require((runtime/name).is_file(), "Required compiled runtime input missing: " + name)
    require({file.name for file in (runtime/"skills/scientific-agent").iterdir() if file.is_dir()} == SKILLS and
            all((runtime/"skills/scientific-agent"/name/"SKILL.md").is_file() for name in SKILLS),
            "All five scientific Skills must be present in the compiled runtime")
    is_mac = args.platform == "darwin"
    if not is_mac:
        require(args.resource_editor is not None, "Windows assembly requires the explicit locked --resource-editor build tool")
        editor = Path(args.resource_editor)
        require(editor.is_absolute() and editor.is_file() and not editor.is_symlink(),
                "Windows resource editor must be an explicit ordinary absolute file")
        icon_frames(runtime/"assets/windows/MicroscopyWorkbench.ico")
    electron_source = electron/"Electron.app" if is_mac else electron
    electron_binary = electron_source/("Contents/MacOS/Electron" if is_mac else "electron.exe")
    node_binary = node/("bin/node" if is_mac else "node.exe")
    python_binary = python/("bin/python3.13" if is_mac else "python.exe")
    for file in (electron_binary, node_binary, python_binary):
        require_architecture(file, args.platform, args.arch)
        if is_mac:
            require(file.stat().st_mode & stat.S_IXUSR, "Native executable permission missing: " + str(file))
    require(not (electron_source/("Contents/Resources/app" if is_mac else "resources/app")).exists(), "Electron input already contains an application")
    electron_version = (electron/"version").read_text(encoding="utf-8").strip()
    require(re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", electron_version), "Electron input needs its exact version file")
    paths = {"entrypoint": "runtime/tools/desktop_bundle_entry.mjs",
             "node_path": "runtimes/node/bin/node" if is_mac else "runtimes/node/node.exe",
             "python_path": "runtimes/python/bin/python3.13" if is_mac else "runtimes/python/python.exe",
             "electron_path": "../../MacOS/MicroscopyWorkbench" if is_mac else "../../"+args.product_name+".exe"}
    with tempfile.TemporaryDirectory(prefix="microscopy-desktop-stage-", dir=output.parent) as temporary:
        stage = Path(temporary)/output.name
        copy_tree(electron_source, stage)
        app = stage/("Contents/Resources/app" if is_mac else "resources/app")
        app.mkdir(parents=True)
        target = app/"runtime"
        target.mkdir()
        for name in ("lib", "tools", "ui", "crystallography", "capture_schemas", "skills"):
            if (runtime/name).is_dir():
                copy_tree(runtime/name, target/name)
        if not is_mac:
            copy_file(runtime/"assets/windows/MicroscopyWorkbench.ico", target/"assets/windows/MicroscopyWorkbench.ico")
        if (runtime/"docs").is_dir():
            copy_markdown(runtime/"docs", target/"docs")
        for name in ("server.mjs", "science-server.mjs", "package.json", "BUILD.json", "LICENSE"):
            if (runtime/name).is_file():
                copy_file(runtime/name, target/name)
        for source in sorted(runtime.glob("requirements*.txt")):
            copy_file(source, target/source.name)
        copy_file(node_binary, app/paths["node_path"])
        copy_tree(python, app/"runtimes/python")
        notices = app/"THIRD_PARTY_NOTICES"
        notices.mkdir()
        copy_file(node/"LICENSE", notices/"Node-LICENSE.txt")
        for name in ("LICENSE", "LICENSES.chromium.html"):
            copy_file(electron/name, notices/("Electron-"+name))
        python_licenses = [python/name for name in ("LICENSE.txt", "LICENSE", "lib/python3.13/LICENSE.txt", "Lib/LICENSE.txt") if (python/name).is_file()]
        require(python_licenses, "Relocatable Python license file is missing")
        copy_file(python_licenses[0], notices/"Python-LICENSE.txt")
        if materials is not None:
            # Corresponding sources and their full inventories are copied with
            # no runtime/cache/test filtering and no installation or extraction.
            shutil.copytree(materials, notices/"sources", symlinks=False)
        if is_mac:
            # Electron determines packaged status from the executable basename,
            # not the enclosing .app name. Keep the reviewed upstream input
            # unchanged and brand the actual copied executable before signing.
            (stage/"Contents/MacOS/Electron").rename(stage/"Contents/MacOS/MicroscopyWorkbench")
            icon = Path(__file__).resolve().parents[1]/"assets/macos/Micrograph.icns"
            require(icon.is_file() and icon.read_bytes()[:4] == b"icns", "Branded macOS icon missing")
            copy_file(icon, stage/"Contents/Resources/Micrograph.icns")
            for file in [stage/"Contents/Info.plist", *sorted((stage/"Contents/Frameworks").glob("*.app/Contents/Info.plist"))]:
                info = plistlib.loads(file.read_bytes())
                helper = file != stage/"Contents/Info.plist"
                suffix = ".helper."+re.sub(r"[^a-z0-9-]", "", file.parents[1].stem.lower().replace(" ", "-")) if helper else ""
                info.update(CFBundleIdentifier=args.bundle_id+suffix,
                            CFBundleName=file.parents[1].stem.replace("Electron", args.product_name) if helper else args.product_name,
                            CFBundleDisplayName=file.parents[1].stem.replace("Electron", args.product_name) if helper else args.product_name,
                            CFBundleShortVersionString=version.split("-")[0], CFBundleVersion=version.split("-")[0])
                if not helper:
                    info.pop("CFBundleIconName", None)
                    info["CFBundleIconFile"] = "Micrograph.icns"
                    info["CFBundleExecutable"] = "MicroscopyWorkbench"
                file.write_bytes(plistlib.dumps(info))
        else:
            (stage/"electron.exe").rename(stage/(args.product_name+".exe"))
            if (stage/"electron_wer.dll").exists():
                (stage/"electron_wer.dll").rename(stage/(args.product_name+"_wer.dll"))
            branding = brand_windows_executable(stage/(args.product_name+".exe"),
                target/"assets/windows/MicroscopyWorkbench.ico", version, args.product_name, editor, app/paths["node_path"])
        write_json(app/"package.json", {"name": "microscopy-workbench-desktop", "productName": args.product_name,
                   "version": version, "type": "module", "main": paths["entrypoint"], "private": True, "license": "MIT"})
        (app/"examples").mkdir()
        # A new path and a cwd outside the payload prove that execution is not
        # accidentally using the supplied build trees or their working dirs.
        check_tree(stage)
        native = architecture_inventory(stage, args.platform, args.arch)
        probes = native_probes(app, args.platform, args.arch, paths)
        samples = {
            "PUBLIC-SYNTHETIC-intensity-64.tiff": {"shape_yx": [64, 64], "dtype": "uint16", "formula": "100+200*(x>=32)+20*(y%2)", "physical_units": "unknown"},
            "PUBLIC-SYNTHETIC-SAED-96.tiff": {"shape_yx": [96, 96], "dtype": "float32", "center_xy": [48, 48],
                "spots_xy": [[68, 48], [28, 48], [48, 68], [48, 28], [68, 68], [28, 28]],
                "independent_reciprocal_scale_cycles_per_nm_per_px": [0.025, 0.025],
                "formula": "Six height-100 sigma-1.1 Gaussian spots plus a height-1000 central Gaussian; float32"}}
        for name, truth in samples.items():
            truth.update(synthetic=True, source_sha256=sha256(app/"examples"/name))
        write_json(app/"examples/TRUTH.json", samples)
        write_json(notices/"Python-components.json", probes["python"]["components"])
        if materials is not None:
            write_json(notices/"sources-SHA256.json", {file.relative_to(notices/"sources").as_posix(): sha256(file)
                       for file in sorted((notices/"sources").rglob("*")) if file.is_file()})
        write_json(app/"RUNTIME-SHA256.json", {file.relative_to(target).as_posix(): sha256(file)
                   for file in sorted(target.rglob("*")) if file.is_file() and not file.is_symlink()})
        write_json(app/"NATIVE-PRE-SIGN-SHA256.json", native)
        manifest = {"format": 2, "kind": "DESKTOP_DISTRIBUTION_CANDIDATE", "platform": args.platform,
            "architecture": args.arch, "version": version, "product_name": args.product_name,
            "bundle_id": args.bundle_id, "source_commit": args.source_sha, **paths,
            "electron_version": electron_version, "runtimes": probes,
            "node_binary_pre_sign_sha256": sha256(app/paths["node_path"]),
            "python_binary_pre_sign_sha256": sha256(app/paths["python_path"]),
            "native_inventory": "NATIVE-PRE-SIGN-SHA256.json", "runtime_inventory": "RUNTIME-SHA256.json",
            "signing": {"performed_by_assembler": False, "status": "NOT_SIGNED_OR_NOTARIZED_BY_ASSEMBLER",
                        "note": "Input signatures may be invalidated by assembly. Record final platform signing and notarization in the release evidence after this step."},
            "verification": {"native_architectures": "PASS", "relocated_runtime_imports": "PASS",
                             "native_gui": "NOT_TESTED_BY_ASSEMBLER", "clean_machine_install": "NOT_TESTED_BY_ASSEMBLER",
                             "scientific_validation": "Separate exact-artifact synthetic workflow evidence is required"},
            "third_party_materials": "THIRD_PARTY_NOTICES/sources" if materials is not None else None,
            "scope": "Local microscopy tools and five scientific Skills. Credentials are not supplied; material PDE solvers and PtyRAD GPU reconstruction are outside this release qualification"}
        if not is_mac:
            manifest["windows_branding"] = branding
        write_json(app/"BUNDLE.json", manifest)
        (app/"README.txt").write_text(
            args.product_name+" "+version+" ("+args.platform+" "+args.arch+")\n"
            "Open the application executable. Node and Python are carried by this distribution.\n"
            "Choose a separate writable analysis workspace; original scientific files remain read-only.\n"
            "examples contains public deterministic synthetic fixtures, not specimen validation.\n"
            "BUNDLE.json records the exact architecture, dependency imports and pre-sign inventories.\n"
            "Signing/notarization and native GUI acceptance are separate release evidence; inspect the release notes.\n"
            "Project code is MIT; bundled third-party components retain their own licenses and source notices.\n"
            "No account, credentials or real-model permission is included.\n", encoding="utf-8")
        check_tree(stage)
        require(not output.exists() and not output.is_symlink(), "Output appeared during assembly; existing data is never replaced")
        stage.rename(output)
    return {"result": "ASSEMBLED_NATIVE_CANDIDATE", "output": str(output), "platform": args.platform,
            "architecture": args.arch, "version": version, "native_files": len(native),
            "signing": "NOT_PERFORMED", "gui_acceptance": "SEPARATE_RELEASE_CHECK_REQUIRED"}


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    for name in ("runtime", "electron-dist", "node-root", "python-root", "output"):
        result.add_argument("--"+name, required=True)
    result.add_argument("--platform", required=True, choices=("darwin", "win32"))
    result.add_argument("--arch", required=True, choices=("arm64", "x64"))
    result.add_argument("--version", help="Optional equality assertion against runtime/package.json")
    result.add_argument("--source-sha", help="Reviewed source commit; recorded without deriving it from the caller's cwd")
    result.add_argument("--product-name", default="Microscopy Workbench")
    result.add_argument("--bundle-id", default="org.microscopy.workbench")
    result.add_argument("--third-party-materials", help="Complete prepared notices/source archives; copied without filtering")
    result.add_argument("--resource-editor", help="Windows only: explicit integrity-locked desktop-runtime/node_modules/resedit-cli/dist/cli.js")
    return result


def main():
    try:
        print(json.dumps(assemble(parser().parse_args()), ensure_ascii=True, allow_nan=False))
        return 0
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
        print("Desktop assembly stopped: "+str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
