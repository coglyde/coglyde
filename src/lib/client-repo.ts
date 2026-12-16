import type { User } from "@clerk/nextjs/server";

// An optional site identifier for the directory and private update emails.
// Never fall back to another client’s repository.
const CONTENT_REPO_KEY = "contentRepo";

export function getClientRepo(user: User | null): string | null {
  const meta = user?.privateMetadata as { contentRepo?: string } | undefined;
  return meta?.[CONTENT_REPO_KEY] ?? null;
}
