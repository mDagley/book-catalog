export async function register() {
  // Only run in the actual Node.js server process — instrumentation.ts is
  // also loaded for the Edge runtime, where node-cron (and the sync modules'
  // use of Node's fs/net-backed fetch through Prisma) doesn't apply.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Decor pictures saved before issue #130 keep their see-through margins
  // until cut once here; pictures saved since are cut when saved.
  void import("@/lib/decorAssets")
    .then(({ trimStoredDecorPictures }) => trimStoredDecorPictures())
    .then((changed) => {
      if (changed > 0) console.log(`Trimmed the see-through edges of ${changed} decor pictures`);
    })
    .catch((error) => console.error("Trimming decor pictures failed:", error));

  // Spine photos saved before uploads cut off their see-through edges keep
  // them until cut once here, so the book's color doesn't show around them.
  void import("@/lib/spineImages")
    .then(({ trimSavedSpinePhotos }) => trimSavedSpinePhotos())
    .then(({ trimmed }) => {
      if (trimmed > 0) console.log(`Trimmed the see-through edges of ${trimmed} spine photos`);
    })
    .catch((error) => console.error("Trimming spine photos failed:", error));

  // Ebook and audiobook covers picked by hand before they were marked as
  // such (issue #176) are found once at start, before the edit page, the
  // Missing covers page or a print cover lookup relies on the mark.
  void import("@/lib/coverHand")
    .then(({ ensureHandPickedCoversMarked }) => ensureHandPickedCoversMarked())
    .then((marked) => {
      if (marked > 0) console.log(`Marked ${marked} ebook and audiobook covers as picked by hand`);
    })
    .catch((error) => console.error("Marking hand-picked covers failed:", error));

  const cron = await import("node-cron");
  const { syncAbsCache } = await import("@/lib/absSync");
  const { fetchMissingTbrCovers } = await import("@/lib/tbrCovers");
  const { fetchMissingCatalogCovers, CATALOG_JOB_DEADLINE_MS } = await import("@/lib/catalogCovers");
  const { findRetailerMatches, scrapePrices, getPriceDrops } = await import("@/lib/priceTracking");
  const { sendPriceDropDigest } = await import("@/lib/emailDigest");
  const { tryAcquirePriceTrackingLock, releasePriceTrackingLock } = await import(
    "@/lib/priceTrackingLock"
  );

  // A single cron job running the ABS sync and TBR cover fetch in turn, every 30
  // minutes -- within the design spec's "every 30-60 minutes" range. This
  // used to be two separate cron.schedule() calls on offset expressions,
  // but an offset only reduces the chance of overlap, it doesn't prevent
  // it (e.g. a slow ABS sync run can still still be in progress when the
  // next job's start time arrives). Running everything inside one
  // scheduled task with { noOverlap: true } makes concurrent execution of
  // these syncs structurally impossible rather than merely unlikely --
  // this matters because running them concurrently on the
  // resource-constrained production VPS previously starved the DB
  // connection pool badly enough to fail a transaction outright with
  // Prisma P2028 ("Unable to start a transaction in the given time").
  cron.schedule(
    "*/30 * * * *",
    async () => {
      const jobStartedAt = Date.now();
      const absUrl = process.env.ABS_URL;
      const absToken = process.env.ABS_TOKEN;
      if (!absUrl || !absToken) {
        console.error("Skipping scheduled ABS sync: ABS_URL/ABS_TOKEN not set");
      } else {
        try {
          const result = await syncAbsCache(absUrl, absToken);
          console.log(`Scheduled ABS sync: ${result.synced} items synced`);
        } catch (error) {
          console.error("Scheduled ABS sync failed:", error);
        }
      }

      // Used to run inside the Goodreads sync, which was removed when
      // Goodreads retired its shelf feeds in October 2026.
      try {
        await fetchMissingTbrCovers();
      } catch (error) {
        console.error("Scheduled TBR cover fetch failed:", error);
      }

      // Catalog books with print copies, an ISBN and no cover (issue #80).
      try {
        // Measured from the start of this whole job, so the catalog lookups
        // never push it into the next 30-minute tick.
        await fetchMissingCatalogCovers(jobStartedAt + CATALOG_JOB_DEADLINE_MS);
      } catch (error) {
        console.error("Scheduled catalog cover fetch failed:", error);
      }
    },
    { noOverlap: true },
  );

  console.log("Registered ABS sync cron job (every 30 minutes)");

  // Separate daily job (not folded into the 30-minute job above) so a slow
  // or failing retailer scrape can never delay or block the ABS
  // sync, and vice versa -- same reasoning that already justifies
  // { noOverlap: true } on the job above, applied across jobs instead of
  // within one.
  //
  // Also guarded by priceTrackingLock, shared with the manual "Run price
  // check" route (src/app/api/tbr/run-price-tracking) -- node-cron's own
  // { noOverlap: true } only prevents THIS job from overlapping itself, not
  // a manual click firing while this scheduled run is still in progress.
  cron.schedule(
    "0 6 * * *",
    async () => {
      if (!tryAcquirePriceTrackingLock()) {
        console.log("Skipping scheduled price-tracking run: a run is already in progress");
        return;
      }
      try {
        try {
          await findRetailerMatches();
        } catch (error) {
          console.error("Retailer matching failed:", error);
        }
        try {
          await scrapePrices();
        } catch (error) {
          console.error("Price scraping failed:", error);
        }
        try {
          const drops = await getPriceDrops();
          await sendPriceDropDigest(drops);
          if (drops.length > 0) {
            console.log(`Price-drop digest sent: ${drops.length} drop(s)`);
          }
        } catch (error) {
          console.error("Price-drop digest failed:", error);
        }
      } finally {
        releasePriceTrackingLock();
      }
    },
    { noOverlap: true },
  );

  console.log("Registered daily TBR price-tracking cron job (06:00)");
}
