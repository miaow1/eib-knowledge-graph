"use client";

import { useEffect, useMemo, useState } from "react";
import { StockReplayTimeline, type ReplayWindows } from "@/components/StockReplayTimeline";
import { DailyTimelineNavigation } from "@/components/controls/TimelineNavigation";
import {
  PredictionViewShell, PredictionMetadataStrip, PredictionToolbar,
  PredictionDisclosureButton, PredictionMetricsPanel, PredictionResultsViewport,
  usePredictionMetricsCollapsed,
} from "@/components/PredictionPresentation";

type ReplayRow = {
  date: string; ticker: string; labelEnd: string; score: number;
  actualUp: boolean | number; nextReturn: number;
};
type ClassificationMetrics = {
  positiveClass: string; threshold: number; operator: string; sampleCount: number;
  tp: number; fp: number; fn: number; tn: number; precision: number; recall: number;
  alwaysUp: { tp: number; fp: number; fn: number; tn: number; precision: number; recall: number; auc: number; accuracy: number };
};
type Replay = {
  metadata: {
    runId: string; modelId: string; rowCount: number; dateCount: number;
    tickerCount: number; startDate: string; endDate: string; lastOutcomeDate: string;
    score: number; accuracy: number; auc: number; priceLogisticAuc: number;
    constantOutput: boolean; historicalOnly: boolean;
    classificationMetrics: ClassificationMetrics; windows?: ReplayWindows;
    sourceHashes: Record<string, string>; limitations: string[];
  };
  rows: ReplayRow[];
};

function isISODate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value + "T00:00:00Z"))
    && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
}

export function StockDirectionalPanel() {
  const [data, setData] = useState<Replay | null>(null);
  const [error, setError] = useState("");
  const [date, setDate] = useState("");
  const [ticker, setTicker] = useState("all");
  const [metricsCollapsed, toggleMetrics] = usePredictionMetricsCollapsed("eibkg.stockReplay.metrics.collapsed");
  const [provenanceOpen, setProvenanceOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/local-data/stock-directional-replay.json", {
      cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("The local historical replay export is unavailable.");
      const result: Replay = await response.json();
      if (!result.metadata?.historicalOnly || result.metadata.modelId !== "full"
          || !Array.isArray(result.rows) || result.rows.length !== result.metadata.rowCount
          || !result.metadata.classificationMetrics || result.metadata.classificationMetrics.sampleCount !== result.rows.length) {
        throw new Error("The historical replay export failed its identity or row-count check.");
      }
      const { startDate, endDate, windows } = result.metadata;
      if (!isISODate(startDate) || !isISODate(endDate) || startDate > endDate
          || result.rows.length === 0
          || result.rows.some((row) => !isISODate(row.date) || row.date < startDate || row.date > endDate)
          || (windows?.test?.verified && (windows.test.start !== startDate || windows.test.end !== endDate))) {
        throw new Error("The saved rows do not match the declared held-out test period.");
      }
      setData(result);
      setDate(result.metadata.endDate);
    }).catch((reason: Error) => {
      if (reason.name !== "AbortError") setError(reason.message);
    });
    return () => controller.abort();
  }, []);

  const dates = useMemo(() => [...new Set(data?.rows.map((row) => row.date) ?? [])].sort(), [data]);
  const tickers = useMemo(() => [...new Set(data?.rows.map((row) => row.ticker) ?? [])].sort(), [data]);
  const rows = useMemo(() => data?.rows.filter((row) => row.date === date && (ticker === "all" || row.ticker === ticker)) ?? [], [data, date, ticker]);
  const dateIndex = dates.indexOf(date);
  const metadata = data?.metadata;
  const metrics = metadata?.classificationMetrics;
  const testVerified = metadata?.windows?.test?.verified === true;
  const splitLabel = testVerified ? "Held-out test" : "Declared held-out test";
  const percent = (value: number) => (value * 100).toFixed(2) + "%";

  return (
    <PredictionViewShell role="region" aria-labelledby="stock-direction-heading" className="min-h-0">
      <PredictionMetadataStrip hideOnShort={false} className="gap-3 px-3 sm:px-6 [@media(max-height:650px)]:py-1">
        <h2 id="stock-direction-heading" className="shrink-0 font-medium text-foreground">Stock Price Prediction · Up/down</h2>
        <span className="min-w-0 truncate" title={metadata?.runId}>Run: {metadata?.runId ?? "loading saved export"}</span>
      </PredictionMetadataStrip>
      <p role="note" className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] leading-snug sm:px-6 [@media(max-height:650px)]:py-1 [@media(max-height:650px)]:text-[10px]">
        <span className="[@media(max-height:650px)]:hidden"><strong>Historical all-Up replay · no validated signal.</strong>{" "}
          Saved next-session direction, not price levels or live forecasts. Graph-source selection does not change this run.</span>
        <span className="hidden [@media(max-height:650px)]:inline"><strong>Historical all-Up · no validated signal.</strong>{" "}Saved Up/down; not live.</span>
      </p>
      {error ? (
        <p role="alert" className="px-3 py-6 text-xs text-destructive sm:px-6">{error}</p>
      ) : !metadata || !metrics ? (
        <p role="status" className="flex flex-1 items-center justify-center text-xs text-muted-foreground">Loading the original historical test outputs…</p>
      ) : (
        <>
          <StockReplayTimeline windows={metadata.windows} testWindow={{
            verified: testVerified, label: splitLabel, start: metadata.startDate, end: metadata.endDate,
            dateCount: metadata.dateCount, rowCount: metadata.rowCount,
            calendarDays: metadata.windows?.test?.calendarDays ?? Math.round((Date.parse(metadata.endDate) - Date.parse(metadata.startDate)) / 86400000) + 1,
          }} />
          <PredictionToolbar className="px-3 sm:px-6 [@media(max-height:650px)]:py-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs [@media(max-height:650px)]:gap-y-1">
              <div className="contents [@media(max-height:650px)]:grid [@media(max-height:650px)]:w-full [@media(max-height:650px)]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] [@media(max-height:650px)]:gap-x-3">
              <label className="flex min-w-0 items-center gap-2 font-mono text-[10px] text-muted-foreground [@media(max-height:650px)]:gap-1.5">
                <span className="shrink-0 whitespace-nowrap">Signal date</span>
                <input aria-label="Historical signal date" type="date" value={date} min={metadata.startDate} max={metadata.endDate} onChange={(event) => setDate(event.target.value)} className="min-w-0 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition hover:bg-accent focus:outline-none focus:ring-1 focus:ring-ring [@media(max-height:650px)]:py-0.5 [@media(max-height:650px)]:w-full [@media(max-height:650px)]:flex-1" />
              </label>
              <label className="flex min-w-0 items-center gap-2 font-mono text-[10px] text-muted-foreground [@media(max-height:650px)]:gap-1.5">
                <span className="shrink-0 whitespace-nowrap">Stock</span>
                <select aria-label="Stock" value={ticker} onChange={(event) => setTicker(event.target.value)} className="min-w-0 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition hover:bg-accent focus:outline-none focus:ring-1 focus:ring-ring [@media(max-height:650px)]:py-0.5 [@media(max-height:650px)]:w-full [@media(max-height:650px)]:flex-1">
                  <option value="all">All {metadata.tickerCount} stocks</option>
                  {tickers.map((symbol) => <option key={symbol} value={symbol}>{symbol}</option>)}
                </select>
              </label>
              </div>
              <p className="font-mono text-[10px] text-muted-foreground" aria-live="polite">{rows.length} saved rows shown</p>
              <p aria-label="Displayed forecast split" className="font-mono text-[10px] text-muted-foreground sm:ml-auto">Displayed forecast split: <strong className="font-medium text-foreground">{splitLabel}</strong></p>
            </div>
          </PredictionToolbar>
          <section aria-labelledby="all-test-metrics-heading" className="shrink-0">
            <PredictionDisclosureButton collapsed={metricsCollapsed} onClick={toggleMetrics} aria-controls="stock-all-test-metrics" className="px-3 sm:px-6 [@media(max-height:650px)]:py-1">
              <span id="all-test-metrics-heading" className="shrink-0 whitespace-nowrap">All-test metrics</span>
              <span className="min-w-0 truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                AUC {metadata.auc.toFixed(3)} · {metadata.rowCount.toLocaleString("en-US")} matched stock-days · fixed
              </span>
            </PredictionDisclosureButton>
            {!metricsCollapsed && (
              <PredictionMetricsPanel id="stock-all-test-metrics" className="max-h-[28vh] space-y-2 overflow-y-auto px-3 sm:px-6">
                <div className="flex flex-wrap items-stretch gap-2">
                  {[
                    ["ROC AUC", metadata.auc.toFixed(3)],
                    ["Precision · Up", percent(metrics.precision)],
                    ["Recall · Up", percent(metrics.recall)],
                    ["Accuracy", percent(metadata.accuracy)],
                    ["Held-out stock-days", metadata.rowCount.toLocaleString("en-US")],
                    ["Price-only logistic AUC", metadata.priceLogisticAuc.toFixed(3)],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-[6.5rem] rounded-lg border border-border bg-background px-4 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
                      <p className="text-2xl font-semibold leading-tight tabular-nums text-foreground">{value}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">Positive class: {metrics.positiveClass}. Predict Up when score {metrics.operator} {metrics.threshold}. All-test metrics use the entire held-out set; date and stock selection do not recompute them. The price-only comparator is a separate logistic model.</p>
                <p className="font-mono text-[11px]" aria-label="All-test confusion counts">TP {metrics.tp.toLocaleString("en-US")} · FP {metrics.fp.toLocaleString("en-US")} · FN {metrics.fn.toLocaleString("en-US")} · TN {metrics.tn.toLocaleString("en-US")}</p>
                <p className="text-[11px] leading-relaxed text-muted-foreground"><strong className="font-medium text-foreground">Why recall is 100%:</strong> every saved graph-model call is Up, including every observed Flat/down day. Its predictions and counts match always-Up: precision {percent(metrics.alwaysUp.precision)}, recall {percent(metrics.alwaysUp.recall)}, accuracy {percent(metrics.alwaysUp.accuracy)}, ROC AUC {metrics.alwaysUp.auc.toFixed(3)}. This does not establish discrimination.</p>
              </PredictionMetricsPanel>
            )}
          </section>
          <section aria-label="Model, split and source provenance" className="shrink-0 [@media(max-height:650px)]:hidden">
            <PredictionDisclosureButton collapsed={!provenanceOpen} onClick={() => setProvenanceOpen((open) => !open)} aria-controls="stock-provenance" className="px-3 sm:px-6">
              <span>Model, split and source provenance</span>
            </PredictionDisclosureButton>
            {provenanceOpen && (
              <div id="stock-provenance" className="max-h-40 space-y-2 overflow-y-auto border-b border-border/60 bg-muted/20 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground sm:px-6">
                <p>Run: <code>{metadata.runId}</code> · Model: <code>{metadata.modelId}</code> · Original threshold: score &gt; 0.5.</p>
                <p>These saved outputs have their own fixed split. Training or validation dates appear only when the export marks them verified. Calendar coverage includes unsampled days; it is not elapsed training time. Final test outcome: {metadata.lastOutcomeDate}.</p>
                {metadata.windows?.training?.verified && metadata.windows && (
                  <p>Purged boundaries: {metadata.windows.purgedDates.join(" and ") || "none recorded"} · {metadata.windows.purgedRows} stock-days excluded.{metadata.windows.additionalEmbargo === false ? " No additional embargo." : ""}</p>
                )}
                <ul className="ml-4 list-disc space-y-1">{metadata.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
                <div className="space-y-1 break-all font-mono">{Object.entries(metadata.sourceHashes).map(([file, hash]) => <p key={file}>{file} SHA-256: {hash}</p>)}</div>
              </div>
            )}
          </section>
          <PredictionResultsViewport aria-label="Saved stock forecasts">
            <div className="min-h-0 min-w-[880px] flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <tr>{["Stock", "Signal date", "Outcome date", "Split", "Uncalibrated model score", "Predicted", "Observed", "Next-session return"].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 font-medium first:pl-6 last:pr-6">{label}</th>)}</tr>
                </thead>
                <tbody>{rows.map((row) => (
                  <tr key={row.date + row.ticker} className="border-b border-border/60 last:border-b-0 hover:bg-accent/30">
                    <td className="py-1.5 pl-6 pr-3 font-medium md:py-2.5">{row.ticker}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums md:py-2.5">{row.date}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums md:py-2.5">{row.labelEnd}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-[10px] md:py-2.5">{splitLabel}</td>
                    <td className="px-3 py-1.5 font-mono text-[10px] md:py-2.5">{String(row.score)}</td>
                    <td className="px-3 py-1.5 md:py-2.5">{row.score > 0.5 ? "Up" : "Flat/down"}</td>
                    <td className="px-3 py-1.5 md:py-2.5">{row.actualUp ? "Up" : "Flat/down"}</td>
                    <td className="py-1.5 pl-3 pr-6 font-mono tabular-nums md:py-2.5">{(row.nextReturn * 100).toFixed(2)}%</td>
                  </tr>
                ))}</tbody>
              </table>
              {rows.length === 0 && <p className="px-6 py-3 text-xs text-muted-foreground">No saved test rows for this date. Choose a saved trading day using the timeline below.</p>}
            </div>
          </PredictionResultsViewport>
          <DailyTimelineNavigation dates={dates} selectedDate={dateIndex >= 0 ? date : null} onChange={setDate} className="shrink-0" />
        </>
      )}
    </PredictionViewShell>
  );
}
