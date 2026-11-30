# Windows application icon

`MicroscopyWorkbench.ico` uses the existing artwork in
`../macos/Micrograph.icns`. It contains 16, 24, 32, 48, 64, 128 and 256 pixel
RGBA images for Explorer, shortcuts, native windows, the taskbar and setup.
There is no separate Windows logo design.

Regenerate or verify with the project's pinned Pillow 12.3.0:

```sh
python assets/windows/render_icon.py
python assets/windows/render_icon.py --check
```

The converter reads the existing 1024 pixel ICNS image and writes the ICO;
it does not rewrite the Mac icon. The regular build copies the ICO into
`dist/assets/windows/`, and the desktop assembler carries that fixed asset
into the standalone runtime. Windows executable resources and the installer
use the same ICO.
