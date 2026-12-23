# Changelog

## 2.0.0 (unreleased)

wlbot 2.0 restructures the CLI around three ideas: every command works the same way, output is predictable enough to script against, and the CLI covers the whole WeatherLink v2 API.

### Breaking changes

| # | Change | wlbot 1.x | wlbot 2.0 |
|---|--------|-----------|-----------|
| 1 | Commands are flat: the `metadata` and `weather` groups are gone. Old commands print the new one and exit with 2. | `wlbot weather current 12345` | `wlbot current 12345` |
| 2 | `metadata mine` and `metadata stations` merged into `stations`, which shows full station details instead of only IDs. | `wlbot metadata mine` | `wlbot stations` (IDs only: `wlbot stations --json \| jq '.stations[].station_id'`) |
| | | `wlbot metadata stations 1,2` | `wlbot stations 1 2` or `wlbot stations 1,2` |
| 3 | `metadata catalog` renamed. | `wlbot metadata catalog` | `wlbot catalog` |
| 4 | `historic` takes the range as options, accepts readable times and defaults to the last 24 hours. | `wlbot weather historic 12345 1734900000 1734986400` | `wlbot historic 12345 --from 1734900000 --to 1734986400` or `wlbot historic 12345 --from yesterday --to today` |
| 5 | `--raw` replaced by `--output json` (or `--json`). JSON is also the default when stdout is piped. | `wlbot weather current 12345 -r` | `wlbot current 12345 --json` |
| 6 | Default terminal output is a readable summary or table instead of a dump of the raw response, so use `--json` for the full data. | | |
| 7 | `-V` replaced by `-v` / `--version`, to match the lowercase short flags used everywhere else. | `wlbot -V` | `wlbot -v` |
| 8 | `config` is a command group, and `-l, --list` became `--show-secrets`. Secrets are masked as the first 4 characters plus a fixed mask, so the length is no longer shown. The base URL is no longer masked. | `wlbot config -l` | `wlbot config show --show-secrets` |
| 9 | Exit codes: failures exit with 1 and usage or configuration errors with 2. Before, missing environment variables and invalid timestamps exited with 0. | | |
| 10 | Errors go to stderr. With `--json`, an error is a JSON object on stderr and stdout stays empty. | | |
| 11 | `--dry-run` prints `GET <url>`, or `{"requests": [...]}` with `--json`. The URL no longer has an `api-signature`. | | |
| 12 | Requests authenticate with the `X-Api-Secret` header, as WeatherLink now documents, instead of an HMAC `api-signature` and `t` timestamp. The secret never appears in a URL. | | |
| 13 | `status` accepts several services (`wlbot status api website`) and supports `--json` like every other command. | | |
| 14 | Requires Node.js 22.12 or later (required by the current versions of Commander, chalk and ora). | Node.js 16+ | Node.js 22.12+ |
| 15 | Command functions no longer return axios responses. wlbot is a CLI only, with no programmatic API. | | |

`WEATHER_LINK_API_KEY` and `WEATHER_LINK_API_SECRET` work as before. `WEATHER_LINK_BASE_API_URL` is now optional.

### New

- **Settings file.** `wlbot config set api-key <key>`, `wlbot config set api-secret` (prompts without echoing), `wlbot config unset`, `wlbot config path`. Settings are stored in `~/.config/wlbot/config.json` with permissions `0600`. Environment variables still take precedence, and `wlbot config show` says where each value comes from.
- **Default station.** `wlbot config set station 12345` lets `wlbot current`, `wlbot historic` and `wlbot et` run without an ID.
- **Consistent output formats** on every command: `-o text|json|csv` and `--json`.
  - JSON is the WeatherLink response, unchanged.
  - CSV has one row per sensor record (`current`, `historic`) or per item (`stations`, `sensors`, …).
- **Readable text output.** A current-conditions summary (temperature, humidity, wind with compass direction, pressure and trend, rain, solar, UV, indoor) and an hourly-style table for `historic`.
- **Metric units** for text output: `--units metric` or `wlbot config set units metric`.
- **Long historic ranges.** Ranges over 24 hours are fetched 24 hours at a time and merged into one response of the same shape, up to 366 days.
- **Readable times.** `--from` and `--to` accept `6h`, `2d`, `now`, `today`, `yesterday`, `2026-12-01`, `2026-12-01T06:00` and Unix timestamps.
- **New endpoints.** `wlbot nodes`, `wlbot sensors`, `wlbot sensor-activity`, and `wlbot et` (the evapotranspiration report).
- **`wlbot current --watch`** refreshes every 60 seconds (`--interval` to change). With `--json` it prints one JSON object per line.
- **Catalog caching.** `wlbot catalog` caches the 2 MB sensor catalog for 24 hours, as WeatherLink asks. Pass sensor types to filter: `wlbot catalog 45`. Use `--refresh` to fetch again.
- **Shell completion:** `wlbot completion bash|zsh|fish`.
- **Global options** `--timeout <seconds>` (default 30) and `--no-color`. `NO_COLOR` is also honored.
- **Retries.** Rate-limit (429), server (5xx) and network errors are retried twice. Requests are spaced to stay under WeatherLink's 10 calls per second.

### Fixed

- `historic` compared timestamps as strings, so `999` vs `1000` was rejected and non-numeric values were accepted.
- `historic` now enforces the API's 24-hour window, by splitting the range, instead of only describing it in help.
- A network error (DNS failure, timeout, refused connection) crashed with `TypeError: Cannot read properties of undefined`.
- Errors printed a clean message followed by a Node.js stack trace, because async commands were run with `parse()` instead of `parseAsync()`.
- The signature and query string could carry different `t` timestamps when a second boundary passed between them, causing occasional authentication failures.
- `wlbot … | head` no longer fails with `EPIPE`.
- `engines` claimed Node.js 16 support that the dependencies did not have.

### Internal

- Replaced axios with Node's built-in `fetch`, which removes a dependency and its frequent security updates.
- One shared request and output path replaces five near-identical command files.
- The version is read from `package.json`, so the bump workflow no longer edits `index.js`.
- Tests run the real CLI in-process with a fake `fetch`, fake streams and a fixed clock, and check output and exit codes instead of mock call counts. Coverage is above 95% for statements, branches, functions and lines.
- The published package is limited by the `files` field instead of `.npmignore`.
