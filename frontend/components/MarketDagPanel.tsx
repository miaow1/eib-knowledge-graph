"use client";

import { useEffect, useState } from "react";
import {
  PredictionViewShell, PredictionMetadataStrip, PredictionToolbar, PredictionResultsViewport,
} from "@/components/PredictionPresentation";
import {
  MARKET_DAG_STUDIES, isMarketDagStudyId, isMarketDagRaster, marketDagStudy, parseMarketDagExport,
  type MarketDagExport, type MarketDagStudy, type MarketDagStudyId, type ReadyMarketDagExport,
} from "@/lib/marketDag";

type ExportState =
  | { status: "loading" }
  | { status: "awaiting-export" }
  | { status: "ready"; data: ReadyMarketDagExport }
  | { status: "error"; message: string };

export function MarketDagPanel() {
  const [studyId, setStudyId] = useState<MarketDagStudyId>("asher");
  const study = marketDagStudy(studyId);

  return (
    <PredictionViewShell role="region" aria-labelledby="market-dag-heading" className="min-h-0">
      <PredictionMetadataStrip hideOnShort={false} className="gap-3 px-3 sm:px-6">
        <h2 id="market-dag-heading" className="font-medium text-foreground">Market DAG</h2>
        <span>Separate frozen study visuals</span>
      </PredictionMetadataStrip>
      <PredictionToolbar className="px-3 sm:px-6">
        <label className="flex max-w-sm items-center gap-2 font-mono text-[10px] text-muted-foreground">
          <span className="shrink-0">Study owner</span>
          <select aria-label="Market DAG study" value={studyId}
            onChange={(event) => { if (isMarketDagStudyId(event.target.value)) setStudyId(event.target.value); }}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground transition hover:bg-accent focus:outline-none focus:ring-1 focus:ring-ring">
            {MARKET_DAG_STUDIES.map((item) => <option key={item.id} value={item.id}>{item.owner}</option>)}
          </select>
        </label>
        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
          Dashboard corpus selection belongs to the Knowledge Graph views. Each study uses its own export context below.
        </p>
      </PredictionToolbar>
      <PredictionResultsViewport>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <StudyExport key={studyId} study={study} />
        </div>
      </PredictionResultsViewport>
    </PredictionViewShell>
  );
}

/** Keyed by study: no previous owner's metadata or image survives a switch. */
function StudyExport({ study }: { study: MarketDagStudy }) {
  const [state, setState] = useState<ExportState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    const apply = (exported: MarketDagExport) => {
      if (!current) return;
      setState(exported.status === "ready" ? { status: "ready", data: exported } : { status: "awaiting-export" });
    };
    async function load() {
      try {
        const response = await fetch(study.manifestPath, {
          cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal,
        });
        if (response.status === 404) {
          if (current) setState({ status: study.defaultStatus });
          return;
        }
        if (!response.ok) throw new Error("The selected study export could not be loaded.");
        let value: unknown;
        try { value = await response.json(); }
        catch { throw new Error("The selected study export is not a valid JSON manifest."); }
        apply(parseMarketDagExport(value, study.id));
      } catch (error) {
        if (current && !controller.signal.aborted) {
          setState({ status: "error", message: error instanceof Error ? error.message : "The selected study export could not be loaded." });
        }
      }
    }
    void load();
    return () => { current = false; controller.abort(); };
  }, [study]);

  return (
    <section data-market-dag-study={study.id} aria-label={`${study.owner} study export`} className="px-3 py-4 sm:px-6">
      {state.status === "loading" && <p role="status" className="text-xs text-muted-foreground">Loading {study.owner} export…</p>}
      {state.status === "awaiting-export" && (
        <div className="max-w-2xl">
          <h3 className="text-sm font-semibold">Awaiting export</h3>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{study.owner}’s frozen visual has not been provided for this slot. No graph or research result is displayed.</p>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">The reviewed export must include its target and units, study dates and time zone, split, legend, source and image description.</p>
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" className="max-w-2xl border-l-2 border-destructive/60 pl-3">
          <h3 className="text-sm font-semibold">Export unavailable</h3>
          <p className="mt-2 text-xs text-muted-foreground">{state.message} No visual or results are shown.</p>
        </div>
      )}
      {state.status === "ready" && <FrozenStudy data={state.data} />}
    </section>
  );
}

function FrozenStudy({ data }: { data: ReadyMarketDagExport }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{data.owner} · frozen visual</p>
        <h3 className="break-words text-sm font-semibold">{data.studyTitle}</h3>
      </div>
      <dl className="grid gap-x-6 gap-y-3 border-y border-border/60 py-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <ContextField label="Target">{data.target}</ContextField>
        <ContextField label="Units">{data.units}</ContextField>
        <ContextField label="Study dates"><span className="font-mono">{data.period.start} → {data.period.end}</span><span className="mt-1 block text-[11px] text-muted-foreground">{data.period.timeZone}</span></ContextField>
        <ContextField label="Split"><span className="font-medium">{data.split.label}</span><span className="mt-1 block text-[11px] text-muted-foreground">{data.split.description}</span></ContextField>
        <ContextField label="Source"><span className="font-medium">{data.source.label}</span><span className="mt-1 block text-[11px] text-muted-foreground">{data.source.reference}</span></ContextField>
      </dl>
      <figure className="space-y-3">
        <FrozenImage key={data.image.path} image={data.image} />
        <figcaption className="border-t border-border/60 pt-3 text-xs">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Export legend</p>
          <ul className="space-y-1.5">
            {data.legend.map((item, index) => <li key={index} className="break-words"><span className="font-medium">{item.label}:</span>{" "}<span className="text-muted-foreground">{item.description}</span></li>)}
          </ul>
        </figcaption>
      </figure>
    </div>
  );
}

function ContextField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0 break-words"><dt className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt><dd>{children}</dd></div>;
}

function FrozenImage({ image }: { image: ReadyMarketDagExport["image"] }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    let objectUrl: string | null = null;
    async function load() {
      try {
        const response = await fetch(image.path, {
          cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Image unavailable");
        const blob = await response.blob();
        const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
        if (!isMarketDagRaster(bytes, blob.type.toLowerCase())) throw new Error("Invalid raster image");
        if (!current) return;
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      } catch {
        if (current && !controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      current = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.path]);

  if (failed) {
    return <div role="alert" className="rounded-md border border-border bg-muted/20 p-4 text-xs"><h4 className="font-semibold">Visual unavailable</h4><p className="mt-1 text-muted-foreground">The selected study image could not be loaded. No substitute or previous study visual is shown.</p></div>;
  }
  return (
    <div aria-busy={!loaded} className="min-h-16">
      {!loaded && <p role="status" className="py-4 text-xs text-muted-foreground">Loading frozen visual…</p>}
      {imageUrl && (
        // Approved raster exports are fetched directly; no optimizer or remote loader.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt={image.alt} className={loaded ? "block h-auto max-w-full rounded-md border border-border" : "hidden"}
          onLoad={(event) => { if (event.currentTarget.naturalWidth > 0 && event.currentTarget.naturalHeight > 0) setLoaded(true); else setFailed(true); }}
          onError={() => setFailed(true)} />
      )}
    </div>
  );
}
