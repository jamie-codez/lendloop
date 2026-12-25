import { ConvexError, v } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { assertDate, requireUser, today } from "./lib";

async function notify(ctx: MutationCtx, loanId: Id<"loans">, status: Doc<"loans">["status"]) {
  await ctx.scheduler.runAfter(0, internal.notify.send, { loanId, status, attempt: 1 });
}

const overlaps = (a: Doc<"loans">, start: string, end: string) => a.startDate <= end && start <= a.endDate;

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    assertDate(startDate);
    assertDate(endDate);
    if (startDate < today()) throw new ConvexError("Start date is in the past");
    if (endDate < startDate) throw new ConvexError("End date is before start date");
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found");
    if (tool.ownerId === me._id) throw new ConvexError("You already own this tool");
    const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    if (loans.some((l) => l.status === "approved" && overlaps(l, startDate, endDate))) {
      throw new ConvexError("Already booked for those dates");
    }
    if (loans.some((l) => l.status === "requested" && l.borrowerId === me._id && overlaps(l, startDate, endDate))) {
      throw new ConvexError("You already asked for those dates");
    }
    const loanId = await ctx.db.insert("loans", {
      toolId, ownerId: tool.ownerId, borrowerId: me._id, startDate, endDate, status: "requested",
    });
    await notify(ctx, loanId, "requested");
    return loanId;
  },
});

export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Request not found");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the tool owner can decide");
    if (loan.status !== "requested") throw new ConvexError("Already decided");
    if (approve) {
      const others = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", loan.toolId)).collect();
      if (others.some((l) => l.status === "approved" && overlaps(l, loan.startDate, loan.endDate))) {
        throw new ConvexError("Those dates are already booked");
      }
    }
    const status = approve ? "approved" : "declined";
    await ctx.db.patch(loanId, { status });
    await notify(ctx, loanId, status);
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Loan not found");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the tool owner can mark it returned");
    if (loan.status !== "approved") throw new ConvexError("This loan is not active");
    await ctx.db.patch(loanId, { status: "returned" });
    await notify(ctx, loanId, "returned");
  },
});

async function view(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, activity] = await Promise.all([
    ctx.db.get(loan.toolId), ctx.db.get(loan.ownerId), ctx.db.get(loan.borrowerId),
    ctx.db.query("activity").withIndex("by_loan", (q) => q.eq("loanId", loan._id)).order("desc").take(5),
  ]);
  return {
    _id: loan._id, status: loan.status, startDate: loan.startDate, endDate: loan.endDate,
    overdue: loan.status === "approved" && loan.endDate < today(),
    toolName: tool?.name ?? "Removed tool",
    ownerId: loan.ownerId, ownerName: owner?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    activity: activity.map((a) => ({ id: a._id, at: a._creationTime, detail: a.detail })),
  };
}

export const mine = query({
  args: { side: v.union(v.literal("borrower"), v.literal("owner")) },
  handler: async (ctx, { side }) => {
    const me = await requireUser(ctx);
    const loans = await (side === "owner"
      ? ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      : ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
    ).order("desc").take(100);
    return Promise.all(loans.map((l) => view(ctx, l)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    if (!me.isAdmin) throw new ConvexError("Admins only");
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return Promise.all(loans.map((l) => view(ctx, l)));
  },
});
