// Sign-out (M04-T06): forgets the token in this browser. The token itself stays valid until it expires
// or is revoked from the command line; the page says so.
import type { NextRequest } from "next/server";
import { backTo, fromThisSite, overHttps, refused, STAFF_COOKIE, STAFF_PATH } from "../../../lib/staff.ts";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const res = backTo(request, "/staff/sign-in", { notice: "signed_out" });
  res.cookies.set(STAFF_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: overHttps(request),
    path: STAFF_PATH,
    maxAge: 0,
  });
  return res;
}
