"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A draggable 4-month "window" on the timeline for the Predictions tab.
 * Renders as amber (training) + emerald (prediction) blocks side-by-side.
 * The whole block is the interaction — no separate thumbs. Click anywhere
 * on the track to snap the window; drag the block to slide it; arrow keys
 * for one-month nudges. The block size is fixed by `trainingWindow + 1`
 * (the GAT's rolling-window setup); it can't be resized because the
 * model's setup can't be resized.
 */
export function WindowScrubber({
  total,
  values,
  trainingWindow = 0,
  selectedIdx,
  onChange,
  mode = "prediction",
}: {
  total: number;
  values: string[];
  trainingWindow?: number;
  selectedIdx: number | null;
  onChange: (idx: number) => void;
  /** Daily mode uses the same track without a rolling prefix or resize. */
  mode?: "prediction" | "date";
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{ startX: number; startIdx: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // KG prediction needs a prior period; saved daily forecasts may select index 0.
  const minimumIndex = Math.min(total - 1, mode === "prediction" ? 1 : 0);
  const clampPred = useCallback(
    (idx: number) => Math.min(total - 1, Math.max(minimumIndex, Math.round(idx))),
    [minimumIndex, total]
  );

  const hasSelection = selectedIdx !== null;
  const predIdx = clampPred(selectedIdx ?? minimumIndex);
  const trainStartIdx = Math.max(0, predIdx - (mode === "prediction" ? trainingWindow : 0));
  const trainEndIdx = predIdx - 1;

  // Cell model (matches the KG scrubber and the tick row): month i owns
  // [i, i+1)/total of the track. Amber covers the training months' cells;
  // emerald covers the prediction month's full cell.
  const cellW = 100 / total;
  const trainStartPct = trainStartIdx * cellW;
  const trainEndPct = (trainEndIdx + 1) * cellW;
  const predEndPct = (predIdx + 1) * cellW;

  const idxFromClientX = useCallback(
    (clientX: number): number => {
      const el = trackRef.current;
      if (!el) return predIdx;
      const rect = el.getBoundingClientRect();
      const ratio = (clientX - rect.left) / rect.width;
      // Anywhere on the track → pred month whose cell was clicked (not
      // window centre; matches "click to jump prediction month here").
      return clampPred(Math.floor(ratio * total));
    },
    [clampPred, predIdx, total]
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (mode === "date") e.currentTarget.focus();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    // Keep the original KG drag anchoring; daily clicks continue from the clicked date.
    const target = e.target as HTMLElement;
    const clickedIdx = target.closest("[data-scrub-block]") ? predIdx : idxFromClientX(e.clientX);
    dragStateRef.current = { startX: e.clientX, startIdx: mode === "date" ? clickedIdx : predIdx };
    setIsDragging(true);
    if (!target.closest("[data-scrub-block]")) onChange(clickedIdx);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state) return;
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const deltaMonths = Math.round(
      ((e.clientX - state.startX) / rect.width) * total
    );
    const nextIdx = clampPred(state.startIdx + deltaMonths);
    if (nextIdx !== predIdx) onChange(nextIdx);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStateRef.current = null;
    setIsDragging(false);
    const target = e.target as HTMLElement;
    if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (mode === "date" && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      onChange(e.key === "Home" ? 0 : total - 1);
    } else if (!hasSelection && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      onChange(minimumIndex);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onChange(clampPred(predIdx - 1));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onChange(clampPred(predIdx + 1));
    }
  };

  useEffect(() => {
    // Clear any lingering dragging state on unmount.
    return () => {
      dragStateRef.current = null;
    };
  }, []);

  const trainMo = values[trainStartIdx];
  const trainEndMo = values[Math.max(trainStartIdx, trainEndIdx)];
  const predMo = values[predIdx];

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={mode === "date"
        ? "Saved signal date. Use arrow keys, Home, End or drag to browse fixed test results; no model refit."
        : `Saved prediction period ${predMo}; configured input window ${trainMo} through ${trainEndMo}. Exact fit dates are unrecorded. Use arrow keys or drag to browse saved periods; no model refit.`}
      aria-valuemin={minimumIndex}
      aria-valuemax={total - 1}
      aria-valuenow={predIdx}
      aria-valuetext={hasSelection ? predMo : "No saved date selected; use arrows, Home or End to select one."}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className={cn(
        "relative h-5 w-full overflow-hidden rounded-full border border-border bg-muted/40 outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring",
        isDragging ? "cursor-grabbing" : "cursor-pointer"
      )}
      style={{ touchAction: "none" }}
    >
      {/* Training block (amber) belongs only to the original KG window. */}
      {mode === "prediction" && <div
        data-scrub-block
        className={cn(
          "absolute top-0 h-full rounded-l-full border-y border-l border-amber-600/60 bg-amber-500/35 dark:border-amber-500/60 dark:bg-amber-400/25",
          isDragging ? "cursor-grabbing" : "cursor-grab"
        )}
        style={{
          left: `${trainStartPct}%`,
          width: `${Math.max(0, trainEndPct - trainStartPct)}%`,
        }}
      />}
      {/* The same selection block also anchors a single saved daily date. */}
      {hasSelection && <div
        data-scrub-block
        className={cn(
          "absolute top-0 h-full border-y-2 border-r-2 border-emerald-700 bg-emerald-500/50 dark:border-emerald-400 dark:bg-emerald-400/40",
          mode === "date" ? "rounded-full border-l-2" : "rounded-r-full",
          isDragging ? "cursor-grabbing" : "cursor-grab"
        )}
        style={{
          left: `${trainEndPct}%`,
          width: `${Math.max(1.5, predEndPct - trainEndPct)}%`,
        }}
      />}
    </div>
  );
}


/**
 * The knowledge-graph timeline scrubber — same interaction model as the
 * Predictions WindowScrubber but neutral-colored and resizable. The
 * selected range renders as a visible block whose edges land exactly on
 * month ticks. Drag the middle to slide the whole window (span
 * preserved); drag either edge handle to resize; click the empty track
 * to jump the window there; arrow keys nudge by one month.
 */
export function RangeScrubber({
  total,
  values,
  fromIdx,
  toIdx,
  onChange,
}: {
  total: number;
  values: string[];
  fromIdx: number;
  toIdx: number;
  onChange: (from: number, to: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: "move" | "left" | "right";
    startX: number;
    startFrom: number;
    startTo: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // While move-dragging, the block follows the pointer continuously (this
  // holds its live left edge in %); the emitted month range still snaps.
  // Null when idle → block sits exactly on its cells.
  const [liveLeftPct, setLiveLeftPct] = useState<number | null>(null);

  // Cell model — month i owns [i, i+1) / total of the track, so a 1-month
  // window renders one full cell wide instead of collapsing to a point.
  const cellW = 100 / total;
  const span = toIdx - fromIdx; // in cells minus one; block covers span+1 cells
  const clampFrom = (i: number) =>
    Math.min(total - 1 - span, Math.max(0, i));

  const monthFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return fromIdx;
    const rect = el.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.min(total - 1, Math.max(0, Math.floor(ratio * total)));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const target = e.target as HTMLElement;
    const mode: "move" | "left" | "right" = target.closest(
      "[data-handle='left']"
    )
      ? "left"
      : target.closest("[data-handle='right']")
        ? "right"
        : "move";
    let from = fromIdx;
    let to = toIdx;
    // Click on empty track: centre the window on the clicked month first,
    // then the same gesture keeps dragging it.
    if (mode === "move" && !target.closest("[data-scrub-block]")) {
      from = clampFrom(monthFromClientX(e.clientX) - Math.round(span / 2));
      to = from + span;
      onChange(from, to);
    }
    dragRef.current = { mode, startX: e.clientX, startFrom: from, startTo: to };
    setIsDragging(true);
    if (mode === "move") setLiveLeftPct(from * cellW);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = trackRef.current;
    if (!st || !el) return;
    const rect = el.getBoundingClientRect();
    const deltaPct = ((e.clientX - st.startX) / rect.width) * 100;

    if (st.mode === "left") {
      const nextFrom = Math.min(
        st.startTo,
        Math.max(0, Math.round(st.startFrom + deltaPct / cellW))
      );
      if (nextFrom !== fromIdx) onChange(nextFrom, toIdx);
      return;
    }
    if (st.mode === "right") {
      const nextTo = Math.max(
        st.startFrom,
        Math.min(total - 1, Math.round(st.startTo + deltaPct / cellW))
      );
      if (nextTo !== toIdx) onChange(fromIdx, nextTo);
      return;
    }
    // Move: block glides with the pointer; the selection snaps to whichever
    // cells the block mostly covers.
    const startSpan = st.startTo - st.startFrom;
    const maxLeft = (total - startSpan - 1) * cellW;
    const rawLeft = Math.min(
      maxLeft,
      Math.max(0, st.startFrom * cellW + deltaPct)
    );
    setLiveLeftPct(rawLeft);
    const nextFrom = clampFrom(Math.round(rawLeft / cellW));
    if (nextFrom !== fromIdx) onChange(nextFrom, nextFrom + startSpan);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    setIsDragging(false);
    setLiveLeftPct(null); // snap the block back onto its cells
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const nextFrom = fromIdx + step;
    const nextTo = toIdx + step;
    if (nextFrom < 0 || nextTo > total - 1) return;
    onChange(nextFrom, nextTo);
  };

  const leftPct = liveLeftPct ?? fromIdx * cellW;
  const widthPct = (span + 1) * cellW;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={`Selected month range, ${values[fromIdx]} through ${values[toIdx]}. Drag the block to slide, drag its edges to resize, arrow keys to nudge.`}
      aria-valuemin={0}
      aria-valuemax={total - 1}
      aria-valuenow={fromIdx}
      aria-valuetext={`${values[fromIdx]} – ${values[toIdx]}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onKeyDown={onKeyDown}
      className={cn(
        "relative h-5 w-full overflow-hidden rounded-full border border-border bg-muted/40 outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring",
        isDragging ? "cursor-grabbing" : "cursor-pointer"
      )}
      style={{ touchAction: "none" }}
    >
      {/* Selected-range block — neutral counterpart of the predictions
          window. Edges land exactly on month ticks. */}
      <div
        data-scrub-block
        className={cn(
          "absolute top-0 h-full rounded-full border border-foreground/40 bg-foreground/15",
          isDragging
            ? "cursor-grabbing"
            : "cursor-grab transition-[left,width] duration-150 ease-out"
        )}
        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
      >
        {/* Resize handles — invisible edge zones (the ew-resize cursor is
            the affordance; visible grip bars read as misaligned ticks) */}
        <div
          data-handle="left"
          className="absolute left-0 top-0 h-full w-3.5 cursor-ew-resize"
        />
        <div
          data-handle="right"
          className="absolute right-0 top-0 h-full w-3.5 cursor-ew-resize"
        />
      </div>
    </div>
  );
}
