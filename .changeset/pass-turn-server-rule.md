---
'@autotrice/web': patch
'@autotrice/data': patch
---

"Pass turn" is now available only when the server accepts it: on your own turn, as a judge, or when the player whose turn it is has lost their connection or left. Before, it was enabled during other players' turns and ended in an error message. The button, the Game menu entry, the shortcut and "next phase with action" at the end step all follow this. While it is off for that reason, its tooltip names the active player, and pressing it shows the same text. On servers without this rule, such as stock Cockatrice, every seated player can still pass. Drawing a card by shortcut on another player's turn still works.
