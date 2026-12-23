/// <reference lib="es2022.intl" />

const ELLIPSIS = "...";

/**
 * Cuts HTML to `maxLength` visible characters and keeps the markup valid.
 * Whitespace runs count as one character. A length below 1 returns the input unchanged.
 * Does not sanitize: pass sanitized HTML.
 */
export function truncateHtml(html: string, maxLength: number): string {
  if (!html || !Number.isFinite(maxLength) || maxLength < 1) return html;

  // Template content is inert: images do not load and handlers do not run while we edit it
  const template = document.createElement("template");
  template.innerHTML = html;

  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let remaining = Math.floor(maxLength);

  function truncateText(text: string, isLast: boolean): string {
    const collapsed = text.replace(/\s+/g, " ");
    for (const { index, segment } of segmenter.segment(collapsed)) {
      remaining--;
      if (remaining > 0) continue;

      const end = index + segment.length;
      return end === collapsed.length && isLast ? collapsed : collapsed.slice(0, end) + ELLIPSIS;
    }
    return collapsed;
  }

  function visit(parent: Node, isParentLast: boolean) {
    const nodes = Array.from(parent.childNodes);
    nodes.forEach((node, index) => {
      const isLast = isParentLast && index === nodes.length - 1;
      if (remaining > 0 && node.nodeType === Node.TEXT_NODE) {
        node.textContent = truncateText(node.textContent ?? "", isLast);
      } else if (remaining > 0 && node.nodeType === Node.ELEMENT_NODE) {
        visit(node, isLast);
      } else {
        parent.removeChild(node);
      }
    });
  }

  visit(template.content, true);
  return template.innerHTML;
}
