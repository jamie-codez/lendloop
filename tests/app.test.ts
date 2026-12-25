/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test, vi } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { sign, verify } from "../convex/signing";

const modules = import.meta.glob("../convex/**/*.*s");
const issuer = "https://issuer.test";
const person = (sub: string) => ({ subject: sub, issuer, tokenIdentifier: `${issuer}|${sub}`, name: sub, email: `${sub}@example.com` });
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function setup() {
  const t = convexTest(schema, modules);
  const [owner, borrower, stranger, admin] = ["owner", "borrower", "stranger", "boss"].map((n) => t.withIdentity(person(n)));
  for (const u of [owner, borrower, stranger, admin]) await u.mutation(api.users.ensure, {});
  const toolId = await owner.mutation(api.tools.create, { name: "Drill", category: "power tools", condition: "Good", description: "Cordless" });
  return { t, owner, borrower, stranger, admin, toolId };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] }); // keep scheduled sends from running after a test
  process.env.ADMIN_CLERK_IDS = "boss";
});

describe("access rules", () => {
  test("public list exposes name and category only", async () => {
    const { t } = await setup();
    const [item] = await t.query(api.tools.publicList, {});
    expect(Object.keys(item).sort()).toEqual(["category", "id", "name"]);
  });

  test("anonymous callers cannot read or write members' data", async () => {
    const { t, toolId } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow("Sign in");
    await expect(t.mutation(api.tools.remove, { toolId })).rejects.toThrow("Sign in");
  });

  test("only the owner edits a listing; owner or admin removes it", async () => {
    const { stranger, admin, toolId } = await setup();
    const edit = { toolId, name: "Mine", category: "other" as const, condition: "x", description: "x" };
    await expect(stranger.mutation(api.tools.update, edit)).rejects.toThrow("your own");
    await expect(admin.mutation(api.tools.update, edit)).rejects.toThrow("your own");
    await expect(stranger.mutation(api.tools.remove, { toolId })).rejects.toThrow("Not allowed");
    await admin.mutation(api.tools.remove, { toolId });
  });

  test("admin-only views and Trusted Lender flag", async () => {
    const { owner, stranger, admin } = await setup();
    const ownerId = (await owner.query(api.users.me, {}))!._id;
    await expect(stranger.query(api.loans.all, {})).rejects.toThrow("Admins only");
    await expect(stranger.mutation(api.users.setTrusted, { userId: ownerId, trusted: true })).rejects.toThrow("Admins only");
    await admin.mutation(api.users.setTrusted, { userId: ownerId, trusted: true });
    expect((await stranger.query(api.tools.list, {}))[0].ownerTrusted).toBe(true);
  });
});

describe("loans", () => {
  test("only the owner decides and returns; overlaps are refused", async () => {
    const { owner, borrower, stranger, toolId } = await setup();
    await expect(owner.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow("own this");
    const first = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    const second = await stranger.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(4) });
    await expect(borrower.mutation(api.loans.decide, { loanId: first, approve: true })).rejects.toThrow("Only the tool owner");
    await owner.mutation(api.loans.decide, { loanId: first, approve: true });
    await expect(owner.mutation(api.loans.decide, { loanId: second, approve: true })).rejects.toThrow("already booked");
    await expect(borrower.mutation(api.loans.markReturned, { loanId: first })).rejects.toThrow("Only the tool owner");
    await owner.mutation(api.loans.markReturned, { loanId: first });
  });

  test("bad dates are refused", async () => {
    const { borrower, toolId } = await setup();
    for (const [startDate, endDate] of [["2030-02-31", "2030-03-02"], [day(-2), day(1)], [day(3), day(1)]]) {
      await expect(borrower.mutation(api.loans.request, { toolId, startDate, endDate })).rejects.toThrow();
    }
  });
});

describe("reminders", () => {
  test("write-back is idempotent", async () => {
    const { t, owner, borrower, toolId } = await setup();
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(0) });
    await owner.mutation(api.loans.decide, { loanId, approve: true });
    await t.run((ctx) => ctx.db.patch(loanId, { startDate: day(-3), endDate: day(-1) }));
    expect(await t.query(internal.reminders.overdue, {})).toHaveLength(1);
    expect(await t.mutation(internal.reminders.record, { loanId, day: day(0) })).toBe("recorded");
    expect(await t.mutation(internal.reminders.record, { loanId, day: day(0) })).toBe("duplicate");
    expect(await t.query(internal.reminders.overdue, {})).toHaveLength(0);
    const rows = await t.run((ctx) => ctx.db.query("activity").collect());
    expect(rows.filter((r) => r.kind === "reminder")).toHaveLength(1);
  });

  test("HTTP endpoints refuse unsigned or tampered calls", async () => {
    process.env.WEBHOOK_SECRET = "test-secret";
    const { t } = await setup();
    expect((await t.fetch("/overdue", { method: "GET" })).status).toBe(401);
    const ts = String(Math.floor(Date.now() / 1000));
    const headers = { "x-lendloop-timestamp": ts, "x-lendloop-signature": await sign("test-secret", ts, "GET", "/overdue", "") };
    expect((await t.fetch("/overdue", { method: "GET", headers })).status).toBe(200);
    expect((await t.fetch("/reminders", { method: "POST", headers, body: "{}" })).status).toBe(401);
  });

  test("old signatures expire", async () => {
    const sig = await sign("s", "1000", "GET", "/overdue", "");
    expect(await verify("s", "1000", "GET", "/overdue", "", sig, 1100)).toBe(true);
    expect(await verify("s", "1000", "GET", "/overdue", "", sig, 2000)).toBe(false);
  });
});
