# Smart House — architecture and current verification

Updated 2026-11-28. Read README.md and firmware/V2_API.md first; legacy protocol
is documented in firmware/INTEGRATION.md.

## BEFORE

Read existing README, integration notes, work log, targeted page/components/styles,
backend routing, firmware handlers, tests and package configuration. Existing app:
Next.js/React, Node HTTP backend, Bearer user/device tokens, SSE available, UI polls.
No Express server is present. Preserve the existing backend/legacy APIs.

User enabled ESP32 and supplied V2 credentials, then requested advanced desktop UI
and a Next.js security upgrade. Found the matching V2 source in Arduino/nrf_v3.
It runs an HTTP server, so it will not update the legacy push/poll database.

## ACTION

- Upgraded Next.js 16.4.3 → 16.4.6 (latest stable registry release checked today).
  Installation reported 0 vulnerabilities. React versions were unchanged.
- Added shared desktop sidebar, full-width controller, larger photo-based house,
  RF graph, diagnostics/servo information and historical events. Mobile remains
  compact. Deep links /lab?tab=nrf|rf|history|settings select the correct section.
- Added server/hardware.js for verified V2 endpoints, server-only X-Device-Key,
  strict validation/status projection, timeouts, in-flight request coalescing,
  bounded history, sequential polling and explicit safe error states.
- Added six authenticated /api/garage routes to the existing server. Kept legacy
  routes. Exact-length timing-safe user authentication replaces truncated comparison.
- V2 home supports open/close/stop and auto/manual, reported servo positions and
  movement progress. Legacy control/5-second measurement remains the fallback.
  Stale telemetry no longer appears as live distance/door state after disconnect.
- Lab includes actual hardware apply/timed carrier/reset/reference calibration,
  filtered voltage, firmware-estimated relative dB and detector signal index,
  calibrated dBm only when reported, plus persistent before/after RF/nRF snapshots.
  Manual rows stay distinct. Signal-index difference is percentage points, not
  RF power %. Raw-voltage comparison estimates use the nominal −22 mV/dB slope.
- `.env` stores the user's device key with owner-only file permissions; ignored by
  Git, never imported by frontend. ESP32_URL is blank pending the board's address.
  `.env.example` has placeholders only. check:device refuses this computer's IP.

Relevant source map:
app/components/DashboardFrame.jsx (shared navigation), House.jsx (miniature),
TelemetryMonitor.jsx (desktop data), ui/slider.jsx (Radix shadcn composition),
app/lib/use-hardware.js (poll/reconnect/control), device-state.js (freshness/map),
app/page.jsx (controller/legacy fallback), app/lab/page.jsx (experiments),
app/lab/measurements.js (manual validation/comparison), server/hardware.js (V2),
server/index.js (auth/routes/legacy persistence), scripts/check-device.js (read-only
LAN diagnostic), tests/hardware.test.js and tests/lab.test.js (mock/unit checks),
tests/lab.browser.mjs (browser scenarios). package files, CSS, README and hardware
docs also changed. No Git repository exists in this folder.

## AFTER — evidence

- `npm install next@latest`: PASS; installed 16.4.6, audited 78 packages,
  reported 0 vulnerabilities. Latest registry metadata and official November
  security release checked. No security reminder in the upgraded build.
- `npm test`: PASS, 16 tests. All hardware inputs/responses are mocked.
  Covers request bodies/routes, key rejection/redaction, timeouts including actual
  AbortSignal deadline, unavailable/disconnected/reconnected device, repeated polls,
  invalid commands/channel/power/rate/calibration, carrier lifecycle observation,
  baseline/calibration refreshed status, bounds and telemetry freshness.
- `npm run build`: PASS on 16.4.6, / and /lab generated. An initial UI build caught
  a state-declaration-order bug; fixed before the passing build.
- Browser tests: attempted with existing Chromium. See next update for result;
  prior attempts failed macOS MachPortRendezvous sandbox permission. Do not infer
  browser interaction or visual fidelity from compilation.
- `ifconfig en0` and diagnostic script confirm Mac IPv4 **172.20.10.2**. ARP lists
  this as permanent/local. Port-80 probe at that address failed. It is not a verified
  ESP32 address. No USB serial port was visible; Wi-Fi name/key do not identify IP.
- Saved legacy telemetry lastSeen: **2026-11-01T06:14:45.382Z**. No fresh push data.
  Current V2 source does not push to that API, explaining the protocol mismatch.
- Local Node HTTP probes were blocked by `connect EPERM`; cannot claim live endpoint
  or hardware verification. check:device exits 2 because ESP32_URL is unset.

## Remaining input / physical checks

Need actual `ESP32 IP: ...` value printed by Serial Monitor at 115200 baud and
confirmation nrf_v3 is the uploaded sketch. Set ESP32_URL in .env, restart dev,
then run check:device. Real auth/network/RF/servo/carrier/reset/calibration behavior
remains NOT TESTED. No movement/carrier/reset/calibration command was sent to real
hardware and no firmware was uploaded. The UI never claims limit-switch verification.

Sources:
- https://nextjs.org/blog/november-2026-security-release (patched 16.4.5 baseline)
- https://registry.npmjs.org/next/latest (16.4.6 checked on 2026-11-28)

Final checks and limits:
- Final `npm test`: 16/16 PASS after connection-event and control updates.
- Final `npm run build`: PASS, Next.js 16.4.6, / and /lab, no security reminder.
- Device key scan: PASS, key absent from all 13 generated browser JS bundles.
- `node --check`: PASS for backend, diagnostic script, browser test script.
- Browser attempt: BLOCKED by macOS `bootstrap_check_in ...
  MachPortRendezvousServer: Permission denied (1100)`. No desktop/mobile interaction
  or screenshot audit passed. Test script includes 390, 1280 and 1600 px viewports.
- V2 event history is bounded at 60; reported transitions/request acceptance only.
  Device command limit is 40/minute per address; stop remains available at the limit.
- No V2 IP was guessed or assigned. Backend key is configured but ESP32_URL remains
  blank. Read-only check:device exits 2 with an actionable IP instruction.
- Runtime restart: initial sandbox start hit listen EPERM; subsequent normal start
  found port 8080 occupied. lsof verified the existing process cwd was this project,
  and its Next process was still 16.4.3. Gracefully stopped that project's launcher
  with SIGINT and restarted `npm run dev`. New startup confirms backend on 8080,
  Next.js **16.4.6** ready on 3000. Left running. This confirms runtime version/startup,
  not successful browser requests or physical-device connectivity.

## Runtime refinement — 2026-11-28

BEFORE: reread current README, API contract, log, AGENTS.md, installed Next guides
(lazy loading, production checklist, viewport), then targeted polling, pages,
charts, styles, launcher and tests. Found redundant legacy polling during V2,
eager desktop chart imports on phones, synchronous slider storage writes, modern
AbortSignal helpers and secure-context-only randomUUID in LAN workflows.

ACTION:
- Added app/lib/http.js (compatible deadlines, safe user-token read, LAN record
  IDs, stable response references), polling.js (testable sequential scheduler),
  use-polling.js (visibility/offline/focus lifecycle), use-wide-screen.js.
- Hardware hook avoids late GET overwrites after commands and retries without
  overlapping polls. Legacy reads stop under V2, use bounded list queries and
  slow down while offline. Backend device failures back off 2/4/8/10 seconds.
- Added validated ?history=0..180 (default 180) on V2 responses. Phone controller
  uses zero, tablet/desktop/lab use 120. This changes response size, never samples.
  Historical event/measurement GETs accept ?limit=1..500 with existing defaults.
- MeasurementCharts.jsx defers Recharts, memoizes charts and debounces resize.
  Desktop monitor mounts only at >=768 px. Lab writes storage after 250 ms idle
  and flushes the latest pending value at pagehide/navigation. CSV download keeps
  the object URL alive for one second for browser compatibility.
- Added tablet two-column layout, larger touch targets, 16 px mobile form fields,
  safe-area viewport/spacing and preserved reduced-motion support.
- Added npm run serve for both optimized production services; launcher now keeps
  failure exit codes. Browser scenarios include 320, 390, 768, 1024, 1280, 1600,
  1920 px and V2 command/snapshot plus visibility behavior (mocked, not hardware).

AFTER:
- npm test: 26/26 PASS. Added slow-request cancellation/no-overlap, pause/resume,
  unmount, retry timing, auth/JSON errors, LAN IDs, payload bounds and backoff.
- Production build: PASS on Next 16.4.6; final rerun follows final UI adjustments.
- Browser retest: BLOCKED at Chromium launch with the same macOS Mach rendezvous
  Permission denied (1100). None of the expanded browser assertions ran.
- Generated production HTML initially references 598.2 KiB JS for / and 633.9 KiB
  for /lab (uncompressed, before final minor adjustments). These are artifact
  sizes, not measured network transfer, interaction latency or FPS.
- Device check still exits 2: ESP32_URL unset; computer address still 172.20.10.2.
  No hardware control/test was issued. Every-device physical/browser performance
  remains unverified; no invented live readings or frame-rate claims.

Final runtime refinement results:
- Final npm test: 26/26 PASS; final npm run build: PASS, Next 16.4.6.
- Browser key exposure scan: PASS across 16 generated JS bundles.
- Syntax checks: PASS for browser test, HTTP backend and process launcher.
- Verified old launcher cwd, gracefully stopped it to try production mode.
  `npm run serve` was blocked by sandbox listen EPERM on 8080 (exit 1, correctly
  preserved by the launcher). Restored the previously permitted `npm run dev`:
  API reported listening on 8080 and Next 16.4.6 ready on 3000. Left dev running.
  Production build/launcher are ready; production runtime was not verified here.
- Final history display keeps recorded firmware relative dB with the saved
  snapshot instead of recomputing it against an adapting future baseline.

Connection investigation — 2026-11-28:
- Backend configuration check confirms ESP32_URL is blank and key is configured.
  This is why the app cannot target the powered-on board. Legacy lastSeen is still
  November 1; V2 does not use legacy push telemetry.
- en0 remains 172.20.10.2 (computer). ARP now also lists 172.20.10.3. It is only a
  candidate neighbor, not a verified ESP32. Unauthenticated status probes to that
  neighbor and local backend were denied with EPERM. No key was sent to the peer.
- Asked for the actual Serial Monitor `ESP32 IP:` line. No address guessed or saved.
- Replaced misleading generic waiting text with specific connection messages and
  a visible setup/error notice on the controller, including mobile. Reused the
  diagnostic text in the desktop monitor. This is UI clarity, not a connection fix.
- Connection-message production build: PASS on Next 16.4.6. Actual device connection remains unverified pending its IP.


User supplied complete uploaded-code text and hotspot screenshot (2026-11-28):
- Supplied source confirms the documented V2 API contract. Screenshot identifies
  computer 172.20.10.2, router 172.20.10.1, /28 mask; it does not identify board IP.
- ARP still lists 172.20.10.3 as a candidate. The read-only authenticated diagnostic
  returned DEVICE_UNREACHABLE without a device response. Prior EPERM evidence and
  error collapsing prevented distinguishing local denial from real unreachable.
- Added NETWORK_PERMISSION_DENIED for EPERM/EACCES with a separate Mongolian UI
  message. No raw error/key is exposed. Added a mocked regression check.
- Requested user-run terminal diagnostic for the candidate; still no verified
  ESP32 IP. .env address remains blank; no arbitrary IP/configuration or firmware
  changes and no garage/carrier/calibration commands were issued.
- Permission-diagnostic regression: npm test 27/27 PASS; production build PASS. Actual ESP32 response remains unverified.


Verified device address and configuration — 2026-11-28:
- User ran the authenticated read-only diagnostic outside the agent sandbox.
  Supplied result: target http://172.20.10.3, online:true, error:null,
  device SMART_HOUSE_V2, wifi.connected:true, wifi.ip 172.20.10.3, RSSI -59.
  This is user-provided live-device evidence, not an agent-run hardware test.
- Saved ESP32_URL=http://172.20.10.3 in ignored owner-only .env; existing key
  preserved. This supersedes earlier notes saying the board address is unknown.
- Reported garage AUTO / OPEN, distance 16 cm, servos 90° / 0°. nRF available,
  channel 76, LOW, 250KBPS, carrier inactive. RF calibrated:false, dBm:null.
  Reported RF relative dB and signal index are firmware calculations, not absolute
  calibrated power. Physical motion/control tests remain unperformed.
- Gracefully restarted the verified project launcher. Backend reported listening on 8080; Next 16.4.6 ready on 3000 with .env loaded. Left running. No movement/RF command sent and no claim of browser or physical motion verification.


Duplicate startup fix — 2026-11-28:
- User's EADDRINUSE was a second launch while the existing API and frontend were
  listening on 8080/3000. lsof confirmed the API cwd is this project.
- Launcher now checks both ports before spawning either child, explains occupied
  ports in Mongolian, exits nonzero and does not kill/restart existing services.
- Added a safe API listen-error handler for standalone starts / port races,
  avoiding the uncaught Node error stack and closing hardware polling on failure.
- README documents one running instance and Ctrl+C before intentional restart.
- Validation: node --check passed for launcher and backend. Actual duplicate npm run dev returned exit 1 with the new two-port guidance and no uncaught stack; it spawned no child processes. Existing listeners were not stopped.


Text/sidebar cleanup — 2026-11-28:
- Read current navigation/pages/CSS (including existing user edits that had already
  removed sidebar slogans) and the installed Next linking guide.
- Removed marketing headings, repeated helper paragraphs, obsolete architecture
  text in settings, and the boilerplate footer. Kept concise measurement/estimate
  labels and moved RF context into expandable details. Simplified connection text.
- Rebuilt sidebar markup without empty placeholders, shortened navigation labels,
  separated brand/navigation and pinned Settings last on desktop. Below 1024 px,
  the same navigation is a compact horizontal row, replacing duplicate lab tabs.
- Kept modified-click behavior, added popstate sync and normal section history,
  and updated existing mocked browser selectors to match the new labels.
- No hardware, credentials, measurements or backend behavior changed.
- Validation: final production build PASS (/ and /lab); browser test script syntax PASS; targeted copy audit found none of the removed slogans/internal headings. Existing 3000/8080 listeners remain running. Browser appearance/interaction remains unverified due to the previously documented sandbox restriction.

Two-tab UI/RF redesign supersedes the six-section UI described above. Current
architecture, all changed/new files and exact checks are in docs/UI_RF_REDESIGN.md.
Home / Ажиллагаа use existing routes and Garage state; CSV/left marker removed.
Channel-only backend requests retain confirmed power/rate for the actual firmware.
Explicit carrier has bounded extra status reads; only observed carrier-active data
enters matched-condition frequency comparisons. RF education uses verified WHO,
ICNIRP and AD8317 sources. 34 automated tests and final build PASS; browser and
physical-device checks remain BLOCKED by the documented environment restrictions.

# Automatic same-Wi-Fi connection — December 1, 2026

The backend discovers an authenticated V2 ESP32 without manual IP entry and
repeats discovery after connection loss/IP changes. `ESP32_API_KEY` remains
server-only; `ESP32_URL` is an optional first target. Discovery is bounded to
private local IPv4 subnets (at most the current /24), eight concurrent GET probes,
650 ms per request, and a minimum 30 seconds between searches. A status challenge,
successful device authentication and valid V2 schema are required. No garage or
RF actions run automatically. Shutdown aborts discovery. README documents limits.

Validation: 39/39 Node tests passed, including changed-IP recovery, throttling,
subnet bounds, read-only discovery and incompatible device rejection. The live
read-only checker ran outside the sandbox on computer address 172.20.10.2; neither
the saved target 172.20.10.3 nor discovery returned a reachable V2 board. Automatic
physical-device connection remains unverified until the ESP32 is reachable on
the same Wi-Fi. No firmware upload was performed.
