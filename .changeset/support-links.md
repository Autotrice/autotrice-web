---
'@autotrice/web': minor
---

Adds a small row of text links on the login page and the lobby: "Source code (GPL)" always, and "Support the server" only when the deploy sets `RR_DONATE_URL` (an https URL; nothing is gated or prompted). The lobby also gets a collapsed "Official Magic: The Gathering links" panel with plain links to Wizards of the Coast's sites and up to five upcoming sets from Scryfall (cached for 24 hours). `RR_DONATE_URL` and `RR_SOURCE_URL` are set at deploy time like `RR_GA_KEY`.
