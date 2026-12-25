import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verify } from "./signing";

const http = httpRouter();

async function authorised(request: Request, path: string, body: string) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return false;
  return verify(
    secret,
    request.headers.get("x-lendloop-timestamp") ?? "",
    request.method, path, body,
    request.headers.get("x-lendloop-signature") ?? "",
  );
}

http.route({
  path: "/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await authorised(request, "/overdue", ""))) return new Response("Unauthorised", { status: 401 });
    return Response.json({ loans: await ctx.runQuery(internal.reminders.overdue, {}) });
  }),
});

http.route({
  path: "/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    if (!(await authorised(request, "/reminders", body))) return new Response("Unauthorised", { status: 401 });
    let data: { loanId?: unknown; day?: unknown };
    try { data = JSON.parse(body); } catch { return new Response("Bad request", { status: 400 }); }
    if (typeof data?.loanId !== "string" || typeof data?.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.day)) {
      return new Response("Bad request", { status: 400 });
    }
    const result = await ctx.runMutation(internal.reminders.record, { loanId: data.loanId, day: data.day });
    return Response.json({ result }, { status: result === "unknown" ? 404 : 200 });
  }),
});

export default http;
