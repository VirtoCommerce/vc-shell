#!/usr/bin/env node
/**
 * Uses a story the way a person would and reports what happened. For the UX reviewer.
 *
 *   node factory/bin/probe.mjs --root <worktree> --port <n> --list [<text>]     story ids (filtered by text)
 *   node factory/bin/probe.mjs --root <worktree> --port <n> --out <dir> <plan.json> [--keep]
 *   node factory/bin/probe.mjs --port <n> --stop                                stop a server left by --keep
 *
 * plan.json is a list of runs. Each run opens one story in a new page and performs its steps in order:
 *   [{ "story": "form-vctextarea--read-only", "theme": "light", "viewport": [1280, 800], "steps": [
 *       ["click", "textarea"], ["type", "abc"], ["press", "Tab"], ["fill", "input", "text"], ["hover", ".x"],
 *       ["focus", "textarea"], ["wheel", "textarea", 200], ["selectText", "textarea"], ["wait", 300],
 *       ["read", "textarea"], ["style", "textarea", "opacity"], ["focused"], ["selection"], ["shot", "after-tab"] ] }]
 * `read` answers with text, value, the attributes and the scroll position; `focused` with the element that
 * has focus; `selection` with the selected text. A step that throws is reported and the run goes on.
 * The answer is JSON on stdout; screenshots go to <dir>. Starts Storybook on the port if nothing answers
 * there and stops it afterwards unless --keep.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback) => (has(name) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const root = path.resolve(arg("root", "."));
const port = Number(arg("port", "6011"));
const origin = `http://localhost:${port}`;
const pidFile = path.join(os.tmpdir(), `vc-shell-factory-probe-${port}.pid`);
const die = (msg) => { console.error(`probe: ${msg}`); process.exit(1); };

const stopKept = () => {
  const pid = Number(fs.existsSync(pidFile) ? fs.readFileSync(pidFile, "utf8") : 0);
  if (pid) try { process.kill(-pid, "SIGTERM"); } catch { /* already gone */ }
  fs.rmSync(pidFile, { force: true });
  return pid;
};
if (has("stop")) {
  console.log(stopKept() ? `stopped the Storybook on ${port}` : `no Storybook was kept on ${port}`);
  process.exit(0);
}

const up = async () => {
  try {
    const r = await fetch(`${origin}/index.json`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

let server = null;
let index = await up();
if (!index) {
  // The log stays outside the repository: Storybook watches the tree and would report its own log.
  const log = fs.openSync(path.join(os.tmpdir(), `vc-shell-factory-probe-${port}.log`), "w");
  const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=8192`.trim() };
  server = spawn("yarn", ["storybook", "dev", "-p", String(port), "--ci", "--no-open"], { cwd: root, env, detached: true, stdio: ["ignore", log, log] });
  for (let i = 0; i < 100 && !index; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    index = await up();
  }
}
const stop = () => {
  if (!server) return;
  if (has("keep")) { fs.writeFileSync(pidFile, String(server.pid)); server.unref(); return; }
  try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ }
};
if (!index) { stop(); die(`Storybook did not answer on ${origin} within 5 minutes`); }
const stories = Object.values(index.entries ?? {}).filter((e) => e.type === "story");

if (has("list")) {
  const text = (arg("list", "") ?? "").toLowerCase();
  for (const s of stories.filter((e) => !text || text.startsWith("--") || `${e.id} ${e.title} ${e.importPath}`.toLowerCase().includes(text))) console.log(`${s.id}\t${s.title} / ${s.name}\t${s.importPath}`);
  stop();
  process.exit(0);
}

const planFile = argv.filter((a, i) => !a.startsWith("--") && !["--root", "--port", "--out"].includes(argv[i - 1])).pop() ?? die("no plan file given");
const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
const outDir = path.resolve(arg("out", "."));
fs.mkdirSync(outDir, { recursive: true });
const { firefox, chromium } = createRequire(path.join(root, "package.json"))("@playwright/test");
const browser = await firefox.launch().catch(() => chromium.launch()).catch(() => null);
if (!browser) { stop(); die("no Playwright browser could start"); }

const describe = (n) => n ? { tag: n.tagName.toLowerCase(), text: (n.innerText ?? "").slice(0, 300), value: "value" in n ? String(n.value).slice(0, 300) : undefined, attrs: Object.fromEntries([...n.attributes].map((a) => [a.name, a.value.slice(0, 120)])), scrollTop: n.scrollTop, scrollHeight: n.scrollHeight, clientHeight: n.clientHeight } : null;
const report = [];
try {
  for (const run of plan) {
    const out = { story: run.story, theme: run.theme ?? "light", console: [], steps: [] };
    report.push(out);
    if (!stories.some((s) => s.id === run.story)) { out.error = "no such story — see --list"; continue; }
    const [width, height] = run.viewport ?? [1280, 800];
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("console", (m) => m.type() === "error" && out.console.push(m.text().slice(0, 200)));
    page.on("pageerror", (e) => out.console.push(`uncaught ${String(e.message).slice(0, 200)}`));
    try {
      await page.goto(`${origin}/iframe.html?id=${run.story}&viewMode=story&globals=theme:${out.theme}`, { waitUntil: "load", timeout: 60000 });
      await page.waitForFunction(() => document.body.classList.contains("sb-show-main") && ![...document.body.classList].some((c) => c.startsWith("sb-show-preparing")) && document.querySelector("#storybook-root")?.childElementCount, null, { timeout: 45000 });
      await page.waitForTimeout(300);
    } catch (e) {
      out.error = `the story did not render: ${String(e.message).split("\n")[0].slice(0, 160)}`;
      await context.close();
      continue;
    }
    for (const [op, a, b] of run.steps ?? []) {
      const step = { do: [op, a, b].filter((x) => x !== undefined) };
      try {
        const at = () => page.locator(a).first();
        if (op === "click") await at().click({ timeout: 5000 });
        else if (op === "hover") await at().hover({ timeout: 5000 });
        else if (op === "focus") await at().focus({ timeout: 5000 });
        else if (op === "fill") await at().fill(b, { timeout: 5000 });
        else if (op === "type") await page.keyboard.type(a);
        else if (op === "press") await page.keyboard.press(a);
        else if (op === "wait") await page.waitForTimeout(Number(a));
        else if (op === "wheel") { await at().hover({ timeout: 5000 }); await page.mouse.wheel(0, Number(b)); await page.waitForTimeout(200); }
        else if (op === "selectText") await at().selectText({ timeout: 5000 });
        else if (op === "read") step.result = await at().evaluate(describe);
        else if (op === "style") step.result = await at().evaluate((n, p) => getComputedStyle(n).getPropertyValue(p), b);
        else if (op === "focused") step.result = await page.evaluate(`(${describe})(document.activeElement)`);
        else if (op === "selection") step.result = await page.evaluate(() => { const n = document.activeElement; return n && "selectionStart" in n && n.selectionStart !== n.selectionEnd ? n.value.slice(n.selectionStart, n.selectionEnd) : String(getSelection()); });
        else if (op === "shot") { step.result = `${run.story}.${out.theme}.${a}.png`; await page.screenshot({ path: path.join(outDir, step.result), fullPage: true }); }
        else throw new Error(`unknown step "${op}"`);
      } catch (e) {
        step.error = String(e.message).split("\n")[0].slice(0, 200);
      }
      out.steps.push(step);
    }
    await context.close();
  }
} finally {
  await browser.close();
  stop();
}
console.log(JSON.stringify(report, null, 2));
