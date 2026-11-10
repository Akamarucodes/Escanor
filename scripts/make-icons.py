#!/usr/bin/env python3
"""Builds Escanor's app icon set.

1. design/icon.svg: the orb (a glowing icosahedron wireframe inside a tilted orbit ring) on a dark rounded square.
   Shapes only, no text, drawn from the real icosahedron geometry, so it is reproducible.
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


def icosahedron():
    p = (1 + 5 ** 0.5) / 2
    v = []
    for a in (-1, 1):
        for b in (-p, p):
            v += [(0, a, b), (a, b, 0), (b, 0, a)]
    edges = [(i, j) for i in range(12) for j in range(i + 1, 12)
             if abs(sum((v[i][k] - v[j][k]) ** 2 for k in range(3)) - 4) < 1e-6]
    return v, edges


def rotate(pt, ax, ay):
    x, y, z = pt
    c, s = math.cos(ay), math.sin(ay)
    x, z = x * c + z * s, -x * s + z * c
    c, s = math.cos(ax), math.sin(ax)
    y, z = y * c - z * s, y * s + z * c
    return x, y, z


def build_svg():
    v, edges = icosahedron()
    assert len(v) == 12 and len(edges) == 30
    S, CX, CY = 108, 512, 520
    pts = [rotate(p, math.radians(-24), math.radians(28)) for p in v]
    xy = [(CX + x * S, CY + y * S, z) for x, y, z in pts]
    back, front = [], []
    for i, j in edges:
        (x1, y1, z1), (x2, y2, z2) = xy[i], xy[j]
        line = '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f"/>' % (x1, y1, x2, y2)
        (front if (z1 + z2) / 2 > 0 else back).append(line)
    dots = ''.join('<circle cx="%.1f" cy="%.1f" r="%d"/>' % (x, y, 8 if z > 0 else 5) for x, y, z in xy)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024" role="img" aria-label="Escanor app icon">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#14263a"/><stop offset="1" stop-color="#05080c"/></radialGradient>
    <radialGradient id="core" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.25" stop-color="#8fd8ff" stop-opacity="0.55"/><stop offset="1" stop-color="#8fd8ff" stop-opacity="0"/></radialGradient>
    <filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="10"/></filter>
    <clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    <rect x="100" y="100" width="824" height="824" fill="url(#bg)"/>
    <circle cx="{CX}" cy="{CY}" r="260" fill="url(#core)"/>
    <g transform="rotate(-22 {CX} {CY})" fill="none">
      <ellipse cx="{CX}" cy="{CY}" rx="322" ry="112" stroke="#3a7fa6" stroke-width="7" stroke-dasharray="46 26" opacity="0.95"/>
    </g>
    <g stroke="#8fd8ff" stroke-width="5" stroke-linecap="round" opacity="0.38">{''.join(back)}</g>
    <g stroke="#8fd8ff" stroke-width="12" stroke-linecap="round" opacity="0.55" filter="url(#blur)">{''.join(front)}</g>
    <g stroke="#e6f6ff" stroke-width="6" stroke-linecap="round">{''.join(front)}</g>
    <g fill="#ffffff" opacity="0.9">{dots}</g>
  </g>
  <rect x="100.5" y="100.5" width="823" height="823" rx="184.5" fill="none" stroke="#1a2733" stroke-width="2"/>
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
