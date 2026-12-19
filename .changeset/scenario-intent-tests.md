---
'@autotrice/web': patch
---

Test-only: add `npm run test:scenarios`, intent tests that play real card records (extracted from a Cockatrice cards.xml and parsed by the app's importer) and check the move command each hand gesture sends. CI now runs on pushes and pull requests to main.
