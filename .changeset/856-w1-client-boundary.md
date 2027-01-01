---
'@autotrice/sockatrice': major
'@autotrice/data': major
'@autotrice/web': patch
---

Client-only boundary cleanup (#856, W1). `IWebClientResponse.session.updateInfo` now takes one `ServerInfoUpdate` object instead of
positional arguments. Refusal notices are typed state (`refusals`, `getRefusalsSince`) instead of being read from the game log.
Turn control routing moved to `TurnControlPolicy`, unknown game events are warned once per type, and several command results
expose fields the server already sends.
