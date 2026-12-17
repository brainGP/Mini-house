# Smart House

Next.js App Router dashboard and a separate Node HTTP backend on port 8080.
Navigation has exactly two tabs: **Home** and **Ажиллагаа**. Home is a compact
garage/device dashboard; Ажиллагаа contains channel control, RF graphs and tests. All browser requests go
through `/api`; only the backend talks to ESP32. There is one backend, not Express
and a second parallel service.

## Working workflow

BEFORE: read this file and the relevant docs below, then inspect only necessary
source files. ACTION: implement within the existing architecture and update docs.
AFTER: run relevant checks, record real results and unresolved issues. A build or
mock never proves device connectivity or physical motion.

- [Two-tab UI and RF monitoring](docs/UI_RF_REDESIGN.md)
- [Architecture and verification log](docs/SMART_HOUSE_V2.md)
- [Verified V2 hardware and API contract](firmware/V2_API.md)
- [Legacy push/poll firmware integration](firmware/INTEGRATION.md)

## Run

Node 20.12+ (current development runtime: Node 22). `npm install`, then `npm run dev`.
Frontend: http://localhost:3000. Backend: http://localhost:8080.

Run the app once. If it is already running, open the existing browser address.
The launcher checks both ports before starting and leaves existing processes alone.
To restart, press Ctrl+C in the terminal running the previous server, then run
`npm run dev` again.

The local `.env` is read by the backend; `.env.example` documents its shape:

```env
ESP32_API_KEY=REPLACE_WITH_DEVICE_KEY
ESP32_AUTO_DISCOVER=true
# Optional preferred address:
# ESP32_URL=http://REPLACE_WITH_ACTUAL_ESP32_IP
```

The device key is stored only in ignored server configuration. Never add a
`NEXT_PUBLIC_` prefix to it or put it in browser storage. The local key has been
configured. Start the app with the computer and ESP32 on the same Wi-Fi:
the backend automatically finds and connects to the authenticated V2 board.
No IP entry or Connect button is required. If a preferred `ESP32_URL` is present,
it is tried first; discovery recovers when that address changes. The previously
reported `172.20.10.3` did not respond to the December 1 live check.
Restart `npm run dev` after changing `.env` or updating backend code.

Discovery reads `/api/status` on private IPv4 interfaces, excludes this computer,
respects small hotspot subnets, and bounds larger networks to the local /24.
Up to eight probes run concurrently (650 ms per request). Only hosts challenging
with HTTP 401/403 receive the device key; a successful authenticated V2 schema
and connected Wi-Fi are required. Searches run in the background, no more than
once every 30 seconds, and stop on server shutdown. The discovered address stays
in memory; restarting searches again. Set `ESP32_AUTO_DISCOVER=false` to use only
a fixed address. Wi-Fi client isolation or a powered-off board prevents discovery.

Serial Monitor at **115200 baud** prints `ESP32 IP: ...` in the V2 sketch.
As verified on November 28, this Mac's en0 address is **172.20.10.2**; that is not
the ESP32 address. Recheck after network changes. Gateway, computer and ESP32
addresses must be independently identified.

```sh
npm run check:device                 # read-only status check plus automatic discovery
npm run check:device -- http://IP    # optional target override, key still from .env
```

The checker rejects this computer's addresses before sending device requests.
Use the same 2.4 GHz network and allow LAN connections to/from the ESP32.
No garage motion, carrier test, reset or calibration runs automatically.

## Browser authentication

The existing single-user backend uses `USER_TOKEN` (development fallback:
`garage-demo-token-change-me`). Save a configured user token with the Settings button on `/lab`
or local storage `garageToken`. This is a user token, never the ESP32 device key.
Legacy firmware uses a separate `DEVICE_TOKEN`.
Use unique tokens and HTTPS before exposing the prototype outside a trusted LAN.

## Screens and data

- `/` — **Home**: existing open/close/stop, AUTO/MANUAL, reported door state,
  ultrasonic distance, servo positions, ESP32/Wi-Fi status and RF summary. Desktop
  uses the viewport below the 64 px header; short/mobile screens retain one page
  scroll for accessibility. The house illustration follows the supplied photo.
- `/lab` — **Ажиллагаа**: local channel preview (0–125, default 76), MHz, confirmed
  settings, explicit Apply, timed carrier (100–2000 ms), real RF graph, comparisons.
  Power/rate are in expandable controls. Settings/calibration remain in a dialog;
  legacy query links still lead here. No third primary tab or CSV export exists.
- The RF graph shows actual filtered mV, adaptive baseline mV and firmware-relative
  dB with separate axes/legend. Voltage change is live minus baseline. Signal % is
  a detector index, not RF power %. dBm is shown only when calibrated and is an
  estimate; the UI never classifies a reading as medically safe/unsafe.
- Start RF Test records real status samples observed while carrierActive was true
  on the confirmed channel/power/rate. No sample means no saved result. Manually
  stopped, disconnected or unconfirmed tests are not saved as completed trials.
- Frequency comparisons match the user's condition note, power, rate and duration.
  The user must keep physical antenna/distance/environment unchanged; the system
  cannot verify those conditions. No automatic frequency sweep or repeated carrier.
- Live server history: 180 entries; UI shows 120. During an explicitly started
  carrier test the backend requests bounded extra status samples at ~75 ms after
  each completed read. Actual timing depends on HTTP/firmware latency; a 100 ms
  test may be missed. Only firmware owns the carrier timeout.
- Local browser storage retains 60 RF trials, 120 manual records and 120 legacy
  snapshots. Manual entry remains clearly separate and never enters RF test results.
  Existing legacy five-second measurements stay in backend data/state.json (500).
- **RF хэмжилт** opens a Mongolian educational dialog with household illustrations,
  optional exposure-reduction choices, measurement limits and verified WHO/ICNIRP
  links. AD8317 does not identify the transmitter, measure SAR/W/m² or diagnose
  health risks. This is not a medical/professional exposure meter.
- Servo reports confirm firmware state, not physical position; no limit switches.

## V2 backend routes

All require `Authorization: Bearer <USER_TOKEN>`. Backend forwards the device key
as `X-Device-Key` and strips unrecognized status fields.

| Backend route | ESP32 route | JSON body |
| --- | --- | --- |
| GET `/api/garage/status` | GET `/api/status` | None |
| POST `/api/garage/control` | POST `/api/garage` | `{ "action": "open|close|stop|auto|manual" }` |
| POST `/api/garage/nrf/config` | POST `/api/nrf/config` | `{ "channel": 76 }` or full `{ "channel": 76, "power": 1, "rate": "250KBPS" }` |
| POST `/api/garage/nrf/carrier` | POST `/api/nrf/carrier` | `{ "enabled": true, "durationMs": 500 }` or `{ "enabled": false }` |
| POST `/api/garage/rf/reset` | POST `/api/rf/reset` | `{}` |
| POST `/api/garage/rf/calibrate` | POST `/api/rf/calibrate` | `{ "referenceMv": 1450, "referenceDbm": -30 }` |

Status envelope: `{configured, online, lastSeen, error, device, history}`. Failed
polls return a diagnostic envelope, never new samples. Commands validate before
network access, have no automatic retries, and refresh GET status after acceptance.
A POST response does not mean motion completed. See the contract for ranges.

## Structure

`app/components/`: shared desktop navigation, photo-based CSS house, telemetry
monitor, slider. `app/lib/`: hardware polling and freshness/mapping helpers.
`app/lab/`: RF experiments and comparison. `server/hardware.js`: isolated V2
transport, validation, sanitization, bounded history. `server/discovery.js`: bounded
same-Wi-Fi discovery. `server/index.js`: existing
authenticated HTTP routes plus V2 routes. `next.config.js`: backend rewrite
(`GARAGE_API_ORIGIN` override). `scripts/dev.js`: starts/stops both processes.

## Checks

```sh
npm test
npm run build
npx playwright install chromium   # once, if browser is missing
npm start -- --hostname 127.0.0.1  # terminal 1, after build
npm run test:lab:browser           # terminal 2, mocked UI checks
```

`LAB_TEST_URL` and `PLAYWRIGHT_EXECUTABLE_PATH` override the test origin/browser.
Mocks never contact hardware. Current results and environmental limitations are
recorded in docs/SMART_HOUSE_V2.md. Next.js was upgraded from 16.4.3 to 16.4.6;
installation audit reported zero vulnerabilities on November 28, 2026.

## Smooth runtime and device sizes

For daily use, run the optimized build instead of the development compiler:

```sh
npm run build
npm run serve
```

`serve` starts the backend and Next production server together on 8080 / 3000.
Stop the existing dev process first. `npm run dev` remains available for editing.

- Polling is sequential, aborts on navigation, pauses in hidden/offline browser
  tabs, resumes on visibility/network/focus, and backs off after errors.
- V2 mode skips legacy polling. Phone controller requests `?history=0`; Ажиллагаа requests up to 120 samples; Home requests zero. Backend accepts 0–180 and retains
  its bounded 180 samples. Legacy events/measurements accept a bounded `?limit=`.
- Recharts loads on demand; the desktop monitor does not mount below 768 px.
  Chart components are memoized, resize updates are debounced, slider storage
  writes are debounced, and unchanged responses keep their existing references.
- Mobile inputs use 16 px text, controls provide 44 px touch areas, safe-area
  spacing is supported, and the controller has a two-column tablet layout.
- Manual record IDs work over plain-HTTP LAN access without `crypto.randomUUID`.
  Requests use an AbortController deadline without requiring AbortSignal.any.

These changes reduce unnecessary work; they are not a measured FPS or universal
browser compatibility guarantee. Browser scenarios cover widths 320–1920 px,
manual and V2 flows, and visibility pause/resume, when Chromium can run.

## Navigation and text

The top navigation contains only Home and Ажиллагаа. Active styling uses background
and text color, with no left indicator. Technical settings use a dialog or inline
expansion. Existing routes/API clients remain in place. RF education is behind the
RF хэмжилт button rather than repeated across the dashboard.
# Mini-house
