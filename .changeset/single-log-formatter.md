---
'@autotrice/data': major
'@autotrice/web': patch
---

The game log has one formatter, in `@autotrice/data`, shared by the log view and plain-text callers.
Event entries store only their `descriptor`: `GameMessage.message` is now optional and `segments` is gone,
as are the `LogEntry`, `LogMessageSegment` and `LogMessageSegmentKind` types. Issue reports now show the
same wording as the log.
