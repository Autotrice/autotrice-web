---
'@autotrice/web': minor
'@autotrice/sockatrice': minor
---

Keep in the opening hand dialog now tells the server that the hand is kept (`Command_KeepHand`), so effects of opening hands are asked as soon as everybody has kept. Closing the dialog decides nothing: the mulligans in the hand menu still work. During the first turn the turn bar shows who still has to keep or mulligan, also to spectators and after a reconnect, and the dialog stays closed after a reconnect once the hand is kept. With an older server the dialog works as before.
