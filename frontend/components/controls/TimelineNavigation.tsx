"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { WindowScrubber } from "./TimelineScrubber";

/** The original KG footer frame, shared by month and saved-date controls. */
export function TimelineFrame({
  children, className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("border-t border-border bg-background/80 px-3 pb-3 pt-3 backdrop-blur sm:px-6", className)}>
      {children}
    </div>
  );
}

export interface DailyTimelineNavigationProps {
  /** Available saved signal dates in ascending ISO-date order. */
  dates: string[];
  /** Null when a calendar date has no saved forecast. */
  selectedDate: string | null;
  onChange: (date: string) => void;
  className?: string;
}

/** Browse saved test dates using the original KG fixed-window scrubber. */
export function DailyTimelineNavigation({
  dates, selectedDate, onChange, className,
}: DailyTimelineNavigationProps) {
  const selectedIdx = selectedDate === null ? -1 : dates.indexOf(selectedDate);
  const hasSelection = selectedIdx >= 0;
  const choose = (idx: number) => {
    const date = dates[idx];
    if (date && date !== selectedDate) onChange(date);
  };
  const buttonClass = "rounded-md border border-border bg-muted/40 px-2 py-1 font-mono text-[10px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40 [@media(max-height:650px)]:px-1.5 [@media(max-height:650px)]:py-0.5";

  if (dates.length === 0) {
    return <TimelineFrame className={className}><p className="font-mono text-xs text-muted-foreground">No saved signal dates available.</p></TimelineFrame>;
  }

  return (
    <TimelineFrame className={cn("[@media(max-height:650px)]:pb-1 [@media(max-height:650px)]:pt-1", className)}>
      <div className="mb-2 flex min-h-6 flex-wrap items-start gap-3 gap-y-1 [@media(max-height:650px)]:mb-1 [@media(max-height:650px)]:min-h-0 [@media(max-height:650px)]:flex-nowrap [@media(max-height:650px)]:items-center [@media(max-height:650px)]:gap-1">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-background px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground shadow-sm">
          <span className="font-normal text-muted-foreground [@media(max-height:650px)]:hidden">saved signal date</span>
          {hasSelection ? dates[selectedIdx] : "none selected"}
        </span>
        <div className="ml-auto flex shrink-0 gap-1">
          <button type="button" className={buttonClass} disabled={hasSelection && selectedIdx === 0}
            onClick={() => choose(hasSelection ? selectedIdx - 1 : 0)}>
            {hasSelection ? "Previous date" : "First saved date"}
          </button>
          <button type="button" className={buttonClass} disabled={hasSelection && selectedIdx === dates.length - 1}
            onClick={() => choose(hasSelection ? selectedIdx + 1 : dates.length - 1)}>
            {hasSelection ? "Next date" : "Last saved date"}
          </button>
        </div>
      </div>
      <p className="mb-2 font-mono text-[10px] text-muted-foreground [@media(max-height:650px)]:hidden">Saved test results · fixed split · browse dates without refitting</p>
      <WindowScrubber total={dates.length} values={dates} selectedIdx={hasSelection ? selectedIdx : null}
        mode="date" onChange={choose} />
      <div className="mt-2 flex justify-between font-mono text-[10px] tabular-nums text-muted-foreground [@media(max-height:650px)]:hidden">
        <span>{dates[0]}</span><span>{dates[dates.length - 1]}</span>
      </div>
    </TimelineFrame>
  );
}
