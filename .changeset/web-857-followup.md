---
'@autotrice/web': patch
---

On the decks page, Ctrl+O and Ctrl+Alt+N are no longer blocked by a History or edit dialog that is waiting for its deck to load, and following an event link or navigating with a dialog already on screen no longer replaces that dialog, or sends later decks to the lobby of an event link whose kit never opened. History is disabled until the deck has loaded, and a dialog still waiting for its deck is dropped when you change folder.
