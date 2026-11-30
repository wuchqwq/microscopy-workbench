"""Regenerate Micrograph.icns with Pillow (no input assets or network)."""
from pathlib import Path
from PIL import Image, ImageDraw

S = 2048
im = Image.new("RGBA", (S, S))
shadow = ImageDraw.Draw(im)
shadow.rounded_rectangle((154, 186, 1894, 1932), 385, fill=(6, 14, 23, 150))
mask = Image.new("L", (S, S))
ImageDraw.Draw(mask).rounded_rectangle((150, 145, 1898, 1893), 388, fill=255)
color = Image.new("RGBA", (S, S))
d = ImageDraw.Draw(color)
for y in range(S):
    t = y / (S - 1)
    d.line((0, y, S, y), fill=(round(28 - 14*t), round(61 - 36*t), round(66 - 33*t), 255))
im.paste(color, (0, 0), mask)
d = ImageDraw.Draw(im)
d.rounded_rectangle((151, 146, 1897, 1892), 387, outline="#35545a", width=10)
# An offset double diamond: the app's existing mark, rendered as a specimen
# and its outline. A 3x3 lattice evokes the image, without a microscope glyph.
d.polygon([(1024,424),(1625,1024),(1024,1624),(423,1024)], fill="#86dac4")
d.polygon([(1024,495),(1553,1024),(1024,1553),(495,1024)], fill="#15313a")
d.polygon([(1024,635),(1413,1024),(1024,1413),(635,1024)], fill="#23565c", outline="#66afaa", width=14)
for yp in (820,1024,1228):
    for xp in (820,1024,1228):
        if abs(xp-1024)+abs(yp-1024) > 370:
            continue
        r, fill = (78, "#edcf8a") if (xp,yp)==(1024,1024) else (34, "#b2efe0")
        d.ellipse((xp-r,yp-r,xp+r,yp+r), fill)
p = Path(__file__).with_name("Micrograph.icns")
im.resize((1024, 1024), Image.Resampling.LANCZOS).save(p, format="ICNS")
