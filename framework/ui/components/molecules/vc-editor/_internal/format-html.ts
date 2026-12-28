const INDENT = "  ";
/** Deeper levels are not indented further, otherwise the output grows quadratically on deeply nested input */
const MAX_INDENT_DEPTH = 32;

const BLOCK_TAGS = new Set(
  (
    "address article aside blockquote body caption col colgroup dd details dialog div dl dt fieldset figcaption figure " +
    "footer form h1 h2 h3 h4 h5 h6 head header hr html legend li link main menu meta nav ol optgroup option p pre " +
    "script section style summary table tbody td tfoot th thead title tr ul"
  ).split(" "),
);
const VOID_BLOCK_TAGS = new Set(["col", "hr", "link", "meta"]);
/** Whitespace inside is content, so these are copied as is */
const RAW_TAGS = new Set(["pre", "script", "style", "textarea"]);

type Token = { type: "text" | "inline" | "open" | "close" | "void" | "raw"; text: string; name: string };

/** Index after the `>` that ends the tag, skipping quoted attribute values; -1 if the tag is not finished */
function findTagEnd(html: string, start: number): number {
  let quote = "";
  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return i + 1;
    }
  }
  return -1;
}

/** Splits HTML in one pass. Anything unfinished (the user is still typing it) becomes one raw token up to the end. */
function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  const lower = html.toLowerCase();
  let textStart = 0;
  let position = html.indexOf("<");

  while (position !== -1) {
    const isComment = html.startsWith("<!--", position);
    const [, slash, name] = /^<(\/?)([a-z][^\s/>]*)/.exec(lower.slice(position, position + 64)) ?? [];

    // A lone "<" is text
    if (!isComment && !name) {
      position = html.indexOf("<", position + 1);
      continue;
    }

    if (position > textStart) tokens.push({ type: "text", text: html.slice(textStart, position), name: "" });

    let end: number;
    let type: Token["type"] = "inline";
    if (isComment) {
      const close = html.indexOf("-->", position + 4);
      end = close === -1 ? -1 : close + 3;
    } else {
      end = findTagEnd(html, position + 1);
      if (end !== -1 && !slash && RAW_TAGS.has(name)) {
        const close = lower.indexOf(`</${name}`, end);
        end = close === -1 ? -1 : findTagEnd(html, close);
        type = BLOCK_TAGS.has(name) ? "raw" : "inline";
      } else if (BLOCK_TAGS.has(name)) {
        type = VOID_BLOCK_TAGS.has(name) ? "void" : slash ? "close" : "open";
      }
    }

    if (end === -1) {
      tokens.push({ type: "inline", text: html.slice(position), name: "" });
      return tokens;
    }

    tokens.push({ type, text: html.slice(position, end), name: name ?? "" });
    textStart = end;
    position = html.indexOf("<", end);
  }

  if (textStart < html.length) tokens.push({ type: "text", text: html.slice(textStart), name: "" });
  return tokens;
}

/**
 * Indents HTML for the source view: every block element starts on its own line, inline markup stays in the text.
 * Only whitespace changes, and only where the browser ignores it. Tags are never added, closed or reordered, so
 * markup the user is still typing is safe. Does not sanitize.
 */
export function formatHtml(html: string): string {
  const lines: string[] = [];
  const openTags: { name: string; hasBlocks: boolean }[] = [];
  const openCount = new Map<string, number>();
  let line = "";
  let lineDepth = 0;

  function flush() {
    const text = line.replace(/^[ \t]+/, "").trimEnd();
    if (text) lines.push(INDENT.repeat(Math.min(lineDepth, MAX_INDENT_DEPTH)) + text);
    line = "";
    lineDepth = openTags.length;
  }

  function startBlock(text: string) {
    flush();
    if (openTags.length) openTags[openTags.length - 1].hasBlocks = true;
    line = text;
  }

  for (const { type, text, name } of tokenize(html)) {
    if (type === "text") {
      text.split("\n").forEach((part, index) => {
        if (index > 0) flush();
        line += part.replace(/[ \t\r\f]+/g, " ");
      });
    } else if (type === "inline") {
      line += text;
    } else if (type === "open") {
      startBlock(text);
      openTags.push({ name, hasBlocks: false });
      openCount.set(name, (openCount.get(name) ?? 0) + 1);
    } else if (type === "close") {
      let hasBlocks = true;
      if (openCount.get(name)) {
        let last;
        do {
          last = openTags.pop()!;
          openCount.set(last.name, openCount.get(last.name)! - 1);
        } while (last.name !== name);
        hasBlocks = last.hasBlocks;
      }
      // The closing tag stays next to the text: <p>text</p>
      if (hasBlocks || !line.trim()) flush();
      line += text;
      flush();
    } else {
      startBlock(text);
      flush();
    }
  }
  flush();

  return lines.join("\n");
}
