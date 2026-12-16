"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { DirectoryEntry } from "@/lib/client-directory";

// Let a business name like "Example Studio" match example-studio.com.
function searchable(value: string) {
  return value.toLowerCase().replace(/[\s.-]+/g, "");
}

function ClientList({ title, clients }: { title: string; clients: DirectoryEntry[] }) {
  if (!clients.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-white/70">{title}</h3>
      <ul className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.03]">
        {clients.map(({ id, name, email, siteName }) => {
          const label = siteName || name || email || id;
          const detail = [name, email].filter((value) => value && value !== label).join(" · ");
          return (
            <li key={id}>
              <Link
                href={`/account?viewAs=${encodeURIComponent(id)}`}
                prefetch={false}
                className="flex items-center justify-between gap-3 rounded-lg px-4 py-3 transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-white motion-reduce:transition-none"
              >
                <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                  <p className="text-sm font-medium text-white">{label}</p>
                  {detail && <p className="text-sm text-white/65">{detail}</p>}
                </div>
                <span className="shrink-0 text-sm text-white/70">View <span aria-hidden="true">→</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AdminSites() {
  const [clients, setClients] = useState<DirectoryEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/api/admin/clients", { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!Array.isArray(data.clients)) throw new Error();
        if (!controller.signal.aborted) setClients(data.clients);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [attempt]);

  const search = searchable(query);
  const matches = clients?.filter(({ name, email, siteName, siteUrl, repo }) =>
    !search || [name, email, siteName, siteUrl, repo].some((value) => value && searchable(value).includes(search)),
  );

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-semibold text-white">Clients</h2>
      {error ? (
        <div role="alert" className="text-sm text-white/70">
          Couldn’t load clients.{" "}
          <button type="button" className="underline" onClick={() => {
            setError(false);
            setAttempt((n) => n + 1);
          }}>Try again</button>
        </div>
      ) : !clients ? (
        <p role="status" className="text-sm text-white/60">Loading clients…</p>
      ) : clients.length === 0 ? (
        <p className="text-sm text-white/60">No client accounts yet.</p>
      ) : (
        <>
          <label className="flex items-center gap-2 rounded-lg border border-white/20 px-3 focus-within:border-white/70">
            <Search aria-hidden="true" className="size-4 shrink-0 text-white/60" />
            <input
              type="search"
              aria-label="Search clients by name, email or site"
              placeholder="Name, email or site"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-11 w-full min-w-0 bg-transparent text-base text-white outline-none placeholder:text-white/55 sm:text-sm"
            />
          </label>
          {!matches?.length ? (
            <p role="status" className="text-sm text-white/60">No matching clients.</p>
          ) : (
            <>
              <ClientList title="Linked sites" clients={matches.filter((entry) => entry.siteName)} />
              <ClientList title="Accounts without a site" clients={matches.filter((entry) => !entry.siteName)} />
            </>
          )}
        </>
      )}
    </div>
  );
}
