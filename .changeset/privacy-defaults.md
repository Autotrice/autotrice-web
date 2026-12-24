---
'@autotrice/web': minor
---

Registration and Edit Account no longer ask for a real name (the protocol field is sent empty on registration and left untouched on edit), and country is optional. Analytics stay off unless the operator sets `RR_GA_KEY`, and are not loaded for browsers that send Do Not Track or Global Privacy Control. README gains "Privacy notes for operators".
