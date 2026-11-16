import { randomUUID } from "crypto";
import type { IndustrySuggestionsPayload } from "./industry-shared";

/** Kept here so the start API route does not import the heavy rank pipeline. */
export type IndustrySuggestionsJobOptions = {
  characterId: number;
  buyHubStationId: number | null;
  sellHubStationId: number | null;
  includeBpc: boolean;
  minSoldVolume30d: number;
  limit: number;
};

export type IndustrySuggestionsProgress = {
  phase: "prepare" | "rank";
  done: number;
  total: number;
  label?: string;
};

export type SuggestionsJobStatus = "running" | "done" | "error";

export type SuggestionsJobSnapshot = {
  jobId: string;
  status: SuggestionsJobStatus;
  progress: IndustrySuggestionsProgress | null;
  payload: IndustrySuggestionsPayload | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
};

type JobRecord = SuggestionsJobSnapshot & {
  options: IndustrySuggestionsJobOptions;
};

const JOB_TTL_MS = 60 * 60 * 1000;

const g = globalThis as typeof globalThis & { __industrySuggestionJobs?: Map<string, JobRecord> };

function jobs(): Map<string, JobRecord> {
  return (g.__industrySuggestionJobs ??= new Map());
}

function pruneOldJobs() {
  const now = Date.now();
  for (const [id, job] of jobs()) {
    if (now - Date.parse(job.updatedAt) > JOB_TTL_MS) jobs().delete(id);
  }
}

export function findRunningSuggestionsJobId(): string | null {
  for (const job of jobs().values()) {
    if (job.status === "running") return job.jobId;
  }
  return null;
}

export function createSuggestionsJob(options: IndustrySuggestionsJobOptions): string {
  pruneOldJobs();
  const jobId = randomUUID();
  const now = new Date().toISOString();
  jobs().set(jobId, {
    jobId,
    status: "running",
    progress: { phase: "prepare", done: 0, total: 1, label: "Queued on server" },
    payload: null,
    error: null,
    startedAt: now,
    updatedAt: now,
    options,
  });
  return jobId;
}

export function startSuggestionsJob(
  options: IndustrySuggestionsJobOptions,
): { jobId: string; alreadyRunning: boolean } {
  const existing = findRunningSuggestionsJobId();
  if (existing) return { jobId: existing, alreadyRunning: true };
  return { jobId: createSuggestionsJob(options), alreadyRunning: false };
}

export function getSuggestionsJob(jobId: string): SuggestionsJobSnapshot | null {
  const job = jobs().get(jobId);
  if (!job) return null;
  const { options: _options, ...snapshot } = job;
  return snapshot;
}

export function updateSuggestionsJobProgress(jobId: string, progress: IndustrySuggestionsProgress) {
  const job = jobs().get(jobId);
  if (!job || job.status !== "running") return;
  job.progress = progress;
  job.updatedAt = new Date().toISOString();
}

export function finishSuggestionsJob(jobId: string, payload: IndustrySuggestionsPayload) {
  const job = jobs().get(jobId);
  if (!job) return;
  job.status = "done";
  job.payload = payload;
  job.updatedAt = new Date().toISOString();
}

export function failSuggestionsJob(jobId: string, error: string) {
  const job = jobs().get(jobId);
  if (!job) return;
  job.status = "error";
  job.error = error;
  job.updatedAt = new Date().toISOString();
}

export function getSuggestionsJobOptions(jobId: string): IndustrySuggestionsJobOptions | null {
  return jobs().get(jobId)?.options ?? null;
}