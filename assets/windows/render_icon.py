"""Convert the existing Mac artwork to the Windows ICO without changing it."""
import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image


def render() -> bytes:
    source = Path(__file__).resolve().parents[1] / "macos" / "Micrograph.icns"
    with Image.open(source) as artwork:
        artwork.size = (1024, 1024)
        icon = artwork.convert("RGBA")
    output = BytesIO()
    icon.save(output, format="ICO", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    return output.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify the checked-in ICO")
    args = parser.parse_args()
    destination = Path(__file__).with_name("MicroscopyWorkbench.ico")
    expected = render()
    if args.check:
        if not destination.is_file() or destination.read_bytes() != expected:
            raise SystemExit("Windows icon differs; run assets/windows/render_icon.py")
        print("Windows icon matches the existing Mac artwork (seven sizes).")
    else:
        destination.write_bytes(expected)
        print(f"Generated {destination.name} ({len(expected)} bytes; seven sizes).")


if __name__ == "__main__":
    main()
