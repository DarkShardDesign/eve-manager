import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { summarizePlannedProductionJobs, type PlannedJobInput } from "@/lib/industry-plan";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as {
    jobs?: (PlannedJobInput & { planId?: string })[];
    buyHubStationId?: number;
    sellHubStationId?: number;
    installStationId?: number;
    characterId?: number;
  };
  const fromBody = Number(body.characterId);
  const characterId =
    Number.isFinite(fromBody) && fromBody > 0 ? fromBody : loadActiveCharacter()?.characterId ?? null;
  if (!characterId || !loadCharacter(characterId)) {
    return Response.json({ error: "Select an active character." }, { status: 400 });
  }
  const jobs = Array.isArray(body.jobs) ? body.jobs : [];
  if (!jobs.length) {
    return Response.json({
      materials: [],
      jobLines: [],
      totalMaterialIsk: 0,
      totalWithBrokerIsk: 0,
      totalInstallationIsk: 0,
      totalExpectedProfitIsk: null,
      profitIncomplete: false,
      totalRuns: 0,
      jobsPriced: 0,
      jobsIncomplete: 0,
      multibuyText: "",
    });
  }
  const buyHub = Number(body.buyHubStationId);
  const sellHub = Number(body.sellHubStationId);
  const install = Number(body.installStationId);
  const summary = await summarizePlannedProductionJobs(
    jobs.map((j) => ({
      planId: typeof j.planId === "string" ? j.planId : undefined,
      blueprintTypeId: Number(j.blueprintTypeId),
      runs: Number(j.runs),
      me: Number(j.me),
      te: Number(j.te),
    })),
    Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    characterId,
    Number.isFinite(install) && install > 0 ? install : null,
  );
  return Response.json(summary);
});