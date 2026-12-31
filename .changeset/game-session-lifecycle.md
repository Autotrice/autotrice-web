---
'@autotrice/data': major
'@autotrice/sockatrice': patch
---

`games.moveOpKey` and `games.attrOpKey` take `gameId` as a new first argument, so two open games with the same player and card ids no longer share pending optimistic ops. A game's pending ops are dropped when it is left, closed, kicked from or (re)joined, and all of them on disconnect or `clearStore`.

Sockatrice forgets a game's own, acting and turn-controlled seats when the game is left, closed or kicked from, and every game's seats when the session ends.

`WebClient.dispose()` now clears the card-support cache, so a client made afterwards does not reuse another server's answers.

A connection attempt that times out before opening now terminates the socket instead of calling `close()` on it, and still reports the failed dial through the usual error and close handling.
