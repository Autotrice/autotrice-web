---
'@autotrice/sockatrice': patch
---

Servers on your own network are now reachable. Sockatrice dials hosts on private addresses (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`, link-local and private IPv6) and `*.local` names over plain `ws://`, as it already did for `localhost`. It used to insist on `wss://` for them, which a LAN Servatrice without a TLS certificate cannot answer, so every LAN server showed as unreachable from any machine but its own. Public servers still use `wss://`.
