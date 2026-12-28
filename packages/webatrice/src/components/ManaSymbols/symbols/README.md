# Mana symbols

These 74 SVGs are Autotrice's own mana symbols. They replace the symbols that used to be loaded
from Scryfall. They are not Wizards of the Coast artwork.

## Provenance

- The five colour shapes (W, U, B, R, G) and the colourless diamond (C) are recoloured from
  Cockatrice's mana SVGs (https://github.com/Cockatrice/Cockatrice), which are distributed under the
  GNU General Public License version 2, the licence this app is also distributed under (see LICENSE
  at the repository root). The unmodified sources are in `tools/mana-symbols/cockatrice/`.
- Our own work: the tap and untap arrows (T, Q), the snowflake (S), the Phyrexian mark, the hybrid
  layouts (two-colour, colourless/colour and 2/colour), the generic numbers, the half colours (HW, HR,
  the left half of the W and R symbols), the half sign, 100, the million (a wide pill, 1907 x 600)
  and the infinity sign (a drawn lemniscate; Inter has no glyph for it).
- The numbers and letters (0-20, 100, 1000000, the half sign, X, Y, Z, and the "2" in the 2/colour hybrids) are converted to
  outlines from **Inter Black** (weight 900), version 5.x as packaged in `@fontsource/inter`, under
  the **SIL Open Font License 1.1**. Copyright 2016 The Inter Project Authors
  (https://github.com/rsms/inter). The licence text is in `tools/mana-symbols/INTER-OFL-LICENSE.txt`.
  The SVGs contain only paths, no text, so no font is needed to display them.

## File names

A file is named after the symbol with the braces and slashes removed: `W`, `2`, `20`, `X`, `T`
(tap), `Q` (untap), `S` (snow), `HALF` ({½}), `INF` ({∞}), `HW` and `HR` ({HW}, {HR}), `100`, `1000000`, `WU` ({W/U}), `2W` ({2/W}), `CW` ({C/W}), `WP` ({W/P}) and `WUP`
({W/U/P}). `manaSymbolUrls.ts` maps a token to its file; a token with no file is shown as text.

## Rebuilding

The files are generated. Do not edit them by hand; change `tools/mana-symbols/build.py` and run,
from the repository root after `npm ci`:

    pip install fonttools
    python tools/mana-symbols/build.py
