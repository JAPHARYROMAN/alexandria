// In-memory SourceTransport for connector tests (M02-T02). Serves fixtures by
// exact URL, logs every call, and can inject one-shot faults. It never touches
// the network. Unknown URLs answer 404, like a source that has no such record.
import {
  ConnectorError,
  type GetOptions,
  type SourceTransport,
  type TransportResponse,
} from "./connector.ts";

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
  /** Like HttpTransportOptions.beforeRequest: called before each served request; throwing refuses it. */
  beforeRequest: ((url: string) => Promise<unknown>) | undefined;

  constructor(clock: () => Date = () => new Date(), beforeRequest?: (url: string) => Promise<unknown>) {
    this.#clock = clock;
    this.beforeRequest = beforeRequest;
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

  async get(url: string, options: GetOptions = {}): Promise<TransportResponse> {
    // As HttpTransport: a URL the endpoint policy refuses is never requested.
    if (options.permit && !options.permit(url))
      throw new ConnectorError("policy", `not permitted by the connector's endpoint policy: ${url}`);
    await this.beforeRequest?.(url);
    this.calls.push(url);
    const fault = this.#faults.shift();
    if (fault instanceof Error) throw fault;
    const r = fault ?? this.#routes.get(url) ?? { status: 404, body: "not found", contentType: "text/plain" };
    // A simulated redirect is a hop the real transport would have vetted before requesting it.
    if (r.finalUrl !== undefined && options.permit && !options.permit(r.finalUrl))
      throw new ConnectorError("policy", `not permitted by the connector's endpoint policy: ${r.finalUrl}`);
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
