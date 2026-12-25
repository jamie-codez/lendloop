"use client";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { FormEvent, useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { Doc, Id } from "../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const CATEGORIES = ["power tools", "garden", "kitchen", "camping", "other"] as const;
type Category = (typeof CATEGORIES)[number];
type Me = { _id: Id<"users">; isAdmin: boolean };

/** Runs a mutation and shows the server's reason if it is refused. */
function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try { await action(); return true; }
    catch (e) { setError(e instanceof ConvexError ? String(e.data) : "Something went wrong"); return false; }
    finally { setBusy(false); }
  }
  return { run, busy, error: error && <p className="text-sm text-destructive" role="alert">{error}</p> };
}

type ToolFields = Pick<Doc<"tools">, "name" | "category" | "condition" | "description">;

function ToolForm({ initial, label, onSave }: { initial?: ToolFields; label: string; onSave: (f: ToolFields) => Promise<unknown> }) {
  const empty: ToolFields = { name: "", category: "power tools", condition: "", description: "" };
  const [f, setF] = useState<ToolFields>(initial ?? empty);
  const { run, busy, error } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if ((await run(() => onSave(f))) && !initial) setF(empty);
  }
  return (
    <form className="grid gap-2 sm:grid-cols-2" onSubmit={submit}>
      <Input aria-label="Name" placeholder="Name" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <NativeSelect aria-label="Category" className="w-full" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })}>
        {CATEGORIES.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
      </NativeSelect>
      <Input aria-label="Condition" placeholder="Condition" required maxLength={80} className="sm:col-span-2" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })} />
      <Textarea aria-label="Description" placeholder="Short description" required maxLength={500} className="sm:col-span-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <Button type="submit" className="justify-self-start" disabled={busy}>{label}</Button>
      {error}
    </form>
  );
}

function ToolCard({ tool, me }: { tool: NonNullable<ReturnType<typeof useTools>>[number]; me: Me }) {
  const request = useMutation(api.loans.request);
  const remove = useMutation(api.tools.remove);
  const update = useMutation(api.tools.update);
  const setTrusted = useMutation(api.users.setTrusted);
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const [editing, setEditing] = useState(false);
  const { run, busy, error } = useAction();
  const mine = tool.ownerId === me._id;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {tool.name}
          <Badge variant="secondary">{tool.category}</Badge>
          <Badge variant={tool.available ? "default" : "outline"}>{tool.available ? "Available" : "On loan"}</Badge>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          {mine ? "Your listing" : tool.ownerName} · {tool.condition}
          {tool.ownerTrusted && <Badge variant="outline">✓ Trusted Lender</Badge>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p>{tool.description}</p>
        <div className="flex flex-wrap items-center gap-2">
          {!mine && (
            <>
              <Input type="date" className="w-auto" aria-label="From" value={startDate} onChange={(e) => setStart(e.target.value)} />
              <Input type="date" className="w-auto" aria-label="To" value={endDate} onChange={(e) => setEnd(e.target.value)} />
              <Button disabled={busy || !startDate || !endDate} onClick={() => run(() => request({ toolId: tool._id, startDate, endDate }))}>Request</Button>
            </>
          )}
          {mine && <Button variant="outline" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "Edit"}</Button>}
          {(mine || me.isAdmin) && (
            <Button variant="destructive" disabled={busy} onClick={() => confirm(`Remove ${tool.name}?`) && run(() => remove({ toolId: tool._id }))}>Remove</Button>
          )}
          {me.isAdmin && (
            <Button variant="outline" disabled={busy} onClick={() => run(() => setTrusted({ userId: tool.ownerId, trusted: !tool.ownerTrusted }))}>
              {tool.ownerTrusted ? "Remove trusted mark" : "Mark Trusted Lender"}
            </Button>
          )}
        </div>
        {editing && <ToolForm initial={tool} label="Save" onSave={async (f) => {
          const { name, category, condition, description } = f;
          await update({ toolId: tool._id, name, category, condition, description });
          setEditing(false);
        }} />}
        {error}
      </CardContent>
    </Card>
  );
}

const useTools = (category?: Category) => useQuery(api.tools.list, category ? { category } : {});

function LoanList({ loans, me }: { loans: ReturnType<typeof useQuery<typeof api.loans.mine>>; me: Me }) {
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, busy, error } = useAction();
  if (!loans) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!loans.length) return <p className="text-sm text-muted-foreground">Nothing here yet.</p>;
  return (
    <>
      {error}
      {loans.map((l) => (
        <Card key={l._id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {l.toolName}
              <Badge variant="secondary">{l.status}</Badge>
              {l.overdue && <Badge variant="destructive">overdue</Badge>}
            </CardTitle>
            <CardDescription>{l.startDate} to {l.endDate} · {l.borrowerName} borrowing from {l.ownerName}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {l.ownerId === me._id && (
              <div className="flex gap-2">
                {l.status === "requested" && (
                  <>
                    <Button disabled={busy} onClick={() => run(() => decide({ loanId: l._id, approve: true }))}>Approve</Button>
                    <Button variant="outline" disabled={busy} onClick={() => run(() => decide({ loanId: l._id, approve: false }))}>Decline</Button>
                  </>
                )}
                {l.status === "approved" && <Button disabled={busy} onClick={() => run(() => markReturned({ loanId: l._id }))}>Mark returned</Button>}
              </div>
            )}
            {l.activity.map((a) => <p className="text-sm text-muted-foreground" key={a.id}>{a.detail} · {new Date(a.at).toLocaleString()}</p>)}
          </CardContent>
        </Card>
      ))}
    </>
  );
}

function AllLoans({ me }: { me: Me }) {
  return <LoanList loans={useQuery(api.loans.all)} me={me} />;
}

function Views({ me }: { me: Me }) {
  const [tab, setTab] = useState("All tools");
  const [category, setCategory] = useState<Category | "">("");
  const create = useMutation(api.tools.create);
  const tools = useTools(category || undefined);
  const myTools = useTools()?.filter((t) => t.ownerId === me._id); // ignores the category filter
  const borrowing = useQuery(api.loans.mine, { side: "borrower" });
  const lending = useQuery(api.loans.mine, { side: "owner" });
  const tabs = ["All tools", "My listings", "My requests", "Incoming requests", ...(me.isAdmin ? ["All loans"] : [])];
  return (
    <Tabs value={tab} onValueChange={setTab} className="mt-6">
      <TabsList className="h-auto flex-wrap">
        {tabs.map((t) => <TabsTrigger key={t} value={t}>{t}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="All tools" className="space-y-3">
        <NativeSelect aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
          <NativeSelectOption value="">All categories</NativeSelectOption>
          {CATEGORIES.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
        </NativeSelect>
        {tools?.map((t) => <ToolCard key={t._id} tool={t} me={me} />)}
        {tools?.length === 0 && <p className="text-sm text-muted-foreground">No tools here yet.</p>}
      </TabsContent>
      <TabsContent value="My listings" className="space-y-3">
        <Card><CardContent><ToolForm label="List tool" onSave={(f) => create(f)} /></CardContent></Card>
        {myTools?.map((t) => <ToolCard key={t._id} tool={t} me={me} />)}
      </TabsContent>
      <TabsContent value="My requests" className="space-y-3"><LoanList loans={borrowing} me={me} /></TabsContent>
      <TabsContent value="Incoming requests" className="space-y-3"><LoanList loans={lending} me={me} /></TabsContent>
      {me.isAdmin && <TabsContent value="All loans" className="space-y-3"><AllLoans me={me} /></TabsContent>}
    </Tabs>
  );
}

export function Dashboard() {
  const ensure = useMutation(api.users.ensure);
  const me = useQuery(api.users.me);
  useEffect(() => { void ensure({}); }, [ensure]);
  return me ? <Views me={me} /> : <p className="text-sm text-muted-foreground">Setting up your profile…</p>;
}
