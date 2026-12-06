/** Turns a README (markdown, HTML or plain text) into a short plain-text excerpt. */

const MAX_INPUT = 60_000;
export const README_EXCERPT_LIMIT = 1500;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", middot: "·", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", rarr: "→", larr: "←", copy: "©", reg: "®", trade: "™",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "";
      // Control characters have no place in an excerpt.
      if (code < 0x20 || code === 0x7f) return " ";
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

function stripTags(text: string): string {
  let current = text;
  // Repeat so that fragments reassembled by a removal ("<scr<b>ipt>") are removed too.
  for (let pass = 0; pass < 5; pass += 1) {
    const next = current.replace(/<\/?[a-zA-Z][^<>]*>/g, " ");
    if (next === current) break;
    current = next;
  }
  return current;
}

/** Replaces control and zero-width characters with spaces. */
function dropInvisible(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const invisible = code < 0x20 || code === 0x7f || (code >= 0x200b && code <= 0x200f) || code === 0x2028 || code === 0x2029 || code === 0xfeff;
    out += invisible ? " " : char;
  }
  return out;
}

export function readmeExcerpt(source: string, limit: number = README_EXCERPT_LIMIT): string {
  let text = source.slice(0, MAX_INPUT).replace(/\r\n?/g, "\n");

  // Blocks whose content is not prose.
  text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, " ");
  text = text.replace(/<(script|style|svg|picture|video|details)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ");
  text = text.replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:\n[ \t]*\1[^\n]*(?=\n|$)|$)/gm, " ");
  // YAML front matter.
  text = text.replace(/^---\n[\s\S]*?\n---\n/, " ");

  // Runs of blanks carry no meaning from here on, and collapsing them keeps the line patterns cheap.
  text = text.replace(/[ \t]+/g, " ");

  // Images and badges, then links.
  // Every quantifier here is bounded and excludes its own opener, so hostile input stays linear.
  text = text.replace(/!\[[^[\]]{0,300}\]\([^()\n]{0,1000}\)/g, " ");
  text = text.replace(/!\[[^[\]]{0,300}\]\[[^[\]]{0,300}\]/g, " ");
  text = text.replace(/\[\s{0,20}\]\([^()\n]{0,1000}\)/g, " ");
  text = text.replace(/\[([^[\]]{0,300})\]\([^()\n]{0,1000}\)/g, "$1");
  text = text.replace(/\[([^[\]]{1,300})\]\[[^[\]]{0,300}\]/g, "$1");
  text = text.replace(/^ ?\[[^[\]]{1,300}\]:[^\n]*$/gm, " ");
  text = text.replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/g, "$1");

  text = stripTags(text);

  // Line-level markdown.
  text = text.replace(/^[ \t]*#{1,6}[ \t]*/gm, "");
  text = text.replace(/ #{1,6} ?$/gm, "");
  text = text.replace(/^[ \t]*(?:[=\-*_~][ \t]*){3,}$/gm, " ");
  text = text.replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, " ");
  text = text.replace(/^[ \t]*(?:>[ \t]?)+/gm, "");
  text = text.replace(/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, "");
  text = text.replace(/\|/g, " ");

  // Inline markdown.
  text = text.replace(/`+/g, "");
  text = text.replace(/(\*\*|__|~~)(?=\S)([^\n]{0,300}?\S)\1/g, "$2");
  text = text.replace(/(^|[\s(])[*_](?=\S)([^*_\n]{0,300}?\S)[*_](?=[\s).,;:!?]|$)/gm, "$1$2");
  text = text.replace(/(^|\s):[a-z0-9_+-]{2,40}:(?=\s|$)/gm, "$1");

  // Entities last, then one more pass in case decoding produced markup.
  text = stripTags(decodeEntities(text));

  // Drop control characters, collapse whitespace.
  text = dropInvisible(text).replace(/\s+/g, " ").trim();
  return truncate(text, limit);
}

export function truncate(text: string, limit: number): string {
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  let cut = chars.slice(0, limit - 1).join("");
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > cut.length - 40 && lastSpace > 0) cut = cut.slice(0, lastSpace);
  return `${cut.replace(/[\s,;:.\-–—]+$/, "")}…`;
}
