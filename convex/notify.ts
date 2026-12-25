import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { loanStatus } from "./schema";
import { sign } from "./signing";

const MAX_ATTEMPTS = 5;

/** Only what the notification needs: who to tell, what tool, which dates. */
export const payload = internalQuery({
  args: { loanId: v.id("loans"), status: loanStatus },
  handler: async (ctx, { loanId, status }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    // A new request goes to the owner; decisions and returns go to the borrower.
    const recipient = await ctx.db.get(status === "requested" ? loan.ownerId : loan.borrowerId);
    if (!recipient) return null;
    return {
      eventId: `${loanId}:${status}`,
      loanId, status,
      to: recipient.email,
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const log = internalMutation({
  args: { loanId: v.id("loans"), kind: v.string(), detail: v.string() },
  handler: async (ctx, args) => { await ctx.db.insert("activity", args); },
});

export const send = internalAction({
  args: { loanId: v.id("loans"), status: loanStatus, attempt: v.number() },
  handler: async (ctx, { loanId, status, attempt }) => {
    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.WEBHOOK_SECRET;
    const data = await ctx.runQuery(internal.notify.payload, { loanId, status });
    if (!data) return;
    let failure = "";
    if (!url || !secret) {
      failure = "automation is not configured";
    } else {
      try {
        const body = JSON.stringify(data);
        const timestamp = String(Math.floor(Date.now() / 1000));
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-lendloop-timestamp": timestamp,
            "x-lendloop-signature": await sign(secret, timestamp, "POST", "/loan-event", body),
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) failure = `n8n answered ${response.status}`;
      } catch {
        failure = "n8n could not be reached";
      }
    }
    if (!failure) {
      await ctx.runMutation(internal.notify.log, { loanId, kind: "notified", detail: `Notification sent (${status})` });
    } else if (attempt < MAX_ATTEMPTS && url && secret) {
      // 30s, 1m, 2m, 4m
      await ctx.scheduler.runAfter(30_000 * 2 ** (attempt - 1), internal.notify.send, { loanId, status, attempt: attempt + 1 });
    } else {
      console.error(`Notification failed for ${loanId}:${status}: ${failure}`);
      await ctx.runMutation(internal.notify.log, { loanId, kind: "failed", detail: `Notification failed (${status}): ${failure}` });
    }
  },
});
