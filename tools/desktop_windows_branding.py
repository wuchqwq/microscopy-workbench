#!/usr/bin/env python3
"""Windows release branding and native resource readback, without signing.

Only the staged application executable is edited. The reviewed Electron input
is untouched. resedit-cli is a build-only, integrity-locked resource editor;
Win32 data/resource APIs independently read the result without executing it.
"""
from __future__ import annotations

import ctypes
from ctypes import wintypes
import hashlib
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile


# dist/cli.js in desktop-runtime's locked resedit-cli@3.1.1 package.
# Keep this content assertion in sync with that reviewed build-tool dependency.
RESOURCE_EDITOR_SHA256 = "6b83b378209a8f02c7bb5685af7a5c691cc533da938613362827e0f0d01c4ad9"
REQUIRED_ICON_SIZES = {16, 32, 48, 64, 256}
VERSION_FIELDS = ("CompanyName", "FileDescription", "ProductName", "InternalName",
                  "OriginalFilename", "FileVersion", "ProductVersion")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def ordinary_file(value):
    path = Path(value)
    require(path.is_absolute() and path.is_file() and not path.is_symlink(),
            "An explicit ordinary absolute file is required: " + str(path))
    return path.resolve()


def icon_frames(icon):
    """Validate the complete ICO directory, retaining encoded pixels for comparison."""
    icon = ordinary_file(icon)
    require(6 <= icon.stat().st_size <= 8*1024*1024, "Invalid Windows icon size")
    data = icon.read_bytes()
    reserved, kind, count = struct.unpack_from("<HHH", data)
    require(reserved == 0 and kind == 1 and 1 <= count <= 64, "Invalid Windows ICO header")
    directory_end = 6+16*count
    require(directory_end <= len(data), "Truncated Windows ICO directory")
    frames, spans = [], []
    for index in range(count):
        width, height, colors, reserved, planes, bits, length, offset = struct.unpack_from("<BBBBHHII", data, 6+16*index)
        width, height = width or 256, height or 256
        require(reserved == 0 and width == height and length > 0 and
                offset >= directory_end and offset+length <= len(data), "Invalid Windows ICO image entry")
        require(not any(offset < end and offset+length > start for start, end in spans), "Overlapping Windows ICO images")
        spans.append((offset, offset+length))
        frames.append({"width": width, "height": height, "colors": colors, "planes": planes,
                       "bits": bits, "data": data[offset:offset+length]})
    require(len({frame["width"] for frame in frames}) == count, "Duplicate Windows ICO size")
    require(REQUIRED_ICON_SIZES <= {frame["width"] for frame in frames}, "Windows icon is missing required display sizes")
    return frames


def _windows_library(name):
    require(sys.platform == "win32", "Windows resource verification requires a native Windows host")
    return ctypes.WinDLL(name, use_last_error=True)


def _check(value, operation):
    if not value:
        raise ctypes.WinError(ctypes.get_last_error(), operation)
    return value


def _resource_argument(name):
    return ctypes.c_void_p(name) if isinstance(name, int) else ctypes.cast(ctypes.c_wchar_p(name), ctypes.c_void_p)


def _resource_groups(executable):
    """Read each RT_GROUP_ICON and its RT_ICON images as data, never load code."""
    executable = ordinary_file(executable)
    kernel = _windows_library("kernel32.dll")
    kernel.LoadLibraryExW.argtypes = [wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD]
    kernel.LoadLibraryExW.restype = wintypes.HMODULE
    kernel.FreeLibrary.argtypes = [wintypes.HMODULE]
    kernel.FreeLibrary.restype = wintypes.BOOL
    name_callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ssize_t)
    language_callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, wintypes.WORD, ctypes.c_ssize_t)
    kernel.EnumResourceNamesW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, name_callback, ctypes.c_ssize_t]
    kernel.EnumResourceNamesW.restype = wintypes.BOOL
    kernel.EnumResourceLanguagesW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, language_callback, ctypes.c_ssize_t]
    kernel.EnumResourceLanguagesW.restype = wintypes.BOOL
    kernel.FindResourceExW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, wintypes.WORD]
    kernel.FindResourceExW.restype = wintypes.HRSRC
    kernel.FindResourceW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p]
    kernel.FindResourceW.restype = wintypes.HRSRC
    kernel.SizeofResource.argtypes = [wintypes.HMODULE, wintypes.HRSRC]
    kernel.SizeofResource.restype = wintypes.DWORD
    kernel.LoadResource.argtypes = [wintypes.HMODULE, wintypes.HRSRC]
    kernel.LoadResource.restype = wintypes.HGLOBAL
    kernel.LockResource.argtypes = [wintypes.HGLOBAL]
    kernel.LockResource.restype = ctypes.c_void_p
    # AS_DATAFILE_EXCLUSIVE | AS_IMAGE_RESOURCE: no DLL entrypoint or imports.
    module = _check(kernel.LoadLibraryExW(str(executable), None, 0x60), "Load executable resources as data")
    try:
        names = []

        @name_callback
        def collect_name(_module, _kind, name, _parameter):
            names.append((name or 0) if (name or 0) <= 0xffff else ctypes.wstring_at(name))
            return True

        _check(kernel.EnumResourceNamesW(module, ctypes.c_void_p(14), collect_name, 0), "Enumerate icon groups")
        require(1 <= len(names) <= 256, "Invalid executable icon group count")

        def resource(kind, name, language):
            handle = kernel.FindResourceExW(module, ctypes.c_void_p(kind), _resource_argument(name), language)
            if not handle:
                # A group may reference language-neutral image resources.
                handle = kernel.FindResourceW(module, _resource_argument(name), ctypes.c_void_p(kind))
            _check(handle, "Find icon resource")
            length = kernel.SizeofResource(module, handle)
            require(0 < length <= 8*1024*1024, "Invalid executable icon resource size")
            loaded = _check(kernel.LoadResource(module, handle), "Load icon resource")
            pointer = _check(kernel.LockResource(loaded), "Read icon resource")
            return ctypes.string_at(pointer, length)

        groups = []
        for name in names:
            languages = []

            @language_callback
            def collect_language(_module, _kind, _name, language, _parameter):
                languages.append(language)
                return True

            _check(kernel.EnumResourceLanguagesW(module, ctypes.c_void_p(14), _resource_argument(name), collect_language, 0), "Enumerate icon languages")
            require(1 <= len(languages) <= 256, "Invalid executable icon language count")
            for language in languages:
                directory = resource(14, name, language)
                require(len(directory) >= 6, "Truncated executable icon directory")
                reserved, kind, count = struct.unpack_from("<HHH", directory)
                require(reserved == 0 and kind == 1 and 1 <= count <= 64 and len(directory) == 6+14*count,
                        "Invalid executable icon directory")
                frames = []
                for index in range(count):
                    width, height, colors, reserved, planes, bits, length, identifier = struct.unpack_from("<BBBBHHIH", directory, 6+14*index)
                    pixels = resource(3, identifier, language)
                    require(reserved == 0 and len(pixels) == length, "Executable icon image size disagrees with directory")
                    frames.append({"width": width or 256, "height": height or 256, "colors": colors,
                                   "planes": planes, "bits": bits, "data": pixels})
                groups.append({"name": name, "language": language, "frames": frames})
        return groups
    finally:
        _check(kernel.FreeLibrary(module), "Release resource data handle")


def verify_icon_resources(executable, icon, group_name=None):
    """Read the sole app icon or an explicitly named installer icon group.

    resedit removes the Electron icon groups and writes one application group.
    Inno Setup writes the setup/uninstaller artwork to MAINICON and may retain
    auxiliary Z_* wizard resources. Do not infer a default from enumeration order.
    """
    expected = icon_frames(icon)
    groups = _resource_groups(executable)
    names = {group["name"] for group in groups}
    if group_name is None:
        require(len(names) == 1, "Application must have exactly one icon group")
        group_name = next(iter(names))
    require(group_name in names, "Required executable icon group is missing: " + str(group_name))
    defaults = [group for group in groups if group["name"] == group_name]
    expected_by_size = {frame["width"]: frame for frame in expected}
    for group in defaults:
        observed = {frame["width"]: frame for frame in group["frames"]}
        require(len(observed) == len(group["frames"]) and observed.keys() == expected_by_size.keys() and
                all(frame["height"] == expected_by_size[size]["height"] and
                    frame["data"] == expected_by_size[size]["data"] and
                    frame["planes"] in (0, 1) and frame["bits"] in (0, 32)
                    for size, frame in observed.items()),
                "Default executable icon differs from the project ICO: " + str(executable))
    return {"result": "PASS", "icon_group": group_name,
            "languages": [group["language"] for group in defaults],
            "sizes": sorted(expected_by_size), "ico_sha256": hashlib.sha256(Path(icon).read_bytes()).hexdigest(),
            "image_sha256": {str(size): hashlib.sha256(frame["data"]).hexdigest() for size, frame in sorted(expected_by_size.items())}}


def _version_info(executable):
    version = _windows_library("version.dll")
    version.GetFileVersionInfoSizeW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(wintypes.DWORD)]
    version.GetFileVersionInfoSizeW.restype = wintypes.DWORD
    version.GetFileVersionInfoW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p]
    version.GetFileVersionInfoW.restype = wintypes.BOOL
    version.VerQueryValueW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(wintypes.UINT)]
    version.VerQueryValueW.restype = wintypes.BOOL
    path = str(ordinary_file(executable))
    ignored = wintypes.DWORD()
    length = _check(version.GetFileVersionInfoSizeW(path, ctypes.byref(ignored)), "Read executable version size")
    require(length <= 1024*1024, "Executable version resource exceeds budget")
    buffer = ctypes.create_string_buffer(length)
    _check(version.GetFileVersionInfoW(path, 0, length, buffer), "Read executable version information")

    def query(key):
        pointer, size = ctypes.c_void_p(), wintypes.UINT()
        _check(version.VerQueryValueW(buffer, key, ctypes.byref(pointer), ctypes.byref(size)), "Read version value " + key)
        require(pointer.value and size.value, "Empty executable version value: " + key)
        return pointer, size.value

    pointer, size = query("\\")
    require(size == 52, "Invalid fixed executable version information")
    fixed = struct.unpack("<13I", ctypes.string_at(pointer, size))
    require(fixed[0] == 0xfeef04bd, "Invalid executable version signature")
    pointer, size = query("\\VarFileInfo\\Translation")
    require(size % 4 == 0 and 0 < size <= 1024, "Invalid version language table")
    translations = struct.iter_unpack("<HH", ctypes.string_at(pointer, size))
    strings = {}
    for language, codepage in translations:
        prefix = f"\\StringFileInfo\\{language:04x}{codepage:04x}\\"
        row = {}
        for field in VERSION_FIELDS:
            pointer, size = query(prefix+field)
            row[field] = ctypes.wstring_at(pointer, size).rstrip("\0")
        strings[f"{language:04x}{codepage:04x}"] = row
    return {"file_version": [fixed[2] >> 16, fixed[2] & 0xffff, fixed[3] >> 16, fixed[3] & 0xffff],
            "product_version": [fixed[4] >> 16, fixed[4] & 0xffff, fixed[5] >> 16, fixed[5] & 0xffff],
            "strings": strings}


def _numeric_version(version):
    require(isinstance(version, str) and re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version), "Invalid Windows product version")
    numeric = [int(part) for part in version.split("-")[0].split(".")]+[0]
    require(all(part <= 65535 for part in numeric), "Windows version component exceeds WORD range")
    return numeric


def _expected_strings(version, product_name):
    numeric = ".".join(map(str, _numeric_version(version)))
    return {"CompanyName": "Microscopy Workbench contributors", "FileDescription": product_name,
            "ProductName": product_name, "InternalName": product_name,
            "OriginalFilename": product_name+".exe", "FileVersion": numeric, "ProductVersion": numeric}


def verify_executable_branding(executable, icon, version, product_name="Microscopy Workbench"):
    icons = verify_icon_resources(executable, icon)
    observed = _version_info(executable)
    numeric = _numeric_version(version)
    require(observed["file_version"] == numeric and observed["product_version"] == numeric,
            "Windows executable version does not match the release")
    expected = _expected_strings(version, product_name)
    require(observed["strings"] and all(row == expected for row in observed["strings"].values()),
            "Windows executable product metadata does not match the release")
    return {"result": "PASS", "icon": icons, "version": observed}


def _remove_input_certificates(executable):
    """Remove upstream signatures only on the staged, soon-to-change executable."""
    import msvcrt
    image = _windows_library("imagehlp.dll")
    image.ImageEnumerateCertificates.argtypes = [wintypes.HANDLE, wintypes.WORD, ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(wintypes.DWORD), wintypes.DWORD]
    image.ImageEnumerateCertificates.restype = wintypes.BOOL
    image.ImageRemoveCertificate.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    image.ImageRemoveCertificate.restype = wintypes.BOOL
    removed = 0
    with ordinary_file(executable).open("r+b") as stream:
        handle = msvcrt.get_osfhandle(stream.fileno())
        while True:
            count = wintypes.DWORD()
            _check(image.ImageEnumerateCertificates(handle, 0xff, ctypes.byref(count), None, 0), "Enumerate input certificates")
            if count.value == 0:
                return removed
            require(count.value+removed <= 32, "Unexpected number of input certificates")
            indices = (wintypes.DWORD*count.value)()
            _check(image.ImageEnumerateCertificates(handle, 0xff, ctypes.byref(count), indices, len(indices)), "Read input certificate indices")
            _check(image.ImageRemoveCertificate(handle, indices[0]), "Remove obsolete input certificate")
            removed += 1


def brand_windows_executable(executable, icon, version, product_name, resource_editor, node):
    executable, icon, resource_editor, node = (ordinary_file(path) for path in (executable, icon, resource_editor, node))
    icon_frames(icon)
    numeric = ".".join(map(str, _numeric_version(version)))
    require(hashlib.sha256(resource_editor.read_bytes()).hexdigest() == RESOURCE_EDITOR_SHA256,
            "Windows resource editor differs from the locked resedit-cli@3.1.1 entrypoint")
    removed = _remove_input_certificates(executable)
    with tempfile.TemporaryDirectory(prefix="microscopy-icon-update-", dir=executable.parent) as temporary:
        updated = Path(temporary)/executable.name
        # Keep code/section locations unchanged. Larger future artwork must
        # receive a separate layout review instead of silently moving sections.
        command = [str(node), str(resource_editor), "--in", str(executable), "--out", str(updated),
                   "--delete-allicon", "--icon", "1,"+str(icon), "--lang", "1033", "--no-grow",
                   "--file-version", numeric, "--product-version", numeric,
                   "--company-name", "Microscopy Workbench contributors", "--file-description", product_name,
                   "--product-name", product_name, "--internal-name", product_name,
                   "--original-filename", product_name+".exe"]
        env = {key: value for key, value in os.environ.items() if key not in {"NODE_OPTIONS", "NODE_PATH", "ELECTRON_RUN_AS_NODE"}}
        result = subprocess.run(command, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, check=False)
        require(result.returncode == 0, "Windows executable branding failed: " + result.stderr[-2000:] + result.stdout[-2000:])
        ordinary_file(updated)
        updated.replace(executable)
    evidence = verify_executable_branding(executable, icon, version, product_name)
    return {**evidence, "editor": "resedit-cli@3.1.1", "editor_sha256": RESOURCE_EDITOR_SHA256,
            "removed_obsolete_input_certificates": removed, "publisher_signing": "NOT_PERFORMED"}
