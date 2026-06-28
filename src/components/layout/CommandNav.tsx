"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { LayoutDashboard, Route, Play, History, Radar, Radio } from "lucide-react";
import { cn } from "@/lib/utils";

// Agent management is unified into the Dashboard drone view; there is no
// separate Command tab. /command redirects to the Dashboard for old links.
// `label` (when set) bypasses i18n for tabs without a translation key yet.
const tabs: { icon: typeof LayoutDashboard; labelKey: string; href: string; label?: string }[] = [
  { icon: LayoutDashboard, labelKey: "dashboard", href: "/" },
  { icon: Route, labelKey: "plan", href: "/plan" },
  { icon: Play, labelKey: "simulate", href: "/simulate" },
  { icon: History, labelKey: "history", href: "/flight-logs" },
  { icon: Radar, labelKey: "radar", href: "/banshee", label: "Radar" },
  { icon: Radio, labelKey: "sdr", href: "/sdr", label: "SDR" },
];

export function CommandNav() {
  const pathname = usePathname();
  const t = useTranslations("nav");

  function isActive(href: string): boolean {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  }

  return (
    <nav className="flex items-stretch gap-1 h-full">
      {tabs.map(({ icon: Icon, labelKey, href, label }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-1.5 px-3 text-xs font-medium transition-colors -mb-px border-b-2",
              active
                ? "text-accent-primary border-accent-primary"
                : "text-text-secondary hover:text-text-primary border-transparent"
            )}
          >
            <Icon size={14} />
            {label ?? t(labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
