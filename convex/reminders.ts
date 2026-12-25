import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { today } from "./lib";

export const overdue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const day = today();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day))
      .take(200);
    const due = [];
    for (const loan of loans) {
      if (loan.lastReminderDay === day) continue; // already reminded today
      const [tool, borrower] = await Promise.all([ctx.db.get(loan.toolId), ctx.db.get(loan.borrowerId)]);
      if (!borrower) continue;
      due.push({ loanId: loan._id, day, to: borrower.email, toolName: tool?.name ?? "a tool", endDate: loan.endDate });
    }
    return due;
  },
});

/** Idempotent: one reminder record per loan per day, however often n8n retries. */
export const record = internalMutation({
  args: { loanId: v.string(), day: v.string() },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId && (await ctx.db.get(loanId));
    if (!loanId || !loan) return "unknown" as const;
    if (loan.lastReminderDay && loan.lastReminderDay >= args.day) return "duplicate" as const;
    await ctx.db.patch(loanId, { lastReminderDay: args.day });
    await ctx.db.insert("activity", { loanId, kind: "reminder", detail: `Overdue reminder sent ${args.day}` });
    return "recorded" as const;
  },
});
