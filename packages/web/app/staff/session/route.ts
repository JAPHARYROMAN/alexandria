// Sign-in handler (M04-T06): checks the pasted token with the API, then keeps it in an HttpOnly,
// SameSite=Strict cookie scoped to /staff, until the token's own expiry. The token is never echoed.
import type { NextRequest } from "next/server";
import {
  backTo,
  fromThisSite,
  overHttps,
  refused,
  STAFF_COOKIE,
  STAFF_PATH,
  shapes,
  staffApi,
  TOKEN_PATTERN,
} from "../../../lib/staff.ts";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  let token = "";
  try {
    const form = await request.formData();
    const v = form.get("token");
    token = typeof v === "string" ? v.trim() : "";
  } catch {
    return backTo(request, "/staff/sign-in", { error: "The form could not be read; try again." });
  }
  if (!TOKEN_PATTERN.test(token))
    return backTo(request, "/staff/sign-in", { error: "That is not a staff token: paste the whole token." });
  const r = await staffApi(token, "GET", "/api/v1/staff/me", shapes.me);
  if (r.kind === "error")
    return backTo(request, "/staff/sign-in", {
      error: r.status === 401 ? `The token was refused: ${r.message}.` : r.message,
    });
  const res = backTo(request, "/staff", { notice: "signed_in" });
  res.cookies.set(STAFF_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: overHttps(request),
    path: STAFF_PATH,
    expires: new Date(r.body.token.expires_at),
  });
  return res;
}
