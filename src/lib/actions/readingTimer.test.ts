import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { stopReadingTimer } from "@/lib/actions/readingTimer";
import { getRunningTimer, startTimer } from "@/lib/readingTimer";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const PREFIX = "Reading Timer Action Fixture";

async function cleanUp() {
  await prisma.readingSession.deleteMany({ where: { endedAt: null } });
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  vi.mocked(redirect).mockClear();
}

beforeEach(cleanUp);
afterEach(cleanUp);

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}

describe("stopReadingTimer", () => {
  it("stops the timer and saves the session format's progress", async () => {
    const e = await prisma.readingEntry.create({ data: { title: `${PREFIX} A`, status: "READING" } });
    const { id } = (await startTimer(e.id, "AUDIOBOOK", "UTC")) as { id: string };
    // The form's format is ignored: progress goes to the session's format.
    await stopReadingTimer(
      e.id,
      {},
      form({
        sessionId: id,
        timeRead: "40m",
        format: "PRINT",
        unit: "MINUTES",
        position: "3:10",
        total: "9:00",
      }),
    );
    expect(redirect).toHaveBeenCalledWith(`/reading/${e.id}?saved=timer-stopped-progress`);
    expect(await getRunningTimer()).toBeNull();
    const progress = await prisma.readingProgress.findMany({ where: { entryId: e.id } });
    expect(progress).toEqual([expect.objectContaining({ format: "AUDIOBOOK", position: 190, total: 540 })]);
    const session = await prisma.readingSession.findFirstOrThrow({ where: { entryId: e.id } });
    expect(session.seconds).toBe(40 * 60);
  });

  it("leaves progress alone when how far you are is blank", async () => {
    const e = await prisma.readingEntry.create({ data: { title: `${PREFIX} B`, status: "READING" } });
    const { id } = (await startTimer(e.id, "PRINT", "UTC")) as { id: string };
    await stopReadingTimer(
      e.id,
      {},
      form({ sessionId: id, timeRead: "", format: "PRINT", unit: "PAGES", position: "", total: "300" }),
    );
    expect(redirect).toHaveBeenCalledWith(`/reading/${e.id}?saved=timer-stopped`);
    expect(await prisma.readingProgress.count({ where: { entryId: e.id } })).toBe(0);
  });

  it("keeps the timer running when the progress has a mistake", async () => {
    const e = await prisma.readingEntry.create({ data: { title: `${PREFIX} C`, status: "READING" } });
    const { id } = (await startTimer(e.id, "PRINT", "UTC")) as { id: string };
    const state = await stopReadingTimer(
      e.id,
      {},
      form({ sessionId: id, timeRead: "20m", format: "PRINT", unit: "PAGES", position: "400", total: "300" }),
    );
    expect(state.error).toBe("Page can't be past the page count");
    expect(state.timeRead).toBe("20m");
    expect(redirect).not.toHaveBeenCalled();
    expect(await getRunningTimer()).not.toBeNull();
  });

  it("never stops a newer timer from a stop form left open on an earlier one", async () => {
    const e = await prisma.readingEntry.create({ data: { title: `${PREFIX} D`, status: "READING" } });
    const first = (await startTimer(e.id, "PRINT", "UTC")) as { id: string };
    await prisma.readingSession.update({
      where: { id: first.id },
      data: { endedAt: new Date(), seconds: 60 },
    });
    const second = (await startTimer(e.id, "PRINT", "UTC")) as { id: string };
    const state = await stopReadingTimer(
      e.id,
      {},
      form({ sessionId: first.id, timeRead: "", format: "PRINT", unit: "PAGES", position: "12", total: "" }),
    );
    expect(state.error).toMatch(/already stopped/);
    expect((await getRunningTimer())?.id).toBe(second.id);
    expect(await prisma.readingProgress.count({ where: { entryId: e.id } })).toBe(0);
  });
});
