import sys, json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

WGHT = float(sys.argv[1]) if len(sys.argv) > 1 else 620
TRACK = -0.022   # em
KERN = {("P","a"): -0.035, ("e","B"): -0.005, ("B","r"): -0.01, ("r","e"): -0.012, ("e","z"): -0.008, ("z","e"): -0.006}
text = "PageBreeze"

f = TTFont("inter-var.woff2")
inst = instantiateVariableFont(f, {"wght": WGHT})
upm = inst["head"].unitsPerEm
cmap = inst.getBestCmap(); gs = inst.getGlyphSet(); hmtx = inst["hmtx"]
capH = inst["OS/2"].sCapHeight
x = 0.0; parts = []
for i, ch in enumerate(text):
    g = cmap[ord(ch)]
    pen = SVGPathPen(gs)
    gs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
    parts.append(pen.getCommands())
    adv = hmtx[g][0] + TRACK * upm
    if i + 1 < len(text):
        adv += KERN.get((ch, text[i + 1]), 0) * upm
    x += adv
width = x - TRACK * upm
json.dump({"d": " ".join(parts), "width": width, "capH": capH, "upm": upm}, open("wordmark.json", "w"))
print("width", round(width), "capH", capH, "upm", upm)
