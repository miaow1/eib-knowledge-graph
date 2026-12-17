"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Presentation shared with the original knowledge-graph prediction view. */
export function PredictionViewShell({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("flex h-full flex-col overflow-hidden bg-background", className)} />;
}

export function PredictionMetadataStrip({
  className, hideOnShort = true, ...props
}: ComponentProps<"div"> & { hideOnShort?: boolean }) {
  return <div {...props} className={cn(
    "flex shrink-0 items-center justify-between border-b border-border px-6 py-2 font-mono text-[10px] text-muted-foreground",
    hideOnShort && "short:hidden", className,
  )} />;
}

export function PredictionToolbar({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("shrink-0 border-b border-border/60 px-6 py-2", className)} />;
}

export function PredictionDisclosureButton({
  collapsed, children, className, ...props
}: ComponentProps<"button"> & { collapsed: boolean }) {
  return (
    <button {...props} type="button" aria-expanded={!collapsed} className={cn(
      "flex w-full shrink-0 items-center gap-2 border-b border-border/60 px-6 py-2 text-left text-[11px] font-medium text-foreground transition hover:bg-accent/30",
      className,
    )}>
      {collapsed
        ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      {children}
    </button>
  );
}

export function PredictionMetricsPanel({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("shrink-0 border-b border-border/60 bg-muted/20 px-6 py-3", className)} />;
}

export function PredictionResultsViewport({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("flex min-h-0 flex-1 flex-col overflow-x-auto", className)} />;
}

/** Preserve the original prediction view's saved preference and narrow/short default. */
export function usePredictionMetricsCollapsed(storageKey: string) {
  const [collapsed, setCollapsed] = useState(true);
  useEffect(() => {
    const stored = window.localStorage.getItem(storageKey);
    if (stored !== null) {
      setCollapsed(stored === "1");
    } else {
      setCollapsed(!window.matchMedia("(min-width: 768px) and (min-height: 481px)").matches);
    }
  }, [storageKey]);
  const toggle = () => {
    setCollapsed((value) => {
      window.localStorage.setItem(storageKey, value ? "0" : "1");
      return !value;
    });
  };
  return [collapsed, toggle] as const;
}
