# Releasing vc-shell

Releases are cut from `main` via a GitHub Actions workflow; patches of an older minor from a support branch (see [Support releases](#support-releases)). Only maintainers with repository admin (or the `vc-ci` bot) can trigger a release.

## Workflow

1. Go to **Actions** → **Publish** in the repository.
2. Click **Run workflow**.
3. Choose inputs:
   - **Release type**: `auto` (default) derives the semver bump from the conventional commits since the last tag. Pick `patch`, `minor`, or `major` only to force a specific bump.
   - **Prerelease channel**:
     - `none` — stable release (publishes to npm with tag `latest`).
     - `alpha`, `beta`, or `rc` — prerelease (publishes with matching npm tag).
   - **Dry-run**: if true, runs preflight + release-it in dry-run mode (no commit, no push, no publish). Use for verification.
4. Click **Run workflow**.

The workflow:

- Runs preflight (`yarn check`) and builds all packages.
- Bumps versions in all workspace manifests and updates the lockfile.
- If stable: updates `CHANGELOG.md` with an entry consolidating all commits since the previous stable tag (including those that landed in intermediate alpha/beta releases).
- If prerelease: leaves `CHANGELOG.md` untouched.
- Commits the release bump (`release: v<version>`), creates an annotated tag (`v<version>`), and pushes both to `main`.
- Publishes the updated packages to npm with the appropriate dist-tag.
- Verifies the published dist-tags.

## Automatic version selection (`auto`)

With `release-type: auto` you don't pick the bump — `@release-it/conventional-changelog`
computes it from the commit types since the last `vX.Y.Z` tag:

- any `BREAKING CHANGE` / `!` → **major**
- any `feat` → **minor**
- otherwise (`fix`, `perf`, …) → **patch**

**Breaking changes must be marked in the commit title.** Merges are squashed, so the
PR title becomes the only commit message and the PR body (and any `BREAKING CHANGE:`
footer) is dropped. A breaking change therefore has to use the `!` form in the PR
title — `feat(x)!: …` or `fix(x)!: …` — or `auto` will under-bump it to a minor/patch.

## Release Cycles

Typical paths through the workflow, assuming the repo is currently at `2.0.0-alpha.33`.

### Cut another alpha

Work accumulates in `main` via PRs. When ready to publish a dev preview:

- Actions → Publish → Run workflow
- `release-type: patch`, `prerelease: alpha`, `dry-run: false`
- Result: `2.0.0-alpha.34`, npm dist-tag `alpha` updated. `CHANGELOG.md` unchanged.

Consumers:

```bash
npm install @vc-shell/framework@alpha
```

Repeat as many times as needed — `alpha.35`, `alpha.36`, etc. Each run picks up all commits landed since the previous alpha.

### Promote alpha to beta

When the alpha line is stable enough to invite broader testing:

- Actions → Publish → Run workflow
- `release-type: patch`, `prerelease: beta`, `dry-run: false`
- Result: `2.0.0-beta.0`, npm dist-tag `beta` created. `alpha` dist-tag stays at its last alpha version.

Subsequent betas: `patch` + `beta` again → `2.0.0-beta.1`, `beta.2`, etc.

### Release candidate

Same pattern with `prerelease: rc` → `2.0.0-rc.0`, `rc.1`, etc.

### Cut a stable release

When ready to ship:

- Actions → Publish → Run workflow
- `release-type: minor` (or whatever final bump you want), `prerelease: none`, `dry-run: false`
- Result: `2.0.0` (clean, no suffix), npm dist-tag `latest` updated.
- `CHANGELOG.md` gets a new section consolidating every commit from the previous stable tag to `HEAD` — including everything that shipped in alpha/beta/rc along the way.

After stable, the next alpha cycle starts from the next version (e.g. `2.1.0-alpha.0`).

### Comparison to PR previews

PR previews (automatic, per commit, dist-tag `pr-<N>`) and prereleases (manual, incremented counter, dist-tag `alpha`/`beta`/`rc`) are separate channels:

|           | PR preview                        | alpha/beta/rc                            |
| --------- | --------------------------------- | ---------------------------------------- |
| Trigger   | Automatic on every PR push        | Manual via `Publish` workflow            |
| Version   | `<current>-pr<N>.<sha7>`          | `<next>-alpha.N` (counter increments)    |
| npm tag   | `pr-<N>` (persists; manual sweep) | `alpha` / `beta` / `rc` (permanent)      |
| Audience  | Maintainer debug loop             | External testers / CI of downstream apps |
| CHANGELOG | Skipped                           | Skipped                                  |

See [CONTRIBUTING.md — Testing PR Previews](./CONTRIBUTING.md#testing-pr-previews) for the PR flow.

## Support releases

A fix for an app that can't move to the current minor ships as a patch of its minor from a support branch.

### Branch names

Releases run only from `main` and from `support/<major>.<minor>.x`, e.g. `support/2.16.x`, the same convention as semantic-release maintenance branches and Angular's `17.3.x`. The name is a contract: the branch releases `2.16.x` and nothing else. Any other branch name stops the release.

### Which minors are supported

The platform hotfixes its two newest stable releases, and vc-shell follows it: the minor inside the Admin Shell of those two [stable bundles](https://github.com/VirtoCommerce/vc-modules/tree/master/bundles) is supported. A minor needed by another consumer is listed in `EXTRA_MINORS` in `scripts/support-branches.ts` (2.16 for Vendor Portal).

The **Support branches** workflow checks this every night and creates a missing branch from the last tag of its minor, along with the `backport <minor>` label. It waits while `main` is still on that minor: until the next one is out, patches are released from `main`.

A branch whose stable is no longer among the two newest is kept, but not audited.

To create a branch by hand: `git push origin v2.19.0:refs/heads/support/2.19.x`. If the tag predates support releases (2.17 and older), cherry-pick the commit that added them first (#445).

### Releasing a patch

1. Fix it on `main` and put the label `backport 2.16` on the pull request before the merge. The **Backport** workflow opens the same change against `support/2.16.x`. If the pull request is already merged, run **Backport** by hand with its number and `2.16`. On a conflict it comments the commands to do it by hand.
2. Review and merge the backport.
3. Actions → **Release hotfix** → minor `2.16`. It runs Publish on the support branch and waits for it.
4. Update `@vc-shell/*` on the consumer's support branch and release its hotfix. For Admin Shell, the new version then goes into the stable bundle in vc-modules.

A fix only the old minor needs goes straight to a pull request against `support/2.16.x`.

The **Nightly dependency audit** opens an issue per branch when a supported branch has a high or critical advisory. Dependabot reads only `main`, so nothing else reports these. If `main` already has the fix, label its merged pull request.

### What the release checks

`scripts/release-branch.ts` holds the rules; the workflow and release-it call it.

- Before anything runs: the branch is `main` or `support/<major>.<minor>.x`; on a support branch only `auto`/`patch` and no prerelease.
- Before the version commit and tag (release-it `before:bump`): on a support branch the version is `2.16.x`, a stable one, and below the npm `latest` of `@vc-shell/framework`. A branch cut from the wrong tag, or a patch that would outrank `main`, stops here, with nothing pushed.

### What differs from a release from `main`

- npm dist-tag `support-2.16`, not `latest`. Apps pin the minor: `"@vc-shell/framework": "~2.16.1"`.
- The GitHub Release isn't marked Latest.
- The changelog and the bump start from the last tag on the branch.
- vc-docs isn't synced: it follows `main`.

Only a minor older than the one on `main` gets a support branch: the npm `latest` check stops `support/2.17.x` while `main` is on 2.17.

## Commit Convention

Releases rely on [Conventional Commits](https://www.conventionalcommits.org/). PR titles are validated by the `PR Title` workflow on every pull request. Detailed conventions: [`.github/COMMIT_CONVENTION.md`](./.github/COMMIT_CONVENTION.md).

Commit types that surface in `CHANGELOG.md` (Angular preset):

- `feat` → Features
- `fix` → Bug Fixes
- `perf` → Performance Improvements

For stable consolidation (`2.x.y` without prerelease suffix), changelog generation now keeps all conventional commit types from the stable baseline range (including `chore`, `docs`, `test`, `ci`, `build`, `style`, `refactor`, `revert`) so alpha/beta/rc work is not lost.

## Managed Packages

All release-managed workspace packages share the same version:

- `framework` (`@vc-shell/framework`)
- `cli/api-client` (`@vc-shell/api-client-generator`)
- `cli/create-vc-app` (`@vc-shell/create-vc-app`)
- `cli/migrate` (`@vc-shell/migrate`)
- `cli/vc-app-skill` (`@vc-shell/vc-app-skill`)
- `configs/vite-config` (`@vc-shell/config-generator`)
- `configs/ts-config` (`@vc-shell/ts-config`)
- `packages/mf-config` (`@vc-shell/mf-config`)
- `packages/mf-host` (`@vc-shell/mf-host`)
- `packages/mf-module` (`@vc-shell/mf-module`)
- `packages/types` (`@vc-shell/types`)

## Local Dry-Run

Before triggering the workflow in production, you can simulate locally:

```bash
yarn release:dry                          # simulates stable release
PRERELEASE_CHANNEL=alpha yarn release:dry # simulates alpha release (no CHANGELOG)
RELEASE_PREFLIGHT_NO_CACHE=1 yarn release:dry # force full preflight (ignore cache)
```

Output shows what release-it would do without making changes.
`yarn release:dry` caches the last successful preflight run in `.yarn/.cache/release-preflight.json` and skips repeated checks when git state and inputs are unchanged.

## Regenerating Full Changelog

To regenerate `CHANGELOG.md` from full git history (e.g., after cleaning up stale alpha entries):

```bash
yarn generate:changelogs
```

This regenerates:

- Root `CHANGELOG.md` (all commits)
- Each managed package `CHANGELOG.md` using `--commit-path`

Use when bootstrapping or auditing.

## Auth

The `release` job of the `Publish` workflow uses `secrets.REPO_TOKEN` (bot account `vc-ci`, repository admin role) for pushing the release commit and tag to `main`. This token bypasses the branch protection ruleset via the `Repository admin` role.

Publishing to npm uses **Trusted Publishing (OIDC)** — no `NPM_TOKEN` is involved. The job declares `id-token: write`, installs an OIDC-capable npm, and `npm publish` mints a one-shot credential from GitHub's OIDC provider and attaches a provenance attestation. Because npm allows only one trusted publisher per package (matched by the caller workflow's filename), all publishing — PR previews and releases — lives in a single workflow file, `publish.yml`, which is the one filename each package must register as a Trusted Publisher on npmjs.com; see [`.github/workflows/README.md` → Trusted Publishing](./.github/workflows/README.md#trusted-publishing-oidc). There is no `NPM_TOKEN` in the repository at all: there is deliberately no automated dist-tag cleanup (that would need a rotating npm write token, which npm caps at a 90-day lifetime), so stale `pr-<N>` preview tags are swept manually by a maintainer when needed.
