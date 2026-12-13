# Two-stage stock direction: historical pilot

Run with Python 3 and NumPy:

```sh
python3 research/two_stage_stock_pilot.py /path/to/fnspid-qwen-vm /path/to/samples_and_splits.csv
```

The archive directory contains matching monthly JSON files in `articles/` and `triplets/`. The stock CSV is the team's frozen panel; the script reads `ticker,date,ret_1d,label_end,label_next_up,split,purged`. Neither input nor individual predictions are included in this branch.

- **Stage 1:** Rank candidate typed triplets by monthly frequency or 12-month half-life recency. Candidate identities and counts come only from the prefix ending December 2020, frozen across the test. Score generated top-10 lists against observed ticker-month edges afterward. The fixed prefix means the ranked list is static over the holdout for each ticker (the recency weights have a shared monthly multiplier).
- **Stage 2:** Fit a logistic direction model on observed training-month graph relation profiles and historical stock outcomes. On the held-out rows, substitute the predicted graph profiles. The only price feature is the signal day's archived return, available by signal close under the daily-bar convention; the next close is an outcome only. The matched control uses the return and ticker indicators without graph input.
- **Matched historical comparison:** 4,136 stock-days, 11 tickers, July 2022 to December 2023. AUC is 0.493 for the price-only control, 0.501 for the frequency graph and 0.499 for the recency graph. These are descriptive results, not evidence of robust or causal improvement. The archived history uses article date proxies and lacks content-version and first-availability clocks.
- **Not yet included:** Point-in-time versions of GAT, GraphSAGE and the causal feature arms on this shared evaluation. The dashboard JSON emitted by `scripts/compute_gat_predictions.py` builds from observed edges for the displayed month and is not eligible as held-out input. The UI replay is a separate historical display.

This is a fixed-prefix benchmark, not a live forecast or trading recommendation.


## Historical forecast/scoring separation audit

```sh
python3 research/forecast_scoring_separation.py "$GRAPH_ROOT" "$STOCK_PANEL_CSV" 42
python3 -m unittest discover -s research -p 'test_*.py'
```

Use Python with NumPy and PyTorch, without optimization flags, and supply the archived inputs through authorized project access. The synthetic unit checks require NumPy and do not need any project dataset.

The audit fits the graph models on the training prefix, builds ten historical forecast vectors, and seals them before parsing observed evaluation-period graph files. It then scores against held-out labels and checks that flipping the labels changes the score interpretation, not the sealed forecasts. The CSV itself is loaded up front; the forecast-row schema excludes held-out labels. This is not separate-process label isolation. Treat the observational graph prior as an ablation, not causal identification.

This script is the archived forecast/scoring separation audit, not the later strict-date replay. It uses archived month-level training graph features, and does not establish historical first-available timestamps. The strict-date wrapper and the separate file-withholding receipt must be reviewed separately. No archive, forecast rows, checkpoint, or results file is included here.
