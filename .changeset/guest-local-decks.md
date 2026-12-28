---
'@autotrice/sockatrice': minor
'@autotrice/web': minor
---

Guests get the full game without an account or email. `ClientOptions.localDeckStorage` lets a consumer keep a guest's decks: while an unregistered user is logged in, Sockatrice answers the deck storage commands (list, download, upload, update, delete, folders) from it with the same response callbacks the server would fire, sends `deckSelect` by id as the deck list itself, and refuses deck history, share links and visibility for guests with RespFunctionNotAllowed instead of sending a local id. Webatrice stores guest decks in this browser (IndexedDB, or memory when the browser blocks site storage), so the Decks page, deck editor, imports and the game lobby work for guests; the Decks page says the decks live only in this browser and hides history and sharing. The login page gains a "Play as guest" button, and the registration form requires an email again (it still names the server's own requires-email refusal).
