import { cookies, headers } from "next/headers";
import { explain } from "./errors";

const COOKIE = "easel_visitor";

/** The anonymous ID that ties a browser to its chats. Null until the visitor does something. */
export async function getVisitor(): Promise<string | null> {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

export async function getOrCreateVisitor(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(COOKIE)?.value;
  if (existing) return existing;
  const id = crypto.randomUUID();
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: (await headers()).get("x-forwarded-proto") === "https",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return id;
}

/** Run a route and answer any failure with a readable JSON error. */
export async function respond(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (error) {
    const { status, message } = explain(error);
    if (status >= 500) console.error("[easel]", error);
    return Response.json({ error: message }, { status });
  }
}
