"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EveSwitcher } from "@/components/eve-switcher";

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const home = path === "/";
  const corporations = path === "/corporations";
  const accounts = path === "/accounts";
  const trade = path === "/trade";
  const industry = path === "/industry";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-[#243044] bg-[#101826] px-4 py-3">
        <h1 className="text-lg font-semibold tracking-wide text-[#f0c75e]">Eve Manager</h1>
        <span className="rounded border border-[#3d6b4f] bg-[#163023] px-2 py-0.5 text-xs uppercase tracking-widest text-[#7dce9a]">
          Tranquility
        </span>
        <nav className="ml-2 flex gap-1">
          <Link href="/" className={tabClass(home)}>
            Character
          </Link>
          <Link href="/corporations" className={tabClass(corporations)}>
            Corporations
          </Link>
          <Link href="/accounts" className={tabClass(accounts)}>
            Accounts
          </Link>
          <Link href="/trade" className={tabClass(trade)}>
            Trade
          </Link>
          <Link href="/industry" className={tabClass(industry)}>
            Industry
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <EveSwitcher />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

function tabClass(active: boolean) {
  return `rounded px-3 py-1 text-sm ${
    active
      ? "bg-[#1e2c40] text-[#f0c75e]"
      : "text-[#8b9bb4] hover:bg-[#151d2b] hover:text-[#e8eef6]"
  }`;
}