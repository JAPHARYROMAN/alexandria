// Markup tokenizer for the isolated parser (M04-T03, ADR-010). It reads HTML, XHTML and XML into
// start tags, end tags and text, in one linear pass that never throws on malformed input: an
// unterminated tag, comment, quote or raw-text element simply runs to the end of the input.
// Nothing here interprets the markup: the tree builder (document.ts) decides what is kept.
//
// - Comments, processing instructions and declarations are skipped. A DOCTYPE's internal subset is
//   skipped too, and entity declarations are never expanded (no "billion laughs").
// - Only the predefined, the Latin-1, a few typographic and the Greek named character references
//   are decoded, plus numeric ones; anything else stays as literal text (it is escaped on output).
// - In html mode, element and attribute names are lowercased, and the contents of script, style and
//   the other raw-text elements are one text token, so markup inside them is never parsed.
// This module runs inside the parser process: it imports nothing outside this directory.

export interface StartTag {
  type: "start";
  name: string;
  attrs: Array<[string, string]>;
  selfClosing: boolean;
}
export interface EndTag {
  type: "end";
  name: string;
}
export interface TextToken {
  type: "text";
  text: string;
}
export type Token = StartTag | EndTag | TextToken;

/** Attributes kept per tag while tokenizing (later ones are ignored). */
export const MAX_ATTRIBUTES = 64;

const RAW_TEXT = new Set([
  "script",
  "style",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "textarea",
  "title",
  "plaintext",
]);
const ESCAPABLE_RAW_TEXT = new Set(["textarea", "title"]);

const LATIN1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(
    " ",
  );
const GREEK_UPPER =
  "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho".split(" ");
const GREEK_UPPER_2 = "Sigma Tau Upsilon Phi Chi Psi Omega".split(" ");
const GREEK_LOWER =
  "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega".split(
    " ",
  );
const OTHER: Array<[string, number]> = [
  ["amp", 38],
  ["lt", 60],
  ["gt", 62],
  ["quot", 34],
  ["apos", 39],
  ["OElig", 338],
  ["oelig", 339],
  ["Scaron", 352],
  ["scaron", 353],
  ["Yuml", 376],
  ["fnof", 402],
  ["circ", 710],
  ["tilde", 732],
  ["ensp", 8194],
  ["emsp", 8195],
  ["thinsp", 8201],
  ["zwnj", 8204],
  ["zwj", 8205],
  ["lrm", 8206],
  ["rlm", 8207],
  ["ndash", 8211],
  ["mdash", 8212],
  ["lsquo", 8216],
  ["rsquo", 8217],
  ["sbquo", 8218],
  ["ldquo", 8220],
  ["rdquo", 8221],
  ["bdquo", 8222],
  ["dagger", 8224],
  ["Dagger", 8225],
  ["bull", 8226],
  ["hellip", 8230],
  ["permil", 8240],
  ["prime", 8242],
  ["Prime", 8243],
  ["lsaquo", 8249],
  ["rsaquo", 8250],
  ["oline", 8254],
  ["frasl", 8260],
  ["euro", 8364],
  ["trade", 8482],
  ["larr", 8592],
  ["uarr", 8593],
  ["rarr", 8594],
  ["darr", 8595],
  ["harr", 8596],
  ["minus", 8722],
];

const NAMED: ReadonlyMap<string, string> = (() => {
  if (LATIN1.length !== 96 || GREEK_UPPER.length + GREEK_UPPER_2.length !== 24 || GREEK_LOWER.length !== 25)
    throw new Error("entity tables are malformed");
  const m = new Map<string, string>();
  const run = (names: string[], first: number) => {
    for (const [i, name] of names.entries()) m.set(name, String.fromCharCode(first + i));
  };
  run(LATIN1, 160);
  run(GREEK_UPPER, 913);
  run(GREEK_UPPER_2, 931); // 930 is unassigned
  run(GREEK_LOWER, 945);
  for (const [name, code] of OTHER) m.set(name, String.fromCharCode(code));
  return m;
})();

const REFERENCE = /&(#[0-9]{1,8}|#[xX][0-9a-fA-F]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/g;

/** Decodes character references; unknown or invalid ones become literal text or U+FFFD. */
export function decodeReferences(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(REFERENCE, (whole, body: string) => {
    if (body[0] !== "#") return NAMED.get(body) ?? whole;
    const cp =
      body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
    if (!Number.isFinite(cp) || cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "\uFFFD";
    return String.fromCodePoint(cp);
  });
}

const isNameStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isNameChar = (c: number) =>
  isNameStart(c) || (c >= 48 && c <= 57) || c === 58 || c === 95 || c === 46 || c === 45;
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;

/** The index just past a `<!…>` declaration starting at i (a DOCTYPE's [internal subset] included). */
function skipDeclaration(src: string, i: number): number {
  const n = src.length;
  if (src.slice(i, i + 9).toUpperCase() === "<!DOCTYPE") {
    const bracket = src.indexOf("[", i);
    const close = src.indexOf(">", i);
    if (bracket !== -1 && (close === -1 || bracket < close)) {
      const end = src.indexOf("]", bracket);
      const after = end === -1 ? -1 : src.indexOf(">", end);
      return after === -1 ? n : after + 1;
    }
    return close === -1 ? n : close + 1;
  }
  const close = src.indexOf(">", i);
  return close === -1 ? n : close + 1;
}

/** Tokenizes markup. `html`: names lowercased, raw-text elements; `xml`: names kept as written. */
export function* tokenize(src: string, mode: "html" | "xml"): Generator<Token> {
  const n = src.length;
  const html = mode === "html";
  let i = 0;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      yield { type: "text", text: decodeReferences(src.slice(i)) };
      return;
    }
    if (lt > i) yield { type: "text", text: decodeReferences(src.slice(i, lt)) };
    i = lt;
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const end = src.indexOf("]]>", i + 9);
      const body = src.slice(i + 9, end === -1 ? n : end);
      if (body) yield { type: "text", text: body };
      i = end === -1 ? n : end + 3;
      continue;
    }
    const next = src.charCodeAt(i + 1);
    if (next === 33 /* ! */) {
      i = skipDeclaration(src, i);
      continue;
    }
    if (next === 63 /* ? */) {
      const end = src.indexOf(">", i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (next === 47 /* / */ && isNameStart(src.charCodeAt(i + 2))) {
      let j = i + 2;
      while (j < n && isNameChar(src.charCodeAt(j))) j++;
      const name = html ? src.slice(i + 2, j).toLowerCase() : src.slice(i + 2, j);
      const end = src.indexOf(">", j);
      i = end === -1 ? n : end + 1;
      yield { type: "end", name };
      continue;
    }
    if (!isNameStart(next)) {
      yield { type: "text", text: "<" };
      i++;
      continue;
    }
    // A start tag.
    let j = i + 1;
    while (j < n && isNameChar(src.charCodeAt(j))) j++;
    const name = html ? src.slice(i + 1, j).toLowerCase() : src.slice(i + 1, j);
    const attrs: Array<[string, string]> = [];
    let selfClosing = false;
    for (;;) {
      while (j < n && isSpace(src.charCodeAt(j))) j++;
      if (j >= n) break;
      const c = src.charCodeAt(j);
      if (c === 62 /* > */) {
        j++;
        break;
      }
      if (c === 47 /* / */) {
        if (src.charCodeAt(j + 1) === 62) {
          selfClosing = true;
          j += 2;
          break;
        }
        j++;
        continue;
      }
      let k = j + 1; // an attribute name is at least one character, even "=" or a quote
      while (k < n) {
        const d = src.charCodeAt(k);
        if (isSpace(d) || d === 47 || d === 62 || d === 61) break;
        k++;
      }
      const attrName = html ? src.slice(j, k).toLowerCase() : src.slice(j, k);
      j = k;
      while (j < n && isSpace(src.charCodeAt(j))) j++;
      let value = "";
      if (src.charCodeAt(j) === 61 /* = */) {
        j++;
        while (j < n && isSpace(src.charCodeAt(j))) j++;
        const q = src.charCodeAt(j);
        if (q === 34 || q === 39) {
          const end = src.indexOf(src[j] as string, j + 1);
          value = src.slice(j + 1, end === -1 ? n : end);
          j = end === -1 ? n : end + 1;
        } else {
          let e = j;
          while (e < n && !isSpace(src.charCodeAt(e)) && src.charCodeAt(e) !== 62) e++;
          value = src.slice(j, e);
          j = e;
        }
      }
      if (attrs.length < MAX_ATTRIBUTES && !attrs.some(([a]) => a === attrName))
        attrs.push([attrName, decodeReferences(value)]);
    }
    i = j;
    yield { type: "start", name, attrs, selfClosing };
    if (html && RAW_TEXT.has(name) && !selfClosing) {
      // The element's contents are text up to its end tag, whatever they contain.
      const close = new RegExp(`</${name}(?=[\\s/>]|$)`, "gi");
      close.lastIndex = i;
      const m = close.exec(src);
      const end = m ? m.index : n;
      const body = src.slice(i, end);
      if (body) yield { type: "text", text: ESCAPABLE_RAW_TEXT.has(name) ? decodeReferences(body) : body };
      if (!m) return;
      const gt = src.indexOf(">", end);
      i = gt === -1 ? n : gt + 1;
      yield { type: "end", name };
    }
  }
}
