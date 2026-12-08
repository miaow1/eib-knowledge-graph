# Local historical stock-direction replay

The Stock Directional Prediction tab reads a separately prepared historical replay
export. The review branch contains presentation code only. No model checkpoint,
input panel, score rows, or replay export belongs in this repository.

## Local use

Place an independently verified export at
`frontend/public/local-data/stock-directional-replay.json`. This directory is
Git-ignored. Keep the original research inputs outside the repository.

Start the existing development environment on loopback only:

```sh
cd frontend
npm run dev -- --hostname 127.0.0.1
```

Select **Stock Directional Prediction** in the dashboard. The data is loaded from
the local export at runtime; the code does not provide example predictions or
perform model training. Without the export, the panel reports that historical
replay data is unavailable.

Do not deploy a working directory containing private replay files. Git exclusion
is a source-control safeguard, not authorization to publish data. Deployment of
this review branch requires a separate check of hosting and branch policies.

## Export contract

The JSON object has `metadata` and `rows`. Metadata must identify the historical
run and model, declare historical-only use, and state row/date/ticker counts and
the held-out signal-date bounds. The current adapter expects model ID `full`.

Each row supplies:

- `date`, `ticker`, and `labelEnd`;
- the raw, uncalibrated `score`;
- `actualUp` and the next-session `nextReturn`.

Metadata supplies `auc`, `accuracy`, `priceLogisticAuc`, and
`classificationMetrics`. The latter identifies the positive class, strict
decision threshold/operator, total sample count, confusion counts, precision,
recall, and the corresponding always-Up baseline. Compute these from every
matched held-out row before exporting. Date and stock filters must not recompute
or relabel these all-test statistics.

Optional `windows` metadata describes verified training, validation, and test
periods, with signal-date endpoints, selected-date and row counts, eligible-pool
counts where applicable, and inclusive calendar spans. It also records purged
boundary dates and whether an additional embargo exists. Set training
`verified` only when original fit records support the dates; otherwise the UI
labels training unverified and plots only the verified test period.

Include `sourceHashes` and `limitations` in the local export for provenance.
Actual source hashes and private source paths must not be copied into committed
documentation.

## Interpretation and controls

Orange shows the training coverage span, neutral shows validation, and blue
shows held-out testing. A continuous colored span does not imply that every date
was selected for fitting. Purged boundaries are markers exaggerated for
visibility. Calendar span is not elapsed training runtime.

Previous/next controls and the keyboard-accessible date slider select saved
signal dates only; they do not retrain the model or move its fit window. Arrow
keys move one saved trading date; Home and End select the first and last.

The current research replay has constant model output. Its recall explanation
and always-Up comparison must remain visible; high recall alone is not evidence
of directional discrimination. Scores are not calibrated confidence or trade
recommendations.
