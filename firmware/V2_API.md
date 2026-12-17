# Smart House V2 — verified device contract

Inspected 2026-11-28 at `/Users/brian/Documents/Arduino/nrf_v3/nrf_v3.ino`.
This file matches the user-provided Wi-Fi/device-key configuration and all six
requested endpoints. It has not been confirmed as the currently uploaded image.
No external Arduino files were modified. Secrets are not copied into this doc.

## Network

Firmware is an HTTP server on port 80, not a push client. It connects to Orgil and
prints `ESP32 IP: ...` at 115200 baud. Every route checks `X-Device-Key`.
Frontend → existing authenticated Node backend on 8080 → ESP32 port 80.
Optional `ESP32_URL` must be the board's own IP, not gateway or computer address.
The backend now automatically discovers authenticated V2 boards on its local
private IPv4 subnet when no address is set or the configured address fails.
Discovery only sends GET status requests and requires no firmware changes.

## Pins and motor mapping

| Component | GPIO |
| --- | --- |
| OLED SDA / SCL | 25 / 26 |
| nRF CE / CSN | 4 / 17 |
| SPI SCK / MISO / MOSI | 18 / 19 / 23 |
| HC-SR04 TRIG / ECHO | 5 / 16 |
| Servo 1 / Servo 2 | 13 / 14 |
| Buzzer | 2 |
| AD8317 VOUT | 34 |

Closed angles: servo1 0°, servo2 90°. Open: servo1 90°, servo2 0°.
House illustration normalizes servo1 / 90; legacy illustration uses angle / 180.
Garage status is OPEN, CLOSED, OPENING, CLOSING or STOPPED. `progress` is elapsed
motion percentage, not percentage open; when idle it reports 100 (STOPPED: 0).
`doorOpen` is a target-state variable, not a limit-switch reading.
AUTO detects <=20 cm, releases >23 cm (or echo timeout 0), close delay 350 ms.
Manual open/close/stop sets autoMode=false; auto restores ultrasonic automation.
Do not infer physical obstruction protection in MANUAL: sensor logic returns early.

## GET /api/status

Successful body (all values below describe types, not measured data):

```text
success: true
device: SMART_HOUSE_V2
uptimeMs: number
wifi: {connected: boolean, ip: string, rssi: number}
garage: {mode: AUTO|MANUAL, status, doorOpen: boolean, moving: boolean,
  stopped: boolean, distanceCm: number, servo1Deg: number, servo2Deg: number,
  progress: number}
rf: {rawMv, baselineMv, relativeDb, signalPercent, detected: boolean,
  peakRelativeDb, peakVoltage, minimumVoltage, calibrated: boolean,
  estimatedDbm: number|null}
nrf: {available: boolean, channel: 0..125, frequencyMHz: 2400+channel,
  power: 0..3, dataRate: 250KBPS|1MBPS|2MBPS, carrierActive: boolean}
lastCommand: string
```

Distance 0 means no valid echo, not a measured zero-centimeter distance.
RF is filtered with alpha 0.25; baseline adapts near normal levels. Relative RF
uses nominal −22 mV/dB, a 45 mV noise gate and detection hysteresis. Signal index
0–100 uses a 450 mV relative span; it is not RF power percentage. Relative dB and
signal index are zeroed when detection is off. Estimated dBm is null until a
known-reference calibration; a single reference does not characterize real slope.

## POST bodies

- `/api/garage`: `{action:"open"|"close"|"stop"|"auto"|"manual"}`.
- ESP32 `/api/nrf/config`: `{channel:0..125,power:0..3,rate:"250KBPS"|"1MBPS"|"2MBPS"}`.
  Backend `/api/garage/nrf/config` also accepts `{channel}` alone and fills omitted
  power/rate from its fresh device-confirmed status before forwarding this full
  firmware body. Firmware is unchanged; its three required fields are preserved.
  MIN/LOW/HIGH/MAX map to integers 0/1/2/3. Rejects unavailable nRF or active carrier.
- `/api/nrf/carrier`: `{enabled:true,durationMs:100..2000}` or `{enabled:false}`.
  Firmware clamps duration to 100–2000 ms and calls stop in its loop. Backend
  strictly rejects outside range. There is no automatic or continuous carrier.
- `/api/rf/reset`: `{}`. Rejects while carrier active; resets baseline/peaks.
- `/api/rf/calibrate`: `{referenceMv:0..3300,referenceDbm:-120..10}`. Uses known RF
  reference values; not inferred from an arbitrary voltage.

Success responses have `success:true`; errors have `success:false,error:string`.
Backend returns safe errors without forwarding arbitrary device error bodies.
Device authentication failures become DEVICE_AUTH_FAILED (502); user-token failures
remain 401. Invalid local JSON/parameters: 400; device conflict: 409. Poll timeouts
and network errors are reported in status.error with online=false.

## Limits

Server polls sequentially every second, request deadline 1500 ms, 750 ms cache,
shared in-flight status request, online freshness <5 seconds, history 180 samples.
Mutations serialize, validate strictly, do not retry and refresh status afterward.
Only the firmware's reported status confirms state; no physical motion testing has
been performed. Firmware-owned carrier timeout is source-verified and mocked, not
hardware-verified. No firmware upload was performed in this task.

During an explicitly started carrier, the backend performs bounded extra GET
status sampling (~75 ms after each completed request, no concurrent status read)
to observe short test windows. It never starts another carrier automatically.
A missed carrier window yields no frequency-comparison result.
