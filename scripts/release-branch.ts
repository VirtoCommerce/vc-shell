/**
 * Which branches release, and what each may release. See RELEASING.md, "Support releases".
 *
 *   main                 any release; stable ones go to npm as `latest`
 *   support/<M>.<m>.x    patches of M.m only, below npm `latest`; npm tag `support-<M>.<m>`
 *
 * Usage:
 *   tsx scripts/release-branch.ts inputs                 checks RELEASE_TYPE and PRERELEASE_CHANNEL for the branch
 *   tsx scripts/release-branch.ts version <version>      checks the version release-it is about to tag
 *   tsx scripts/release-branch.ts npm-tag <version>      prints the npm dist-tag for the version
 *
 * The branch is GITHUB_REF_NAME in the workflow, else the checked-out one.
 */
import { execFileSync } from "node:child_process";

const SUPPORT_BRANCH = /^support\/(\d+)\.(\d+)\.x$/;
const PACKAGE = "@vc-shell/framework";

export type Branch = { kind: "main" } | { kind: "support"; major: number; minor: number };

export function parseBranch(name: string): Branch | undefined {
  if (name === "main") return { kind: "main" };
  const match = SUPPORT_BRANCH.exec(name);
  return match ? { kind: "support", major: Number(match[1]), minor: Number(match[2]) } : undefined;
}

function parseVersion(version: string): { numbers: [number, number, number]; prerelease?: string } {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(version);
  if (!match) throw new Error(`Not a version: ${version}`);
  return { numbers: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4] };
}

/** Compares the release parts only; a support branch never releases a prerelease. */
function isBelow(version: string, other: string): boolean {
  const a = parseVersion(version).numbers;
  const b = parseVersion(other).numbers;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

/** An error message, or undefined when the branch may run this release. */
export function checkInputs(branchName: string, releaseType: string, prerelease: string): string | undefined {
  const branch = parseBranch(branchName);
  if (!branch) {
    return `Releases run from main or support/<major>.<minor>.x (support/2.16.x), not from ${branchName}.`;
  }
  if (branch.kind === "main") return undefined;
  if (releaseType !== "auto" && releaseType !== "patch") {
    return `${branchName} releases patches only: release-type must be auto or patch, not ${releaseType}.`;
  }
  if (prerelease !== "none") {
    return `${branchName} releases stable patches only: prerelease must be none, not ${prerelease}.`;
  }
  return undefined;
}

/** An error message, or undefined when the branch may tag this version. `npmLatest` is the current `latest`. */
export function checkVersion(branchName: string, version: string, npmLatest: string | undefined): string | undefined {
  const branch = parseBranch(branchName);
  if (!branch) return `Releases run from main or support/<major>.<minor>.x, not from ${branchName}.`;
  if (branch.kind === "main") return undefined;

  const { numbers, prerelease } = parseVersion(version);
  if (prerelease) return `${branchName} releases stable patches only, not ${version}.`;
  if (numbers[0] !== branch.major || numbers[1] !== branch.minor) {
    return `${branchName} releases ${branch.major}.${branch.minor}.x only, not ${version}. Is the branch cut from the right tag?`;
  }
  if (!npmLatest) return `Could not read the npm latest of ${PACKAGE}: a support patch must stay below it.`;
  if (!isBelow(version, npmLatest)) {
    return `${version} is not below npm latest ${npmLatest}: release it from main.`;
  }
  return undefined;
}

export function npmTag(branchName: string, version: string): string {
  const { numbers, prerelease } = parseVersion(version);
  if (parseBranch(branchName)?.kind === "support") return `support-${numbers[0]}.${numbers[1]}`;
  const channel = prerelease ? /^(alpha|beta|rc|next)/.exec(prerelease)?.[1] : undefined;
  return channel ?? "latest";
}

function currentBranch(): string {
  return (
    process.env.GITHUB_REF_NAME ||
    execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim()
  );
}

function readNpmLatest(): string | undefined {
  try {
    return execFileSync("npm", ["view", PACKAGE, "dist-tags.latest"], { encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function fail(message: string | undefined): void {
  if (!message) return;
  console.error(`[release-branch] ${message}`);
  process.exit(1);
}

function main() {
  const [command, version] = process.argv.slice(2);
  const branch = currentBranch();
  switch (command) {
    case "inputs":
      fail(checkInputs(branch, process.env.RELEASE_TYPE ?? "auto", process.env.PRERELEASE_CHANNEL ?? "none"));
      break;
    case "version":
      if (!version) fail("Usage: release-branch.ts version <version>");
      fail(checkVersion(branch, version, parseBranch(branch)?.kind === "support" ? readNpmLatest() : undefined));
      break;
    case "npm-tag":
      if (!version) fail("Usage: release-branch.ts npm-tag <version>");
      console.log(npmTag(branch, version));
      break;
    default:
      fail("Usage: release-branch.ts inputs | version <version> | npm-tag <version>");
  }
}

if (process.argv[1]?.endsWith("release-branch.ts")) main();
