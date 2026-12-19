# Limited pack distributions from MTGJSON

Pulled 2026-12-19 from MTGJSON v5.3.0+20261218 (https://mtgjson.com), the community-maintained
Mirror of paper booster collation. The raw tables used were `setBoosterContents.csv`,
`setBoosterContentWeights.csv`, `setBoosterSheets.csv` and `setBoosterSheetCards.csv`; the joined
per-set result is `limited-pack-distributions.json` next to this file.

Each entry is a booster configuration (a full pack recipe), its weight, and the sheets it draws from.
A sheet is a list of cards with individual weights; a card's chance is `pack odds × card weight / sheet weight`.
208 products have booster configs; 156 have a Play, Draft or Prerelease booster.

## Pack shapes

- **Play Boosters** (20 sets, Murders at Karlov Manor 2024-02-09 through Star Trek 2026-11-13) are
  14 cards: 7 common, 3 uncommon, 1 wildcard, 1 rare/mythic, 1 foil, 1 land (80% non-foil / 20% foil).
  Recent sets swap one common for a fixed special slot instead, keeping the size at 14:
  - Star Trek (TRK): a `stardates` card replaces a common in 4% of packs.
  - Final Fantasy (FIN): a `throughTheAges` card in 1 in 3 packs.
  - Reality Fracture (FRA): every pack has one echoed pair (2 cards from `pair*`) plus a `thirdNot*`
    card; Special Guests appear in 1 in 55 packs.
  - Secrets of Strixhaven (SOS): a `mysticalArchive` card in every pack.
- **Draft Boosters** (136 sets) are 15 cards. The most common shape (26 sets) is 10 common, 3 uncommon,
  1 rare/mythic, 1 basic land, with a foil replacing a common in roughly a fifth to a third of packs. Older eras
  deviate: 11 commons and no basic land (9 sets), no foil slot at all (9 sets), Masters sets with a
  dedicated foil (7 sets), and so on. All 136 signatures are in the JSON.
- **Prerelease boosters** (52 sets) in MTGJSON are only the datestamped promo pack
  (`prereleasePromo` ×1), not the six-pack kit. A prerelease kit is six ordinary set packs plus the promo.

## Bonus sheets and special sheets

Pack odds are per single pack. "Kit" is the chance of at least one in a six-pack prerelease kit.
"One card" is the per-card range when cards on the sheet have different weights.

| Set | Booster | Sheet | Cards | Pack odds | Kit | One card |
| --- | --- | --- | --- | --- | --- | --- |
| TSP 2006 | draft | timeshifted `tsts` | 121 | 100% (1 in 1) | 1 in 1 | 1 in 121 |
| STX 2021 | draft | Mystical Archive `sta` | 63 | 100% (1 in 1) | 1 in 1 | 1 in 27..225 |
| STX 2021 | draft | `lesson` | 15 | 100% (1 in 1) | 1 in 1 | 1 in 9.7..148 |
| BRO 2022 | draft | retro artifacts `brrRetroArtifact` | 126 | 100% (1 in 1) | 1 in 1 | 1 in 33..1.3k |
| MOM 2023 | draft | Multiverse Legends `multiverseLegend` | 65 | 100% (1 in 1) | 1 in 1 | 1 in 30..135 |
| WOE 2023 | draft | Enchanting Tales `enchantingTales` | 83 | 100% (1 in 1) | 1 in 1 | 1 in 37..588 |
| RVR 2024 | draft | retro common/uncommon | 50 | 90% | 1 in 1 | 1 in 41..82 |
| RVR 2024 | draft | retro rare/mythic | 64 | 10% (1 in 10) | 1 in 2.1 | 1 in 575..1.1k |
| MKM 2024 | play | The List `theList` | 50 | 12.5% (1 in 8) | 1 in 1.8 | 1 in 320..640 |
| OTJ 2024 | play | Breaking News `breakingNews` | 65 | 100% (1 in 1) | 1 in 1 | 1 in 30..135 |
| OTJ 2024 | play | The List `theList` | 40 | 20% (1 in 5) | 1 in 1.4 | 1 in 163..640 |
| MH3 2024 | play | Special Guests `specialGuest` | 10 | 1.56% (1 in 64) | 1 in 11.1 | 1 in 640 |
| BLB 2024 | play | Special Guests | 10 | 1.5% (1 in 67) | 1 in 11.5 | 1 in 667 |
| DSK 2024 | play | Special Guests | 10 | 1.56% (1 in 64) | 1 in 11.1 | 1 in 640 |
| FDN 2024 | play | Special Guests | 10 | 1.5% (1 in 67) | 1 in 11.5 | 1 in 667 |
| INR 2025 | play | retro | 152 | 100% (1 in 1) | 1 in 1 | 1 in 81..649 |
| DFT 2025 | play | Booster Fun rare/mythic | 138 | 100% (1 in 1) | 1 in 1 | 1 in 70..560 |
| DFT 2025 | play | Special Guests | 10 | 1.56% (1 in 64) | 1 in 11.1 | 1 in 640 |
| TDM 2025 | play | Special Guests | 10 | 1.56% (1 in 64) | 1 in 11.1 | 1 in 640 |
| FIN 2025 | play | Through the Ages `throughTheAges` | 64 | 33.3% (1 in 3) | 1 in 1.1 | 1 in 81..643 |
| EOE 2025 | play | Special Guests | 10 | 1.8% (1 in 56) | 1 in 9.7 | 1 in 556 |
| SPM 2025 | play | source material `sourceMaterial` | 40 | 4.17% (1 in 24) | 1 in 4.4 | 1 in 960 |
| TLA 2025 | play | source material | 61 | 3.85% (1 in 26) | 1 in 4.8 | 1 in 1.6k |
| ECL 2026 | play | Special Guests | 20 | 1.82% (1 in 55) | 1 in 9.6 | 1 in 1.1k |
| TMT 2026 | play | source material | 20 | 3.57% (1 in 28) | 1 in 5.1 | 1 in 560 |
| SOS 2026 | play | Mystical Archive | 65 | 100% (1 in 1) | 1 in 1 | 1 in 29..515 |
| SOS 2026 | play | Special Guests | 10 | 1.82% (1 in 55) | 1 in 9.6 | 1 in 550 |
| MSH 2026 | play | source material | 60 | 4.17% (1 in 24) | 1 in 4.4 | 1 in 1.4k |
| FRA 2026 | play | Special Guests | 10 | 1.82% (1 in 55) | 1 in 9.6 | 1 in 550 |
| TRK 2026 | play | stardates | 30 | 4% (1 in 25) | 1 in 4.6 | 1 in 750 |

Notes:

- Special Guests are remarkably stable: 1 in 55 to 67 packs (about 1 in 10 kits), 10 cards (20 for ECL).
- The List appears at 1 in 8 (MKM) and 1 in 5 (OTJ) packs; OTJ also has Breaking News in every pack.
- Guaranteed one-per-pack reprint sheets since 2021: STX Mystical Archive, BRO Retro Artifacts,
  MOM Multiverse Legends, WOE Enchanting Tales, OTJ Breaking News, SOS Mystical Archive, plus
  RVR/INR retro sheets.
- FIN Through the Ages and EOE Stellar Sights are the "lower odds" experiment: the wiki gives
  1 in 3 for Ages and 1 in 8 for Sights (MTGJSON has the Ages sheet; Sights is not in its data as a
  separate sheet).
- MTGJSON also models un-set and Mystery Booster sheets (UNF attractions, MB2/MBC playtest and
  Future Sight) - omitted here, present in the JSON.

## Caveats

- MTGJSON is community data. Where WotC has published exact odds, the two can disagree.
- A "sheet" can mix rarities or special treatments; individual card weights vary, so use the JSON's
  `minCardWeight`/`maxCardWeight` for per-card odds.
- The app currently builds pools from Scryfall `is:booster`, which does not include bonus sheet cards
  (they belong to other sets), so none of this is modelled today.
