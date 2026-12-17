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

const isVerified = (window?: ReplayWindow): window is ReplayWindow =>
  window?.verified === true
  && Number.isFinite(Date.parse(window.start + "T00:00:00Z"))
  && Number.isFinite(Date.parse(window.end + "T00:00:00Z"))
  && window.start <= window.end;

/** Fixed run metadata; only the separate shared footer control changes the shown date. */
export function StockReplayTimeline({
  windows, testWindow,
}: {
  windows?: ReplayWindows; testWindow: ReplayWindow;
}) {
  const periods = [
    { kind: "training", label: "Training", detail: "Model fit", window: isVerified(windows?.training) ? windows.training : undefined, color: "bg-amber-500/50" },
    { kind: "validation", label: "Validation", detail: "Checkpoint selection; no gradient updates", window: isVerified(windows?.validation) ? windows.validation : undefined, color: "bg-muted-foreground/40" },
    { kind: "test", label: testWindow.verified ? "Held-out test" : "Declared test", detail: testWindow.verified ? "Held-out test signal dates" : "Held-out test declared by export; verification not supplied", window: testWindow, color: "bg-emerald-500/50" },
  ];

  return (
    <section aria-labelledby="stock-window-heading" className="shrink-0 border-b border-border/60 bg-muted/20 px-3 py-2 sm:px-6 [@media(max-height:650px)]:py-1">
      <h3 id="stock-window-heading" className="mb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Fixed training, validation and test split</h3>
      <div className="grid grid-cols-3 gap-2 sm:gap-6">
        {periods.map((period) => (
          <div key={period.kind} title={period.detail} className="min-w-0 text-[10px] leading-tight sm:text-[11px]">
            <p className="mb-1 flex items-center gap-1.5 font-medium">
              <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-sm ${period.color}`} />
              {period.label}
            </p>
            {period.window ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-1.5 gap-y-0.5 font-mono tabular-nums">
                <dt className="text-muted-foreground">Start</dt><dd className="whitespace-nowrap">{period.window.start}</dd>
                <dt className="text-muted-foreground">End</dt><dd className="whitespace-nowrap">{period.window.end}</dd>
              </dl>
            ) : <p className="text-muted-foreground">Dates unverified in this export.</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
