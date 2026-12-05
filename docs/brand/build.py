"""Generate Skyline Syndicate logo SVGs. Text is converted to outlines so the
SVGs render identically everywhere without web fonts."""
import math, os, sys, random
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

FONTS = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

INK = '#14161b'
INK2 = '#1b1d22'
CREAM = '#f4efe6'
CORAL = '#ff5a36'
BLUE = '#3a7bd5'
GOLD = '#e8a91c'
CHAINS = ['#c98b5a', '#3f8f5b', '#ff7a6b', '#3a7bd5', '#e0a11a', '#5a5f78', '#b05cc8']


def hexrgb(h):
    h = h.lstrip('#'); return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


def mix(a, b, t):
    A, B = hexrgb(a), hexrgb(b)
    return '#%02x%02x%02x' % tuple(round(A[i] + (B[i] - A[i]) * t) for i in range(3))


# ---------------------------------------------------------------- text
class Font:
    def __init__(self, path):
        self.f = TTFont(path)
        self.gs = self.f.getGlyphSet()
        self.cmap = self.f.getBestCmap()
        self.upm = self.f['head'].unitsPerEm
        self.cap = getattr(self.f['OS/2'], 'sCapHeight', 0) or self.upm * 0.7

    def glyph(self, ch):
        return self.cmap[ord(ch)]

    def run(self, text, size, tracking=0.0):
        """Return list of (glyphname, x) in em-scaled px, and total advance."""
        s = size / self.upm
        x = 0.0; out = []
        for i, ch in enumerate(text):
            g = self.glyph(ch)
            out.append((g, x))
            x += self.gs[g].width * s + (tracking * size if i < len(text) - 1 else 0)
        return out, x

    def path(self, text, size, x0, baseline, tracking=0.0, skip=()):
        s = size / self.upm
        run, w = self.run(text, size, tracking)
        pen = SVGPathPen(self.gs)
        boxes = []
        for i, (g, x) in enumerate(run):
            if i in skip:
                boxes.append((x0 + x, self.gs[g].width * s)); continue
            tp = TransformPen(pen, (s, 0, 0, -s, x0 + x, baseline))
            self.gs[g].draw(tp)
            boxes.append((x0 + x, self.gs[g].width * s))
        return pen.getCommands(), w, boxes

    def ink_bounds(self, ch, size):
        bp = BoundsPen(self.gs)
        self.gs[self.glyph(ch)].draw(bp)
        s = size / self.upm
        xmin, ymin, xmax, ymax = bp.bounds
        return xmin * s, xmax * s, ymax * s


DISPLAY = Font(os.path.join(FONTS, 'bsd900.ttf'))
SANS = Font(os.path.join(FONTS, 'inter700.ttf'))

# ---------------------------------------------------------------- isometric
C30, S30 = math.cos(math.radians(30)), 0.5


def iso(ox, oy, k):
    def P(x, y, z):
        return (ox + (x - y) * C30 * k, oy + (x + y) * S30 * k - z * k)
    return P


def poly(pts, fill, extra=''):
    d = ' '.join('%.2f,%.2f' % p for p in pts)
    return f'<polygon points="{d}" fill="{fill}"{extra}/>'


def line(a, b, stroke, w, extra=''):
    return f'<line x1="{a[0]:.2f}" y1="{a[1]:.2f}" x2="{b[0]:.2f}" y2="{b[1]:.2f}" stroke="{stroke}" stroke-width="{w:.2f}"{extra}/>'


def tower(P, x0, y0, x1, y1, h, color, k, z0=0, floors=True, crown=True, windows=True):
    top = mix(color, '#ffffff', 0.32)
    left = color
    right = mix(color, '#000000', 0.34)
    out = []
    # left face (y = y1)
    out.append(poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, h), P(x0, y1, h)], left))
    # right face (x = x1)
    out.append(poly([P(x1, y1, z0), P(x1, y0, z0), P(x1, y0, h), P(x1, y1, h)], right))
    if windows:
        # vertical window slits on the left face
        cols = max(2, round((x1 - x0) / 0.42))
        gap = (x1 - x0) / cols
        for i in range(cols):
            cx = x0 + gap * (i + 0.5)
            out.append(line(P(cx, y1, z0 + 0.45), P(cx, y1, h - 0.55), mix(color, '#ffffff', 0.55), k * 0.085,
                            ' stroke-linecap="round" opacity=".55"'))
        rows = max(2, round((y1 - y0) / 0.42))
        gap = (y1 - y0) / rows
        for i in range(rows):
            cy = y0 + gap * (i + 0.5)
            out.append(line(P(x1, cy, z0 + 0.45), P(x1, cy, h - 0.55), mix(color, '#000000', 0.55), k * 0.085,
                            ' stroke-linecap="round" opacity=".6"'))
    if crown:
        # bright crown band near the top
        b0, b1 = h - 0.32, h - 0.18
        out.append(poly([P(x0, y1, b0), P(x1, y1, b0), P(x1, y1, b1), P(x0, y1, b1)], mix(color, '#ffffff', 0.6), ' opacity=".9"'))
        out.append(poly([P(x1, y1, b0), P(x1, y0, b0), P(x1, y0, b1), P(x1, y1, b1)], mix(color, '#ffffff', 0.25), ' opacity=".9"'))
    out.append(poly([P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)], top))
    return out


def slab(P, x0, y0, x1, y1, z0, z1, top, left, right):
    return [
        poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], left),
        poly([P(x1, y1, z0), P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1)], right),
        poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], top),
    ]


def emblem(cx, cy, k, board=CREAM, edge=INK, glow=True):
    """Isometric scale-model block: a tiled board, three towers and a skybridge.
    (cx, cy) is roughly the visual centre; k is the size of one board unit."""
    # board spans 0..6 in x and y; its centre at z=0 projects to (0, 6*S30*k) from origin
    N = 6
    ox = cx
    oy = cy - N * S30 * k + 2.6 * k  # lift so towers + board are centred
    P = iso(ox, oy, k)
    out = []
    # board slab
    out += slab(P, 0, 0, N, N, -0.55, 0, board, mix(board, '#000000', 0.38), mix(board, '#000000', 0.55))
    # tile grid
    for i in range(1, N):
        out.append(line(P(i, 0, 0), P(i, N, 0), mix(board, '#000000', 0.16), k * 0.05))
        out.append(line(P(0, i, 0), P(N, i, 0), mix(board, '#000000', 0.16), k * 0.05))
    # a few placed tiles on the open part of the board (front)
    for (tx, ty, col) in [(3, 4, GOLD), (4, 4, GOLD), (4, 3, GOLD), (5, 5, CORAL), (2, 5, BLUE)]:
        m = 0.1
        out.append(poly([P(tx + m, ty + m, 0.02), P(tx + 1 - m, ty + m, 0.02), P(tx + 1 - m, ty + 1 - m, 0.02), P(tx + m, ty + 1 - m, 0.02)], col))
    # towers, back to front
    out += tower(P, 0.7, 0.7, 2.7, 2.7, 8.2, GOLD, k)                # Lantern-gold flagship, back
    out += slab(P, 2.7, 1.2, 3.6, 2.0, 4.6, 5.3, mix(CREAM, '#ffffff', .2), mix(CREAM, '#000000', .18), mix(CREAM, '#000000', .4))  # skybridge
    out += tower(P, 3.6, 0.6, 5.4, 2.4, 6.0, CORAL, k)               # coral, right
    out += tower(P, 0.6, 3.4, 2.2, 5.2, 4.4, BLUE, k)                # blue, left
    return out


# ---------------------------------------------------------------- wordmark
def wordmark(x, y, cap, color, accent=GOLD, tower_i=CORAL, sub=True, sub_color=None):
    """SKYLINE with the I drawn as a tower that rises above the cap height,
    SYNDICATE tracked out beneath it between two rules. (x, y) is the top-left
    of the cap line. Returns (svg, width, height)."""
    size = cap / (DISPLAY.cap / DISPLAY.upm)
    base = y + cap
    text = 'SKYLINE'
    i_index = text.index('I')
    d, w, boxes = DISPLAY.path(text, size, x, base, tracking=0.02, skip=(i_index,))
    out = [f'<path d="{d}" fill="{color}"/>']
    # tower I
    ixmin, ixmax, _ = DISPLAY.ink_bounds('I', size)
    bx, bw = boxes[i_index]
    tx0, tx1 = bx + ixmin, bx + ixmax
    rise = cap * 0.34
    out.append(f'<rect x="{tx0:.2f}" y="{y - rise:.2f}" width="{tx1 - tx0:.2f}" height="{cap + rise:.2f}" fill="{tower_i}"/>')
    # windows in the tower I
    ww = (tx1 - tx0)
    for r in range(4):
        wy = y - rise + cap * 0.16 + r * cap * 0.2
        out.append(f'<rect x="{tx0 + ww * 0.3:.2f}" y="{wy:.2f}" width="{ww * 0.4:.2f}" height="{cap * 0.09:.2f}" fill="{mix(tower_i, "#ffffff", .55)}"/>')
    out.append(f'<polygon points="{tx0:.2f},{y - rise:.2f} {tx1:.2f},{y - rise:.2f} {(tx0 + tx1) / 2:.2f},{y - rise - cap * 0.16:.2f}" fill="{accent}"/>')
    height = cap
    if sub:
        sc = sub_color or accent
        scap = cap * 0.2
        ssize = scap / (SANS.cap / SANS.upm)
        run, sw = SANS.run('SYNDICATE', ssize, tracking=0.0)
        # spread SYNDICATE so it fits between the rules under the full word
        gap_y = cap * 0.2
        sy = base + gap_y + scap
        rule_len = w * 0.11
        avail = w - 2 * rule_len - 2 * cap * 0.08
        tracking = (avail - sw) / (8 * ssize)
        sd, sw2, _ = SANS.path('SYNDICATE', ssize, x + rule_len + cap * 0.08, sy, tracking=tracking)
        out.append(f'<path d="{sd}" fill="{sc}"/>')
        ry = sy - scap / 2
        rh = max(1.0, cap * 0.035)
        out.append(f'<rect x="{x:.2f}" y="{ry - rh / 2:.2f}" width="{rule_len:.2f}" height="{rh:.2f}" fill="{sc}"/>')
        out.append(f'<rect x="{x + w - rule_len:.2f}" y="{ry - rh / 2:.2f}" width="{rule_len:.2f}" height="{rh:.2f}" fill="{sc}"/>')
        height = cap + gap_y + scap
    return '\n'.join(out), w, height, rise + cap * 0.16


def svg(w, h, body, defs='', title='Skyline Syndicate'):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{title}">'
            f'<title>{title}</title>{"<defs>" + defs + "</defs>" if defs else ""}\n{body}\n</svg>\n')


def write(name, content):
    with open(os.path.join(OUT, name), 'w') as f:
        f.write(content)


# ---------------------------------------------------------------- assets
# 1. Mark on its own (transparent)
write('logo-mark.svg', svg(512, 512, '\n'.join(emblem(256, 268, 34))))

def rays(cx, cy, r, n=18):
    out = []
    for i in range(n):
        a0 = 2 * math.pi * i / n; a1 = a0 + math.pi / n
        out.append(poly([(cx, cy), (cx + r * math.cos(a0), cy + r * math.sin(a0)), (cx + r * math.cos(a1), cy + r * math.sin(a1))], '#e8a91c', ' opacity=".07"'))
    return ''.join(out)


# 2. App icon: mark on a dark tile with a warm glow
icon_defs = ('<radialGradient id="g" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#2c2f38"/><stop offset="1" stop-color="#121418"/></radialGradient>'
             '<radialGradient id="h" cx="50%" cy="78%" r="40%"><stop offset="0" stop-color="#ff5a36" stop-opacity=".35"/><stop offset="1" stop-color="#ff5a36" stop-opacity="0"/></radialGradient>')
icon_body = ('<rect width="512" height="512" rx="112" fill="url(#g)"/>'
             '<rect width="512" height="512" rx="112" fill="url(#h)"/>'
             '<rect x="10" y="10" width="492" height="492" rx="103" fill="none" stroke="#e8a91c" stroke-opacity=".55" stroke-width="5"/>'
             + rays(256, 250, 300) + '\n'.join(emblem(256, 262, 35)))
write('icon.svg', svg(512, 512, icon_body, icon_defs))
# full-bleed square (maskable / launcher tile): no rounded corners, mark inside the 80% safe zone
mask_body = ('<rect width="512" height="512" fill="url(#g)"/><rect width="512" height="512" fill="url(#h)"/>'
             + '\n'.join(emblem(256, 268, 25)))
write('icon-maskable.svg', svg(512, 512, mask_body, icon_defs))

# 3. Horizontal lockup (for headers) in dark-on-light and light-on-dark
def horizontal(fg, name, bg=None):
    cap = 120
    mark_w = 300
    wm, ww, wh, over = wordmark(0, 0, cap, fg)
    H = 300
    W = int(mark_w + 30 + ww + 20)
    ty = (H - wh) / 2 + over / 2
    body = (f'<rect width="{W}" height="{H}" rx="40" fill="{bg}"/>' if bg else '')
    body += '\n'.join(emblem(150, 158, 20, edge=fg))
    body += f'<g transform="translate({mark_w + 30} {ty:.2f})">{wm}</g>'
    write(name, svg(W, H, body))
    return W, H

horizontal(INK, 'logo-horizontal.svg')
horizontal(CREAM, 'logo-horizontal-light.svg')

# 4. Stacked lockup (title screen)
def stacked(fg, name):
    cap = 150
    wm, ww, wh, over = wordmark(0, 0, cap, fg)
    W = int(ww + 80)
    mark_h = 470
    H = int(mark_h + over + wh + 60)
    body = '\n'.join(emblem(W / 2, 250, 30, edge=fg))
    body += f'<g transform="translate({(W - ww) / 2:.2f} {mark_h + over:.2f})">{wm}</g>'
    write(name, svg(W, H, body))

stacked(INK, 'logo-stacked.svg')
stacked(CREAM, 'logo-stacked-light.svg')

# 5. Wordmark only
wm, ww, wh, over = wordmark(10, 10 + 0, 120, CREAM)
write('wordmark-light.svg', svg(int(ww + 20), int(wh + over + 20), f'<g transform="translate(0 {over:.2f})">{wm}</g>'))
wm, ww, wh, over = wordmark(10, 10 + 0, 120, INK)
write('wordmark.svg', svg(int(ww + 20), int(wh + over + 20), f'<g transform="translate(0 {over:.2f})">{wm}</g>'))


# 6. Launcher cover art (16:9). Night city on a big board, all seven chain colours,
#    the hero block (same three towers as the logo) in the middle so any crop keeps it.
def cover(W, H, variant, name):
    rnd = random.Random(11)
    defs = ('<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0d12"/><stop offset=".6" stop-color="#1c1f2e"/><stop offset="1" stop-color="#2e2226"/></linearGradient>'
            '<radialGradient id="sun" cx="50%" cy="58%" r="50%"><stop offset="0" stop-color="#ff5a36" stop-opacity=".5"/><stop offset=".5" stop-color="#e8a91c" stop-opacity=".1"/><stop offset="1" stop-color="#e8a91c" stop-opacity="0"/></radialGradient>'
            '<linearGradient id="beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffe2a8" stop-opacity=".3"/><stop offset="1" stop-color="#ffe2a8" stop-opacity="0"/></linearGradient>'
            '<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0d12" stop-opacity="0"/><stop offset="1" stop-color="#0b0d12" stop-opacity=".9"/></linearGradient>'
            '<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b0d12" stop-opacity=".96"/><stop offset=".55" stop-color="#0b0d12" stop-opacity=".55"/><stop offset="1" stop-color="#0b0d12" stop-opacity="0"/></linearGradient>')
    k = H / 19.5
    N = 16
    hero_cx = W * ((0.72 if W / H < 2 else 0.66) if variant == 'banner' else 0.5)
    hero_base = H * 0.72
    hero = (6, 6, 10, 10)
    # board origin so the hero block centre (8, 8) lands near (hero_cx, hero_base)
    ox = hero_cx
    oy = hero_base - 16 * S30 * k + 2.2 * k
    P = iso(ox, oy, k)
    out = [f'<rect width="{W}" height="{H}" fill="url(#sky)"/>']
    for _ in range(120):
        x, y = rnd.uniform(0, W), rnd.uniform(0, H * 0.5)
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{rnd.uniform(.8, 2.4):.1f}" fill="#fff" opacity="{rnd.uniform(.15, .75):.2f}"/>')
    # searchlights from behind the hero block
    bx, by = P(7, 7, 0)
    for ang, wid in [(-30, 3.5), (-10, 2.6), (12, 3), (32, 3.6)]:
        a = math.radians(ang)
        L = H * 1.3
        tx, ty = bx + math.sin(a) * L, by - math.cos(a) * L
        nx, ny = math.cos(a) * wid * k, math.sin(a) * wid * k
        out.append(f'<polygon points="{bx:.1f},{by:.1f} {tx - nx:.1f},{ty - ny:.1f} {tx + nx:.1f},{ty + ny:.1f}" fill="url(#beam)"/>')
    out.append(f'<rect width="{W}" height="{H}" fill="url(#sun)"/>')
    board = '#e9e2d4'
    out += slab(P, 0, 0, N, N, -0.7, 0, board, mix(board, '#000000', .45), mix(board, '#000000', .6))
    for i in range(1, N):
        out.append(line(P(i, 0, 0), P(i, N, 0), mix(board, '#000000', .14), k * .045))
        out.append(line(P(0, i, 0), P(N, i, 0), mix(board, '#000000', .14), k * .045))
    blocks = []
    for gx in range(N):
        for gy in range(N):
            if hero[0] - 1 <= gx < hero[2] and hero[1] - 1 <= gy < hero[3]:
                continue
            r = rnd.random()
            d = abs(gx - 8) + abs(gy - 8)
            if r < 0.5:
                col = CHAINS[(gx // 3 + (gy // 3) * 2) % 7]
                h = rnd.uniform(0.9, 2.2) + max(0, 7 - d) * 0.45 * rnd.uniform(.6, 1.2)
                blocks.append((gx + .14, gy + .14, gx + .86, gy + .86, h, col))
            elif r < 0.62:
                col = CHAINS[rnd.randrange(7)]
                m = .12
                out.append(poly([P(gx + m, gy + m, .02), P(gx + 1 - m, gy + m, .02), P(gx + 1 - m, gy + 1 - m, .02), P(gx + m, gy + 1 - m, .02)], col))
    hx, hy = hero[0], hero[1]
    blocks += [(hx - .4, hy - .4, hx + 1.6, hy + 1.6, 12.0, GOLD),
               (hx + 2.1, hy - .5, hx + 3.6, hy + 1.0, 9.0, CORAL),
               (hx - .5, hy + 2.1, hx + 1.0, hy + 3.6, 7.0, BLUE)]
    blocks.sort(key=lambda b: (b[0] + b[2]) / 2 + (b[1] + b[3]) / 2)
    for b in blocks:
        x0, y0, x1, y1, h, col = b
        if col == CORAL and h >= 9:
            out += slab(P, hx + 1.6, hy + .05, hx + 2.1, hy + .75, 6.6, 7.3, '#f7f2ea', '#c9c2b6', '#9d968b')
        out += tower(P, x0, y0, x1, y1, h, col, k, floors=False, crown=h > 2, windows=h > 1.4)
    out.append(f'<rect y="{H * .7:.1f}" width="{W}" height="{H * .3:.1f}" fill="url(#fade)"/>')
    if variant == 'banner':
        out.append(f'<rect width="{W * .62:.1f}" height="{H}" fill="url(#side)"/>')
        wm, ww, wh, over = wordmark(0, 0, H * (0.15 if W / H < 2 else 0.165), CREAM)
        out.append(f'<g transform="translate({W * .06:.1f} {(H - wh) / 2 + over / 2:.1f})">{wm}</g>')
    write(name, svg(W, H, '\n'.join(out), defs))


cover(1600, 900, 'cover', 'cover.svg')
cover(1600, 900, 'banner', 'banner.svg')

# 7. Small-size favicon: towers only, no board, chunky
_P = iso(32, 37, 5.4)
fav = '\n'.join(tower(_P, 0.7, 0.7, 2.7, 2.7, 6.2, GOLD, 5.4, windows=False, crown=False)
                + tower(_P, 3.3, 0.6, 5.1, 2.4, 4.6, CORAL, 5.4, windows=False, crown=False)
                + tower(_P, 0.6, 3.3, 2.4, 5.1, 3.4, BLUE, 5.4, windows=False, crown=False))
write('favicon.svg', svg(64, 64, '<rect width="64" height="64" rx="14" fill="#14161b"/>' + fav))
print('ok2')
cover(2400, 700, 'banner', 'banner-wide.svg')
