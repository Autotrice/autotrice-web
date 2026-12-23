#!/usr/bin/env python3
"""Regenerates the 74 mana-symbol SVGs in packages/webatrice/src/components/ManaSymbols/symbols/.

Usage (from the repository root, after `npm ci`):

    python tools/mana-symbols/build.py [--font PATH_TO_WOFF_OR_TTF] [--out DIR]

Needs Python 3 and fontTools (`pip install fonttools`). The five colour glyphs come from
Cockatrice's GPL mana SVGs in ./cockatrice; everything else is drawn here. Numbers and letters
(0-20, 100, 1000000, the half sign, X, Y, Z and the "2" of 2/colour hybrids) are converted to outlines from Inter Black
(SIL Open Font License 1.1, @fontsource/inter), so the output has no <text> and needs no font.
"""
import argparse, math, pathlib, re
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--font", default=str(ROOT / "node_modules/@fontsource/inter/files/inter-latin-900-normal.woff"))
ap.add_argument("--out", default=str(ROOT / "packages/webatrice/src/components/ManaSymbols/symbols"))
args = ap.parse_args()

INK = "#2b2622"
SW = 34
PAL = {"W": ("#ffefb3", "#8b7c41"), "U": ("#4a8fd8", "#1b365d"), "B": ("#838383", "#2e2e2e"),
       "R": ("#c95e46", "#451d14"), "G": ("#5f9f56", "#254022"), "C": ("#cccccc", "#333333")}
DISC = {c: PAL[c][0] for c in PAL}
GL = {c: PAL[c][1] for c in PAL}
GREY = "#cccccc"
SNOWD, SNOWG = "#e6eef2", "#2f4a58"

# ---------- Cockatrice glyphs (GPL), recoloured ----------
GLYPH = {}
for c in "WUBRG":
    s = (HERE / "cockatrice" / f"{c}.svg").read_text(encoding="utf-8")
    out = []
    for p in re.findall(r'<path\b(.*?)/>', s, re.S):
        d = re.search(r'\sd="([^"]*)"', p).group(1)
        st = re.search(r'style="([^"]*)"', p).group(1).replace("display:inline;", "")
        out.append((d, st))
    GLYPH[c] = "".join(f'<path d="{d}" style="{st}"/>' for d, st in out[1:])
GLYPH["C"] = ('<g transform="scale(3.5436) translate(-20.334,-63.700)"><rect style="fill:none;stroke:#000;stroke-width:14.5;stroke-linejoin:bevel" '
              'width="84.684" height="84.684" x="-221.606" y="-73.175" transform="matrix(-0.70740,-0.70682,0.70740,-0.70682,0,0)"/></g>')
G = {}
for c in "WUBRG":
    o = re.findall(r'fill:(#[0-9a-f]{6})', GLYPH[c])[0]
    G[c] = GLYPH[c].replace(o, GL[c])
G["C"] = GLYPH["C"].replace("stroke:#000;", f"stroke:{GL['C']};")

NS = 'xmlns="http://www.w3.org/2000/svg"'
def S(inner, title, defs=""):
    return (f'<svg {NS} viewBox="0 0 600 600" width="600" height="600" role="img" aria-label="{title}"><title>{title}</title>'
            + (f'<defs>{defs}</defs>' if defs else '') + inner + '</svg>')
def disc(fill, w=10):
    return f'<circle cx="300" cy="300" r="295" fill="{fill}" stroke="{INK}" stroke-width="{w}"/>'
def place(inner, cx, cy, s):
    return f'<g transform="translate({cx} {cy}) scale({s}) translate(-300 -300)">{inner}</g>'
def D_(c): return disc(DISC[c])
def sy(c): return S(D_(c) + G[c], c)

# ---------- numbers and letters as outlines ----------
FF = TTFont(args.font); GS = FF.getGlyphSet(); CM = FF.getBestCmap(); UPM = FF["head"].unitsPerEm
def tpath(t, size, cy, fill, extra="", cx=300):
    names = [CM[ord(ch)] for ch in str(t)]
    adv = sum(FF["hmtx"][n][0] for n in names); k = size / UPM
    x = cx - adv*k/2; base = cy + size*0.36; pen = SVGPathPen(GS, ntos=lambda v: f"{v:.1f}")
    for n in names:
        GS[n].draw(TransformPen(pen, (k, 0, 0, -k, x, base))); x += FF["hmtx"][n][0]*k
    return f'<path d="{pen.getCommands()}" fill="{fill}"{extra}/>'
def num(n, size, fill, cy=300): return tpath(n, size, cy, fill)
def fs(n): return 380 if len(str(n)) == 1 else 380*0.78
def generic(n): return S(D_("C") + num(n, fs(n), GL["C"]), str(n))

# ---------- hybrids ----------
HC = 205
def half(p, cx, cy, s=.38):
    if p == "2": return tpath("2", 250, cy, GL["C"]).replace("<path ", f'<path transform="translate({cx-300} 0)" ')
    return place(G[p], cx, cy, s)
def hyb(a, b):
    k = f"k{a}{b}"
    clip = f'<clipPath id="{k}"><circle cx="300" cy="300" r="295"/></clipPath>'
    ca, cb = ("C" if a == "2" else a), ("C" if b == "2" else b)
    body = (f'<g clip-path="url(#{k})"><rect width="600" height="600" fill="{DISC[cb]}"/><polygon points="0,0 600,0 0,600" fill="{DISC[ca]}"/></g>'
            f'<line x1="508.6" y1="91.4" x2="91.4" y2="508.6" stroke="{INK}" stroke-width="10"/>'
            + half(a, HC, HC) + half(b, 600-HC, 600-HC)
            + f'<circle cx="300" cy="300" r="295" fill="none" stroke="{INK}" stroke-width="10"/>')
    return S(body, f"{a}/{b}", clip)

# ---------- Phyrexian ----------
SWP = SW * 1.6
def phy(c):
    r = 160 - (SWP-SW)/8; h = 255 - SWP/2
    ring = (f'<g fill="none" stroke="{GL[c]}" stroke-width="{SWP:.1f}" stroke-linecap="round" stroke-linejoin="round">'
            f'<circle cx="300" cy="300" r="{r:.1f}"/><path d="M300 {300-h:.1f} V{300+h:.1f}"/></g>')
    return S(D_(c) + ring, f"{c}/P")
def hybp(a, b):
    k = f"p{a}{b}"; r = 160 - (SWP-SW)/8; h = 255 - SWP/2
    clip = f'<clipPath id="{k}"><circle cx="300" cy="300" r="295"/></clipPath>'
    ca, cb = DISC[a], DISC[b]
    ro = r + SWP/2 + 4
    def seg(d_in, d_out): return (f'<line x1="{300+d_in/1.4142:.1f}" y1="{300-d_in/1.4142:.1f}" x2="{300+d_out/1.4142:.1f}" y2="{300-d_out/1.4142:.1f}" stroke="{INK}" stroke-width="10"/>'
                                  f'<line x1="{300-d_in/1.4142:.1f}" y1="{300+d_in/1.4142:.1f}" x2="{300-d_out/1.4142:.1f}" y2="{300+d_out/1.4142:.1f}" stroke="{INK}" stroke-width="10"/>')
    body = (f'<g clip-path="url(#{k})"><rect width="600" height="600" fill="{cb}"/><polygon points="0,0 600,0 0,600" fill="{ca}"/></g>'
            + seg(ro, 295)
            + f'<g fill="none" stroke="{INK}" stroke-width="{SWP:.1f}" stroke-linecap="round"><circle cx="300" cy="300" r="{r:.1f}"/><path d="M300 {300-h:.1f} V{300+h:.1f}"/></g>'
            + f'<circle cx="300" cy="300" r="295" fill="none" stroke="{INK}" stroke-width="10"/>')
    return S(body, f"{a}/{b}/P", clip)

# ---------- snow ----------
def hexp(r, rot=0):
    return " ".join(f"{300+r*math.cos(math.radians(a+rot)):.1f},{300+r*math.sin(math.radians(a+rot)):.1f}" for a in range(0, 360, 60))
def snow_art(L=225, sw=42, V=(), tip="plain", centre="dot", col=SNOWG, cr_=None):
    """V: list of (t, bl, bw) V-branches at fraction t of L, branch length bl (px), width bw"""
    cap = "butt" if tip in ("plain", "diamond", "arrow") else "round"
    armL = L
    arm = f'<path d="M300 300 V{300-armL:.1f}"/>'
    for t, bl, bw in V:
        y = 300 - L*t
        arm += f'<path d="M{300-bl*.866:.1f} {y-bl*.5:.1f} L300 {y:.1f} L{300+bl*.866:.1f} {y-bl*.5:.1f}" stroke-width="{bw}" stroke-linecap="round"/>'
    g = "".join(f'<g transform="rotate({k*60} 300 300)">{arm}</g>' for k in range(6))
    c = ""
    if centre == "hex": c = f'<polygon points="{hexp(cr_ or 62)}" fill="{col}"/>'
    elif centre == "dot": c = f'<circle cx="300" cy="300" r="{cr_ or 44}" fill="{col}"/>'
    return (f'<g fill="none" stroke="{col}" stroke-width="{sw}" stroke-linecap="{cap}" stroke-linejoin="round">{g}</g>' + c)
def V1(L, bw): return [(.58, .30*L, bw)]
# One V-branch per arm, flat tips, dot centre.
def snow(): return S(disc(SNOWD) + snow_art(L=225, sw=42, V=V1(225, 36), tip="plain", centre="dot"), "Snow")


# ---------- extra symbols (Scryfall codes {1/2}, {HW}, {HR}, {100}, {1000000}, {INFINITY}) ----------
def adv_of(t, size): return sum(FF["hmtx"][CM[ord(ch)]][0] for ch in str(t)) * size / UPM
def fit(t, width): return min(380*0.78, 380 * width / adv_of(t, 380))
def half_symbol(c):
    k = f"h{c}"; hd = "M300 5 A295 295 0 0 0 300 595 Z"
    clip = f'<clipPath id="{k}"><rect x="0" y="0" width="300" height="600"/></clipPath>'
    return S(f'<path d="{hd}" fill="{DISC[c]}"/><g clip-path="url(#{k})">{G[c]}</g>'
             f'<path d="{hd}" fill="none" stroke="{INK}" stroke-width="10" stroke-linejoin="round"/>', f"Half {c}", clip)
def lemniscate(a=190, ky=1.45, w=70, n=120):
    pts = []
    for i in range(n):
        t = 2*math.pi*i/n; d = 1 + math.sin(t)**2
        pts.append(f"{300 + a*math.cos(t)/d:.1f} {300 + ky*a*math.sin(t)*math.cos(t)/d:.1f}")
    return f'<path d="M{" L".join(pts)} Z" fill="none" stroke="{GL["C"]}" stroke-width="{w}" stroke-linejoin="round"/>'
def wide(n):
    t = str(n); size = 330; pad = 175; W = round(adv_of(t, size) + 2*pad)
    body = (f'<rect x="5" y="5" width="{W-10}" height="590" rx="295" fill="{DISC["C"]}" stroke="{INK}" stroke-width="10"/>'
            + tpath(t, size, 300, GL["C"], cx=W/2))
    return (f'<svg {NS} viewBox="0 0 {W} 600" width="{W}" height="600" role="img" aria-label="{t}"><title>{t}</title>' + body + '</svg>')

# ---------- tap / untap arrows ----------
def head(x, y, ang, L, W):
    dx, dy = math.cos(ang), math.sin(ang); nx, ny = -dy, dx
    bx, by = x - dx*L, y - dy*L
    pts = f"{x:.1f},{y:.1f} {bx+nx*W:.1f},{by+ny*W:.1f} {bx-nx*W:.1f},{by-ny*W:.1f}"
    return f'<polygon points="{pts}" fill="{INK}" stroke="{INK}" stroke-width="10" stroke-linejoin="round"/>'
def stroke(d, w):
    return f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
def arc(cx, cy, r, a0, a1, w, L, W):
    p = lambda a: (cx + r*math.cos(math.radians(a)), cy + r*math.sin(math.radians(a)))
    x0, y0 = p(a0); x1, y1 = p(a1)
    large = 1 if (a1 - a0) % 360 > 180 else 0
    t = math.radians(a1 + 90)
    tipx, tipy = x1 + math.cos(t)*L*0.55, y1 + math.sin(t)*L*0.55
    d = f"M{x0:.1f} {y0:.1f} A{r} {r} 0 {large} 1 {x1:.1f} {y1:.1f}"
    return stroke(d, w) + head(tipx, tipy, t, L, W)
def arrow(untap, cut=.25):
    g = arc(300, 300, 150, -45 + 290*cut, 245, 46, 100, 70)
    if untap: g = f'<g transform="translate(600 0) scale(-1 1)">{g}</g>'
    return S(disc(GREY) + g, "Untap" if untap else "Tap")

# ---------- write ----------
PAIRS = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"]
files = {}
for c in "WUBRGC": files[c] = sy(c)
for n in [str(i) for i in range(21)] + ["X", "Y", "Z"]: files[n] = generic(n)
for c in "WUBRG": files["2" + c] = hyb("2", c)
for p in PAIRS: files[p] = hyb(p[0], p[1])
for c in "WUBRG": files["C" + c] = hyb("C", c)
for c in "WUBRG": files[c + "P"] = phy(c)
for p in PAIRS: files[p + "P"] = hybp(p[0], p[1])
files["HALF"] = S(D_("C") + tpath("\u00bd", 340, 300, GL["C"]), "1/2")
for c in "WR": files["H" + c] = half_symbol(c)
files["100"] = S(D_("C") + num(100, fit(100, 430), GL["C"]), "100")
files["1000000"] = wide(1000000)
files["INF"] = S(D_("C") + lemniscate(), "Infinity")
files["S"] = snow(); files["T"] = arrow(False); files["Q"] = arrow(True)

out = pathlib.Path(args.out); out.mkdir(parents=True, exist_ok=True)
for old in out.glob("*.svg"): old.unlink()
for k, v in files.items():
    assert "<text" not in v
    (out / f"{k}.svg").write_text(v, encoding="utf-8")
print(f"wrote {len(files)} SVGs to {out}")
