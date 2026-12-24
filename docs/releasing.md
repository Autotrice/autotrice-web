# Releasing Autotrice-Web

Two tag families, two namespaces:

| Tag | Meaning |
| --- | --- |
| `@autotrice/web@X.Y.Z-beta.N` | Stage artifact: an attested `autotrice-web-<version>.tar.gz` built by `release.yml` on every app merge to `main`. |
| `prod-X.Y.Z` | Production release: the promotion tag, cut by `promote.yml`. |

The libraries keep their changesets tags: `@autotrice/data@<version>` and `@autotrice/sockatrice@<version>`.

## Versioning

The app follows [Semantic Versioning](https://semver.org/). The version is derived from the
[commit messages](#commit-messages) since the last `prod-*` tag, never committed
([`scripts/release/semver.mjs`](../scripts/release/semver.mjs), #552):

| Commits since the last prod release include | Bump |
| --- | --- |
| a breaking change: `type(scope)!: …` or a `BREAKING CHANGE:` footer | major |
| `feat` | minor |
| `fix` or `perf` | patch |
| only `docs`, `test`, `ci`, `chore`, `build`, `style`, `refactor`, `revert` (or non-conforming commits) | none: no new prod version |

- **Prod releases** are `X.Y.Z`, tagged `prod-X.Y.Z` by Promote. Promote refuses a release with nothing to release.
- **Builds between prod releases** are pre-releases of the next version: `X.Y.Z-beta.N` for `main` (the stage
  releases) and `X.Y.Z-dev.N` for `develop`, with `N` = commits since the last prod tag. With only non-releasing
  commits the pre-releases sit on the next patch, so they still sort after the last prod release.
- Every commit since the tag counts, not just the first-parent line: `develop` moves into `main` with a merge
  commit, and feature PRs are squash-merged into `develop`, so each feature is one conventional commit.
- The line started from `prod-5.5.0`, the last tag cut under the old commit-count scheme.
- **Codenames**: each prod release is also named after a mineral no earlier release used, shown as
  `v1.4.0 (Azurite)` in the client and as `Autotrice 1.4.0 (Azurite)` on its GitHub Release. Promote takes the
  name as an input (or picks the next unused one), refuses a used or unlisted name, writes it into the tag
  annotation, and opens a PR adding it to [the codename registry](release-codenames.md).

The client shows the version (sign-in footer, Settings → About) and bug reports carry it. `prebuild.js` writes it
into `build/version.json` next to the commit: the release workflow passes the beta version in, Cloudflare Pages
builds of `develop` and `main` compute theirs from git (they need the full history and tags; a shallow clone builds
without a version), and branch previews and local builds show the commit only. Deploying to prod rewrites the
file to `X.Y.Z` with the codename from the tag, so the same tarball shows its beta version on stage and its release version on prod.

Check what the next release would be:

```
node scripts/release/semver.mjs version                  # prod: X.Y.Z, or exit 3 when nothing to release
node scripts/release/semver.mjs version --channel beta   # X.Y.Z-beta.N
node scripts/release/semver.mjs version --json           # with the bump level and commit count
```

`@autotrice/data` and `@autotrice/sockatrice` are published packages and still use changesets and the Version
Packages PR. Changesets still bumps the app's `package.json` version when that PR merges, but that number is not
the release version: the `prod-*` tags are.

## Commit messages

Every commit that lands on `develop` follows [Conventional Commits](https://www.conventionalcommits.org/), so release versions can be derived from history ([semantic versioning, #552](https://github.com/Autotrice/autotrice-web/issues/552)). Feature PRs are squash-merged, so the **PR title is the commit subject** and must follow the pattern:

```
type(scope): summary
```

| Type | Use for | Version bump (#552) |
| --- | --- | --- |
| `feat` | a new player- or staff-visible capability | minor |
| `fix` | a bug fix | patch |
| `perf` | a performance improvement with no behaviour change | patch |
| `refactor`, `style` | code changes with no behaviour change | none |
| `docs`, `test`, `ci`, `build`, `chore`, `revert` | everything else | none |

- **Scope** is the area: `game`, `decks`, `lobby`, `chat`, `moderation`, `settings`, `release`, `i18n`, and so on. Use the package name for library-only changes (`data`, `sockatrice`).
- **Breaking changes** add `!` after the scope (`feat(protocol)!: require server protocol 3.2`) or a `BREAKING CHANGE:` footer in the commit body. For the app this means something players or server operators must act on, such as a minimum server version.
- **Summary**: imperative, lower case after the colon, no trailing full stop. Issue references go at the end: `fix(game): untap mana rocks on the untap step (#480)`.
- The `develop` → `main` move is a merge commit and doesn't need a type.
- The **PR title** check (`.github/workflows/pr-title.yml`) fails a PR whose title doesn't follow the pattern; it
  should be a required status check on `develop`. A PR from `develop` into `main` is exempt.

## Branches

- `develop` is the integration branch: work lands there first, and its pushes run Web Tests and deploy the dev site (the Cloudflare Pages production branch). A PR into `develop` runs CI by itself, and its `CI Success` check has to pass before the merge. A PR that was moved to `develop` from another base starts no run: push to it, or run `gh workflow run ci.yml --ref <branch>`.
- `main` is the stable line and the release trigger: each move of `develop` into `main` cuts a release. Every Monday and Thursday, `merge-to-main.yml` tags the newest tested commit on `develop` (`main-YYYY-MM-DD`) and opens the PR for it; merge that PR with a merge commit. Run the workflow by hand for a move in between.
- `prod-*` tags are the production releases, promoted from a stage-tested release.

## Pipeline

1. **Merge to main** → Web Tests runs → `release.yml` starts on success.
2. **Libraries** (only when a library CHANGELOG changed, i.e. a Version PR was merged): publish to GitHub Packages.
3. **App** (only when app inputs changed): compute the beta version, build `autotrice-web-<version>.tar.gz`, attest it, create the GitHub Release.
4. **Stage, automatic**: deploy that release to stage, verify provenance, smoke test.
5. **Promote**: run the **Promote** workflow, optionally with a codename. It computes `X.Y.Z` at the release commit,
   refuses when there is nothing to release, pushes an annotated `prod-X.Y.Z` tag there with the codename, creates
   the GitHub Release `Autotrice X.Y.Z (Codename)`, and opens the registry PR. A re-run after a later step failed
   finishes the Release and the PR for the tag it already pushed. By hand:
   ```
   node scripts/release/semver.mjs version --channel prod --ref <sha>     # X.Y.Z
   node scripts/release/codenames.mjs pick [<codename>]                    # the codename
   git tag -a prod-X.Y.Z <sha> -m "Promote <release tag> to production" -m "Codename: <codename>"
   git push origin prod-X.Y.Z
   ```
   The tag must be annotated: a lightweight tag carries no codename. Then create the GitHub Release
   `Autotrice X.Y.Z (<codename>)` and add the registry row (`node scripts/release/codenames.mjs record X.Y.Z <codename>
   <date>`) in a PR.
6. **Prod**: the tag push starts **Deploy Prod**, which resolves the `@autotrice/web@` release at the promotion commit and calls `deploy.yml` with `environment: prod`. The `prod` environment's required reviewers must approve before anything is synced. The same provenance check and smoke test run again.

Every deploy deploys the release tarball, never a branch checkout, so stage and prod run byte-identical, attested artifacts.

## Repository setup

Create two GitHub environments, `stage` and `prod`, each with:

| Name | Kind | Purpose |
| --- | --- | --- |
| `RR_PRIVATE_SSH_KEY` | secret | Deploy key |
| `RR_KNOWN_HOSTS` | secret | Host key |
| `RR_DEPLOY_USER` | secret | SSH user |
| `RR_DEPLOY_HOST` | secret | Droplet host |
| `SITE_URL` | variable | Public URL, used by the smoke test |
| `RR_GA_KEY` | variable | Google Analytics id (optional) |
| `RR_DONATE_URL` | variable | https URL of a donation page (optional; shows a "Support the server" link) |
| `RR_SOURCE_URL` | variable | https URL of the source code (optional; defaults to the GitHub repo) |

Then:

- On `prod`, add **required reviewers** so promotion cannot deploy without approval.
- Add a `PROMOTE_TOKEN` repository secret: a PAT with `contents: write` and `pull-requests: write`, used by Promote to push the tag, create the release and open the codename registry PR (tags pushed with the default `GITHUB_TOKEN` do not trigger other workflows).
- Protect `prod-*` tags with a ruleset so only maintainers can push promotions.

### Cloudflare Pages instead of a droplet

An environment can deploy to a Cloudflare Pages direct-upload project instead of the droplet. Give it:

| Name | Kind | Purpose |
| --- | --- | --- |
| `PAGES_PROJECT` | variable | Pages project to upload the release to (`autotrice-prod` for prod) |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare account that owns the project |
| `CLOUDFLARE_API_TOKEN` | secret | API token with Pages: Edit on that account |
| `SITE_URL` | variable | Public URL, used by the smoke test (`https://autotrice.com` for prod) |

With `PAGES_PROJECT` set, the SSH secrets are not needed and the droplet steps are skipped. The release build also reads the repository variable `VITE_SERVER_URL`, the game server the hosted client connects to.

## Rolling back

`prod-*` tags are immutable, so roll back by re-running the **Deploy Prod** workflow run for the release you want to restore (Actions → Deploy Prod → pick the older tag's run → Re-run all jobs), then approving it again.
