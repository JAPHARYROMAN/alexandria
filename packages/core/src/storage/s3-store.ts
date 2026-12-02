// S3-compatible object store (M04-T02, ADR-009). Requests are signed with AWS Signature Version 4
// using node:crypto (no SDK dependency) and sent path-style to one configured endpoint and bucket.
// Each put states the SHA-256 of its bytes twice: as the signed payload hash, and as
// x-amz-checksum-sha256, so the server refuses bytes that changed on the way in. `ifAbsent` is a
// conditional write (If-None-Match: *): an existing object is never replaced.
//
// The endpoint is operator configuration, not user input; this client is not the outbound HTTP
// client of the source connectors (discovery/http-transport.ts) and never follows redirects.
import { createHash, createHmac } from "node:crypto";
import { assertKey, checkSize, type ObjectHead, type ObjectStore, ObjectStoreError } from "./object-store.ts";

export interface S3Options {
  /** http(s)://host[:port], no path. */
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  name?: string;
  /** Per request; default 30 s. */
  timeoutMs?: number;
}

const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** RFC 3986 encoding as SigV4 requires: unreserved characters only, "/" kept in paths when asked. */
function encode(s: string, keepSlash: boolean): string {
  let out = "";
  for (const b of Buffer.from(s, "utf8")) {
    const c = String.fromCharCode(b);
    if (/[A-Za-z0-9\-._~]/.test(c) || (keepSlash && c === "/")) out += c;
    else out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data, "utf8").digest();

export class S3ObjectStore implements ObjectStore {
  readonly name: string;
  readonly #o: S3Options;
  readonly #url: URL;

  constructor(options: S3Options) {
    const url = new URL(options.endpoint);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.pathname !== "/" ||
      url.search ||
      url.username
    )
      throw new Error("S3 endpoint must be http(s)://host[:port] with no path, query or credentials");
    if (!BUCKET.test(options.bucket)) throw new Error(`invalid bucket name: ${options.bucket}`);
    if (!options.accessKeyId || !options.secretAccessKey) throw new Error("S3 credentials are required");
    this.#o = options;
    this.#url = url;
    this.name = options.name ?? "s3";
  }

  async #request(
    method: string,
    key: string | null,
    options: {
      query?: Record<string, string>;
      body?: Uint8Array;
      headers?: Record<string, string>;
      payloadSha256?: string;
    } = {},
  ): Promise<Response> {
    const path = `/${this.#o.bucket}${key === null ? "" : `/${encode(key, true)}`}`;
    const query = Object.entries(options.query ?? {})
      .map(([k, v]) => [encode(k, false), encode(v, false)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const queryString = query.map(([k, v]) => `${k}=${v}`).join("&");
    const now = new Date();
    const amzDate = now
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
    const day = amzDate.slice(0, 8);
    const payload = options.payloadSha256 ?? EMPTY_SHA256;
    const headers: Record<string, string> = {
      host: this.#url.host,
      "x-amz-content-sha256": payload,
      "x-amz-date": amzDate,
      ...Object.fromEntries(
        Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()]),
      ),
    };
    const signed = Object.keys(headers).sort();
    const canonical = [
      method,
      path,
      queryString,
      signed.map((h) => `${h}:${headers[h]}\n`).join(""),
      signed.join(";"),
      payload,
    ].join("\n");
    const scope = `${day}/${this.#o.region}/s3/aws4_request`;
    const toSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      createHash("sha256").update(canonical, "utf8").digest("hex"),
    ].join("\n");
    const kSigning = hmac(
      hmac(hmac(hmac(`AWS4${this.#o.secretAccessKey}`, day), this.#o.region), "s3"),
      "aws4_request",
    );
    const signature = createHmac("sha256", kSigning).update(toSign, "utf8").digest("hex");
    const { host: _host, ...sent } = headers;
    sent.authorization = `AWS4-HMAC-SHA256 Credential=${this.#o.accessKeyId}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`;
    const url = `${this.#url.origin}${path}${queryString ? `?${queryString}` : ""}`;
    try {
      return await fetch(url, {
        method,
        headers: sent,
        ...(options.body ? { body: options.body } : {}),
        redirect: "manual",
        signal: AbortSignal.timeout(this.#o.timeoutMs ?? 30_000),
      });
    } catch (e) {
      throw new ObjectStoreError(this.name, method, (e as Error).message);
    }
  }

  async #fail(res: Response, operation: string): Promise<never> {
    const text = await res.text().catch(() => "");
    const code = /<Code>([^<]{1,80})<\/Code>/.exec(text)?.[1] ?? "";
    throw new ObjectStoreError(this.name, operation, `HTTP ${res.status}${code ? ` ${code}` : ""}`);
  }

  /** Creates the bucket if it does not exist (test and first-run setup). */
  async ensureBucket(): Promise<void> {
    const res = await this.#request("PUT", null);
    if (res.ok) return void (await res.arrayBuffer());
    const text = await res.text();
    if (res.status === 409 && /BucketAlreadyOwnedByYou|BucketAlreadyExists/.test(text)) return;
    throw new ObjectStoreError(this.name, "create bucket", `HTTP ${res.status}`);
  }

  async put(
    key: string,
    bytes: Uint8Array,
    options: { contentType: string; sha256: string; ifAbsent?: boolean },
  ): Promise<boolean> {
    assertKey(key);
    checkSize(this.name, bytes);
    if (!/^[0-9a-f]{64}$/.test(options.sha256)) throw new Error("sha256 must be 64 lowercase hex characters");
    const headers: Record<string, string> = {
      "content-type": options.contentType,
      "x-amz-checksum-sha256": Buffer.from(options.sha256, "hex").toString("base64"),
    };
    if (options.ifAbsent) headers["if-none-match"] = "*";
    const res = await this.#request("PUT", key, { body: bytes, headers, payloadSha256: options.sha256 });
    if (res.ok) {
      await res.arrayBuffer();
      return true;
    }
    if (options.ifAbsent && (res.status === 412 || res.status === 409)) {
      await res.arrayBuffer();
      return false;
    }
    return this.#fail(res, "put");
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertKey(key);
    const res = await this.#request("GET", key);
    if (res.status === 404) {
      await res.arrayBuffer();
      return null;
    }
    if (!res.ok) return this.#fail(res, "get");
    return new Uint8Array(await res.arrayBuffer());
  }

  async head(key: string): Promise<ObjectHead | null> {
    assertKey(key);
    const res = await this.#request("HEAD", key);
    if (res.status === 404) return null;
    if (!res.ok) return this.#fail(res, "head");
    return { size: Number(res.headers.get("content-length") ?? Number.NaN) };
  }

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let token: string | null = null;
    for (;;) {
      const query: Record<string, string> = { "list-type": "2", prefix };
      if (token) query["continuation-token"] = token;
      const res = await this.#request("GET", null, { query });
      if (!res.ok) return this.#fail(res, "list");
      const xml = await res.text();
      for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(unescapeXml(m[1] ?? ""));
      const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      token = truncated
        ? unescapeXml(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "")
        : null;
      if (!token) break;
    }
    return keys.sort();
  }

  async delete(key: string): Promise<void> {
    assertKey(key);
    const res = await this.#request("DELETE", key);
    if (res.ok || res.status === 404) return void (await res.arrayBuffer());
    return this.#fail(res, "delete");
  }
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
