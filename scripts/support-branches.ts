/**
 * Which minors have a support branch, derived from the platform's stable releases. See RELEASING.md, "Support releases".
 *
 *   bundles/v<N>/package.json (vc-modules)  → Admin Shell version → its @vc-shell/framework version → support/<M>.<m>.x
 *
 * The two newest stable bundles count: those are the ones the platform hotfixes.
 *
 * Usage (GITHUB_TOKEN raises the GitHub API limit; needs a clone with all tags and origin branches):
 *   node scripts/support-branches.ts plan    prints "<branch> <tag>" for every support branch to create
 *   node scripts/support-branches.ts audit   prints a JSON array of the refs to audit: main and the supported branches
 *   node scripts/support-branches.ts labels  prints "backport <M>.<m>" for every supported minor with a branch
 *
 * Runs on plain Node (type stripping), so the workflows need no `yarn install`: keep it free of dependencies.
 */
import { execFileSync } from "node:child_process";

const STABLES = 2;
// Minors supported for a consumer outside the stable bundles. Remove a line when its consumer moves on.
const EXTRA_MINORS = [
  "2.16", // Vendor Portal support/3.1001
];

const RAW = "https://raw.githubusercontent.com/VirtoCommerce";
const BUNDLES_API = "https://api.github.com/repos/VirtoCommerce/vc-modules/contents/bundles";
const ADMIN_SHELL_ID = "VirtoCommerce.AdminShell";
const ADMIN_SHELL_PACKAGE = "src/VirtoCommerce.AdminShell.Web/App/package.json";

/** The newest stable bundles, "v9" before "v16". */
export function newestBundles(names: string[], count: number): string[] {
  return names
    .filter((name) => /^v\d+$/.test(name))
    .sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
    .slice(0, count);
}

/** The version of a module in a bundle's package.json, or undefined when the bundle doesn't have it. */
export function moduleVersion(bundle: unknown, id: string): string | undefined {
  const sources = (bundle as { Sources?: { Modules?: { Id?: string; Version?: string }[] }[] }).Sources ?? [];
  return sources.flatMap((source) => source.Modules ?? []).find((module) => module.Id === id)?.Version;
}

/** "2.17" from "2.17.0", "^2.17.0" or "patch:@vc-shell/framework@npm%3A2.17.0#~/.yarn/...". */
export function minorOf(range: string): string | undefined {
  const match = /(?:^|[^\d.])(\d+)\.(\d+)\.\d+/.exec(range);
  return match ? `${match[1]}.${match[2]}` : undefined;
}

function compareMinors(a: string, b: string): number {
  const [aMajor, aMinor] = a.split(".").map(Number);
  const [bMajor, bMinor] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}

/**
 * The support branches to create, each from the last stable tag of its minor. A minor that is still the newest gets
 * none: its patches are released from main, and a branch cut now would miss them.
 */
export function branchesToCreate(
  minors: string[],
  tags: string[],
  branches: string[],
): { branch: string; tag: string }[] {
  const stable = tags.map((tag) => /^v(\d+\.\d+)\.(\d+)$/.exec(tag)).filter((match) => match !== null);
  const newest = stable
    .map((match) => match[1])
    .sort(compareMinors)
    .at(-1);
  if (!newest) return [];

  return [...new Set(minors)].flatMap((minor) => {
    const branch = `support/${minor}.x`;
    if (branches.includes(branch) || compareMinors(minor, newest) >= 0) return [];
    const patches = stable.filter((match) => match[1] === minor).map((match) => Number(match[2]));
    if (!patches.length) throw new Error(`No v${minor}.* tag to cut ${branch} from.`);
    return [{ branch, tag: `v${minor}.${Math.max(...patches)}` }];
  });
}

async function fetchJson(url: string): Promise<unknown> {
  const token = process.env.GITHUB_TOKEN;
  const isApi = url.startsWith("https://api.github.com/");
  const response = await fetch(url, {
    headers: token && isApi ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function supportedMinors(): Promise<string[]> {
  const listing = (await fetchJson(BUNDLES_API)) as { name: string }[];
  const bundles = newestBundles(
    listing.map((entry) => entry.name),
    STABLES,
  );
  if (bundles.length < STABLES) throw new Error(`Expected ${STABLES} stable bundles at ${BUNDLES_API}.`);

  const minors = [...EXTRA_MINORS];
  for (const bundle of bundles) {
    const adminShell = moduleVersion(
      await fetchJson(`${RAW}/vc-modules/master/bundles/${bundle}/package.json`),
      ADMIN_SHELL_ID,
    );
    if (!adminShell) {
      console.error(`[support-branches] ${bundle}: no Admin Shell`);
      continue;
    }
    const manifest = await fetchJson(`${RAW}/vc-module-admin-shell/${adminShell}/${ADMIN_SHELL_PACKAGE}`);
    const range = (manifest as { dependencies?: Record<string, string> }).dependencies?.["@vc-shell/framework"];
    const minor = range && minorOf(range);
    if (!minor) throw new Error(`${bundle}: no @vc-shell/framework version in Admin Shell ${adminShell}.`);
    console.error(`[support-branches] ${bundle}: Admin Shell ${adminShell}, vc-shell ${minor}`);
    minors.push(minor);
  }
  return [...new Set(minors)];
}

function git(...args: string[]): string[] {
  return execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
}

function supportBranches(): string[] {
  return git("for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin/support/").filter((name) =>
    /^support\/\d+\.\d+\.x$/.test(name),
  );
}

async function main() {
  const existing = supportBranches();
  switch (process.argv[2]) {
    case "plan":
      for (const { branch, tag } of branchesToCreate(await supportedMinors(), git("tag"), existing)) {
        console.log(`${branch} ${tag}`);
      }
      break;
    case "audit": {
      // When the bundles can't be read, audit every support branch rather than none
      const minors = await supportedMinors().catch((error) => {
        console.error(`::warning::${error.message}: auditing every support branch`);
        return undefined;
      });
      const supported = existing.filter(
        (branch) => !minors || minors.includes(branch.slice("support/".length, -".x".length)),
      );
      console.log(JSON.stringify(["main", ...supported]));
      break;
    }
    case "labels":
      for (const minor of await supportedMinors()) {
        if (existing.includes(`support/${minor}.x`)) console.log(`backport ${minor}`);
      }
      break;
    default:
      throw new Error("Usage: support-branches.ts plan | audit | labels");
  }
}

if (process.argv[1]?.endsWith("support-branches.ts")) {
  main().catch((error) => {
    console.error(`[support-branches] ${error.message}`);
    process.exit(1);
  });
}
