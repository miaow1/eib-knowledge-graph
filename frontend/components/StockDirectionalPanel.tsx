"use client";

import { useEffect, useMemo, useState } from "react";
import { StockReplayTimeline, type ReplayWindows } from "@/components/StockReplayTimeline";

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

export function StockDirectionalPanel() {
  const [data, setData] = useState<Replay | null>(null);
  const [error, setError] = useState("");
  const [date, setDate] = useState("");
  const [ticker, setTicker] = useState("all");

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
  const percent = (value: number) => (value * 100).toFixed(2) + "%";

  return (
    <section aria-labelledby="stock-direction-heading" className="h-full overflow-y-auto px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <div>
          <span className="inline-flex rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium">Historical held-out replay · Local only</span>
          <h2 id="stock-direction-heading" className="mt-3 text-2xl font-semibold tracking-tight">Stock Directional Prediction</h2>
          <p className="mt-1 text-sm text-muted-foreground">Original graph + price research model, loaded from its saved test outputs. This replay is independent of the graph-source selector above.</p>
        </div>
        <div role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <strong>Constant model output — no validated signal.</strong>{" "}
          The graph model predicts Up with the same uncalibrated score on every test row.
          These are historical research outputs, not live forecasts or trade recommendations.
        </div>
        {error ? <p role="alert" className="rounded-lg border border-destructive p-4 text-sm">{error}</p>
          : !metadata || !metrics ? <p role="status">Loading the original historical test outputs…</p>
          : <>
            <StockReplayTimeline windows={metadata.windows} selectedDate={dateIndex >= 0 ? date : null} testWindow={{
              verified: true, label: "Held-out test", start: metadata.startDate, end: metadata.endDate,
              dateCount: metadata.dateCount, rowCount: metadata.rowCount,
              calendarDays: metadata.windows?.test.calendarDays ?? Math.round((Date.parse(metadata.endDate) - Date.parse(metadata.startDate)) / 86400000) + 1,
            }} />
            <section aria-labelledby="all-test-metrics-heading" className="space-y-3">
              <div>
                <h3 id="all-test-metrics-heading" className="text-sm font-semibold">All-test metrics · {metadata.rowCount.toLocaleString("en-US")} matched stock-days</h3>
                <p className="mt-1 text-xs text-muted-foreground">Positive class: {metrics.positiveClass}. Predict Up when score {metrics.operator} {metrics.threshold}. Metrics use the entire held-out test set and do not change with date or stock filters.</p>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {[
                  ["ROC AUC", metadata.auc.toFixed(3)],
                  ["Precision · Up", percent(metrics.precision)],
                  ["Recall · Up", percent(metrics.recall)],
                  ["Accuracy", percent(metadata.accuracy)],
                  ["Held-out stock-days", metadata.rowCount.toLocaleString("en-US")],
                  ["Price-only logistic AUC", metadata.priceLogisticAuc.toFixed(3)],
                ].map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-mono text-xl font-semibold">{value}</p></div>)}
              </div>
              <p className="text-sm" aria-label="All-test confusion counts">TP {metrics.tp.toLocaleString("en-US")} · FP {metrics.fp.toLocaleString("en-US")} · FN {metrics.fn.toLocaleString("en-US")} · TN {metrics.tn.toLocaleString("en-US")}</p>
              <p className="rounded-md bg-muted/40 p-3 text-xs leading-relaxed"><strong>Why recall is 100%:</strong> the graph model predicts Up for every test row, so it misses no actual Up days and also predicts Up on every Flat/down day. Its predictions and confusion counts match the always-Up baseline: precision {percent(metrics.alwaysUp.precision)}, recall {percent(metrics.alwaysUp.recall)}, accuracy {percent(metrics.alwaysUp.accuracy)}, ROC AUC {metrics.alwaysUp.auc.toFixed(3)}. High recall here does not establish discrimination.</p>
            </section>
            <p className="text-sm text-muted-foreground">{metadata.startDate}–{metadata.endDate} · {metadata.dateCount} dates · {metadata.tickerCount} semiconductor stocks · next-session adjusted-close direction. The {metadata.priceLogisticAuc.toFixed(3)} comparator is a separate logistic model, not the graph model shown below.</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-xs font-medium">Historical signal date
                <input aria-label="Historical signal date" type="date" value={date} min={metadata.startDate} max={metadata.endDate} onChange={(event) => setDate(event.target.value)} className="rounded-md border border-border bg-background px-3 py-2 text-sm" />
              </label>
              <button type="button" disabled={dateIndex <= 0} onClick={() => setDate(dates[dateIndex - 1])} className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-40">Previous trading day</button>
              <button type="button" disabled={dateIndex < 0 || dateIndex >= dates.length - 1} onClick={() => setDate(dates[dateIndex + 1])} className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-40">Next trading day</button>
              <label className="grid gap-1 text-xs font-medium">Stock
                <select aria-label="Stock" value={ticker} onChange={(event) => setTicker(event.target.value)} className="rounded-md border border-border bg-background px-3 py-2 text-sm">
                  <option value="all">All {metadata.tickerCount} stocks</option>{tickers.map((symbol) => <option key={symbol} value={symbol}>{symbol}</option>)}
                </select>
              </label>
              <p className="pb-2 text-xs text-muted-foreground" aria-live="polite">{rows.length} saved rows shown</p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <label htmlFor="held-out-signal-slider" className="flex flex-wrap justify-between gap-2 text-xs font-medium"><span>Navigate saved held-out signal dates</span><span>{dateIndex >= 0 ? date + " · " + (dateIndex + 1) + " of " + dates.length : "No saved rows on this date"}</span></label>
              <input id="held-out-signal-slider" aria-label="Held-out signal date" aria-valuetext={dateIndex >= 0 ? date : "No saved test date selected"} type="range" min={0} max={dates.length - 1} step={1} value={Math.max(0, dateIndex)} onChange={(event) => setDate(dates[Number(event.target.value)])} className="mt-2 w-full accent-blue-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500" />
              <p className="mt-1 text-[11px] text-muted-foreground">Arrow keys select the previous or next saved trading date; Home/End select the first/last. This changes displayed rows only, not the fit window or all-test metrics.</p>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{["Stock", "Signal date", "Outcome date", "Uncalibrated model score", "Predicted", "Observed", "Next-session return"].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 font-medium">{label}</th>)}</tr></thead>
                <tbody>{rows.map((row) => <tr key={row.date + row.ticker} className="border-t border-border">
                  <td className="px-3 py-2 font-semibold">{row.ticker}</td><td className="whitespace-nowrap px-3 py-2">{row.date}</td><td className="whitespace-nowrap px-3 py-2">{row.labelEnd}</td>
                  <td className="px-3 py-2 font-mono text-xs">{String(row.score)}</td><td className="px-3 py-2">{row.score > 0.5 ? "Up" : "Flat/down"}</td><td className="px-3 py-2">{row.actualUp ? "Up" : "Flat/down"}</td><td className="px-3 py-2 font-mono">{(row.nextReturn * 100).toFixed(2)}%</td>
                </tr>)}</tbody>
              </table>
              {rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">No saved test rows for this date. Choose a trading day within the historical test period.</p>}
            </div>
            <details className="rounded-lg border border-border p-3 text-xs">
              <summary className="cursor-pointer font-medium">Model, split and source provenance</summary>
              <div className="mt-3 space-y-2">
                <p>Run: <code>{metadata.runId}</code> · Model: <code>{metadata.modelId}</code> · Original threshold: score &gt; 0.5.</p>
                <p>The timeline uses verified original fit-date records and checkpoint-selection code. Calendar spans include unsampled dates; orange does not mean every day was used for optimization. Final test outcome: {metadata.lastOutcomeDate}.</p>
                <ul className="ml-4 list-disc space-y-1">{metadata.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
                <div className="space-y-1 break-all font-mono">{Object.entries(metadata.sourceHashes).map(([file, hash]) => <p key={file}>{file} SHA-256: {hash}</p>)}</div>
              </div>
            </details>
          </>}
      </div>
    </section>
  );
}
