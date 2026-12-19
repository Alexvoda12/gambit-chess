#!/usr/bin/env python3
"""Rasterise the Gambit icon sources into Android resources and web icons.

Source art lives in ``design/`` as plain SVGs:

  icon.svg                      full icon with a rounded-square mask (legacy launchers)
  icon-round.svg                full icon with a circle mask (round launchers)
  icon-adaptive-background.svg  108dp adaptive background layer (1536px canvas)
  icon-adaptive-foreground.svg  108dp adaptive foreground layer (1536px canvas)
  icon-monochrome.svg           108dp Android 13+ themed-icon layer
  icon-maskable.svg             full-bleed icon for the web app manifest
  icon-watch.svg                Wear OS launcher icon

Usage:  python3 tools/make-icon.py

Requires ``resvg`` in PATH (https://github.com/linebender/resvg).
"""

import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICON = ROOT / "design"
RES = ROOT / "app" / "src" / "main" / "res"
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"
WEAR = ROOT / "wear" / "src" / "main" / "res"

# density qualifier -> legacy launcher size (48dp) and adaptive layer size (108dp)
DENSITIES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

OUTPUTS = {
    (ICON / "icon.svg", WWW / "favicon.png"): 48,
    (ICON / "icon-maskable.svg", WWW / "apple-touch-icon.png"): 180,
    (ICON / "icon.svg", WWW / "img" / "icon-192.png"): 192,
    (ICON / "icon.svg", WWW / "img" / "icon-512.png"): 512,
    (ICON / "icon-maskable.svg", WWW / "img" / "icon-maskable-512.png"): 512,
    # icon shown in the README
    (ICON / "icon.svg", ROOT / "docs" / "screenshots" / "icon.png"): 192,
}


def render(svg: pathlib.Path, out: pathlib.Path, size: int) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["resvg", "-w", str(size), "-h", str(size), str(svg), str(out)], check=True
    )


def main() -> None:
    for density, (launcher, adaptive) in DENSITIES.items():
        render(ICON / "icon.svg", RES / f"mipmap-{density}" / "ic_launcher.png", launcher)
        render(ICON / "icon-round.svg", RES / f"mipmap-{density}" / "ic_launcher_round.png", launcher)
        render(ICON / "icon-adaptive-background.svg", RES / f"drawable-{density}" / "ic_launcher_bg.png", adaptive)
        render(ICON / "icon-adaptive-foreground.svg", RES / f"drawable-{density}" / "ic_launcher_fg.png", adaptive)
        render(ICON / "icon-monochrome.svg", RES / f"drawable-{density}" / "ic_launcher_mono.png", adaptive)

    for (src, out), size in OUTPUTS.items():
        render(src, out, size)

    render(ICON / "icon-watch.svg", WEAR / "drawable-nodpi" / "ic_launcher.png", 512)

    print("icons rendered")


if __name__ == "__main__":
    main()
