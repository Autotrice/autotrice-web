---
'@autotrice/data': major
---

`rooms.Selectors.getFilteredRoomGames` and `getRoomGameCounts` take the caller's clock (`nowSeconds`, Unix seconds) as a new third argument, so the game-age filter updates as time passes instead of only when another input changes.
