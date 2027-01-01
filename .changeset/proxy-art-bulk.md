---
'@autotrice/web': minor
'@autotrice/sockatrice': patch
---

My proxy art takes many images at once (#897). Choose several files or a folder, or drop them on the page: each image gets a row with a preview, its state and a card name taken from the file name and matched to a real card, which you can correct before uploading. Files the server would refuse say why and don't stop the others. The same picture twice for one card is sent once, and a card that already has art says so. One button uploads the rows one after another, with progress and a Stop button; rows that failed can be tried again, and when your account's limit is reached the rows left over say so. A picture the server already keeps for another card is shown as that instead of as uploaded. Thumbnails of your uploads load a few at a time. An upload may take up to 90 seconds, so a slow connection no longer ends it early.
