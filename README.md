# wlbot

`wlbot` is a command-line client for the [Davis Instruments WeatherLink v2 API](https://weatherlink.github.io/v2-api/). It shows current conditions and archived data from your weather stations, lists your stations, nodes and sensors, and prints JSON or CSV for scripts.

```
$ wlbot current
Station 12345 · 2026-12-23 11:52 (1 min ago)
Temperature      28.4 °F
Humidity         91%
Dew point        26.1 °F
Wind             SSW 12 mph
Gust (10 min)    21 mph
Pressure         29.87 inHg (-0.031 inHg trend)
Rain today       0.03 in
```

Upgrading from wlbot 1.x? See [CHANGELOG.md](CHANGELOG.md) for the breaking changes and their replacements.

## Contents

- [Install](#install)
- [Set up](#set-up)
- [Commands](#commands)
- [Output and scripting](#output-and-scripting)
- [Settings](#settings)
- [Shell completion](#shell-completion)
- [Contributing](#contributing)
- [License](#license)

## Install

wlbot needs [Node.js](https://nodejs.org/en/download/) 22.12 or later.

```
npm install -g wlbot
```

To upgrade, run `npm update -g wlbot`. To check your version, run `wlbot -v`.

## Set up

wlbot needs a WeatherLink v2 API key and secret. To create them, sign in at [weatherlink.com/account](https://www.weatherlink.com/account) and click **Generate v2 Key**. Never share your API secret.

```
wlbot config set api-key <your-api-key>
wlbot config set api-secret            # prompts without echoing, so the secret stays out of your shell history
wlbot stations                         # lists the stations your key can access
wlbot config set station <station-id>  # the default for current, historic and et
wlbot current
```

You can also use environment variables instead of the config file. See [Settings](#settings).

## Commands

| Command | What it does |
|---------|--------------|
| `wlbot current [station-id]` | Current conditions. `--watch` refreshes every 60 seconds (`--interval <seconds>` to change). |
| `wlbot historic [station-id] --from <time> --to <time>` | Archived records. Defaults to the last 24 hours. Needs a Pro or Pro+ subscription. |
| `wlbot et [station-id]` | Evapotranspiration report (WeatherLink Live). |
| `wlbot stations [station-ids...]` | Your stations, or only the given ones. |
| `wlbot nodes [node-ids...]` | Your nodes (WeatherLink Console and gateway devices). |
| `wlbot sensors [sensor-ids...]` | Your sensors. |
| `wlbot sensor-activity [sensor-ids...]` | When each sensor last reported. |
| `wlbot catalog [sensor-types...]` | Every sensor type and the data it reports. Cached for 24 hours; `--refresh` fetches it again. |
| `wlbot status [services...]` | Whether WeatherLink services are up: `api`, `dataingest`, `mobile`, `syscomms`, `website`. |
| `wlbot config [show\|set\|unset\|path]` | Show and change settings. |
| `wlbot completion <bash\|zsh\|fish>` | Print a shell completion script. |

ID lists can be space- or comma-separated: `wlbot stations 1 2` and `wlbot stations 1,2` are the same.

Every command that calls WeatherLink accepts `-d, --dry-run`, which prints the request instead of sending it.

Run `wlbot <command> --help` for details and examples.

### Times

`--from` and `--to` accept:

- a duration ago: `90m`, `6h`, `2d`, `1w`
- `now`, `today` or `yesterday` (`today` and `yesterday` mean local midnight)
- a date or date-time: `2026-12-01`, `2026-12-01T06:00` (local), `2026-12-01T06:00Z`
- a Unix timestamp in seconds

WeatherLink returns at most 24 hours per request. wlbot fetches longer ranges, up to 366 days, 24 hours at a time and combines them into a single response.

```
wlbot historic --from 6h
wlbot historic --from yesterday --to today --output csv > yesterday.csv
wlbot historic --from 2026-12-01 --to 2026-12-08
```

## Output and scripting

These options work on every command:

| Option | Meaning |
|--------|---------|
| `-o, --output <format>` | `text`, `json` or `csv`. Defaults to `text` on a terminal and `json` when stdout is piped or redirected. |
| `--json` | Shorthand for `--output json`. |
| `-u, --units <system>` | `imperial` or `metric`, for text output. |
| `--timeout <seconds>` | How long to wait for each request (default 30). |
| `--no-color` | Disable color. `NO_COLOR` is honored too. |
| `-v, --version` | Print the version. |
| `-h, --help` | Show help. |

**JSON output is the WeatherLink API response, unchanged**, so the [WeatherLink docs](https://weatherlink.github.io/v2-api/) describe every field. Errors never go to stdout, which always holds exactly one JSON document:

```
wlbot current --json | jq '.sensors[].data[0].temp'
wlbot stations | jq -r '.stations[] | "\(.station_id)\t\(.station_name)"'
wlbot historic --from 2d | jq '[.sensors[].data[]] | length'
```

`wlbot current --watch --json` prints one JSON object per line, which suits `jq` and log files.

**CSV output** has one row per sensor record for `current`, `historic` and `et`, and one row per item for the other commands. Columns use WeatherLink's field names. Units are never converted in JSON or CSV, because field names such as `rainfall_daily_in` include the unit.

**Errors** go to stderr. With JSON output an error is also JSON: `{"error": {"code": "...", "message": "...", "status": 401, "hint": "..."}}`.

**Exit codes**

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | The request failed: an API error, a network error or an unexpected response |
| 2 | Usage or configuration error: bad arguments, missing credentials, an invalid setting |

## Settings

Each setting comes from its environment variable if that is set, else from the config file, else from its default. `wlbot config show` lists every setting and where its value comes from.

| Setting | Environment variable | Default | Meaning |
|---------|----------------------|---------|---------|
| `api-key` | `WEATHER_LINK_API_KEY` | | Your API key |
| `api-secret` | `WEATHER_LINK_API_SECRET` | | Your API secret |
| `base-url` | `WEATHER_LINK_BASE_API_URL` | `https://api.weatherlink.com/v2/` | The API base URL |
| `station` | `WLBOT_STATION` | | Default station for `current`, `historic` and `et` |
| `units` | `WLBOT_UNITS` | `imperial` | Units for text output |

The config file is `~/.config/wlbot/config.json` (or `$XDG_CONFIG_HOME/wlbot/config.json`; `%APPDATA%\wlbot\config.json` on Windows), created with permissions `0600`. Set `WLBOT_CONFIG` to use a different file.

## Shell completion

```
source <(wlbot completion bash)     # add to ~/.bashrc
source <(wlbot completion zsh)      # add to ~/.zshrc
wlbot completion fish > ~/.config/fish/completions/wlbot.fish
```

## Contributing

Contributions are welcome. Search the [issues](https://github.com/mike-weiner/wlbot/issues) first, and open one to discuss your idea if it isn't there yet. Then open a pull request against `main`.

```
git clone https://github.com/mike-weiner/wlbot.git
cd wlbot
npm install
npm test          # runs the tests with coverage
npm link          # puts your local copy on your PATH as wlbot
```

The code is in `src/`:

- `cli.js` builds the command tree.
- `runtime.js` gives every command the same output, config and client handling.
- `client.js` talks to WeatherLink.
- `commands/` holds one file per command or group.

Tests in `tests/` run the CLI in-process with a fake `fetch`, so they never call WeatherLink. Please add tests with your change; coverage must stay above 95%.

## License

Distributed under the MIT License. See [LICENSE.txt](LICENSE.txt).
