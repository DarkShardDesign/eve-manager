import { setImmediate } from "node:timers";
import { NextRequest } from "next/server";
import {
  startSuggestionsJob,
  updateSuggestionsJobProgress,
} from "@/lib/industry-suggestions-job";
import type { IndustrySuggestionsJobOptions } from "@/lib/industry-suggestions-job";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type StartBody = {
  characterId?: number;
  buyHubStationId?: number;
  sellHubStationId?: number;
  includeBpc?: boolean | number | string;
  minSoldVolume30d?: number;
  minSellVolume?: number;
  limit?: number;
};

function stubOptionsFromBody(body: StartBody): IndustrySuggestionsJobOptions {
  const buyHub = Number(body.buyHubStationId);
  const sellHub = Number(body.sellHubStationId);
  const minSoldVolume30d = Number(body.minSoldVolume30d ?? body.minSellVolume ?? 1);
  const limit = Number(body.limit ?? 50);
  return {
    characterId: 1,
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    includeBpc: body.includeBpc !== false && body.includeBpc !== 0 && body.includeBpc !== "0",
    minSoldVolume30d: Number.isFinite(minSoldVolume30d) ? minSoldVolume30d : 1,
    limit: Number.isFinite(limit) ? limit : 50,
  };
}

/** Returns jobId immediately; heavy imports run in a dynamic module after respond. */
export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as StartBody;
  const { jobId, alreadyRunning } = startSuggestionsJob(stubOptionsFromBody(body));

  if (!alreadyRunning) {
    setImmediate(() => {
      updateSuggestionsJobProgress(jobId, {
        phase: "prepare",
        done: 0,
        total: 1,
        label: "Loading rank engine…",
      });
      void import("@/lib/industry-suggestions-run")
        .then((mod) => mod.runSuggestionsRankJob(jobId, body))
        .catch((e) => {
          void import("@/lib/industry-suggestions-job").then(({ failSuggestionsJob }) =>
            failSuggestionsJob(jobId, e instanceof Error ? e.message : String(e)),
          );
        });
    });
  }

  return Response.json(
    { jobId, alreadyRunning },
    { headers: { "Cache-Control": "no-store" } },
  );
});