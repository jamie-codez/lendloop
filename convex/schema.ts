import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const category = v.union(
  v.literal("power tools"), v.literal("garden"), v.literal("kitchen"),
  v.literal("camping"), v.literal("other"),
);
export const loanStatus = v.union(
  v.literal("requested"), v.literal("approved"),
  v.literal("declined"), v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    trusted: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition: v.string(),
    description: v.string(),
    removed: v.boolean(),
  }).index("by_owner", ["ownerId"]).index("by_removed", ["removed"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(),
    status: loanStatus,
    lastReminderDay: v.optional(v.string()),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  activity: defineTable({
    loanId: v.id("loans"),
    kind: v.string(),
    detail: v.string(),
  }).index("by_loan", ["loanId"]),
});
