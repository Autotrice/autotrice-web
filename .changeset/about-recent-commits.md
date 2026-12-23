---
'@autotrice/web': minor
---

Settings → About lists the build's last ten commits (short SHA linking to the commit on GitHub, subject, date and local time), so you can tell whether a recent change has been deployed. They are read from git at build time and written to `version.json` as `recentCommits`; nothing is fetched from GitHub at runtime. A build without git history (or a shallow clone) shows what it has, or says there is no commit history.
