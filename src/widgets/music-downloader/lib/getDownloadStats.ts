import type { DownloadItem } from "@/entities/track/api/downloader";
export function getDownloadStats(items: DownloadItem[]) {
  return items.reduce(
    (counts, item) => {
      if (item.status === "ready") counts.ready++;
      if (item.status === "failed") counts.failed++;
      if (item.status === "saved") counts.saved++;
      if (!["queued", "downloading", "processing"].includes(item.status))
        counts.finished++;
      return counts;
    },
    { ready: 0, failed: 0, saved: 0, finished: 0 },
  );
}
