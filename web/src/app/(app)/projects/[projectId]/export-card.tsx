"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { FoundryScene, castNames } from "@/components/foundry-scene";
import { Alert, Button, Card } from "@/components/ui";
import { download } from "@/lib/api";
import { useDataSchema, useTables } from "@/lib/queries";

/**
 * Downloads the project as a standalone .NET backend. The export follows the applied schema, so
 * unapplied draft changes are pointed out before downloading.
 */
/** @param onReviewAccess Where the page itself shows access (the API page's tab); otherwise the link goes there. */
export function ExportCard({ projectId, onReviewAccess }: { projectId: number; onReviewAccess?: () => void }) {
  const schema = useDataSchema(projectId);
  const tables = useTables(projectId);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const requirementId = useId();
  // Each export replays the cast once (the key restarts it), using one of the exported tables' real names.
  const [casts, setCasts] = useState(0);

  const applied = schema.data?.tables.length ?? 0;
  const needsApply = Boolean(schema.data) && applied === 0;
  const unapplied = (tables.data ?? []).filter((table) => table.state !== "Applied").length;
  // What the next export contains: every table that isn't only a draft (its access rules take effect without an apply).
  const exported = (tables.data ?? []).filter((table) => table.state !== "New");
  const publicRead = exported.filter((table) => table.readAccess === "Public").length;
  const adminRead = exported.filter((table) => table.readAccess === "Admin").length;
  const realtime = exported.filter((table) => table.realtime);
  const realtimePublic = realtime.filter((table) => table.readAccess === "Public").length;
  const allDefaultAccess =
    exported.length > 0 && exported.every((table) => table.readAccess === "SignedIn" && table.writeAccess === "SignedIn");

  async function exportCode() {
    setCasts((count) => count + 1);
    setDownloading(true);
    setError(null);
    setDone(null);
    try {
      const { blob, fileName } = await download(`/api/projects/${projectId}/export`, "backend.zip");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(fileName);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The export failed.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Card className="grid grid-cols-1 gap-3 p-4 sm:p-5" data-testid="export-card">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <h2 className="font-semibold">Export code</h2>
          <p className="max-w-2xl text-sm text-muted">
            Download a .NET 10 backend for the applied tables, in Clean Architecture (Domain, Application, Infrastructure,
            Api): EF Core with an initial migration, JWT sign-in, Swagger UI, a Dockerfile and docker-compose. It&apos;s
            yours to run, change and deploy.
          </p>
        </div>
        <Button
          className="w-full shrink-0 sm:w-auto"
          onClick={() => void exportCode()}
          loading={downloading}
          disabled={schema.isPending || applied === 0}
          aria-describedby={needsApply ? requirementId : undefined}
        >
          Download .zip
        </Button>
      </div>

      {needsApply && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-sm">
          <div id={requirementId}>
            <p className="font-semibold text-warn">Apply the database update first</p>
            <p className="text-muted">Apply a schema plan that creates at least one table to enable the download.</p>
          </div>
          <Link href={`/projects/${projectId}/schema`} className="font-medium text-accent hover:underline">
            Go to Plan &amp; apply
          </Link>
        </div>
      )}
      {schema.error && !schema.data && <Alert>Couldn&apos;t check the applied schema. {schema.error.message}</Alert>}
      {applied > 0 && unapplied > 0 && (
        <p className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
          {unapplied === 1 ? "1 table has" : `${unapplied} tables have`} draft changes that aren&apos;t applied. The export
          contains the applied schema;{" "}
          <Link href={`/projects/${projectId}/schema`} className="font-medium underline">
            apply the plan
          </Link>{" "}
          to include them.
        </p>
      )}
      {exported.length > 0 && (
        <p className="text-sm text-muted">
          {publicRead === 1 ? "1 public table" : `${publicRead} public tables`}, {adminRead} admin-only. Realtime:{" "}
          {realtime.length === 1 ? "1 table" : `${realtime.length} tables`} — {realtimePublic} public.
        </p>
      )}
      {allDefaultAccess && (
        <p className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
          Every table still uses the default access (signed-in read and write).{" "}
          {onReviewAccess ? (
            <button type="button" className="font-medium underline" onClick={onReviewAccess}>
              Review access
            </button>
          ) : (
            <Link href={`/projects/${projectId}/api#access`} className="font-medium underline">
              Review access
            </Link>
          )}{" "}
          before exporting.
        </p>
      )}
      {casts > 0 && !error && (
        <FoundryScene key={casts} once names={castNames(schema.data?.tables[0]?.name)} className="mt-1 hidden sm:block" />
      )}
      {done && (
        <p role="status" className="text-sm text-ok wrap-anywhere">
          Downloaded <span className="font-mono">{done}</span>: the four layers above, ready to run. Its README explains how:
          <code className="ml-1 rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-foreground">docker compose up --build</code>
        </p>
      )}
      {error && <Alert>{error}</Alert>}
    </Card>
  );
}
