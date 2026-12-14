"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { runSync } from "@/lib/syncResponse";

export function RefreshSyncButton() {
  const router = useRouter();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRefresh() {
    setIsRefreshing(true);
    setError(null);

    try {
      // runSync() never throws and reads non-JSON replies (proxy timeout
      // pages, crash pages) as specific errors -- see syncResponse.ts. This
      // also called /api/sync/goodreads until Goodreads retired its shelf
      // feeds in October 2026.
      const abs = await runSync("/api/sync/abs");
      if (abs.kind === "sessionExpired") {
        setError("Your session has expired — please log in again.");
        return;
      }
      if (abs.kind === "failed") {
        setError(`Audiobookshelf: ${abs.message}`);
        return;
      }
      router.refresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <div>
      <Button type="button" variant="secondary" onClick={handleRefresh} disabled={isRefreshing}>
        {isRefreshing ? "Refreshing..." : "Refresh now"}
      </Button>
      {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}
