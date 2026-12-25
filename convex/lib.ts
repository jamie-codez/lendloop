import { ConvexError } from "convex/values";
import { QueryCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";

/** Admins come from a server-side env var, so no client call can grant the role. */
export function isAdminToken(tokenIdentifier: string): boolean {
  const ids = (process.env.ADMIN_CLERK_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // tokenIdentifier is "<issuer>|<subject>"
  return ids.includes(tokenIdentifier.split("|")[1] ?? "");
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users"> & { isAdmin: boolean }> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Sign in first");
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
  if (!user) throw new ConvexError("Profile not ready yet");
  return { ...user, isAdmin: isAdminToken(identity.tokenIdentifier) };
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function cleanText(value: string, field: string, max: number): string {
  const text = value.trim();
  if (!text) throw new ConvexError(`${field} is required`);
  if (text.length > max) throw new ConvexError(`${field} is too long (max ${max})`);
  return text;
}

export function assertDate(value: string): void {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value) {
    throw new ConvexError("Use a real date (YYYY-MM-DD)");
  }
}
