---
'@autotrice/data': major
---

Game events (`cardMoved`, `cardAttrChanged`, `cardDestroyed`, `tokenCreated`, `cardAttached`, `cardFlipped`, `cardCounterChanged`, `cardsRevealed`, `counterSet`, `arrowCreated`, `playerJoined`, `playerLeft`, `playerPropertiesChanged`, `gameStateChanged`, `activePlayerSet`, `activePhaseSet`, `turnReversed`) now apply their whole change, log line included, in their own reducer: one store update per event. They no longer dispatch the primitive actions (`cardFieldsUpdated`, `playerPropertiesUpdated`, `gamePlayersReplaced` and others) that code matching those actions used to see; match the event action instead. `registerArrowsListeners`, `registerCountersListeners`, `registerPhasesListeners` and `registerPlayersListeners` are removed (`registerGameListeners` still registers what is left). A mid-game full snapshot keeps the commander-return, saga, lethal and game-end notices whose card or player it still has.
