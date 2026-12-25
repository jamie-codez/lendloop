import { ConvexError, v } from "convex/values";
import { mutation, query, MutationCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { category } from "./schema";
import { cleanText, requireUser, today } from "./lib";

const fields = { name: v.string(), category, condition: v.string(), description: v.string() };

/** Public: name and category only. No owner details or ids of people. */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").withIndex("by_removed", (q) => q.eq("removed", false)).take(200);
    const free = [];
    for (const tool of tools) {
      const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", tool._id)).collect();
      const out = loans.some((l) => l.status === "approved" && l.startDate <= today());
      if (!out) free.push({ id: tool._id, name: tool.name, category: tool.category });
    }
    return free;
  },
});

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    let tools = await ctx.db.query("tools").withIndex("by_removed", (q) => q.eq("removed", false)).take(200);
    if (args.category) tools = tools.filter((t) => t.category === args.category);
    return Promise.all(tools.map(async (tool) => {
      const owner = await ctx.db.get(tool.ownerId);
      const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", tool._id)).collect();
      return {
        _id: tool._id, name: tool.name, category: tool.category, condition: tool.condition,
        description: tool.description, ownerId: tool.ownerId,
        ownerName: owner?.name ?? "Unknown", ownerTrusted: owner?.trusted ?? false,
        available: !loans.some((l) => l.status === "approved" && l.startDate <= today()),
      };
    }));
  },
});

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return ctx.db.insert("tools", {
      ownerId: me._id, removed: false, category: args.category,
      name: cleanText(args.name, "Name", 80),
      condition: cleanText(args.condition, "Condition", 80),
      description: cleanText(args.description, "Description", 500),
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  handler: async (ctx, { toolId, ...args }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found");
    if (tool.ownerId !== me._id) throw new ConvexError("You can only edit your own listings");
    await ctx.db.patch(toolId, {
      category: args.category,
      name: cleanText(args.name, "Name", 80),
      condition: cleanText(args.condition, "Condition", 80),
      description: cleanText(args.description, "Description", 500),
    });
  },
});

/** Soft delete keeps loan history intact. Owners and admins only. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx: MutationCtx, { toolId }: { toolId: Id<"tools"> }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found");
    if (tool.ownerId !== me._id && !me.isAdmin) throw new ConvexError("Not allowed");
    const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    if (tool.ownerId === me._id && !me.isAdmin && loans.some((l) => l.status === "approved")) {
      throw new ConvexError("Mark the loan returned before deleting this tool");
    }
    for (const loan of loans) {
      if (loan.status === "requested") await ctx.db.patch(loan._id, { status: "declined" });
    }
    await ctx.db.patch(toolId, { removed: true });
  },
});
