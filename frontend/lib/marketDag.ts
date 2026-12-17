export type MarketDagStudyId = "asher" | "annie";

export const MARKET_DAG_STUDIES = [
  {
    id: "asher", owner: "Asher", defaultStatus: "awaiting-export",
    manifestPath: "/local-data/market-dag/asher.json",
    assetPrefix: "/local-data/market-dag/asher/",
  },
  {
    id: "annie", owner: "Annie", defaultStatus: "awaiting-export",
    manifestPath: "/local-data/market-dag/annie.json",
    assetPrefix: "/local-data/market-dag/annie/",
  },
] as const;

export type MarketDagStudy = (typeof MARKET_DAG_STUDIES)[number];
type ExportIdentity = { schemaVersion: 1; studyId: MarketDagStudyId; owner: string };
export type AwaitingMarketDagExport = ExportIdentity & { status: "awaiting-export" };
export type ReadyMarketDagExport = ExportIdentity & {
  status: "ready";
  studyTitle: string;
  target: string;
  units: string;
  period: { start: string; end: string; timeZone: string };
  split: { label: string; description: string };
  legend: { label: string; description: string }[];
  source: { label: string; reference: string };
  image: { path: string; alt: string };
};
export type MarketDagExport = AwaitingMarketDagExport | ReadyMarketDagExport;

export function isMarketDagStudyId(value: string): value is MarketDagStudyId {
  return MARKET_DAG_STUDIES.some((study) => study.id === value);
}

export function marketDagStudy(id: MarketDagStudyId): MarketDagStudy {
  const study = MARKET_DAG_STUDIES.find((candidate) => candidate.id === id);
  if (!study) throw new Error("Unknown study selection.");
  return study;
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`The export is missing valid ${field} metadata.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, limit = 600): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new Error(`The export is missing valid ${field} metadata.`);
  }
  return value.trim();
}

function date(value: unknown, field: string): string {
  const result = text(value, field, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)
      || !Number.isFinite(Date.parse(result + "T00:00:00Z"))
      || new Date(result + "T00:00:00Z").toISOString().slice(0, 10) !== result) {
    throw new Error(`The export has an invalid ${field} date.`);
  }
  return result;
}

/** Reject cross-study paths, URLs, redirects-by-query and encoded traversal. */
export function approvedMarketDagImagePath(value: unknown, studyId: MarketDagStudyId): string {
  const result = text(value, "image path", 300);
  const prefix = marketDagStudy(studyId).assetPrefix;
  if (!result.startsWith(prefix)
      || !/\.(png|jpe?g|webp|avif)$/i.test(result)
      || !result.slice(prefix.length).split("/").every((segment) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment))) {
    throw new Error("The visual must use a local raster path belonging to the selected study.");
  }
  return result;
}

/**
 * This validates a declared, separately reviewed frozen export; it does not
 * certify research conclusions or infer missing study context. No ready
 * manifest or fixture is shipped in the app.
 */
export function parseMarketDagExport(value: unknown, expectedStudyId: MarketDagStudyId): MarketDagExport {
  const data = object(value, "study");
  const expected = marketDagStudy(expectedStudyId);
  if (data.schemaVersion !== 1 || data.studyId !== expected.id || data.owner !== expected.owner) {
    throw new Error("The export does not match the selected study.");
  }
  const identity: ExportIdentity = { schemaVersion: 1, studyId: expected.id, owner: expected.owner };
  if (data.status === "awaiting-export") return { ...identity, status: "awaiting-export" };
  if (data.status !== "ready") throw new Error("The export does not declare a supported readiness status.");

  const period = object(data.period, "period");
  const start = date(period.start, "period start");
  const end = date(period.end, "period end");
  if (start > end) throw new Error("The export period ends before it starts.");
  const timeZone = text(period.timeZone, "time zone", 100);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
  } catch {
    throw new Error("The export must declare a valid time zone.");
  }
  const split = object(data.split, "split");
  const source = object(data.source, "source");
  const image = object(data.image, "image");
  if (!Array.isArray(data.legend) || data.legend.length === 0 || data.legend.length > 24) {
    throw new Error("The export must supply a nonempty visual legend.");
  }
  const legend = data.legend.map((value) => {
    const item = object(value, "legend");
    return { label: text(item.label, "legend label", 100), description: text(item.description, "legend description") };
  });

  return {
    ...identity, status: "ready",
    studyTitle: text(data.studyTitle, "study title", 160),
    target: text(data.target, "target"),
    units: text(data.units, "units", 160),
    period: { start, end, timeZone },
    split: { label: text(split.label, "split label", 160), description: text(split.description, "split description", 1200) },
    legend,
    source: { label: text(source.label, "source label", 200), reference: text(source.reference, "source reference", 1600) },
    image: { path: approvedMarketDagImagePath(image.path, expectedStudyId), alt: text(image.alt, "image alternative text", 1600) },
  };
}

/** MIME and magic-byte agreement prevents an HTML/SVG response being rendered. */
export function isMarketDagRaster(bytes: Uint8Array, mime: string): boolean {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (mime === "image/png") return bytes.length >= 8
    && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/webp") return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (mime === "image/avif") return bytes.length >= 16 && ascii(4, 8) === "ftyp"
    && [ascii(8, 12), ...Array.from({ length: Math.floor((Math.min(bytes.length, 64) - 16) / 4) }, (_, index) => ascii(16 + index * 4, 20 + index * 4))].includes("avif");
  return false;
}
