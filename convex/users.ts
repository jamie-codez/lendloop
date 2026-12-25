import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { isAdminToken, requireUser } from "./lib";

/** Called after sign-in. Name and email come from the verified token, never from arguments. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in first");
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    const profile = { name: identity.name ?? "Neighbour", email: identity.email ?? "" };
    if (existing) {
      await ctx.db.patch(existing._id, profile);
      return existing._id;
    }
    return ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier, trusted: false, ...profile,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    return user && {
      _id: user._id, name: user.name, trusted: user.trusted,
      isAdmin: isAdminToken(identity.tokenIdentifier),
    };
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const me = await requireUser(ctx);
    if (!me.isAdmin) throw new ConvexError("Admins only");
    await ctx.db.patch(userId, { trusted });
  },
});
