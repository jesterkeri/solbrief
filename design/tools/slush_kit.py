"""Slush-style object kit, v2: flat pop fills, thick ink outline, a SOLID extruded ink body,
and a small light catch on each face (like the coins and wallet on slush.app).

The extruded body is the face shape stacked many times along the extrusion direction, so the
side reads as one solid volume (a coin gets a real edge) instead of a single offset copy.
Writes preview/kit/<name>.svg (plain SVG, portable to react-native-svg).
"""
from pathlib import Path

INK = "#0E0B14"
SW = 3.2                 # outline width in a 64 x 64 box
DX, DY, STEPS = 4.4, 6.2, 10
HI = "#FFFFFF"

OUT = Path(__file__).parent / "preview" / "kit"
OUT.mkdir(parents=True, exist_ok=True)


def el(tag, **attrs):
    a = " ".join(f'{k.replace("_", "-")}="{v}"' for k, v in attrs.items())
    return f'<{tag} {a} fill="{{fill}}" stroke="{{stroke}}"/>'


def obj(shapes, details="", light=""):
    body = "".join(
        f'<g transform="translate({DX * k / STEPS:.2f} {DY * k / STEPS:.2f})">'
        + "".join(t.format(fill=INK, stroke=INK) for t, _ in shapes)
        + "</g>"
        for k in range(STEPS, 0, -1)
    )
    face = "".join(t.format(fill=f, stroke=INK) for t, f in shapes)
    hl = f'<g fill="none" stroke="{HI}" stroke-width="2.6" stroke-linecap="round" opacity=".9">{light}</g>' if light else ""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 78 80">'
        f'<g stroke-width="{SW}" stroke-linejoin="round" stroke-linecap="round">{body}{face}{hl}{details}</g></svg>'
    )


MARK = (f'<g fill="{INK}"><rect x="21" y="25" width="22" height="5" rx="2.5"/>'
        f'<rect x="21" y="34" width="14" height="5" rx="2.5"/></g>')

KIT = {
    "coin": obj(
        [(el("circle", cx=32, cy=32, r=26), "#FFD66B")],
        f'<circle cx="32" cy="32" r="18.5" fill="#FFE59A" stroke="{INK}" stroke-width="2.6"/>' + MARK,
        light='<path d="M14 26c2-7 7-12 14-14"/>',
    ),
    "bell": obj(
        [(el("circle", cx=32, cy=11, r=4), "#C6F36B"),
         (el("path", d="M32 13c-10 0-15 8-15 18v8l-6 7h42l-6-7v-8c0-10-5-18-15-18z"), "#C6F36B"),
         (el("circle", cx=32, cy=51, r=5), "#C6F36B")],
        f'<path d="M52 16c3 3 4 7 4 11M12 16c-3 3-4 7-4 11" fill="none" stroke="{INK}" stroke-width="3"/>',
        light='<path d="M22 30c0-6 3-10 7-12"/>',
    ),
    "eye": obj(
        [(el("path", d="M5 33C13 20 22 14 32 14s19 6 27 19c-8 13-17 19-27 19S13 46 5 33z"), "#FFFFFF")],
        f'<circle cx="32" cy="33" r="11" fill="#B794FF" stroke="{INK}" stroke-width="{SW}"/>'
        f'<circle cx="32" cy="33" r="5" fill="{INK}"/><circle cx="35.5" cy="29.5" r="2.2" fill="#FFFFFF"/>',
    ),
    "bubble": obj(
        [(el("path", d="M11 12h42a7 7 0 0 1 7 7v19a7 7 0 0 1-7 7H31l-12 10V45h-8a7 7 0 0 1-7-7V19a7 7 0 0 1 7-7z"), "#FF7A59")],
        f'<path d="M17 24h30M17 33h19" fill="none" stroke="{INK}" stroke-width="3.4"/>',
        light='<path d="M12 21c0-3 2-5 5-5"/>',
    ),
    "laptop": obj(
        [(el("rect", x=12, y=11, width=40, height=29, rx=4), "#7CC4FF"),
         (el("path", d="M4 46h56l-4 8H8z"), "#B794FF")],
        f'<path d="M26 21l-5 5 5 5M38 21l5 5-5 5" fill="none" stroke="{INK}" stroke-width="3.2"/>',
        light='<path d="M17 16h8"/>',
    ),
    "camera": obj(
        [(el("rect", x=5, y=18, width=39, height=31, rx=7), "#FF7A59"),
         (el("path", d="M44 28l15-8v26l-15-8z"), "#FFD66B")],
        f'<circle cx="24.5" cy="33.5" r="8" fill="#FFFFFF" stroke="{INK}" stroke-width="{SW}"/><circle cx="24.5" cy="33.5" r="3" fill="{INK}"/>',
        light='<path d="M10 25c1-2 3-3 5-3"/>',
    ),
    "brief": obj(
        [(el("path", d="M14 8h28l10 10v40a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z"), "#FFFFFF"),
         (el("path", d="M42 8v8a2 2 0 0 0 2 2h8"), "#D9C7FF")],
        f'<rect x="17" y="22" width="26" height="9" rx="2.5" fill="#B794FF" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M17 39h26M17 47h18" fill="none" stroke="{INK}" stroke-width="3"/>',
        light='<path d="M15 15v6"/>',
    ),
    "case": obj(
        [(el("path", d="M24 21v-5a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v5"), "none"),
         (el("rect", x=6, y=21, width=52, height=33, rx=7), "#FFD66B")],
        f'<path d="M6 34h52" fill="none" stroke="{INK}" stroke-width="3"/><rect x="28" y="30" width="8" height="8" rx="2" fill="#B794FF" stroke="{INK}" stroke-width="2.6"/>',
        light='<path d="M11 27c1-2 3-3 5-3"/>',
    ),
}

for name, svg in KIT.items():
    (OUT / f"{name}.svg").write_text(svg, encoding="utf-8")
print("wrote", ", ".join(KIT))


# ---------- big Solana coin for the Connect hero (official Solana mark, unaltered, on the face) ----------
def solana_coin():
    """Premium 3D coin after Joshua's Prism reference: tilted lilac coin, thick side, bevelled rim,
    Solana mark embossed in deep purple. Built as a cylinder in local space, then rotated."""
    mark = (Path(__file__).parent / "preview" / "brand" / "solana" / "solanaLogoMark.svg").read_text(encoding="utf-8")
    paths = mark[mark.index("<path"): mark.index("<defs>")]
    d = paths[paths.index(' d="') + 4: paths.index('"', paths.index(' d="') + 4)]
    rx, ry, h = 96, 66, 34
    side = f'M{-rx} 0 L{-rx} {h} A {rx} {ry} 0 0 0 {rx} {h} L{rx} 0 A {rx} {ry} 0 0 1 {-rx} 0 Z'
    import math
    reed = "".join(
        f'<path d="M{-rx * math.cos(math.pi * k / 40):.1f} {ry * math.sin(math.pi * k / 40) + 4:.1f} v{h - 8}" stroke="#5B21B6" stroke-width="1.6" opacity=".35"/>'
        for k in range(2, 39))
    sm = 1.02                                   # mark scale in face units
    emb = (f'<g transform="translate({-50.5 * sm} {-44 * sm * ry / rx}) scale({sm} {sm * ry / rx})">'
           f'<path d="{d}" fill="#F7EDFF" transform="translate(-1.6 -2.2)" opacity=".9"/>'
           f'<path d="{d}" fill="#7A33D1" stroke="{INK}" stroke-width="2.4" stroke-linejoin="round"/></g>')
    defs = (
        '<defs>'
        '<linearGradient id="cside" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8B4BE0"/><stop offset=".55" stop-color="#B57BFF"/><stop offset="1" stop-color="#6A2BC8"/></linearGradient>'
        '<radialGradient id="cface" cx=".34" cy=".28" r=".85"><stop offset="0" stop-color="#FBEFFF"/><stop offset=".45" stop-color="#DDB8FF"/><stop offset="1" stop-color="#B07CF6"/></radialGradient>'
        '<radialGradient id="cinner" cx=".62" cy=".72" r=".9"><stop offset="0" stop-color="#F3E2FF"/><stop offset=".6" stop-color="#D3A8FF"/><stop offset="1" stop-color="#BE8BFA"/></radialGradient>'
        '<filter id="cshadow" x="-30%" y="-30%" width="160%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>'
        '</defs>')
    coin = (
        f'<ellipse cx="0" cy="{h + 26}" rx="{rx * .9}" ry="{ry * .45}" fill="#05020C" opacity=".55" filter="url(#cshadow)"/>'
        f'<path d="{side}" fill="url(#cside)" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>{reed}'
        f'<ellipse cx="0" cy="0" rx="{rx}" ry="{ry}" fill="url(#cface)" stroke="{INK}" stroke-width="5"/>'
        f'<ellipse cx="0" cy="2" rx="{rx - 13}" ry="{ry - 9}" fill="#A36BF0" opacity=".55"/>'
        f'<ellipse cx="0" cy="3.5" rx="{rx - 15}" ry="{ry - 11}" fill="url(#cinner)" stroke="{INK}" stroke-width="3.2"/>'
        f'<path d="M{-rx + 10} {-8} A {rx - 6} {ry - 4} 0 0 1 {-22} {-ry + 6}" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity=".75"/>'
        f'{emb}')
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-130 -120 260 250">' + defs
            + f'<g transform="rotate(-22)">{coin}</g></svg>')


(OUT / "solcoin.svg").write_text(solana_coin(), encoding="utf-8")
print("wrote solcoin")
