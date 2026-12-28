---
'@autotrice/sockatrice': patch
'@autotrice/data': patch
'@autotrice/web': patch
---

Permanent cards now show when they are goaded, and which players goaded them, and when they must attack if able. When the server refuses to pass the turn or leave combat because an attack requirement is unmet, the client says why and offers "Continue anyway", which sends the command again with `force: true`. Needs a server that reads attack requirements and accepts `force` on the turn and phase commands.
