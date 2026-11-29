# Home / Ажиллагаа redesign — 2026-11-28

## BEFORE

Read all project MD files (README, AGENTS, V2_API, legacy INTEGRATION and work log),
then targeted frontend pages/components/state/client, backend transport/routes,
existing tests, package configuration and installed Next linking/lazy-load guides.

Existing stack: Next 16.4.6 / React 19, CSS, Radix-based Slider, Recharts; Node HTTP
backend on 8080 (not Express). Preserved it; added no dependencies. Existing
user/device authentication, rewrites, polling, manual/legacy records and Garage
command flow remain. User previously verified the V2 device at 172.20.10.3; that
is earlier user-run evidence, not a new physical test of this redesign.

## ACTION

- Exactly two main links: Home `/`, Ажиллагаа `/lab`. Removed the six-item sidebar,
  active left marker, duplicated tabs, CSV button/export code and related copy.
- Home keeps the existing control functions but replaces the oversized layout with
  a viewport-sized garage + sensor/connection/RF summary grid. At desktop >=1024
  and height >=600 it uses the available height under the header. Short/mobile
  screens scroll the document instead of clipping controls or nesting scrollers.
- Added local UI primitives (Button/Card/Badge/Tabs/Tooltip/Separator/Dialog), reusing
  project CSS. Slider remains the existing Radix/shadcn composition. Dialog uses
  native modal focus/Escape semantics; no second UI framework or new dependency.
- Ажиллагаа keeps the existing hardware hook/API client and bounded history.
  Preview channel defaults to 76; MHz = 2400 + channel. Apply changes confirmed
  values only from refreshed status. Carrier locks channel/power/rate controls.
- Actual firmware requires channel, power and rate. Backend accepts channel-only
  and fills the latter two from reported device settings; full existing requests
  remain compatible. Rejects config while carrier is active before sending POST.
- Explicit timed carrier only, 100–2000 ms, never auto-repeated. Backend optionally
  samples GET status at ~75 ms after completed reads while observing that test,
  bounded by duration +150 ms; firmware retains the actual transmission timeout.
- Trials use real samples with carrierActive=true, matching channel/power/rate,
  and server timestamps after the captured pre-test status. Save measured baseline,
  average test mV, voltage difference, firmware-estimated relative dB, sample count,
  channel/MHz and user condition note. No samples => no result. Manual stop/disconnect
  does not create a completed trial. Physical conditions remain user-controlled.
- Comparison groups require identical condition note/power/rate/duration. Manual
  records remain accessible in an expansion, separate from device-only trials.
- Live graph shows baseline mV, filtered RF mV and relative dB on separate axes,
  with neutral colors and tooltips. Peak/minimum/index/calibration states retained.
- RF хэмжилт dialog has Mongolian content, a household RF diagram, seven optional
  reduction choices, explicit non-medical limitations and official source links.

## Changed files

- app/components/DashboardFrame.jsx — two-tab header.
- app/page.jsx — Home layout, existing Garage state/commands retained.
- app/lab/page.jsx — activity controls/graphs/dialogs/comparison; CSV removed.
- app/components/MeasurementCharts.jsx — live RF and frequency comparison charts.
- app/globals.css — layout, controls, responsive, dialog and RF illustrations.
- app/lib/http.js — preserves safe backend error code for readable feedback.
- server/hardware.js — partial config adapter and bounded status sampling.
- tests/hardware.test.js, tests/lab.browser.mjs — integration/regression scenarios.
- README.md, firmware/V2_API.md, docs/SMART_HOUSE_V2.md — current architecture/API.

New files:
- app/components/ui/primitives.jsx — small shared UI components.
- app/components/RFInfoDialog.jsx — RF education and diagram.
- app/lab/experiments.js — device-only trial aggregation and matching.
- tests/experiments.test.js — missing/mismatched/sample-boundary cases.
- docs/UI_RF_REDESIGN.md — this audit.

## Sources checked

Read 2026-11-28; WHO pages carry their own older publication dates. Summaries are
educational, not a new medical risk assessment or a claim of universal zero risk.

- WHO EMF Q&A: https://www.who.int/news-room/questions-and-answers/item/radiation-electromagnetic-fields
- WHO wireless backgrounder: https://www.who.int/teams/environment-climate-change-and-health/radiation-and-health/non-ionizing/wireless
- ICNIRP 2020: https://www.icnirp.org/en/activities/news/news-article/rf-guidelines-2020-published.html
- ICNIRP FAQ: https://www.icnirp.org/en/rf-faq/index.html
- AD8317: https://www.analog.com/media/en/technical-documentation/data-sheets/AD8317.pdf

## AFTER

- npm test: PASS, 34 mocked/unit tests. Includes partial config, active-carrier
  rejection, bounded status sampling/no retransmission, sample timing/filtering,
  no data => no fabricated result, and comparison condition isolation.
- npm run build: PASS on Next 16.4.6 (/ and /lab).
- Separate TypeScript/lint: NOT CONFIGURED (JavaScript project, no lint script).
  JSX is compiled by Next; Node syntax checks cover server/helpers/test script.
- Browser/responsive/dialog/full command UI assertions: attempted, result below.
- Real hardware: read-only check attempted; NETWORK_PERMISSION_DENIED in the agent
  sandbox. No physical garage/carrier/calibration commands sent. Therefore real
  Garage actions, nRF apply, live plot, carrier timing are NOT VERIFIED here.

Browser test covers widths 320,390,768,1024,1280,1600; asserts two links, Home desktop
viewport fit, no CSV, preview/confirmed separation, apply error, carrier lock and
real-fixture trials, dialog/Escape/links, offline/auth/reconnect and no runtime errors.
Passing build/unit tests do not establish that those browser assertions passed.

- Manual records retain an optional before/after comparison chart and baseline control, separate from device-only frequency trials.
- Browser retest: BLOCKED at Chromium launch by macOS MachPortRendezvous permission (1100). No browser assertions ran.
- Artifact audit: PASS, two main navigation links in both generated pages; device key absent from 15 JS bundles. Application CSV/left-marker source search returned no matches.

Final verification:
- Final npm test: 34/34 PASS (mocked device and pure/runtime checks).
- Final npm run build: PASS, / and /lab. No new dependency installed.
- Final HTML audit: two primary links named Home / Ажиллагаа on both pages.
- Final credential audit: key absent from 15 generated browser JavaScript files.
- Browser test syntax and backend/experiment helper syntax: PASS.
- Browser interaction/viewport/Dialog/source-link click checks: BLOCKED at browser
  launch, not PASS. Physical command/graph/calibration checks: NETWORK_PERMISSION_DENIED.
- No independent ESLint or TypeScript project is configured; no lint PASS claimed.
- At restart time there were no existing listeners. Started npm run dev; API
  reported listening on 8080 and Next 16.4.6 ready on 3000 with .env loaded.
  This loads the new backend config adapter/sampling. Startup is not HTTP/browser
  or physical hardware proof. Left the app running; do not start a second copy.
