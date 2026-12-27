"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import {
  addReadingSession,
  deleteReadingSession,
  discardTimer,
  getRunningTimer,
  startTimer,
  stopTimer,
  TIMER_GONE_ERROR,
} from "@/lib/readingTimer";
import { prisma } from "@/lib/prisma";
import { saveFormatProgress } from "@/lib/formatProgress";
import { parseProgressInput, type ProgressInput } from "@/lib/formatProgressFields";

// Form actions for the reading timer and sessions (issue #110). Every one
// ends in a redirect with a ?saved= code (see SavedNotice).

function revalidateTimerPages(entryId?: string) {
  revalidatePath("/reading");
  revalidatePath("/reading/days");
  if (entryId) revalidatePath(`/reading/${entryId}`);
}

export async function startReadingTimer(entryId: string, formData: FormData): Promise<void> {
  const result = await startTimer(
    entryId,
    stringField(formData, "format"),
    stringField(formData, "timeZone"),
  );
  if ("error" in result) {
    const running = await getRunningTimer();
    redirect(`/reading/${entryId}?saved=${running ? "timer-already-running" : "timer-not-started"}`);
  }
  revalidateTimerPages(entryId);
  redirect(`/reading/${entryId}?saved=timer-started`);
}

export interface StopTimerFormState {
  error?: string;
  timeRead?: string;
  progress?: ProgressInput;
}

// The stop form: saves the time read and, when "how far you are" is filled
// in, the session format's progress too. Progress is checked before the
// timer stops, so a mistake in it leaves the timer running to fix and retry.
export async function stopReadingTimer(
  entryId: string,
  _prev: StopTimerFormState,
  formData: FormData,
): Promise<StopTimerFormState> {
  const sessionId = stringField(formData, "sessionId");
  const timeRead = stringField(formData, "timeRead");
  const progress: ProgressInput = {
    format: stringField(formData, "format"),
    unit: stringField(formData, "unit"),
    position: stringField(formData, "position"),
    total: stringField(formData, "total"),
  };
  const withProgress = progress.position.trim() !== "";
  if (withProgress) {
    // Progress is always for the running session's own format, whatever the
    // form sent.
    const running = sessionId
      ? await prisma.readingSession.findFirst({
          where: { id: sessionId, endedAt: null },
          select: { format: true },
        })
      : null;
    if (!running) return { error: TIMER_GONE_ERROR, timeRead, progress };
    const parsed = parseProgressInput({ ...progress, format: running.format });
    if ("error" in parsed) return { error: parsed.error, timeRead, progress };
  }

  const stopped = await stopTimer(sessionId, timeRead);
  if ("error" in stopped) return { error: stopped.error, timeRead, progress };

  let code = "timer-stopped";
  if (withProgress) {
    const saved = await saveFormatProgress(stopped.entryId, { ...progress, format: stopped.format });
    code = "error" in saved ? "timer-stopped-progress-not-saved" : "timer-stopped-progress";
  }
  revalidateTimerPages(stopped.entryId);
  redirect(`/reading/${stopped.entryId || entryId}?saved=${code}`);
}

export async function discardReadingTimer(entryId: string, formData: FormData): Promise<void> {
  const discarded = await discardTimer(stringField(formData, "sessionId"));
  revalidateTimerPages(entryId);
  redirect(`/reading/${entryId}?saved=${discarded ? "timer-discarded" : "timer-not-running"}`);
}

export interface AddSessionFormState {
  error?: string;
  values?: { format: string; day: string; timeRead: string };
}

export async function addReadingSessionAction(
  entryId: string,
  _prev: AddSessionFormState,
  formData: FormData,
): Promise<AddSessionFormState> {
  const values = {
    format: stringField(formData, "format"),
    day: stringField(formData, "day"),
    timeRead: stringField(formData, "timeRead"),
  };
  const result = await addReadingSession(entryId, { ...values, timeZone: stringField(formData, "timeZone") });
  if ("error" in result) return { error: result.error, values };
  revalidateTimerPages(entryId);
  redirect(`/reading/${entryId}?saved=session-added`);
}

export async function removeReadingSession(
  entryId: string,
  sessionId: string,
  _formData: FormData,
): Promise<void> {
  const removed = await deleteReadingSession(entryId, sessionId);
  revalidateTimerPages(entryId);
  redirect(`/reading/${entryId}?saved=${removed ? "session-removed" : "session-not-found"}`);
}
