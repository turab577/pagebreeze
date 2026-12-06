import json, os
OUT = "../final"; os.makedirs(OUT, exist_ok=True)
INK, ACCENT, ACCENT_ON_DARK, BG_DARK = "#0369a1", "#7dd3fc", "#7dd3fc", "#0369a1"

# Folded P — construction on a 256 grid. Page 144x200, stem 52, fold cut 62, gap 8.
def body(gap=8, counter=(112, 106, 162, 152), r=16):
    cx0, cy0, cx1, cy1 = counter
    nx = 150 - gap            # notch left edge
    ny = 82 + gap             # notch bottom edge
    return (f"M76 28H{nx}V{ny-16}A16 16 0 0 0 {nx+16} {ny}H204V136A52 52 0 0 1 152 188H112V212"
            f"A{r} {r} 0 0 1 {112-r} 228H76A{r} {r} 0 0 1 60 212V44A{r} {r} 0 0 1 76 28Z"
            f"M{cx0} {cy0}V{cy1}H{cx1-18}A18 18 0 0 0 {cx1} {cy1-18}V{cy0+18}A18 18 0 0 0 {cx1-18} {cy0}Z")
FLAP = "M150 28L204 82H166A16 16 0 0 1 150 66Z"
# Small-size cut: wider gap and a larger counter so both survive at 16–32 px.
BODY_SMALL = body(gap=14, counter=(112, 110, 166, 150))
FLAP_SMALL = "M152 28L204 80H168A16 16 0 0 1 152 64Z"
SHIFT = "translate(-4 0)"   # optical centring: bbox 60..204 -> centred on 128

def symbol(fill_body, fill_flap, small=False, bg=None, pad_scale=1.0):
    b, f = (BODY_SMALL, FLAP_SMALL) if small else (body(), FLAP)
    bgrect = f'<rect width="256" height="256" rx="56" fill="{bg}"/>' if bg else ""
    tf = SHIFT if pad_scale == 1 else f"translate(128 128) scale({pad_scale}) translate(-132 -128)"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">{bgrect}'
            f'<g transform="{tf}"><path fill="{fill_body}" fill-rule="evenodd" d="{b}"/>'
            f'<path fill="{fill_flap}" d="{f}"/></g></svg>\n')

files = {
  "symbol.svg": symbol(INK, ACCENT),
  "symbol-mono.svg": symbol(INK, INK),
  "symbol-black.svg": symbol("#000", "#000"),
  "symbol-white.svg": symbol("#fff", ACCENT_ON_DARK),
  "symbol-small.svg": symbol(INK, ACCENT, small=True),
  "app-icon.svg": symbol("#fff", ACCENT_ON_DARK, small=True, bg=BG_DARK, pad_scale=0.72),
}

wm = json.load(open("wordmark.json"))
CAP = 100                          # cap height in symbol units (symbol is 200 tall)
s = CAP / wm["capH"]
base = 128 + CAP / 2               # caps centred on the symbol's centre
x0 = 200 + 44                      # symbol right edge (after shift) + gap
right = x0 + wm["width"] * s
VB = f"56 28 {right - 56:.1f} 200"
def lockup(c_body, c_flap, c_text):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}">'
            f'<g transform="{SHIFT}"><path fill="{c_body}" fill-rule="evenodd" d="{body()}"/><path fill="{c_flap}" d="{FLAP}"/></g>'
            f'<path fill="{c_text}" transform="translate({x0} {base}) scale({s:.6f})" d="{wm["d"]}"/></svg>\n')
files["lockup.svg"] = lockup(INK, ACCENT, "#0c1a2b")
files["lockup-mono.svg"] = lockup(INK, INK, INK)
files["lockup-white.svg"] = lockup("#fff", ACCENT_ON_DARK, "#fff")
files["wordmark.svg"] = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {-CAP-2} {wm["width"]*s:.1f} {CAP*1.32:.1f}">'
                         f'<path fill="#0c1a2b" transform="scale({s:.6f})" d="{wm["d"]}"/></svg>\n')
for n, c in files.items():
    open(os.path.join(OUT, n), "w").write(c)
json.dump({"body": body(), "flap": FLAP, "bodySmall": BODY_SMALL, "flapSmall": FLAP_SMALL,
           "word": wm["d"], "wordScale": s, "wordX": x0, "wordBase": base, "viewBox": VB,
           "ratio": (right - 56) / 200}, open("paths.json", "w"))
print("lockup viewBox", VB)
