import type { Metadata } from "next";
import { CorporationSheet } from "@/components/corporation-sheet";

export const metadata: Metadata = { title: "Corporations" };

export default function CorporationsPage() {
  return <CorporationSheet />;
}