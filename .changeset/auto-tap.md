---
'@autotrice/sockatrice': minor
'@autotrice/web': minor
---

Adds an opt-in mana auto-tap system when casting spells or paying costs without sufficient mana in the pool. The server suggests a sensible tap order (costless abilities first, keeping the largest color space open for later), previews the planned permanents on the battlefield with mana/life badges, lets players exclude specific permanents, and executes the taps and payment atomically via "Auto-tap & Cast" / "Auto-tap & Pay" with single-step undo.
