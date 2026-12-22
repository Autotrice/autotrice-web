---
'@autotrice/web': minor
---

Registration and Edit Account no longer ask for a real name (the protocol field is sent empty on registration and left untouched on edit), country is optional, and the registration email is optional (labelled as such, with a note that it is only used for password recovery; the form asks for it only if the server requires one). Analytics stay off unless the operator sets `RR_GA_KEY`, and are not loaded for browsers that send Do Not Track or Global Privacy Control. README gains "Privacy notes for operators".
