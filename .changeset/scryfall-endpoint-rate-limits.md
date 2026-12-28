---
'@autotrice/web': patch
---

Card lookups now stay inside Scryfall's request limits: requests for single cards by name are sent together in batches, the search and by-name methods are spaced at two a second, and a refused request waits out Scryfall's 30-second lockout instead of retrying into it.
