# Releasing Autotrice-Web

Two kinds of tags, one promotion path:

| Tag | Meaning |
| --- | --- |
| `@cockatrice/webatrice@<version>` | Release artifact: an attested `webatrice-<version>.tar.gz` built by `release.yml`. |
| `prod-<version>` | Promotion: this release has been approved to go to production. |

## Pipeline

1. **Change with a changeset** → `changesets.yml` keeps a Version Packages PR up to date.
2. **Merge the Version Packages PR** → `release.yml` publishes any changed libraries and, for the app, builds `webatrice-<version>.tar.gz`, attests it and creates the GitHub Release at `@cockatrice/webatrice@<version>`.
3. **Stage, automatic** → the same `release.yml` run calls `deploy.yml` with `environment: stage`: download the release, verify provenance, rsync to the stage droplet, smoke test.
4. **Promote** → run the **Promote** workflow (or `git tag prod-<version> <sha> && git push origin prod-<version>`). It tags the release commit and pushes `prod-<version>`.
5. **Prod** → the tag push starts **Deploy Prod**, which maps `prod-<version>` back to the release tag and calls `deploy.yml` with `environment: prod`. The `prod` environment's required reviewers must approve before anything is synced. The same provenance check and smoke test run again.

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

## Rolling back

`prod-<version>` tags are immutable, so roll back by re-running the **Deploy Prod** workflow run for the version you want to restore (Actions → Deploy Prod → pick the older tag's run → Re-run all jobs), then approving it again.
