#!/usr/bin/env python3
"""Builds Escanor's app icon set.

1. design/icon.svg: a total solar eclipse (Escanor is the sun): a dark disc with a tapering crescent of light, a hot spot
   at its thickest point with a thin anamorphic lens streak, on a deep rounded tile. Shapes and gradients only, no text.
2. design/icon-1024.png: the SVG rendered by Chromium (Playwright). Skip with --no-render to reuse the existing PNG.
3. src-tauri/icons/*: every size Tauri lists, plus icon.icns (PNG entries, written by hand) and icon.ico.

Needs: Python 3, Pillow, and (unless --no-render) Python Playwright with Chromium. Run from the repository root.
"""
import io, math, struct, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "design"
ICONS = ROOT / "src-tauri" / "icons"


def build_svg():
    k = 1.12
    cx, cy = 512, 528
    R, r = 222*k, 206*k
    ox, oy = -15*k, 19*k
    ang = math.radians(-50)
    dist = 202*k
    dx, dy = cx + dist * math.cos(ang), cy + dist * math.sin(ang)
    ghosts = ''.join(f'<ellipse cx="{dx+o:.1f}" cy="{dy:.1f}" rx="{rx}" ry="{ry}" fill="#8fd8ff" opacity="{op}"/>' for o, rx, ry, op in [(-150, 18, 3.5, .5), (-262, 10, 2.5, .35), (-330, 26, 3, .22), (190, 14, 3, .35)])
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024" role="img" aria-label="Escanor app icon">
  <defs>
    <linearGradient id="tileBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f1c29"/><stop offset="0.6" stop-color="#060b11"/><stop offset="1" stop-color="#05080c"/></linearGradient>
    <radialGradient id="amb" gradientUnits="userSpaceOnUse" cx="{dx:.1f}" cy="{dy:.1f}" r="470"><stop offset="0" stop-color="#8fd8ff" stop-opacity="0.22"/><stop offset="0.45" stop-color="#3a7fa6" stop-opacity="0.07"/><stop offset="1" stop-color="#3a7fa6" stop-opacity="0"/></radialGradient>
    <linearGradient id="crescent" gradientUnits="userSpaceOnUse" x1="{cx+170}" y1="{cy-190}" x2="{cx-190}" y2="{cy+170}"><stop offset="0" stop-color="#ffffff"/><stop offset="0.3" stop-color="#d6f1ff"/><stop offset="0.65" stop-color="#6db4de"/><stop offset="1" stop-color="#2a6a96"/></linearGradient>
    <radialGradient id="void" gradientUnits="userSpaceOnUse" cx="{cx-60}" cy="{cy+70}" r="300"><stop offset="0" stop-color="#070d14"/><stop offset="1" stop-color="#010203"/></radialGradient>
    <radialGradient id="bloom" gradientUnits="userSpaceOnUse" cx="{dx:.1f}" cy="{dy:.1f}" r="130"><stop offset="0" stop-color="#ffffff"/><stop offset="0.14" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.34" stop-color="#bfe8ff" stop-opacity="0.5"/><stop offset="1" stop-color="#8fd8ff" stop-opacity="0"/></radialGradient>
    <linearGradient id="streak" gradientUnits="userSpaceOnUse" x1="{dx-380:.1f}" y1="0" x2="{dx+330:.1f}" y2="0"><stop offset="0" stop-color="#8fd8ff" stop-opacity="0"/><stop offset="0.53" stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#8fd8ff" stop-opacity="0"/></linearGradient>
    <linearGradient id="rim" gradientUnits="userSpaceOnUse" x1="{cx-230}" y1="{cy+260}" x2="{cx+60}" y2="{cy-60}"><stop offset="0" stop-color="#8fd8ff" stop-opacity="0.55"/><stop offset="1" stop-color="#8fd8ff" stop-opacity="0"/></linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.26"/><stop offset="0.35" stop-color="#8fd8ff" stop-opacity="0.05"/><stop offset="1" stop-color="#8fd8ff" stop-opacity="0.10"/></linearGradient>
    <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.04"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
    <filter id="b24" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="24"/></filter>
    <filter id="b12" x="-20%" y="-300%" width="140%" height="700%"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id="b5" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
    <clipPath id="tileClip"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>
  </defs>
  <g clip-path="url(#tileClip)">
    <rect x="100" y="100" width="824" height="824" fill="url(#tileBg)"/>
    <rect x="100" y="100" width="824" height="824" fill="url(#amb)"/>
    <rect x="100" y="100" width="824" height="400" fill="url(#gloss)"/>
    <circle cx="{cx}" cy="{cy}" r="{R+46}" fill="none" stroke="#8fd8ff" stroke-opacity="0.13" stroke-width="2"/>
    <circle cx="{cx}" cy="{cy}" r="{R+2}" fill="#8fd8ff" opacity="0.55" filter="url(#b24)"/>
    <circle cx="{cx}" cy="{cy}" r="{R}" fill="url(#crescent)"/>
    <circle cx="{cx+ox}" cy="{cy+oy}" r="{r}" fill="url(#void)"/>
    <circle cx="{cx+ox}" cy="{cy+oy}" r="{r-1.5}" fill="none" stroke="url(#rim)" stroke-width="3"/>
    <rect x="{dx-380:.1f}" y="{dy-14:.1f}" width="710" height="28" fill="url(#streak)" opacity="0.55" filter="url(#b12)"/>
    <rect x="{dx-380:.1f}" y="{dy-2:.1f}" width="710" height="4" fill="url(#streak)"/>
    {ghosts}
    <circle cx="{dx:.1f}" cy="{dy:.1f}" r="130" fill="url(#bloom)"/>
    <circle cx="{dx:.1f}" cy="{dy:.1f}" r="15" fill="#ffffff" filter="url(#b5)"/>
    <circle cx="{dx:.1f}" cy="{dy:.1f}" r="9" fill="#ffffff"/>
  </g>
  <rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="url(#edge)" stroke-width="2"/>
</svg>
'''


def render(svg_path, png_path):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1024, "height": 1024})
        page.goto(svg_path.resolve().as_uri())
        page.screenshot(path=str(png_path), omit_background=True)
        b.close()


def png_bytes(im, size):
    out = io.BytesIO()
    im.resize((size, size), Image.LANCZOS).save(out, "PNG", optimize=True)
    return out.getvalue()


def write_icns(path, src):
    entries = [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024),
               ("ic11", 32), ("ic12", 64), ("ic13", 256), ("ic14", 512)]
    body = b"".join(t.encode("latin1") + struct.pack(">I", 8 + len(d)) + d for t, d in ((t, png_bytes(src, s)) for t, s in entries))
    path.write_bytes(b"icns" + struct.pack(">I", 8 + len(body)) + body)


def main():
    svg_path, png_path = DESIGN / "icon.svg", DESIGN / "icon-1024.png"
    svg_path.write_text(build_svg())
    if "--no-render" not in sys.argv:
        render(svg_path, png_path)
    src = Image.open(png_path).convert("RGBA")
    assert src.size == (1024, 1024)
    for name, size in {"32x32.png": 32, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 512, "StoreLogo.png": 50}.items():
        (ICONS / name).write_bytes(png_bytes(src, size))
    for n in (30, 44, 71, 89, 107, 142, 150, 284, 310):
        (ICONS / f"Square{n}x{n}Logo.png").write_bytes(png_bytes(src, n))
    write_icns(ICONS / "icon.icns", src)
    src.save(ICONS / "icon.ico", "ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("icon set written")


if __name__ == "__main__":
    main()
