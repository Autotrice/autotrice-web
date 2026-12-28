# Release codenames

Every prod release gets a codename: a mineral that no earlier release used, shown in the client as
`v1.4.0 (Azurite)` and in the GitHub Release title (`Autotrice 1.4.0 (Azurite)`). The list of minerals is in
[`scripts/release/codenames.mjs`](../scripts/release/codenames.mjs); add to it freely, but never remove a name that
is used here.

The **Promote** workflow takes the codename as an input, or picks the first unused mineral in list order. It
refuses a name that isn't on the list or is already used, here or in an earlier `prod-*` tag's annotation, and
then opens a PR that adds the release's row below.

Releases before the scheme have no codename (`-`).

| Version | Codename | Date |
| --- | --- | --- |
| 5.4.0 | - | 2026-12-19 |
| 5.5.0 | - | 2026-12-19 |
| 5.6.0 | Agate | 2026-12-25 |
