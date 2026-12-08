"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AiKeyDialog } from "@/components/ai-key-dialog";
import { PageSkeleton } from "@/components/page-skeleton";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useAiKey, useAssistantSession, useAssistantSessions, useAssistantStep, useTables } from "@/lib/queries";
import type { AssistantSessionStatus } from "@/lib/types";
import { Composer, TypingBubble } from "./chat";
import { Conversation } from "./conversation";

/**
 * The AI schema assistant: it asks one question at a time, then proposes tables. Confirming creates them as
 * drafts; the normal plan and apply follow. Conversations are saved, so the open one resumes here.
 */
export default function AssistantPage() {
  // useSearchParams (the ?session= of an earlier conversation) needs a Suspense boundary.
  return (
    <Suspense fallback={<PageSkeleton label="Loading the assistant…" variant="detail" />}>
      <Assistant />
    </Suspense>
  );
}

function Assistant() {
  const projectId = Number(useParams<{ projectId: string }>().projectId);
  const chosen = useSearchParams().get("session");
  const { data: aiKey } = useAiKey();
  const [editingKey, setEditingKey] = useState(false);
  const tables = useTables(projectId);
  const sessions = useAssistantSessions(projectId);
  const open = sessions.data?.find((session) => session.status === "Asking" || session.status === "Proposed");
  const sessionId = chosen ? Number(chosen) : (open?.id ?? null);
  const session = useAssistantSession(projectId, sessionId);

  if (sessions.isPending || (sessionId !== null && session.isPending)) return <PageSkeleton label="Loading the assistant…" variant="detail" />;

  const extending = (tables.data?.length ?? 0) > 0;
  const past = (sessions.data ?? []).filter((summary) => summary.id !== sessionId);
  const viewingPast = chosen !== null && session.data && session.data.id !== open?.id;

  return (
    <div className="grid gap-6">
      <div className="foundry-panel flex flex-wrap items-start justify-between gap-3 rounded-xl p-5 sm:p-6">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{extending ? "Extend with AI" : "Design with AI"}</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
            Tell the assistant what you’re building. It asks follow-up questions and suggests tables you can review before applying.
          </p>
        </div>
        {viewingPast && (
          <Link
            href={`/projects/${projectId}/assistant`}
            className="inline-flex min-h-11 items-center rounded-md border border-slate-600 bg-[#151b23] px-3.5 text-sm font-medium hover:bg-[#212830] focus-visible:outline-2 focus-visible:outline-blue-300"
          >
            {open ? "Back to the open conversation" : "New conversation"}
          </Link>
        )}
      </div>

      {sessions.error && <Alert>{sessions.error.message}</Alert>}
      {session.error && <Alert>{session.error.message}</Alert>}

      {aiKey && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-4 py-2">
          <p className="text-sm text-muted">
            {aiKey.hasOwnKey
              ? "Using your Groq key."
              : aiKey.hasDefaultKey
                ? `Using CoreFoundry’s default Groq key (${aiKey.dailyCallsOnDefaultKey} calls per day). You can also add your own.`
                : "Add your Groq key to use the assistant."}
          </p>
          <Button type="button" variant="secondary" onClick={() => setEditingKey(true)}>
            AI key options
          </Button>
        </div>
      )}
      {editingKey && <AiKeyDialog open={editingKey} onClose={() => setEditingKey(false)} />}

      {session.data ? (
        <Conversation key={session.data.id} projectId={projectId} session={session.data} />
      ) : (
        <StartForm projectId={projectId} extending={extending} />
      )}

      {past.length > 0 && (
        <Card className="grid gap-3 p-5">
          <h2 className="font-semibold">Your earlier conversations</h2>
          <ul className="grid divide-y divide-border">
            {past.map((summary) => (
              <li key={summary.id}>
                <Link
                  href={`/projects/${projectId}/assistant?session=${summary.id}`}
                  className="flex items-center justify-between gap-3 py-2 text-sm hover:text-accent"
                >
                  <span className="min-w-0 truncate">{summary.goal}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                    {new Date(summary.updatedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                    <Badge tone={historyTone[summary.status]}>{summary.status}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

const historyTone: Record<AssistantSessionStatus, "accent" | "warn" | "ok" | "neutral"> = {
  Asking: "accent",
  Proposed: "warn",
  Confirmed: "ok",
  Cancelled: "neutral",
};

const newProjectExamples = [
  { label: "Clinic booking", prompt: "A booking app for a small clinic: patients, doctors and appointments" },
  { label: "Online bookshop", prompt: "An online bookshop with authors, books, orders and reviews" },
  { label: "Team task tracker", prompt: "A task tracker for teams with projects, tasks and comments" },
];

const extendExamples = [
  { label: "Reviews and ratings", prompt: "Let customers leave reviews and ratings" },
  { label: "Discount codes", prompt: "Add discount codes that apply to orders" },
  { label: "Warehouse stock", prompt: "Track stock per warehouse" },
];

function StartForm({ projectId, extending }: { projectId: number; extending: boolean }) {
  const step = useAssistantStep(projectId);
  const [example, setExample] = useState({ prompt: "", revision: 0 });
  const start = (goal: string) => step.mutateAsync({ kind: "start", goal });

  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{extending ? "What do you want to add?" : "What are you building?"}</h2>

      {step.error && <Alert>{step.error.message}</Alert>}

      <Composer
        key={example.revision}
        id="assistant-goal"
        label={extending ? "What do you want to add?" : "What are you building?"}
        placeholder={extending ? "Describe the changes you want to make…" : "Describe your app and what it needs to store…"}
        initialText={example.prompt}
        maxLength={1000}
        rows={3}
        submitLabel="Start design"
        sending={step.isPending}
        onSend={start}
      />

      {step.isPending && (
        <ol aria-label="Assistant progress">
          <TypingBubble />
        </ol>
      )}

      <div className="grid gap-1.5">
        <p className="text-xs text-muted">Try an example</p>
        <div className="flex flex-wrap gap-2">
          {(extending ? extendExamples : newProjectExamples).map(({ label, prompt }) => (
            <button
              key={label}
              type="button"
              disabled={step.isPending}
              className="rounded-full border border-border bg-surface-muted px-3 py-1.5 text-sm transition-colors enabled:hover:border-accent/50 enabled:hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
              onClick={() => setExample(({ revision }) => ({ prompt, revision: revision + 1 }))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}
