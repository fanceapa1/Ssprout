"""Builds the app's woff2 files from the upstream TTFs (docs/systems/ui.md > Typeface).
Usage: python3 scripts/fonts/build.py <folder with the TTFs> <output folder>. Needs fonttools and brotli.
"""
import sys
from pathlib import Path

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

# source file, output file, width of the macron, width of a tabular digit (units of 1000)
FACES = [
    ("ZenAntique-Regular.ttf", "zen-antique-latin-400-normal.woff2", {"lower": 300, "upper": 350, "i": 250}, 585),
    ("ZenKakuGothicNew-Medium.ttf", "zen-kaku-gothic-new-latin-500-normal.woff2", {"lower": 300, "upper": 330, "i": 234}, 500),
    ("ZenKakuGothicNew-Bold.ttf", "zen-kaku-gothic-new-latin-700-normal.woff2", {"lower": 300, "upper": 330, "i": 234}, 500),
]

LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x131, 0x152, 0x153, 0x2C6, 0x2DA, 0x2DC, *range(0x2010, 0x2023),
         0x2026, 0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x2044, 0x20AC, 0x2122, *range(0x2190, 0x2194), 0x2212, 0x2215]
MACRONS = {"ā": "aâ", "ē": "eê", "ī": "ıî", "ō": "oô", "ū": "uû", "Ā": "AÂ", "Ē": "EÊ", "Ī": "IÎ", "Ō": "OÔ", "Ū": "UÛ"}
DOTS = {"ḥ": "h", "Ḥ": "H"}
RINGS = {"ʿ": "‘", "ʾ": "’"}
DIGITS = "0123456789"
COLON_RAISE = 60
MIDDLE_DOT = 305  # its centre in Zen Kaku Gothic New, which draws it level with the top of the x-height


def bounds(font, name):
    pen = BoundsPen(font.getGlyphSet())
    font.getGlyphSet()[name].draw(pen)
    return pen.bounds


def add_glyph(font, name, parts, advance):
    """Adds a composite glyph; parts are (glyph, xscale, dx, dy)."""
    pen = TTGlyphPen(font.getGlyphSet())
    for part, scale, dx, dy in parts:
        pen.addComponent(part, (scale, 0, 0, 1, round(dx), round(dy)))
    if name not in font.getGlyphOrder():
        font.setGlyphOrder([*font.getGlyphOrder(), name])
    glyph = pen.glyph()
    font["glyf"].glyphs[name] = glyph
    glyph.recalcBounds(font["glyf"])
    font["hmtx"][name] = (advance, glyph.xMin)


def map_char(font, char, name):
    for table in font["cmap"].tables:
        if table.isUnicode() and table.format != 14:
            table.cmap[ord(char)] = name


def copy_kerning(font, new, base):
    """Gives `new` every kerning pair of `base`, on either side."""
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for sub in lookup.SubTable:
            sub = getattr(sub, "ExtSubTable", sub)
            if type(sub).__name__ != "PairPos":
                continue
            covered = sub.Coverage.glyphs
            if sub.Format == 1:
                for pairs in sub.PairSet:
                    twin = next((r for r in pairs.PairValueRecord if r.SecondGlyph == base), None)
                    if twin:
                        record = type(twin)()
                        record.__dict__.update(twin.__dict__)
                        record.SecondGlyph = new
                        pairs.PairValueRecord.append(record)
                if base in covered:
                    sub.PairSet.append(sub.PairSet[covered.index(base)])
                    covered.append(new)
            else:
                if base in covered:
                    covered.append(new)
                for classes in (sub.ClassDef1.classDefs, sub.ClassDef2.classDefs):
                    if base in classes:
                        classes[new] = classes[base]


def build(source, target, macron_width, slot):
    font = TTFont(source)
    cmap = font.getBestCmap()
    glyf, hmtx = font["glyf"], font["hmtx"]
    marks = {char: glyf[cmap[ord(pair[1])]].components[1] for char, pair in MACRONS.items()}
    left, _, right, _ = bounds(font, "macron")
    raise_caps = marks["Ō"].y - marks["ō"].y
    dot = bounds(font, "period")

    for char, (letter, _) in MACRONS.items():
        base, mark = cmap[ord(letter)], marks[char]
        x0, _, x1, _ = bounds(font, mark.glyphName)
        centre = (x0 + x1) / 2 + mark.x
        width = macron_width["i" if letter in "ıI" else "upper" if letter.isupper() else "lower"]
        scale = width / (right - left)
        name = f"uni{ord(char):04X}"
        parts = [(base, 1, 0, 0), ("macron", scale, centre - (left + right) / 2 * scale, raise_caps if letter.isupper() else 0)]
        add_glyph(font, name, parts, hmtx[base][0])
        map_char(font, char, name)
        copy_kerning(font, name, base)

    for char, letter in DOTS.items():
        base = cmap[ord(letter)]
        x0, _, x1, _ = bounds(font, base)
        name = f"uni{ord(char):04X}"
        add_glyph(font, name, [(base, 1, 0, 0), ("period", 1, (x0 + x1 - dot[0] - dot[2]) / 2, -110 - dot[3])], hmtx[base][0])
        map_char(font, char, name)
        copy_kerning(font, name, base)

    for char, quote in RINGS.items():
        map_char(font, char, cmap[ord(quote)])

    if "Kaku" in source.name:
        dot_y = bounds(font, "periodcentered")
        add_glyph(font, "middot.low", [("periodcentered", 1, 0, MIDDLE_DOT - (dot_y[1] + dot_y[3]) / 2)], hmtx["periodcentered"][0])
        map_char(font, "·", "middot.low")

    for digit in DIGITS:
        base = cmap[ord(digit)]
        x0, _, x1, _ = bounds(font, base)
        add_glyph(font, f"{base}.tnum", [(base, 1, (slot - x0 - x1) / 2, 0)], slot)
    add_glyph(font, "colon.tnum", [("colon", 1, 0, COLON_RAISE)], hmtx["colon"][0])

    options = Options(layout_features=["kern"], name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14], notdef_outline=True, hinting=False)
    options.drop_tables += ["BASE", "DSIG", "GSUB", "vhea", "vmtx"]
    subsetter = Subsetter(options)
    figures = [cmap[ord(c)] for c in DIGITS + ":"]
    subsetter.populate(unicodes=[*LATIN, *map(ord, [*MACRONS, *DOTS, *RINGS])], glyphs=[f"{f}.tnum" for f in figures])
    subsetter.subset(font)
    addOpenTypeFeaturesFromString(
        font, f"feature tnum {{ sub [{' '.join(figures)}] by [{' '.join(f + '.tnum' for f in figures)}]; }} tnum;", tables=["GSUB"]
    )
    font.flavor = "woff2"
    font.save(target)
    print(f"{target.name}: {target.stat().st_size} bytes, {len(font.getGlyphOrder())} glyphs")


if __name__ == "__main__":
    sources, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for source, target, macron_width, slot in FACES:
        build(sources / source, out / target, macron_width, slot)
