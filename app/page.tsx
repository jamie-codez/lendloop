"use client";
import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dashboard } from "./dashboard";
import { clerkKey } from "./providers";

function PublicList() {
  const tools = useQuery(api.tools.publicList);
  return (
    <section className="mt-8 space-y-3">
      <h2 className="text-lg font-semibold">Available now</h2>
      {tools === undefined && <p className="text-sm text-muted-foreground">Loading…</p>}
      {tools?.length === 0 && <p className="text-sm text-muted-foreground">No tools listed yet.</p>}
      {tools?.map((t) => (
        <Card key={t.id}>
          <CardContent className="flex items-center justify-between gap-3">
            <span className="font-medium">{t.name}</span>
            <Badge variant="secondary">{t.category}</Badge>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}

const Title = () => (
  <div>
    <h1 className="text-3xl font-bold tracking-tight">LendLoop</h1>
    <p className="text-sm text-muted-foreground">Borrow what you need. Lend what you don&apos;t.</p>
  </div>
);

const Shell = ({ action, children }: { action: React.ReactNode; children: React.ReactNode }) => (
  <main className="mx-auto max-w-3xl px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <Title />
      {action}
    </header>
    {children}
  </main>
);

const cta = "Sign in to lend or borrow";

function ClerkHome() {
  const { isSignedIn } = useAuth();
  return (
    <Shell action={isSignedIn ? <UserButton /> : (
      <div className="flex gap-2">
        <SignInButton mode="modal"><Button>{cta}</Button></SignInButton>
        <SignUpButton mode="modal"><Button variant="outline">Sign up</Button></SignUpButton>
      </div>
    )}>
      <AuthLoading><p className="mt-6 text-sm text-muted-foreground">Checking your session…</p></AuthLoading>
      <Unauthenticated><PublicList /></Unauthenticated>
      <Authenticated><Dashboard /></Authenticated>
    </Shell>
  );
}

export default function Home() {
  if (clerkKey) return <ClerkHome />;
  return (
    <Shell action={<Button disabled title="Add Clerk keys to enable sign-in">{cta}</Button>}>
      <PublicList />
    </Shell>
  );
}
