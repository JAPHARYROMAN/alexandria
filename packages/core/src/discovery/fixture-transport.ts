// In-memory SourceTransport for connector tests (M02-T02). Serves fixtures by
// exact URL, logs every call, and can inject one-shot faults. It never touches
// the network. Unknown URLs answer 404, like a source that has no such record.
import type { SourceTransport, TransportResponse } from "./connector.ts";

export interface FixtureResponse {
  status?: number;
  /** A string or bytes are served as-is; any other value is served as JSON. */
  body?: unknown;
  contentType?: string | null;
  retryAfter?: string | null;
  /** Simulates a redirect the transport followed: the final URL reported. */
  finalUrl?: string;
}

function encode(body: unknown): { bytes: Uint8Array; json: boolean } {
  if (body instanceof Uint8Array) return { bytes: body, json: false };
  if (typeof body === "string") return { bytes: new TextEncoder().encode(body), json: false };
  return { bytes: new TextEncoder().encode(JSON.stringify(body ?? null)), json: true };
}

export class FixtureTransport implements SourceTransport {
  readonly #routes = new Map<string, FixtureResponse>();
  readonly #faults: Array<FixtureResponse | Error> = [];
  /** Every URL requested, in order. */
  readonly calls: string[] = [];
  /** Every response served, in order (faults included; thrown errors excluded). */
  readonly served: TransportResponse[] = [];
  readonly #clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.#clock = clock;
  }

  set(url: string, response: FixtureResponse): this {
    this.#routes.set(url, response);
    return this;
  }

  json(url: string, value: unknown, status = 200): this {
    return this.set(url, { status, body: value });
  }

  /** The next request (whatever its URL) gets this response, or throws this error. */
  failNext(fault: FixtureResponse | Error): this {
    this.#faults.push(fault);
    return this;
  }

  async get(url: string): Promise<TransportResponse> {
    this.calls.push(url);
    const fault = this.#faults.shift();
    if (fault instanceof Error) throw fault;
    const r = fault ?? this.#routes.get(url) ?? { status: 404, body: "not found", contentType: "text/plain" };
    const { bytes, json } = encode(r.body);
    const res: TransportResponse = {
      url: r.finalUrl ?? url,
      status: r.status ?? 200,
      retrievedAt: this.#clock(),
      contentType: r.contentType !== undefined ? r.contentType : json ? "application/json" : "text/plain",
      retryAfter: r.retryAfter ?? null,
      body: bytes,
    };
    this.served.push(res);
    return res;
  }
}
