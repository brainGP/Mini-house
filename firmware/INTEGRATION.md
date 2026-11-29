# Legacy push/poll firmware integration

For Smart House V2 (Arduino/nrf_v3), use [V2_API.md](V2_API.md). The legacy protocol below belongs to the checked-in smart_garage_web sketch and is preserved for backward compatibility.

# ESP32 integration notes

The original sketch was inspected at `~/Documents/Arduino/oled_distance/oled_distance.ino`. Keep it as-is while the web scaffold is reviewed. Its GPIO assignments, 30 cm detect / 35 cm release hysteresis, 3 second delay, and reopen-on-return behavior are local safety behavior and must remain authoritative.

## Device protocol

Use HTTPS in deployment. Device requests use `Authorization: Bearer <DEVICE_TOKEN>`; never send the device token to the browser. The initial backend accepts:

`POST /api/device/telemetry`

```json
{"status":"OPEN","mode":"AUTO","distanceCm":24.8,"vehicleDetected":true,"thresholdCm":30,"releaseCm":35,"closeDelaySec":3,"servoAngle":180,"rssi":-58,"firmware":"1.0.0"}
```

`POST /api/device/poll` returns either a command (`id`, `action`, `mode`, `settings`, `expiresAt`) or `{"id":"","action":"none"}`. Poll every 500–1000 ms when connected, only send a command once per ID, discard it after `expiresAt`, and acknowledge with:

`POST /api/device/ack` — `{"id":"<uuid>","status":"accepted|rejected|completed","reason":"optional"}`

Use `accepted` as soon as the device has validated and started the safe action, `completed` only once the commanded state is physically reached, and `rejected` for unsafe or invalid actions. For close, check `carDetected` immediately before calling the same `closeDoor()` used by automation; reject if detected. Keep the existing `updateDoor()` return-during-closing branch active. A remote open must set the same target state as `openDoor()`. Do not set a browser-visible state optimistically.

## Non-blocking integration requirements

The sketch currently performs all work in `loop()`. Do not add `HTTPClient::POST()` or a synchronous long-poll there: those can stall sensor checks and the 15 ms servo updates. Use an asynchronous HTTP client or a dedicated FreeRTOS network task with a bounded queue; network callbacks enqueue parsed commands and local loop code consumes them. Add reconnect backoff, a 3–5 second server heartbeat timeout, command ID deduplication, and strict JSON/expiry validation. Keep sensor/door/buzzer/OLED functions running when Wi-Fi is absent. Consider limiting ultrasonic echo timeout to the shortest value compatible with the configured distance and verify the HC-SR04 ECHO voltage divider for the ESP32's 3.3 V GPIO.

This is a protocol/integration plan, not a tested firmware patch. No board, Wi-Fi credentials, backend URL, or hardware test fixture is available in this workspace.

## V2 boundary and verification correction — 2026-11-28

The checked-in sketch is the legacy push/poll integration, not the requested
Smart House V2 HTTP server. Do not point a V2 proxy at it. The verified V2 contract is now documented in V2_API.md, including
JSON bodies/status fields for `/api/status`, `/api/garage`, `/api/nrf/config`,
`/api/nrf/carrier`, `/api/rf/reset` and `/api/rf/calibrate`, authenticated with
`X-Device-Key`. See ../docs/SMART_HOUSE_V2.md for current integration and test results.

There are no physical limit switches. For this prototype, a completed command or
reported servo angle confirms only firmware-reported motion/target completion;
it does not verify that the physical garage door reached its position. The older
wording above about a physically reached state must not be treated as proof.
The photo-based browser house uses that reported servo angle, not a position sensor.

`172.20.10.2` was supplied as hotspot gateway, not a verified device address. The
legacy `GARAGE_API_HOST` must be the independently discovered computer LAN IP;
future `ESP32_URL` must be the independently discovered ESP32 IP. Neither address
can be inferred from the gateway. Device credentials remain on server/firmware.

Current network correction (2026-11-28): ifconfig confirms this Mac has 172.20.10.2. It is not the ESP32 address. The earlier gateway description was user-supplied and was not a live network observation. V2 ESP32_URL still needs the board IP.
