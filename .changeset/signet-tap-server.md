---
'@autotrice/web': patch
---

Tapping a Signet, Cabal Coffers or another permanent whose mana ability costs mana now makes its mana in games with automatic payment. The tap goes to the server, which pays the cost from your mana pool; before, the card was only tapped. With too little mana the server says so and the card stays untapped; the new "Tap without mana" entry in the card menu taps a card that makes mana without using its mana ability. Free mana sources tapped together with a Signet go first, so they can pay for it.
