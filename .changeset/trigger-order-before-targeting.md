---
'@autotrice/web': patch
---

When several of your triggers are waiting on the stack, the trigger list now comes before target selection: no targeting pick starts until you choose which trigger to handle first. Choosing a targeted trigger starts its target pick, and completing the targets resolves it. Back cancels the current target pick, removes any arrows drawn for it, and returns to the trigger ordering list with every trigger still waiting. The last trigger left targets automatically after the others are resolved or declined.
