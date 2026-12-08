"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageTitle } from "@/components/page-title";
import { RoleBadge, StatusBadge } from "@/components/project-badges";
import type { Project } from "@/lib/types";

type NavItem = {
  label: string;
  shortcut?: boolean;
  /** Relative to the project, e.g. "/tables" ("" is the overview). */
  path: string;
  /** Whether the current page (relative to the project) belongs to this item. */
  matches: (rest: string) => boolean;
};

type NavGroup = { label: string | null; items: NavItem[] };

const groups: NavGroup[] = [
  { label: null, items: [{ label: "Overview", path: "", matches: (rest) => rest === "" }] },
  {
    label: "Design",
    items: [
      {
        label: "Tables",
        shortcut: true,
        path: "/tables",
        matches: (rest) => rest.startsWith("/tables") && !rest.startsWith("/tables/diagram"),
      },
      { label: "Design with AI", shortcut: true, path: "/assistant", matches: (rest) => rest.startsWith("/assistant") },
      { label: "Diagram", path: "/tables/diagram", matches: (rest) => rest.startsWith("/tables/diagram") },
    ],
  },
  {
    label: "Database",
    items: [
      { label: "Plan & apply", path: "/schema", matches: (rest) => rest === "/schema" },
      { label: "History", path: "/schema/history", matches: (rest) => rest.startsWith("/schema/history") },
      { label: "Data", path: "/data", matches: (rest) => rest.startsWith("/data") },
    ],
  },
  {
    label: "Export",
    items: [{ label: "API & access", shortcut: true, path: "/api", matches: (rest) => rest.startsWith("/api") }],
  },
  { label: null, items: [{ label: "Settings", path: "/settings", matches: (rest) => rest.startsWith("/settings") }] },
];

const quickItems = groups.flatMap((group) => group.items).filter((item) => item.shortcut);

/**
 * The project's menu: a sidebar on wide screens, direct links and a disclosure on phones. The current section is highlighted
 * and marked with aria-current, so every project page shares one way to move around.
 */
export function ProjectNav({ project }: { project: Project }) {
  const base = `/projects/${project.id}`;
  const pathname = usePathname();
  const rest = pathname.startsWith(base) ? pathname.slice(base.length).replace(/\/$/, "") : "";
  const section = groups.flatMap((group) => group.items).find((item) => item.matches(rest))?.label ?? "Overview";
  const navigation = (mobile: boolean) => (
    <nav aria-label={mobile ? "More project sections" : "Project"}>
      <ul className="grid gap-2">
        {groups.map((group) => {
          const items = mobile ? group.items.filter((item) => !item.shortcut) : group.items;
          if (items.length === 0) return null;
          return (
            <li key={group.items[0].path}>
              {group.label && <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted">{group.label}</p>}
              <ul className="grid grid-cols-2 gap-1 md:grid-cols-1">
                {items.map((item) => {
                  const active = item.matches(rest);
                  return (
                    <li key={item.path} className="min-w-0">
                      <Link
                        href={`${base}${item.path}`}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 items-center rounded-md px-3 py-2 text-sm leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-accent md:min-h-9 ${
                          active ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-surface-muted hover:text-foreground"
                        }`}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  return (
    <aside className="grid min-w-0 content-start gap-3 md:sticky md:top-6 md:self-start" data-testid="project-nav">
      <PageTitle title={`${section} · ${project.name} · CoreFoundry`} />
      <div className="grid gap-1.5">
        <Link href="/projects" className="inline-flex min-h-9 w-fit items-center text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent">
          ← All projects
        </Link>
        <p className="truncate text-lg font-semibold tracking-tight" title={project.name}>
          {project.name}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge status={project.status} />
          <RoleBadge role={project.role} />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface md:hidden">
        <nav aria-label="Project shortcuts" className="grid grid-cols-3 gap-1 p-1.5">
          {quickItems.map((item) => {
            const active = item.matches(rest);
            return (
              <Link
                key={item.path}
                href={`${base}${item.path}`}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center rounded-md px-1.5 py-2 text-center text-sm leading-tight font-medium focus-visible:outline-2 focus-visible:outline-accent ${
                  active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-muted hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <details key={rest} className="border-t border-border">
          <summary className="min-h-11 cursor-pointer rounded-b-xl px-3 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent">
            More sections
            {!quickItems.some((item) => item.matches(rest)) && <span className="ml-2 text-xs font-normal text-muted">{section}</span>}
          </summary>
          <div className="border-t border-border p-2">{navigation(true)}</div>
        </details>
      </div>
      <div className="hidden rounded-xl border border-border bg-surface p-2 md:block">{navigation(false)}</div>
    </aside>
  );
}
