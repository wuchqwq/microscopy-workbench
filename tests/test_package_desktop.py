"""Portable assembler contracts using synthetic native headers, never host apps.

Actual platform binary execution and GUI qualification belong to the release
matrix; these tests cover packaging/relocation and failure before publication.
"""
import importlib.util
import json
from pathlib import Path
import plistlib
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"tools"))
SPEC = importlib.util.spec_from_file_location("package_desktop", ROOT/"tools/package_desktop.py")
packager = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(packager)
import desktop_windows_branding as windows_branding


def binary_bytes(platform, arch):
    if platform == "darwin":
        cpu = {"x64": 0x01000007, "arm64": 0x0100000c}[arch]
        return struct.pack("<IIIIIIII", 0xfeedfacf, cpu, 0, 2, 0, 0, 0, 0)
    head = bytearray(64)
    head[:2] = b"MZ"
    struct.pack_into("<I", head, 60, 64)
    return bytes(head)+b"PE\0\0"+struct.pack("<H", {"x64": 0x8664, "arm64": 0xaa64}[arch])+b"\0"*32


def write(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(value if isinstance(value, bytes) else value.encode("utf-8"))


class NativeHeaders(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="desktop-headers-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

    def test_macho_pe_and_actual_universal_slices(self):
        for platform in ("darwin", "win32"):
            for arch in ("arm64", "x64"):
                file = self.root/(platform+"-"+arch)
                write(file, binary_bytes(platform, arch))
                self.assertEqual(packager.native_architectures(file), (platform, {arch}))
                packager.require_architecture(file, platform, arch)
                with self.assertRaisesRegex(ValueError, "mismatch"):
                    packager.require_architecture(file, platform, "x64" if arch == "arm64" else "arm64")
        fat = self.root/"universal"
        first, second = binary_bytes("darwin", "arm64"), binary_bytes("darwin", "x64")
        table = struct.pack(">II", 0xcafebabe, 2)
        table += struct.pack(">IIIII", 0x0100000c, 0, 48, len(first), 0)
        table += struct.pack(">IIIII", 0x01000007, 0, 48+len(first), len(second), 0)
        write(fat, table+first+second)
        self.assertEqual(packager.native_architectures(fat), ("darwin", {"arm64", "x64"}))
        # A declared slice is not proof unless its embedded header agrees.
        write(fat, table+second+first)
        with self.assertRaisesRegex(ValueError, "contradicts"):
            packager.native_architectures(fat)

    def test_truncated_unrecognized_or_foreign_images_do_not_qualify(self):
        file = self.root/"broken"
        for value in (b"MZ", b"\xcf\xfa\xed\xfe", binary_bytes("darwin", "arm64")[:28], struct.pack(">II", 0xcafebabe, 100)):
            write(file, value)
            with self.assertRaises(ValueError):
                packager.native_architectures(file)
        write(file, "a script is not a native runtime")
        self.assertIsNone(packager.native_architectures(file))
        with self.assertRaisesRegex(ValueError, "mismatch"):
            packager.require_architecture(file, "win32", "x64")

    def test_only_relative_contained_nonbroken_links_survive(self):
        payload = self.root/"payload"
        write(payload/"inside/target", "payload")
        write(self.root/"outside", "ordinary file outside the payload")
        link = payload/"inside/link"
        try:
            link.symlink_to("target")
        except OSError as error:
            self.skipTest("Test host cannot create symbolic links: "+str(error))
        packager.check_tree(payload)
        link.unlink(); link.symlink_to(payload/"inside/target")
        with self.assertRaisesRegex(ValueError, "Absolute"):
            packager.check_tree(payload)
        link.unlink(); link.symlink_to("missing")
        with self.assertRaisesRegex(ValueError, "Broken"):
            packager.check_tree(payload)
        # Windows distinguishes file/directory symlinks. Use a real file and
        # native path separators so this tests containment, not a malformed link.
        link.unlink(); link.symlink_to(Path("..")/".."/"outside")
        self.assertEqual(link.resolve(strict=True), (self.root/"outside").resolve())
        with self.assertRaisesRegex(ValueError, "escapes"):
            packager.check_tree(payload)


class WindowsIconReadback(unittest.TestCase):
    """Resource-selection and pixel-identity contracts; Win32 reads run in CI."""

    def test_explicit_installer_group_and_metadata_normalization_keep_pixel_identity_strict(self):
        icon = ROOT/"assets/windows/MicroscopyWorkbench.ico"
        frames = windows_branding.icon_frames(icon)
        normalized = [{**frame, "planes": 1} for frame in frames]
        group = {"name": "MAINICON", "language": 1033, "frames": normalized}
        auxiliary = {"name": "Z_GROUPICON", "language": 1033, "frames": []}
        with patch.object(windows_branding, "_resource_groups", return_value=[auxiliary, group]):
            result = windows_branding.verify_icon_resources(Path("readback-stub.exe"), icon, group_name="MAINICON")
            self.assertEqual(result["sizes"], [16, 24, 32, 48, 64, 128, 256])
            with self.assertRaisesRegex(ValueError, "exactly one"):
                windows_branding.verify_icon_resources(Path("readback-stub.exe"), icon)
            with self.assertRaisesRegex(ValueError, "missing"):
                windows_branding.verify_icon_resources(Path("readback-stub.exe"), icon, group_name="WRONG")
        # A retained old/default artwork or one missing size cannot qualify,
        # even if another resource elsewhere has the expected project image.
        for wrong_frames in (normalized[:-1], [{**normalized[0], "data": b"other icon pixels"}, *normalized[1:]]):
            with patch.object(windows_branding, "_resource_groups", return_value=[{**group, "frames": wrong_frames}]):
                with self.assertRaisesRegex(ValueError, "differs"):
                    windows_branding.verify_icon_resources(Path("readback-stub.exe"), icon)


class DesktopAssembly(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="desktop package 合成 ")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        self.runtime, self.electron, self.node, self.python, self.materials = [self.root/name for name in
            ("compiled", "electron", "node", "python", "sources")]
        for directory in (self.runtime, self.electron, self.node, self.python, self.materials):
            directory.mkdir()
        write(self.runtime/"package.json", json.dumps({"name": "microscopy-workbench", "version": "0.2.0"}))
        write(self.runtime/"assets/windows/MicroscopyWorkbench.ico", (ROOT/"assets/windows/MicroscopyWorkbench.ico").read_bytes())
        self.editor = self.root/"resedit-cli.js"
        write(self.editor, b"Synthetic editor fixture; not executable")
        for name in ("tools/desktop_bundle_entry.mjs", "lib/desktop_bundle.mjs", "tools/probe_science_dependencies.py",
                     "tools/image_workspace.py", "server.mjs", "science-server.mjs", "ui/image-panel/index.html",
                     "crystallography/hexagonal.py", "requirements-desktop.txt", "requirements-images.txt", "LICENSE", "BUILD.json"):
            write(self.runtime/name, "public packaging fixture\n")
        for name in packager.SKILLS:
            write(self.runtime/"skills/scientific-agent"/name/"SKILL.md", "# Public instruction fixture\n")
            write(self.runtime/"skills/scientific-agent"/name/"tests/test_copy.py", "# Retain complete Skill files\n")
        write(self.runtime/"docs/user.md", "Public skill-linked reference\n")
        write(self.runtime/"docs/validation/old-large-trace.gz", b"Historical artifact excluded from the desktop runtime")
        write(self.runtime/"tools/__pycache__/stale.pyc", b"do not package bytecode")
        write(self.electron/"version", "45.2.1\n")
        write(self.electron/"LICENSE", "Electron public license fixture\n")
        write(self.electron/"LICENSES.chromium.html", "Chromium public notices fixture\n")
        write(self.node/"LICENSE", "Node public license fixture\n")
        write(self.python/"LICENSE.txt", "Python public license fixture\n")
        write(self.materials/"metadata.json", '{"public":true}')
        write(self.materials/"source/tests/complete.py", "# Corresponding sources must not lose tests\n")
        write(self.materials/"source/__pycache__/retained-source-file", "Complete materials copy has no filter\n")

    def inputs(self, platform, arch):
        self.platform, self.arch = platform, arch
        if platform == "darwin":
            write(self.electron/"Electron.app/Contents/MacOS/Electron", binary_bytes(platform, arch))
            write(self.electron/"Electron.app/Contents/Info.plist", plistlib.dumps({"CFBundleName": "Electron", "CFBundleExecutable": "Electron"}))
            write(self.electron/"Electron.app/Contents/Frameworks/Electron Helper.app/Contents/Info.plist", plistlib.dumps({"CFBundleName": "Electron Helper", "CFBundleExecutable": "Electron Helper"}))
            write(self.electron/"Electron.app/Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper", binary_bytes(platform, arch))
            self.node_binary, self.python_binary = self.node/"bin/node", self.python/"bin/python3.13"
            self.extension = self.python/"lib/python3.13/site-packages/numpy/native.so"
            output = self.root/"Microscopy Workbench.app"
        else:
            write(self.electron/"electron.exe", binary_bytes(platform, arch))
            write(self.electron/"electron_wer.dll", binary_bytes(platform, arch))
            self.node_binary, self.python_binary = self.node/"node.exe", self.python/"python.exe"
            self.extension = self.python/"Lib/site-packages/numpy/native.pyd"
            output = self.root/"MicroscopyWorkbench"
        for file in (self.node_binary, self.python_binary, self.extension):
            write(file, binary_bytes(platform, arch))
            file.chmod(0o755)
        for file in self.electron.rglob("*"):
            if file.is_file() and file.name in ("Electron", "Electron Helper"):
                file.chmod(0o755)
        return packager.parser().parse_args([
            "--runtime", str(self.runtime), "--electron-dist", str(self.electron), "--node-root", str(self.node),
            "--python-root", str(self.python), "--output", str(output), "--platform", platform, "--arch", arch,
            "--version", "0.2.0", "--source-sha", "e"*40, "--third-party-materials", str(self.materials),
            "--resource-editor", str(self.editor)])

    def fake_native_probes(self, app, platform, arch, paths):
        # Explicit test double: native processes are verified in OS release CI.
        self.assertNotEqual(app.parent, self.runtime)
        self.assertTrue((app/paths["node_path"]).is_file())
        self.assertTrue((app/paths["python_path"]).is_file())
        for name in ("PUBLIC-SYNTHETIC-intensity-64.tiff", "PUBLIC-SYNTHETIC-SAED-96.tiff"):
            write(app/"examples"/name, "Synthetic test stub; not an actual image")
        return {"node": {"platform": platform, "architecture": arch, "version": "v24.22.3"},
                "python": {"version": "3.13.18", "components": [{"name": "numpy", "version": "2.5.4"}]},
                "dependencies": {"scope": "test_double_not_platform_evidence", "groups": {}}}

    def assemble(self, args):
        with patch.object(packager, "_check_host"), patch.object(packager, "native_probes", side_effect=self.fake_native_probes), \
             patch.object(packager, "brand_windows_executable", side_effect=self.fake_branding):
            return packager.assemble(args)

    def fake_branding(self, executable, icon, version, product_name, editor, node):
        # Synthetic headers have no PE resources. Real resource readback is a
        # separate mandatory check on the native release artifacts.
        self.assertTrue(executable.is_relative_to(self.root))
        self.assertFalse(executable.is_relative_to(self.electron))
        self.assertEqual(executable.name, product_name+".exe")
        self.assertEqual((version, editor), ("0.2.0", self.editor))
        self.assertEqual(node.name, "node.exe")
        self.assertTrue(node.is_file())
        self.assertEqual(icon.read_bytes(), (self.runtime/"assets/windows/MicroscopyWorkbench.ico").read_bytes())
        executable.write_bytes(executable.read_bytes()+b"SYNTHETIC-BRANDING-BOUNDARY")
        return {"result": "SYNTHETIC_TEST_DOUBLE_NOT_NATIVE_EVIDENCE"}

    def assert_payload(self, args):
        original = {str(file.relative_to(self.root)): packager.sha256(file) for source in
                    (self.runtime, self.electron, self.node, self.python, self.materials) for file in source.rglob("*") if file.is_file()}
        result = self.assemble(args)
        self.assertEqual(result["result"], "ASSEMBLED_NATIVE_CANDIDATE")
        outer = Path(args.output)
        app = outer/("Contents/Resources/app" if args.platform == "darwin" else "resources/app")
        manifest = json.loads((app/"BUNDLE.json").read_text())
        self.assertEqual((manifest["format"], manifest["platform"], manifest["architecture"], manifest["version"]),
                         (2, args.platform, args.arch, "0.2.0"))
        self.assertEqual(manifest["source_commit"], "e"*40)
        self.assertFalse(manifest["signing"]["performed_by_assembler"])
        self.assertEqual(manifest["verification"]["native_gui"], "NOT_TESTED_BY_ASSEMBLER")
        self.assertNotIn("microscopy-desktop-stage-", json.dumps(manifest))
        self.assertEqual(manifest["node_binary_pre_sign_sha256"], packager.sha256(app/manifest["node_path"]))
        self.assertEqual(manifest["python_binary_pre_sign_sha256"], packager.sha256(app/manifest["python_path"]))
        self.assertTrue((app/manifest["electron_path"]).is_file())
        self.assertEqual({p.name for p in (app/"runtime/skills/scientific-agent").iterdir()}, packager.SKILLS)
        self.assertTrue((app/"runtime/skills/scientific-agent/microscopy-router/tests/test_copy.py").is_file())
        self.assertTrue((app/"runtime/requirements-desktop.txt").is_file())
        self.assertTrue((app/"runtime/docs/user.md").is_file())
        self.assertFalse((app/"runtime/docs/validation/old-large-trace.gz").exists())
        self.assertFalse((app/"runtime/tools/__pycache__").exists())
        self.assertTrue((app/"THIRD_PARTY_NOTICES/sources/source/tests/complete.py").is_file())
        self.assertTrue((app/"THIRD_PARTY_NOTICES/sources/source/__pycache__/retained-source-file").is_file())
        inventory = json.loads((app/"RUNTIME-SHA256.json").read_text())
        self.assertTrue(all(packager.sha256(app/"runtime"/name) == digest for name, digest in inventory.items()))
        self.assertEqual(original, {str(file.relative_to(self.root)): packager.sha256(file) for source in
                         (self.runtime, self.electron, self.node, self.python, self.materials) for file in source.rglob("*") if file.is_file()})
        relocated = self.root/("Relocated 空间.app" if args.platform == "darwin" else "Relocated 空间")
        outer.rename(relocated)
        moved_app = relocated/("Contents/Resources/app" if args.platform == "darwin" else "resources/app")
        self.assertTrue((moved_app/manifest["electron_path"]).is_file())
        self.assertTrue((moved_app/manifest["node_path"]).is_file())
        self.assertTrue((moved_app/manifest["python_path"]).is_file())
        return relocated, moved_app

    @unittest.skipIf(sys.platform == "win32", "Synthetic macOS payload needs POSIX executable mode bits; native macOS CI runs this case")
    def test_mac_apple_silicon_payload_and_helper_branding(self):
        args = self.inputs("darwin", "arm64")
        outer, _ = self.assert_payload(args)
        info = plistlib.loads((outer/"Contents/Info.plist").read_bytes())
        self.assertEqual(info["CFBundleName"], "Microscopy Workbench")
        self.assertEqual(info["CFBundleExecutable"], "MicroscopyWorkbench")
        self.assertTrue((outer/"Contents/MacOS/MicroscopyWorkbench").is_file())
        self.assertFalse((outer/"Contents/MacOS/Electron").exists())
        manifest = json.loads((outer/"Contents/Resources/app/BUNDLE.json").read_text())
        self.assertEqual(manifest["electron_path"], "../../MacOS/MicroscopyWorkbench")
        native = json.loads((outer/"Contents/Resources/app/NATIVE-PRE-SIGN-SHA256.json").read_text())
        self.assertIn("Contents/MacOS/MicroscopyWorkbench", native)
        self.assertNotIn("Contents/MacOS/Electron", native)
        self.assertEqual(info["CFBundleShortVersionString"], "0.2.0")
        helper = plistlib.loads((outer/"Contents/Frameworks/Electron Helper.app/Contents/Info.plist").read_bytes())
        self.assertEqual(helper["CFBundleName"], "Microscopy Workbench Helper")

    @unittest.skipIf(sys.platform == "win32", "Synthetic macOS payload needs POSIX executable mode bits; native macOS CI runs this case")
    def test_mac_intel_payload_uses_x64_evidence(self):
        self.assert_payload(self.inputs("darwin", "x64"))

    def test_windows_native_payload_renames_executable_and_crash_helper(self):
        outer, app = self.assert_payload(self.inputs("win32", "x64"))
        self.assertTrue((outer/"Microscopy Workbench.exe").is_file())
        self.assertTrue((outer/"Microscopy Workbench_wer.dll").is_file())
        self.assertFalse((outer/"electron.exe").exists())
        self.assertTrue((app/"runtime/assets/windows/MicroscopyWorkbench.ico").is_file())
        native = json.loads((app/"NATIVE-PRE-SIGN-SHA256.json").read_text())
        self.assertEqual(native["Microscopy Workbench.exe"]["pre_sign_sha256"], packager.sha256(outer/"Microscopy Workbench.exe"))
        self.assertNotEqual(native["Microscopy Workbench.exe"]["pre_sign_sha256"], packager.sha256(self.electron/"electron.exe"))

    def test_windows_missing_icon_or_editor_and_failed_branding_prevent_output(self):
        args = self.inputs("win32", "x64")
        args.resource_editor = None
        with self.assertRaisesRegex(ValueError, "--resource-editor"):
            self.assemble(args)
        args.resource_editor = str(self.editor)
        with patch.object(packager, "_check_host"), patch.object(packager, "brand_windows_executable", side_effect=ValueError("Icon resource update failed")):
            with self.assertRaisesRegex(ValueError, "Icon resource"):
                packager.assemble(args)
        self.assertFalse(Path(args.output).exists())
        (self.runtime/"assets/windows/MicroscopyWorkbench.ico").unlink()
        with self.assertRaisesRegex(ValueError, "ordinary absolute file"):
            self.assemble(args)
        self.assertFalse(Path(args.output).exists())

    def test_existing_output_and_version_mismatch_leave_inputs_untouched(self):
        args = self.inputs("win32", "x64")
        output = Path(args.output); output.mkdir(); write(output/"keep", "original")
        with self.assertRaisesRegex(ValueError, "NEW"):
            self.assemble(args)
        self.assertEqual((output/"keep").read_text(), "original")
        args.output = str(self.root/"new-output"); args.version = "0.2.1"
        with self.assertRaisesRegex(ValueError, "differs"):
            self.assemble(args)
        self.assertFalse(Path(args.output).exists())
        args.version = "0.2.0"; args.arch = "arm64"
        with self.assertRaisesRegex(ValueError, "Windows.*only x64"):
            self.assemble(args)
        self.assertFalse(Path(args.output).exists())

    def test_mixed_python_extension_prevents_publishing_any_output(self):
        # PE fixtures do not require POSIX mode bits, so every test host covers
        # a foreign architecture in a copied dependency (not only its main exe).
        args = self.inputs("win32", "x64")
        write(self.extension, binary_bytes("win32", "arm64"))
        with self.assertRaisesRegex(ValueError, "Mixed native"):
            self.assemble(args)
        self.assertFalse(Path(args.output).exists())
        self.assertEqual(list(self.root.glob("microscopy-desktop-stage-*")), [])

    def test_probe_failure_and_missing_skill_never_publish(self):
        args = self.inputs("win32", "x64")
        with patch.object(packager, "_check_host"), patch.object(packager, "native_probes", side_effect=ValueError("Unusable copied SciPy")), \
             patch.object(packager, "brand_windows_executable", side_effect=self.fake_branding):
            with self.assertRaisesRegex(ValueError, "SciPy"):
                packager.assemble(args)
        self.assertFalse(Path(args.output).exists())
        (self.runtime/"skills/scientific-agent/microscopy-router/SKILL.md").unlink()
        with self.assertRaisesRegex(ValueError, "five scientific"):
            self.assemble(args)
        self.assertFalse(Path(args.output).exists())

    def test_runtime_probes_are_isolated_and_require_all_cpu_groups(self):
        args = self.inputs("win32", "x64")
        app = self.root/"probe-app"
        app.mkdir(); (app/"examples").mkdir()
        paths = {"node_path": "runtimes/node/node.exe", "python_path": "runtimes/python/python.exe"}
        calls = []
        def reply(argv, cwd, env, timeout=180):
            calls.append((argv, cwd, env))
            self.assertNotIn("PYTHONPATH", env)
            self.assertNotIn("NODE_OPTIONS", env)
            self.assertEqual(env["PYTHONDONTWRITEBYTECODE"], "1")
            self.assertNotEqual(cwd, self.runtime)
            if len(calls) == 1:
                return {"version": "v24.22.3", "architecture": "x64", "platform": "win32"}
            if len(calls) == 2:
                self.assertEqual(argv[1:3], ["-I", "-B"])
                return {"version": "3.13.18", "machine": "AMD64", "platform": "win32"}
            self.assertEqual(argv[-1], ",".join(packager.GROUPS))
            return {"scope": "imports_and_declared_versions_only", "groups": {key: {"ok": key != "saed_hcp"} for key in packager.GROUPS}}
        with patch.object(packager, "_run_json", side_effect=reply), patch.dict(packager.os.environ, {"PYTHONPATH": "untrusted", "NODE_OPTIONS": "untrusted"}):
            with self.assertRaisesRegex(ValueError, "Release dependency"):
                packager.native_probes(app, "win32", "x64", paths)
        self.assertEqual(len(calls), 3)


if __name__ == "__main__":
    unittest.main()
