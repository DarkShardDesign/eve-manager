import type { Metadata } from "next";
import { IndustryPage } from "@/components/industry-page";

export const metadata: Metadata = { title: "Industry" };
export const dynamic = "force-dynamic";

export default function IndustryRoute() {
  return <IndustryPage />;
}