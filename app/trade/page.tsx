import type { Metadata } from "next";
import { TradePage } from "@/components/trade-page";

export const metadata: Metadata = { title: "Trade" };
export const dynamic = "force-dynamic";

export default function TradeRoute() {
  return <TradePage />;
}