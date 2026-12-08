"use client";

export type ReplayWindow = {
  verified: boolean; label: string; start: string; end: string;
  dateCount: number; rowCount: number; calendarDays: number;
  eligibleDateCount?: number; eligibleRowCount?: number;
};
export type ReplayWindows = {
  training: ReplayWindow; validation: ReplayWindow; test: ReplayWindow;
  purgedDates: string[]; purgedRows: number; additionalEmbargo: boolean;
};
const DAY = 86_400_000;
const timestamp = (date: string) => Date.parse(date + "T00:00:00Z");
const number = (value: number) => value.toLocaleString("en-US");

export function StockReplayTimeline({
  windows, testWindow, selectedDate,
}: {
  windows?: ReplayWindows; testWindow: ReplayWindow; selectedDate: string | null;
}) {
  const trainingVerified = windows?.training?.verified === true;
  const periods = trainingVerified
    ? [
        { ...windows!.training, color: "#f59e0b", kind: "fit" },
        ...(windows!.validation?.verified ? [{ ...windows!.validation, color: "#cbd5e1", kind: "validation" }] : []),
        { ...testWindow, color: "#3b82f6", kind: "test" },
      ]
    : [{ ...testWindow, color: "#3b82f6", kind: "test" }];
  const start = timestamp(periods[0].start);
  const end = timestamp(testWindow.end) + DAY;
  const span = end - start;
  const percent = (date: string) => 100 * (timestamp(date) - start) / span;
  const description = periods.map((period) =>
    period.label + ": " + period.start + " through " + period.end + ", " + number(period.dateCount) + " sampled or observed dates."
  ).join(" ");

  return (
    <section aria-labelledby="stock-window-heading" className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="stock-window-heading" className="text-sm font-semibold">Fixed training and evaluation timeline</h3>
        <p className="text-xs text-muted-foreground">Calendar span of signal dates · not training runtime</p>
      </div>
      {!trainingVerified && <p className="mt-2 text-sm font-medium">Training period unverified. Only verified held-out test dates are plotted.</p>}
      <div role="img" aria-label={description + " Orange is training, neutral is validation, blue is held-out testing."} className="relative mt-5 h-7 overflow-visible rounded-md bg-muted">
        {periods.map((period) => <div key={period.kind} className="absolute top-0 h-full first:rounded-l-md last:rounded-r-md" style={{
          left: percent(period.start) + "%",
          width: 100 * (timestamp(period.end) + DAY - timestamp(period.start)) / span + "%",
          backgroundColor: period.color,
        }} />)}
        {trainingVerified && windows!.purgedDates.map((date) => <span key={date} className="absolute -top-1 h-9 w-0.5 bg-slate-700" style={{ left: percent(date) + "%" }} />)}
        {selectedDate && <span className="absolute -top-2 h-11 w-0.5 bg-foreground" style={{ left: Math.max(0, Math.min(100, percent(selectedDate))) + "%" }}><span className="absolute -left-1 -top-0.5 h-2.5 w-2.5 rotate-45 bg-foreground" /></span>}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-muted-foreground"><span>{periods[0].start}</span><span>{testWindow.end}</span></div>
      <div className={"mt-3 grid gap-3 " + (trainingVerified ? "md:grid-cols-3" : "")}>
        {periods.map((period) => <div key={period.kind} className="text-xs leading-relaxed">
          <p className="font-semibold"><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: period.color }} />{period.label}</p>
          <p className="font-mono">{period.start}–{period.end}</p>
          <p>{number(period.dateCount)} {period.kind === "fit" ? "sampled fit dates" : period.kind === "validation" ? "fixed selection dates" : "held-out dates"} · {number(period.rowCount)} stock-days</p>
          <p className="text-muted-foreground">{number(period.calendarDays)} calendar days, inclusive{period.eligibleDateCount ? " · " + number(period.eligibleDateCount) + " eligible dates" : ""}</p>
          {period.kind === "validation" && <p className="text-muted-foreground">Checkpoint selection; no gradient updates.</p>}
        </div>)}
      </div>
      {trainingVerified && <p className="mt-3 text-xs text-muted-foreground">Purged boundaries: {windows!.purgedDates.join(" and ")} · {windows!.purgedRows} stock-days excluded. Thin markers are exaggerated for visibility.{windows!.additionalEmbargo === false ? " No additional embargo." : ""}</p>}
      <p className="mt-2 text-xs font-medium">The fit window stays fixed. Signal-date controls select saved test rows and do not retrain the model.</p>
    </section>
  );
}
