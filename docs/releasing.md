# Releasing Autotrice-Web

Two tag families, two namespaces:

| Tag | Meaning |
| --- | --- |
| `@autotrice/web@<major>.<minor>.<patch>` | Stage artifact: an attested `autotrice-web-<version>.tar.gz` built by `release.yml` on every app merge. |
| `prod-<major>.<minor>.0` | Production release: the promotion tag, cut by `promote.yml`. |

The libraries keep their changesets tags: `@autotrice/data@<version>` and `@autotrice/sockatrice@<version>`.

## Versioning

The app version is derived, never committed:

- **patch** = commits since the last `prod-*` tag, so it increases on every merge to main that touches app inputs;
- **minor** = opened by a prod promotion, which pushes `prod-<major>.<minor+1>.0` and resets the patch counter;
- **major** changes only by hand, if ever.

That means no Version Packages PR is needed for the app. `@autotrice/data` and `@autotrice/sockatrice` are published packages and still use changesets and the Version Packages PR. Changesets still bumps the app's `package.json` version when that PR merges, but that number is not the release version: the `prod-*` tags are.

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

## Branches

- `develop` is the integration branch: work lands there first, and its pushes run Web Tests and deploy the dev site (the Cloudflare Pages production branch).
- `main` is the stable line and the release trigger: move `develop` into `main` manually or on a cadence, and each move cuts a release.
- `prod-*` tags are the production releases, promoted from a stage-tested release.

## Pipeline

1. **Merge to main** → Web Tests runs → `release.yml` starts on success.
2. **Libraries** (only when a library CHANGELOG changed, i.e. a Version PR was merged): publish to GitHub Packages.
3. **App** (only when app inputs changed): compute the version from the last prod tag, build `autotrice-web-<version>.tar.gz`, attest it, create the GitHub Release.
4. **Stage, automatic**: deploy that release to stage, verify provenance, smoke test.
5. **Promote**: run the **Promote** workflow (or `git tag prod-<major>.<minor+1>.0 <sha> && git push origin <tag>`). It tags the release commit and pushes the next `prod-*` tag.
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

Then:

- On `prod`, add **required reviewers** so promotion cannot deploy without approval.
- Add a `PROMOTE_TOKEN` repository secret: a PAT with `contents: write`, used by Promote to push the tag (tags pushed with the default `GITHUB_TOKEN` do not trigger other workflows).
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
