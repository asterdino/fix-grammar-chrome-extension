"""Renders the Fix Grammar icon (C + text lines + check on Asterdino blue) to PNG sizes."""
import math, sys
from PIL import Image, ImageDraw

BLUE = (42, 59, 255, 255)
CREAM = (247, 247, 242, 255)

def draw_icon(size, glyph_scale, inset_ratio, lines=True):
    S = 16  # supersampling
    W = size * S
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    inset = round(size * inset_ratio) * S
    d.rounded_rectangle([inset, inset, W - inset - 1, W - inset - 1], radius=(W - 2 * inset) * 0.23, fill=BLUE)

    box = W - 2 * inset
    unit = box / 108.0
    def P(x, y):  # 108-unit design space -> pixels, scaled around the centre
        return (inset + (54 + (x - 54) * glyph_scale) * unit, inset + (54 + (y - 54) * glyph_scale) * unit)
    def capsule(a, b, w):
        (x0, y0), (x1, y1) = P(*a), P(*b)
        r = w * glyph_scale * unit / 2
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L * r, dx / L * r
        d.polygon([(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)], fill=CREAM)
        for x, y in ((x0, y0), (x1, y1)):
            d.ellipse([x - r, y - r, x + r, y + r], fill=CREAM)
    # C: centre (51,54), radius 23, open 50 degrees each side
    steps = 360
    pts = [(51 + 23 * math.cos(math.radians(50 + 260 * i / steps)), 54 + 23 * math.sin(math.radians(50 + 260 * i / steps))) for i in range(steps + 1)]
    for a, b in zip(pts, pts[1:]):
        capsule(a, b, 8.5)
    if lines:
        capsule((39, 47), (56, 47), 6)
        capsule((39, 57), (43, 57), 6)
    capsule((53, 55), (59.5, 61.5), 8.5)
    capsule((59.5, 61.5), (77, 44), 8.5)
    return img.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
# Small toolbar sizes: bigger glyph so it stays readable; store-style sizes: a little padding.
specs = {16: (1.25, 0.0), 32: (1.22, 0.02), 48: (1.12, 0.04), 128: (1.05, 0.0625)}
for size, (scale, inset) in specs.items():
    draw_icon(size, scale, inset).save(f"{out}/icon{size}.png")
print("ok")
