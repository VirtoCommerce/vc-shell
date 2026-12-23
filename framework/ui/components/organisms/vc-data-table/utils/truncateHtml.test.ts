import { describe, expect, it } from "vitest";
import { truncateHtml } from "./truncateHtml";

describe("truncateHtml", () => {
  it.each([
    ["shorter than the limit", "<p>Hello</p>", 10, "<p>Hello</p>"],
    ["exactly the limit", "<p>Hello</p>", 5, "<p>Hello</p>"],
    ["plain text", "Hello world", 5, "Hello..."],
    ["nested tags stay closed", "<p>Hello <strong>big world</strong></p>", 9, "<p>Hello <strong>big...</strong></p>"],
    ["nodes after the cut are removed", "<p>Hello</p><p>world</p>", 5, "<p>Hello...</p>"],
    ["the limit spans several nodes", "<b>ab</b><i>cd</i><u>ef</u>", 3, "<b>ab</b><i>c...</i>"],
    ["attributes are kept", '<a href="/x" title="t">link text</a>', 4, '<a href="/x" title="t">link...</a>'],
    ["whitespace runs count as one", "<p>a  \n b c</p>", 3, "<p>a b...</p>"],
    ["an entity counts as one and stays escaped", "&lt;b&gt; &amp; c", 5, "&lt;b&gt; &amp;..."],
    ["comments are dropped", "<p>a<!-- x -->b</p>", 5, "<p>ab</p>"],
    ["emoji are not split", "👨‍👩‍👧‍👦👍🏽abc", 2, "👨‍👩‍👧‍👦👍🏽..."],
    [
      "table fragments survive",
      "<table><tbody><tr><td>abcd</td></tr></tbody></table>",
      2,
      "<table><tbody><tr><td>ab...</td></tr></tbody></table>",
    ],
  ])("%s", (_name, html, length, expected) => {
    expect(truncateHtml(html, length)).toBe(expected);
  });

  it.each([0, -1, NaN, Infinity])("returns the input unchanged for length %s", (length) => {
    expect(truncateHtml("<p>Hello</p>", length)).toBe("<p>Hello</p>");
  });

  it("returns an empty string for empty input", () => {
    expect(truncateHtml("", 10)).toBe("");
  });
});
