// Staff accounts and tokens from the command line (M04-T06; founder decision: no sign-up, no passwords,
// no e-mail). Run against the same database as the API, with the API's session secret:
//
//   DATABASE_URL=… node packages/core/src/identity/staff-cli.ts add --name "A. Reviewer" --role reviewer --by <you>
//   DATABASE_URL=… ALEXANDRIA_SESSION_SECRET=… node packages/core/src/identity/staff-cli.ts issue \
//       --principal <id> [--ttl 12h] --by <you> [--note "…"]        (prints the token, and nothing else, on stdout)
//   DATABASE_URL=… node packages/core/src/identity/staff-cli.ts revoke --token <token id> --by <you>
//   DATABASE_URL=… node packages/core/src/identity/staff-cli.ts disable --principal <id> --by <you>
//   DATABASE_URL=… node packages/core/src/identity/staff-cli.ts list
//
// The token is shown once and never stored; give it to the staff member through a private channel.
// Lifetimes: s, m, h or d suffix; at most 30 days; default 12 hours.
import { parseArgs } from "node:util";
import { openFromEnv } from "../platform/db.ts";
import { loadSessionSecret } from "./session.ts";
import { addStaffMember, disableStaffMember, issueStaffToken, revokeStaffToken } from "./staff-auth.ts";

const UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

export function parseTtl(text: string): number {
  const m = /^(\d{1,6})([smhd])$/.exec(text);
  if (!m) throw new Error("--ttl is a number with s, m, h or d, such as 12h");
  return Number(m[1]) * (UNITS[m[2] as string] as number);
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      name: { type: "string" },
      role: { type: "string", multiple: true },
      principal: { type: "string" },
      token: { type: "string" },
      ttl: { type: "string", default: "12h" },
      by: { type: "string" },
      note: { type: "string" },
    },
    strict: true,
  });
  const db = await openFromEnv();
  try {
    switch (command) {
      case "add": {
        const roles = (values.role ?? []).map((r) => {
          if (r !== "reviewer" && r !== "admin") throw new Error("--role is reviewer or admin");
          return r;
        });
        const id = await addStaffMember(db, { name: values.name ?? "", roles, addedBy: values.by ?? "" });
        console.error(`added staff member ${values.name} (${roles.join(", ")})`);
        console.log(id);
        return 0;
      }
      case "issue": {
        const secret = loadSessionSecret();
        const issued = await issueStaffToken(db, secret, {
          principalId: values.principal ?? "",
          ttlSeconds: parseTtl(values.ttl ?? "12h"),
          issuedBy: values.by ?? "",
          ...(values.note ? { note: values.note } : {}),
        });
        console.error(
          `token ${issued.tokenId} for ${issued.principalId}, valid until ${issued.expiresAt.toISOString()}`,
        );
        console.log(issued.token);
        return 0;
      }
      case "revoke": {
        const r = await revokeStaffToken(db, values.token ?? "", values.by ?? "");
        console.error(r.revoked ? `revoked ${values.token}` : `${values.token} was already revoked`);
        return 0;
      }
      case "disable": {
        await disableStaffMember(db, values.principal ?? "", values.by ?? "");
        console.error(`disabled ${values.principal}; their tokens are refused from now on`);
        return 0;
      }
      case "list": {
        const { rows } = await db.query<Record<string, unknown>>(
          `select p.id::text as principal, p.display_name as name, p.disabled_at,
                  (select string_agg(role, ',' order by role) from principal_role r where r.principal_id = p.id) as roles,
                  t.id::text as token, t.issued_at, t.expires_at, t.revoked_at, t.issued_by
             from principal p left join staff_token t on t.principal_id = p.id
            where exists (select 1 from principal_role r where r.principal_id = p.id and r.role in ('reviewer', 'admin'))
            order by p.display_name, t.issued_at`,
        );
        for (const r of rows) console.log(JSON.stringify(r));
        return 0;
      }
      default:
        console.error("commands: add, issue, revoke, disable, list (see the header of staff-cli.ts)");
        return 2;
    }
  } finally {
    await db.close();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`error: ${(e as Error).message}`);
      process.exitCode = 1;
    },
  );
}
