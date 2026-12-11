#!/usr/bin/env node
/**
 * Who works on a job, decided by factory/config.json and not by a prompt.
 *
 *   node factory/bin/route.mjs <job>          a table for a person
 *   node factory/bin/route.mjs <job> --json   the same for the coordinator
 *
 * Reviewers come from the spec's change class, plus `ui` when the spec's Surfaces or the diff say
 * so. Risk comes from the change class; `models` in the config may override an agent's own model
 * for a risk level (a cheaper one for low risk, a stronger one for high).
 */
import { find, load, route } from "./lib.mjs";

const [ref, flag] = process.argv.slice(2);
if (!ref) {
  console.error("usage: route.mjs <job> [--json]");
  process.exit(2);
}
const job = find(load(), ref);
route(job);
const model = (agent) => job.models[agent] ?? "its own";
const plan = {
  job: job.id,
  changeClass: job.changeClass,
  risk: job.risk,
  builder: { agent: "builder", name: `builder-${job.id}`, model: job.models.builder ?? null },
  reviewers: job.reviewers.map((r) => ({ agent: `review-${r}`, model: job.models[`review-${r}`] ?? null })),
  approver: { agent: "approver", model: job.models.approver ?? null },
  protected: job.protected,
};
if (flag === "--json") console.log(JSON.stringify(plan, null, 2));
else {
  console.log(`${job.id}: class ${job.changeClass ?? "not set"}, risk ${job.risk}`);
  console.log(`  builder      model: ${model("builder")}`);
  for (const r of job.reviewers) console.log(`  review-${r.padEnd(6)} model: ${model(`review-${r}`)}`);
  console.log(`  approver     model: ${model("approver")}`);
  if (job.protected.length) console.log(`  protected files changed: ${job.protected.join(", ")} — goes to a person, not to review`);
}
