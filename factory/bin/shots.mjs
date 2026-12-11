/**
 * Screenshots of every Storybook story that belongs to a component changed on this branch.
 *
 *   node factory/bin/shots.mjs --base origin/main --out <dir> [--max 20] [--port 6011]
 *
 * Starts Storybook on the port if nothing answers there, captures each story in the light and the
 * dark theme, records browser console errors, and stops the server it started.
 * Writes <dir>/index.md whose first line is `SHOTS: OK | ERRORS | NONE | UNAVAILABLE`.
 *   OK           captured, no console errors
 *   ERRORS       captured, at least one story logged a console error or threw
 *   NONE         no changed component has stories — nothing to look at
 *   UNAVAILABLE  Storybook or the browser could not start; exits 1
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// HOME is the checkout that holds the factory; ROOT is the tree under test (a job's worktree with --root).
const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = process.argv.includes("--root") ? path.resolve(process.argv[process.argv.indexOf("--root") + 1]) : HOME;
const require = createRequire(path.join(ROOT, "package.json"));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const base = arg("base", "origin/main");
const outDir = path.resolve(arg("out", "."));
const max = Number(arg("max", "20"));
const port = Number(arg("port", "6011"));
const origin = `http://localhost:${port}`;
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

fs.mkdirSync(outDir, { recursive: true });
const finish = (status, lines, code = 0) => {
  fs.writeFileSync(path.join(outDir, "index.md"), [`SHOTS: ${status}`, "", ...lines, ""].join("\n"));
  console.log(`SHOTS: ${status} → ${path.relative(ROOT, path.join(outDir, "index.md"))}`);
  process.exit(code);
};

/** Committed, staged and unstaged changes against the base, plus new files. */
function changedFiles() {
  const names = new Set();
  for (const args of [["diff", "--name-only", `${base}...HEAD`], ["diff", "--name-only", "HEAD"], ["ls-files", "--others", "--exclude-standard", "framework"]]) {
    for (const f of git(...args).split("\n")) if (f.startsWith("framework/")) names.add(f);
  }
  return [...names];
}

/** The nearest folder, up to three levels above a changed file, that holds story files. */
function storyDirs(files) {
  const dirs = new Set();
  for (const file of files) {
    let dir = path.dirname(file);
    for (let level = 0; level < 4 && dir.startsWith("framework"); level++, dir = path.dirname(dir)) {
      const abs = path.join(ROOT, dir);
      if (fs.existsSync(abs) && fs.readdirSync(abs).some((f) => /\.stories\.(ts|tsx|js)$/.test(f))) {
        dirs.add(dir);
        break;
      }
    }
  }
  return dirs;
}

const up = async () => {
  try {
    const r = await fetch(`${origin}/index.json`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};

async function main() {
  const dirs = storyDirs(changedFiles());
  if (!dirs.size) finish("NONE", [`No component with stories changed against \`${base}\`.`]);

  const logFile = path.join(os.tmpdir(), `vc-shell-factory-storybook-${process.pid}.log`);
  let server = null;
  let index = await up();
  if (!index) {
    // Outside the repository: Storybook watches the working tree, and a log inside it makes the
    // server report its own log in a loop until it runs out of memory.
    const log = fs.openSync(logFile, "w");
    // Storybook runs out of memory with the default Node heap on this repository.
    const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=8192`.trim() };
    server = spawn("yarn", ["storybook", "dev", "-p", String(port), "--ci", "--no-open"], { cwd: ROOT, env, detached: true, stdio: ["ignore", log, log] });
    for (let i = 0; i < 100 && !index; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      index = await up();
    }
  }
  const stop = () => {
    if (server) try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ }
  };
  if (!index) {
    stop();
    finish("UNAVAILABLE", [`Storybook did not answer on ${origin} within 5 minutes. Log: ${logFile}`], 1);
  }

  const stories = Object.values(index.entries ?? {})
    .filter((e) => e.type === "story" && dirs.has(path.dirname(path.normalize(e.importPath))))
    .slice(0, max);
  if (!stories.length) {
    stop();
    finish("NONE", [`Changed folders ${[...dirs].map((d) => `\`${d}\``).join(", ")} have no stories in the Storybook index.`]);
  }

  const pw = require("@playwright/test");
  let browser = null;
  let browserName = "";
  for (const name of ["chromium", "firefox"]) {
    try {
      browser = await pw[name].launch({ headless: true });
      browserName = name;
      break;
    } catch { /* try the next engine */ }
  }
  if (!browser) {
    stop();
    finish("UNAVAILABLE", ["No Playwright browser could start. Install one with `npx playwright install chromium`."], 1);
  }

  const rows = [];
  let errors = 0;
  try {
    for (const story of stories) {
      const row = { id: story.id, title: `${story.title} / ${story.name}`, files: {}, console: [] };
      for (const theme of ["light", "dark"]) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
        const page = await context.newPage();
        page.on("console", (m) => m.type() === "error" && row.console.push(`${theme}: ${m.text().slice(0, 200)}`));
        page.on("pageerror", (e) => row.console.push(`${theme}: uncaught ${String(e.message).slice(0, 200)}`));
        const file = `${story.id}.${theme}.png`;
        try {
          await page.goto(`${origin}/iframe.html?id=${story.id}&viewMode=story&globals=theme:${theme}`, { waitUntil: "load", timeout: 60000 });
          // Storybook marks the frame: `sb-show-main` once the story is on screen, `sb-show-preparing-*` while
          // its spinner is, `sb-show-errordisplay` / `sb-show-nopreview` when it could not render. A picture
          // of the spinner is not a picture of the story, so wait for the first and fail on the rest.
          const state = await page.waitForFunction(() => {
            const c = document.body.classList;
            if (c.contains("sb-show-errordisplay")) return "error";
            if (c.contains("sb-show-nopreview")) return "nopreview";
            const busy = [...c].some((x) => x.startsWith("sb-show-preparing"));
            return c.contains("sb-show-main") && !busy && document.querySelector("#storybook-root")?.childElementCount ? "ready" : false;
          }, null, { timeout: 45000 }).then((h) => h.jsonValue());
          if (state !== "ready") throw new Error(state === "error" ? "Storybook shows its error screen instead of the story" : "Storybook has no preview for this story");
          await page.evaluate(() => document.fonts.ready);
          await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
          await page.waitForTimeout(400);
          // Crop to the story itself; a story that renders outside the root (popups, teleports) gets the whole page.
          const root = page.locator("#storybook-root");
          const box = await root.boundingBox();
          const teleported = await page.locator("body > *:not(#storybook-root):not(#storybook-docs):not(script):not(style):not([class^='sb-']):not([class*=' sb-'])").evaluateAll((nodes) => nodes.some((n) => n.getBoundingClientRect().height > 0));
          if (box && box.height >= 24 && !teleported) await root.screenshot({ path: path.join(outDir, file), type: "png" });
          else await page.screenshot({ path: path.join(outDir, file), fullPage: true, type: "png" });
          row.files[theme] = file;
        } catch (e) {
          row.console.push(`${theme}: not captured — ${String(e.message).split("\n")[0].slice(0, 160)}`);
        }
        await context.close();
      }
      row.console = [...new Set(row.console)];
      errors += row.console.length;
      rows.push(row);
    }
  } finally {
    await browser.close();
    stop();
  }

  const lines = [
    `${rows.length} stories of ${[...dirs].map((d) => `\`${d}\``).join(", ")}, light and dark theme, 1280×800, ${browserName}.`,
    "Screenshots show the working tree. There is no picture of the base to compare with.",
    "",
    "| Story | Light | Dark | Console errors |",
    "|---|---|---|---|",
    ...rows.map((r) => `| ${r.title} | ${r.files.light ?? "—"} | ${r.files.dark ?? "—"} | ${r.console.length ? r.console.join("<br>").replaceAll("|", "\\|") : "none"} |`),
  ];
  const missing = rows.reduce((n, r) => n + (r.files.light ? 0 : 1) + (r.files.dark ? 0 : 1), 0);
  if (missing) finish("UNAVAILABLE", [`${missing} screenshot(s) could not be taken, so the evidence is incomplete. Storybook log: ${logFile}`, "", ...lines], 1);
  finish(errors ? "ERRORS" : "OK", lines);
}

main().catch((e) => finish("UNAVAILABLE", [String(e.stack ?? e).slice(0, 800)], 1));
