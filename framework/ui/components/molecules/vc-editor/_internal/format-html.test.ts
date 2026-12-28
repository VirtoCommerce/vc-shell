import { describe, expect, it } from "vitest";
import { formatHtml } from "./format-html";

const withoutWhitespace = (html: string) => html.replace(/\s+/g, "");

describe("formatHtml", () => {
  it("puts block elements on their own lines and keeps inline markup in the text", () => {
    expect(formatHtml("<h1>Title</h1><p>Hello <strong>bold</strong>, <a href='#'>link</a><br>next</p><hr>")).toBe(
      ["<h1>Title</h1>", "<p>Hello <strong>bold</strong>, <a href='#'>link</a><br>next</p>", "<hr>"].join("\n"),
    );
  });

  it("indents nested blocks", () => {
    expect(formatHtml("<ul><li><p>one</p><ul><li>two</li></ul></li></ul>")).toBe(
      ["<ul>", "  <li>", "    <p>one</p>", "    <ul>", "      <li>two</li>", "    </ul>", "  </li>", "</ul>"].join(
        "\n",
      ),
    );
  });

  it("indents tables with void columns", () => {
    expect(formatHtml("<table><colgroup><col><col></colgroup><tbody><tr><td>x</td></tr></tbody></table>")).toBe(
      [
        "<table>",
        "  <colgroup>",
        "    <col>",
        "    <col>",
        "  </colgroup>",
        "  <tbody>",
        "    <tr>",
        "      <td>x</td>",
        "    </tr>",
        "  </tbody>",
        "</table>",
      ].join("\n"),
    );
  });

  it.each(["<pre><code>a\n   b\n\nc  </code></pre>", "<p><textarea>a\n   b</textarea></p>"])(
    "copies whitespace-sensitive content as is: %j",
    (html) => {
      expect(formatHtml(html)).toBe(html);
    },
  );

  it("does not treat > inside an attribute value as the end of the tag", () => {
    const html = "<p><a href=\"?a>b\" title='<p>'>link</a></p>";
    expect(formatHtml(html)).toBe(html);
  });

  it("keeps non-breaking spaces", () => {
    expect(formatHtml("<p>a\u00a0\u00a0b&nbsp;c</p>")).toBe("<p>a\u00a0\u00a0b&nbsp;c</p>");
  });

  it.each(["", "text", "a < b", "<p>typing", "<p>typing <str", '<p>typing <a href="x', "<p>a</p><!-- open", "</div>"])(
    "leaves unfinished markup alone: %j",
    (html) => {
      expect(withoutWhitespace(formatHtml(html))).toBe(withoutWhitespace(html));
    },
  );

  it.each([
    "<p>line1\nline2   spaced</p>",
    "<div>\n\n\n<p>a</p>\n\n<p>b</p></div>",
    "<div>text<p>in</p>tail</div>",
    "<div>\ntext\n</div>",
    "<p>one<p>two</div>",
  ])("changes only whitespace, and a second run changes nothing: %j", (html) => {
    const formatted = formatHtml(html);
    expect(withoutWhitespace(formatted)).toBe(withoutWhitespace(html));
    expect(formatHtml(formatted)).toBe(formatted);
  });

  it("does not grow quadratically on deeply nested input", () => {
    const html = "<div>".repeat(5000);
    expect(formatHtml(html).length).toBeLessThan(html.length * 20);
  });
});
