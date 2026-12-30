---
'@autotrice/sockatrice': minor
'@autotrice/data': patch
'@autotrice/web': minor
---

A card's menu now offers Foretell and Plot for a card in your hand, "Put companion into hand" in your sideboard, and "Plot top card" in the library menu when one of your permanents allows it. Each tells the server what the move is, and casting a spell says so too, also from the command zone. If the server refuses the action, the card stays where it is and you are told why. Exiling a card by hand or dragging it is still a plain move. A server that doesn't know this yet treats these moves as before.
