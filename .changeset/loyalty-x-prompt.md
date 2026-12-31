---
'@autotrice/web': patch
---

Activating a planeswalker's -X ability asks for X first and sends it, so the loyalty is paid and the ability resolves. The prompt shows the current loyalty as the maximum and accepts no more. Before, no X was sent and the server refused the ability at resolve. The quick Activate button of a selected permanent opens the card menu for an ability with X in its cost, where X is asked for.
