// Local fault-injection HTTP server for M02-T03 transport tests. It binds only
// to loopback, records every request that reaches it (arrival time, path,
// headers), and serves scripted misbehaviour by path.
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import zlib from "node:zlib";

export interface Arrival {
  at: number; // performance.now()
  path: string;
  headers: http.IncomingHttpHeaders;
  /** performance.now() when the response's connection closed or the response finished. */
  closedAt?: number;
}

export interface FaultServer {
  host: string;
  port: number;
  /** URL authority as it appears in a URL ("127.0.0.1:1234" or "[::1]:1234"). */
  authority: string;
  arrivals: Arrival[];
  hits(path: string): number;
  close(): Promise<void>;
}

export type Route = (req: http.IncomingMessage, res: http.ServerResponse, hit: number) => void;

/** Default routes; tests may add more. */
export function defaultRoutes(): Record<string, Route> {
  return {
    "/ok": (_q, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    "/echo-headers": (req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(req.headers));
    },
    "/retry-after-1": (_q, res, hit) => {
      if (hit === 1) {
        res.writeHead(429, { "retry-after": "1", "content-type": "text/plain" });
        res.end("slow down");
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
      }
    },
    "/retry-after-long": (_q, res) => {
      res.writeHead(429, { "retry-after": "3600" });
      res.end("come back in an hour");
    },
    "/503-bad-retry-after": (_q, res) => {
      res.writeHead(503, { "retry-after": "1.5" });
      res.end("unavailable");
    },
    "/always-500": (_q, res) => {
      res.writeHead(500);
      res.end("error");
    },
    "/500-then-ok": (_q, res, hit) => {
      res.writeHead(hit === 1 ? 500 : 200, { "content-type": "application/json" });
      res.end(hit === 1 ? "error" : '{"ok":true}');
    },
    "/hang": () => {
      // Never respond.
    },
    "/slow-body": (_q, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write("[");
      const t = setInterval(() => {
        if (res.writableEnded || res.destroyed) return clearInterval(t);
        res.write("0,");
      }, 50);
      res.on("close", () => clearInterval(t));
    },
    "/big-declared": (_q, res) => {
      res.writeHead(200, { "content-length": String(1024 * 1024) });
      res.end(Buffer.alloc(1024 * 1024, 0x61));
    },
    "/big-chunked": (_q, res) => {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      let sent = 0;
      const push = () => {
        while (sent < 1024 * 1024) {
          sent += 4096;
          if (!res.write(Buffer.alloc(4096, 0x62))) return res.once("drain", push);
        }
        res.end();
      };
      res.on("error", () => {});
      push();
    },
    "/gzip": (_q, res) => {
      res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip" });
      res.end(zlib.gzipSync(JSON.stringify({ compressed: true })));
    },
    "/gzip-bomb": (_q, res) => {
      // ~10 KB on the wire, 10 MB decompressed.
      res.writeHead(200, { "content-encoding": "gzip" });
      res.end(zlib.gzipSync(Buffer.alloc(10 * 1024 * 1024, 0)));
    },
    "/redirect-trickle": (_q, res) => {
      // A redirect whose body never ends: a client that reads redirect bodies waits forever.
      res.writeHead(302, { location: "/ok", "content-type": "text/plain" });
      res.on("error", () => {});
      const t = setInterval(() => {
        if (res.writableEnded || res.destroyed) return clearInterval(t);
        res.write(Buffer.alloc(1024, 0x7a));
      }, 20);
      res.on("close", () => clearInterval(t));
    },
    "/loop": (_q, res) => {
      res.writeHead(302, { location: "/loop" });
      res.end();
    },
  };
}

/** Starts a server on loopback. `/redirect?to=<url>` answers 302 to that URL. */
export async function startFaultServer(
  host = "127.0.0.1",
  extra: Record<string, Route> = {},
): Promise<FaultServer> {
  const routes = { ...defaultRoutes(), ...extra };
  const arrivals: Arrival[] = [];
  const counts = new Map<string, number>();
  const sockets = new Set<Socket>();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://fault.invalid");
    const arrival: Arrival = { at: performance.now(), path: url.pathname, headers: req.headers };
    arrivals.push(arrival);
    res.on("close", () => {
      arrival.closedAt = performance.now();
    });
    const hit = (counts.get(url.pathname) ?? 0) + 1;
    counts.set(url.pathname, hit);
    if (url.pathname === "/redirect") {
      res.writeHead(302, { location: url.searchParams.get("to") ?? "/" });
      res.end();
      return;
    }
    const route = routes[url.pathname];
    if (!route) {
      res.writeHead(404);
      res.end("no route");
      return;
    }
    route(req, res, hit);
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    host,
    port,
    authority: host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`,
    arrivals,
    hits: (path) => arrivals.filter((a) => a.path === path).length,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
