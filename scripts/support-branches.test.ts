import assert from "node:assert/strict";
import { test } from "node:test";
import { branchesToCreate, minorOf, moduleVersion, newestBundles } from "./support-branches.ts";

test("newestBundles sorts by number and ignores other names", () => {
  assert.deepEqual(newestBundles(["v1", "v16", "v9", "latest", "v15"], 2), ["v16", "v15"]);
});

test("moduleVersion finds a module in any source", () => {
  const bundle = { Sources: [{ Modules: [] }, { Modules: [{ Id: "VirtoCommerce.AdminShell", Version: "3.1111.0" }] }] };
  assert.equal(moduleVersion(bundle, "VirtoCommerce.AdminShell"), "3.1111.0");
  assert.equal(moduleVersion(bundle, "VirtoCommerce.Other"), undefined);
});

test("minorOf reads plain, ranged and patched versions", () => {
  assert.equal(minorOf("2.17.0"), "2.17");
  assert.equal(minorOf("~2.16.1"), "2.16");
  assert.equal(minorOf("patch:@vc-shell/framework@npm%3A2.10.4#~/.yarn/patches/x-npm-2.10.4-20e6.patch"), "2.10");
  assert.equal(minorOf("workspace:*"), undefined);
});

const tags = ["v2.9.0", "v2.17.0", "v2.18.0", "v2.18.1", "v2.18.10", "v2.18.9", "v2.19.0", "v2.20.0-rc.0"];

test("a branch is cut from the last patch of its minor", () => {
  assert.deepEqual(branchesToCreate(["2.18", "2.18"], tags, []), [{ branch: "support/2.18.x", tag: "v2.18.10" }]);
});

test("an existing branch is left alone", () => {
  assert.deepEqual(branchesToCreate(["2.18"], tags, ["support/2.18.x"]), []);
});

test("the newest minor waits for the next one; a prerelease doesn't count as it", () => {
  assert.deepEqual(branchesToCreate(["2.19"], tags, []), []);
  assert.deepEqual(branchesToCreate(["2.19"], [...tags, "v2.20.0"], []), [
    { branch: "support/2.19.x", tag: "v2.19.0" },
  ]);
});

test("a minor without a tag is an error", () => {
  assert.throws(() => branchesToCreate(["2.8"], tags, []), /No v2\.8/);
});
