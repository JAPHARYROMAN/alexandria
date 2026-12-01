// M02-T03 outbound address policy (AX-039.02, AX-103; SSRF defence).
// Only globally routable unicast addresses may be contacted. Every literal and
// every DNS answer is checked here before a socket is opened, on every
// redirect hop. IPv6 forms that embed an IPv4 address (mapped, compatible,
// NAT64, 6to4) are judged by the embedded IPv4 address.
//
// Implemented directly (rather than with net.BlockList) so that every range
// and every embedded-address rule is explicit and unit-tested.

/** Strict dotted-decimal IPv4 (no octal, hex or shortened forms). */
export function parseIPv4(s: string): number[] | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

/** IPv6 text to 8 hextets; accepts "::" and a trailing dotted IPv4. Zone ids are refused. */
export function parseIPv6(s: string): number[] | null {
  if (s.includes("%") || s.length === 0) return null;
  let text = s;
  const lastColon = text.lastIndexOf(":");
  if (lastColon < 0) return null;
  if (text.slice(lastColon + 1).includes(".")) {
    // Rewrite a trailing dotted IPv4 as two hex groups: "::ffff:1.2.3.4" -> "::ffff:102:304".
    const v4 = parseIPv4(text.slice(lastColon + 1));
    if (!v4) return null;
    const hi = (((v4[0] ?? 0) << 8) | (v4[1] ?? 0)).toString(16);
    const lo = (((v4[2] ?? 0) << 8) | (v4[3] ?? 0)).toString(16);
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (h: string): number[] | null => {
    if (h === "") return [];
    const groups = h.split(":");
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };
  const head = parse(halves[0] ?? "");
  const rest = halves.length === 2 ? parse(halves[1] ?? "") : [];
  if (!head || !rest) return null;
  const explicit = head.length + rest.length;
  if (halves.length === 1) {
    if (explicit !== 8) return null;
    return head;
  }
  if (explicit > 7) return null;
  return [...head, ...new Array(8 - explicit).fill(0), ...rest];
}

type V4Range = readonly [number, number, number, number, number];

/** IPv4 ranges that must never be contacted (IANA special-purpose registry). */
export const BLOCKED_IPV4: readonly V4Range[] = [
  [0, 0, 0, 0, 8], // "this network"
  [10, 0, 0, 0, 8], // private
  [100, 64, 0, 0, 10], // carrier-grade NAT
  [127, 0, 0, 0, 8], // loopback
  [169, 254, 0, 0, 16], // link-local, incl. cloud metadata 169.254.169.254
  [172, 16, 0, 0, 12], // private
  [192, 0, 0, 0, 24], // IETF protocol assignments
  [192, 0, 2, 0, 24], // documentation
  [192, 88, 99, 0, 24], // 6to4 relay anycast
  [192, 168, 0, 0, 16], // private
  [198, 18, 0, 0, 15], // benchmarking
  [198, 51, 100, 0, 24], // documentation
  [203, 0, 113, 0, 24], // documentation
  [224, 0, 0, 0, 4], // multicast
  [240, 0, 0, 0, 4], // reserved, incl. broadcast
];

function v4Number(o: number[]): number {
  return (((o[0] ?? 0) << 24) >>> 0) + ((o[1] ?? 0) << 16) + ((o[2] ?? 0) << 8) + (o[3] ?? 0);
}

function inV4(addr: number[], r: V4Range): boolean {
  const bits = r[4];
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (v4Number(addr) & mask) >>> 0 === (v4Number([r[0], r[1], r[2], r[3]]) & mask) >>> 0;
}

export function isPublicIPv4(o: number[]): boolean {
  return !BLOCKED_IPV4.some((r) => inV4(o, r));
}

function prefixEquals(h: number[], prefix: number[], bits: number): boolean {
  for (let i = 0; i < 8 && bits > 0; i++) {
    const take = Math.min(16, bits);
    const mask = (0xffff << (16 - take)) & 0xffff;
    if (((h[i] ?? 0) & mask) !== ((prefix[i] ?? 0) & mask)) return false;
    bits -= take;
  }
  return true;
}

function embeddedV4(hi: number, lo: number): number[] {
  return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff];
}

export function isPublicIPv6(h: number[]): boolean {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, k = 0] = h;
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d (deprecated).
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && (f === 0xffff || f === 0)) {
    if (f === 0 && g === 0) return false; // ::, ::1 and ::0.0.x.y
    return isPublicIPv4(embeddedV4(g, k));
  }
  // NAT64 well-known prefix 64:ff9b::/96.
  if (prefixEquals(h, [0x64, 0xff9b, 0, 0, 0, 0], 96)) return isPublicIPv4(embeddedV4(g, k));
  // 6to4 2002::/16 embeds the IPv4 address in bits 16..47.
  if (a === 0x2002) return isPublicIPv4(embeddedV4(b, c));
  // Only global unicast 2000::/3 is allowed at all.
  if ((a & 0xe000) !== 0x2000) return false;
  if (prefixEquals(h, [0x2001, 0], 23)) return false; // IETF protocol assignments, incl. Teredo 2001::/32
  if (prefixEquals(h, [0x2001, 0x0db8], 32)) return false; // documentation
  if (prefixEquals(h, [0x3fff, 0], 20)) return false; // documentation (RFC 9637)
  return true;
}

/** True only for globally routable unicast addresses. Unparseable input is not public. */
export function isPublicAddress(ip: string): boolean {
  const unbracketed = ip.startsWith("[") && ip.endsWith("]") ? ip.slice(1, -1) : ip;
  const v4 = parseIPv4(unbracketed);
  if (v4) return isPublicIPv4(v4);
  const v6 = parseIPv6(unbracketed);
  if (v6) return isPublicIPv6(v6);
  return false;
}

export type AddressPolicy = (address: string, port: number) => boolean;

/** The production policy: public addresses only, any port the host allowlist permits. */
export const PUBLIC_ONLY: AddressPolicy = (address) => isPublicAddress(address);
