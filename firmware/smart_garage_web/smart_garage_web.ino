/*
  Smart Garage web-connected firmware

  Start the Node API on the same Wi-Fi network, then set GARAGE_API_HOST below
  to the computer's LAN IPv4 address. Required Arduino libraries:
    - Adafruit GFX Library
    - Adafruit SSD1306
    - ESP32Servo

  Local sensor/door automation runs in loop() on core 1. Wi-Fi and bounded,
  short-timeout HTTP requests run in a low-priority FreeRTOS task on core 0.
  Losing Wi-Fi does not stop sensor checks, LEDs, OLED, buzzer, or servo logic.
*/

#include <WiFi.h>
#include <WiFiClient.h>
#include <HTTPClient.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <ESP32Servo.h>

// ----------- CHANGE THESE FOUR VALUES BEFORE UPLOADING -----------
#define WIFI_SSID       "Orgil"
#define WIFI_PASSWORD   "12345678910"
#define GARAGE_API_HOST "172.20.10.2" // computer LAN IP, not localhost
#define DEVICE_TOKEN    "garage-device-token-change-me" // match API DEVICE_TOKEN

static const uint16_t API_PORT = 8080;
static const char *DEVICE_ID = "garage-esp32-01";

// ----------- EXISTING HARDWARE PINS -----------
#define TRIG_PIN       17
#define ECHO_PIN       16
#define RF_DETECTOR_PIN 34 // AD8317 VOUT / detector module analog output
#define RED_LED_PIN    12
#define GREEN_LED_PIN  13
#define BUZZER_PIN     4
#define SERVO_PIN      14
#define OLED_SDA       21
#define OLED_SCL       22

// ----------- LOCAL AUTOMATION DEFAULTS -----------
static float detectionDistanceCm = 30.0f;
static float releaseDistanceCm = 35.0f;
static uint32_t closeDelayMs = 3000;
#define SERVO_INTERVAL  15
#define SENSOR_INTERVAL 100
#define CLOSED_ANGLE    0
#define OPEN_ANGLE      180
#define SCREEN_WIDTH    128
#define SCREEN_HEIGHT   64
#define OLED_ADDRESS    0x3C

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Servo garageServo;

enum DoorState { DOOR_CLOSED, DOOR_OPENING, DOOR_OPEN, DOOR_CLOSING };
enum RunMode { MODE_AUTO, MODE_MANUAL };
enum RemoteAction { ACTION_OPEN, ACTION_CLOSE, ACTION_MODE, ACTION_SETTINGS, ACTION_MEASURE };
volatile DoorState doorState = DOOR_CLOSED;
volatile RunMode runMode = MODE_AUTO;
int currentAngle = CLOSED_ANGLE;
int targetAngle = CLOSED_ANGLE;
volatile bool carDetected = false;
bool manualCloseOverride = false;
bool oledAvailable = false;
bool buzzerAvailable = false;
float distanceCm = -1;
unsigned long lastSensorTime = 0, lastServoTime = 0, lastDisplayTime = 0;
unsigned long carLeftTime = 0;
uint8_t nearReadings = 0;
uint8_t clearReadings = 0;

const int melody[] = {523, 659, 784, 1047, 784, 1047};
const int noteDuration[] = {180, 180, 180, 350, 180, 400};
const int melodyLength = sizeof(melody) / sizeof(melody[0]);
int noteIndex = 0;
bool melodyPlaying = false;
unsigned long noteStartTime = 0;

struct RemoteCommand {
  char id[40];
  RemoteAction action;
  RunMode mode;
  float threshold;
  uint16_t delaySec;
};
struct CommandAck {
  char id[40];
  char status[12];
  char reason[100];
};
struct RfMeasurement {
  char commandId[40];
  uint32_t durationMs;
  uint16_t sampleCount;
  uint16_t averageMv;
  uint16_t minimumMv;
  uint16_t maximumMv;
};

QueueHandle_t commandQueue;
QueueHandle_t executeQueue;
QueueHandle_t ackQueue;
QueueHandle_t measurementQueue;
portMUX_TYPE telemetryMux = portMUX_INITIALIZER_UNLOCKED;
volatile bool networkOnline = false;
volatile bool networkFallbackAuto = false;
volatile bool vehicleSnapshot = false;
volatile int angleSnapshot = 0;
volatile int stateSnapshot = DOOR_CLOSED;
volatile int modeSnapshot = MODE_AUTO;
volatile float distanceSnapshot = -1;
volatile int rssiSnapshot = 0;
volatile bool commandActive = false;
String lastCommandIds[16];
uint8_t lastCommandIndex = 0;
bool rfMeasurementActive = false;
RemoteCommand rfMeasurementCommand{};
uint32_t rfMeasurementStarted = 0, rfLastSampleAt = 0;
uint64_t rfVoltageSum = 0;
uint16_t rfSampleCount = 0, rfMinimumMv = 3300, rfMaximumMv = 0;

void stopBuzzer() {
  if (buzzerAvailable) ledcWriteTone(BUZZER_PIN, 0);
  melodyPlaying = false;
}
void startMelody() {
  if (!buzzerAvailable) return;
  noteIndex = 0; noteStartTime = millis(); melodyPlaying = true;
  ledcWriteTone(BUZZER_PIN, melody[noteIndex]);
}
void updateMelody() {
  if (!melodyPlaying) return;
  unsigned long now = millis();
  if (now - noteStartTime >= (unsigned long)noteDuration[noteIndex]) {
    if (++noteIndex >= melodyLength) { stopBuzzer(); return; }
    noteStartTime = now;
    ledcWriteTone(BUZZER_PIN, melody[noteIndex]);
  }
}

float readDistance() {
  digitalWrite(TRIG_PIN, LOW); delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10); digitalWrite(TRIG_PIN, LOW);
  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (!duration) return -1;
  return duration * 0.0343f / 2.0f;
}

void openDoor() {
  targetAngle = OPEN_ANGLE;
  if (currentAngle < OPEN_ANGLE) doorState = DOOR_OPENING;
  carLeftTime = 0;
  digitalWrite(GREEN_LED_PIN, HIGH); digitalWrite(RED_LED_PIN, LOW);
}
void closeDoor() {
  targetAngle = CLOSED_ANGLE;
  if (currentAngle > CLOSED_ANGLE) doorState = DOOR_CLOSING;
}

void updateSensor() {
  unsigned long now = millis();
  if (now - lastSensorTime < SENSOR_INTERVAL) return;
  lastSensorTime = now;
  distanceCm = readDistance();
  bool wasDetected = carDetected;
  if (distanceCm > 0 && distanceCm <= detectionDistanceCm) {
    clearReadings = 0;
    if (nearReadings < 3) ++nearReadings;
    // Be conservative during closing: one in-range sample reopens immediately.
    // In all other states, three consecutive samples avoid false detections
    // caused by a single ultrasonic echo glitch.
    if ((doorState == DOOR_CLOSING && nearReadings >= 1) || nearReadings >= 3)
      carDetected = true;
  } else if (distanceCm < 0 || distanceCm >= releaseDistanceCm) {
    nearReadings = 0;
    if (clearReadings < 3) ++clearReadings;
    if (clearReadings >= 3) carDetected = false;
  } else {
    // Keep the previous hysteresis state in the 30–35 cm transition band,
    // but don't let samples from either side combine into a false debounce.
    nearReadings = 0;
    clearReadings = 0;
  }
  if (carDetected && !wasDetected) {
    // Preserve the original automatic arrival behavior in AUTO mode.
    if (runMode == MODE_AUTO || (doorState == DOOR_CLOSING && !manualCloseOverride)) openDoor();
    startMelody();
  }
  if (!carDetected && wasDetected) carLeftTime = now;
}

void updateDoor() {
  unsigned long now = millis();
  // Safety always applies, including manual mode and remote operation.
  if (carDetected && doorState == DOOR_CLOSING && !manualCloseOverride) openDoor();
  if (runMode == MODE_AUTO && !carDetected && doorState == DOOR_OPEN &&
      carLeftTime && now - carLeftTime >= closeDelayMs) closeDoor();
  if (now - lastServoTime < SERVO_INTERVAL) return;
  lastServoTime = now;
  if (currentAngle < targetAngle) { ++currentAngle; garageServo.write(currentAngle); }
  else if (currentAngle > targetAngle) { --currentAngle; garageServo.write(currentAngle); }
  if (currentAngle == targetAngle) {
    if (targetAngle == OPEN_ANGLE) doorState = DOOR_OPEN;
    else { doorState = DOOR_CLOSED; carLeftTime = 0; }
  }
}

void updateLEDs() {
  if (doorState == DOOR_OPEN || doorState == DOOR_OPENING) {
    digitalWrite(GREEN_LED_PIN, HIGH); digitalWrite(RED_LED_PIN, LOW);
  } else { digitalWrite(GREEN_LED_PIN, LOW); digitalWrite(RED_LED_PIN, HIGH); }
}

const char *doorName(int state) {
  switch (state) {
    case DOOR_CLOSED: return "CLOSED";
    case DOOR_OPENING: return "OPENING";
    case DOOR_OPEN: return (runMode == MODE_AUTO && !carDetected && carLeftTime) ? "WAITING" : "OPEN";
    case DOOR_CLOSING: return "CLOSING";
    default: return "ERROR";
  }
}
void updateDisplay() {
  if (!oledAvailable || millis() - lastDisplayTime < 200) return;
  lastDisplayTime = millis();
  display.clearDisplay(); display.setTextColor(SSD1306_WHITE); display.setTextSize(1);
  display.setCursor(0, 0); display.println("SMART GARAGE SYSTEM");
  display.drawLine(0, 12, 127, 12, SSD1306_WHITE);
  display.setCursor(0, 19); display.print("Distance: ");
  if (distanceCm < 0) display.println("--"); else { display.print(distanceCm, 1); display.println(" cm"); }
  display.setCursor(0, 32); display.print("Car: "); display.println(carDetected ? "DETECTED" : "NOT DETECTED");
  display.setCursor(0, 44); display.print("Door: "); display.println(doorName(doorState));
  if (runMode == MODE_AUTO && !carDetected && doorState == DOOR_OPEN && carLeftTime) {
    long remaining = (long)((closeDelayMs - min((unsigned long)closeDelayMs, millis() - carLeftTime)) / 1000);
    display.setCursor(0, 56); display.print("Closing in: "); display.print(remaining); display.println(" sec");
  }
  display.display();
}

bool postJson(const String &route, const String &body, int *statusCode = nullptr) {
  WiFiClient client;
  HTTPClient http;
  String url = String("http://") + GARAGE_API_HOST + ":" + API_PORT + route;
  if (!http.begin(client, url)) return false;
  http.setConnectTimeout(500); http.setTimeout(800);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  int code = http.POST(body);
  if (statusCode) *statusCode = code;
  if (code < 0) {
    Serial.printf("[API] %s failed: %s\n", route.c_str(), http.errorToString(code).c_str());
  } else if (code >= 400) {
    Serial.printf("[API] %s returned HTTP %d: ", route.c_str(), code);
    Serial.println(http.getString());
  }
  http.end();
  return code >= 200 && code < 300;
}
bool pollCommand(RemoteCommand *out);

// Small parser for the fixed, flat command response from this garage API.
// The command ID/action/mode values are generated by our server; settings are
// numeric. This avoids adding a separate JSON library to the Arduino project.
bool jsonStringField(const String &json, const char *field, char *out, size_t outSize) {
  char key[40];
  snprintf(key, sizeof(key), "\"%s\"", field);
  const char *p = strstr(json.c_str(), key);
  if (!p) return false;
  p = strchr(p + strlen(key), ':');
  if (!p) return false;
  while (*++p == ' ' || *p == '\t' || *p == '\n' || *p == '\r') {}
  if (*p != '"') return false;
  ++p;
  size_t n = 0;
  while (*p && *p != '"' && n + 1 < outSize) {
    if (*p == '\\' && p[1]) ++p;
    out[n++] = *p++;
  }
  out[n] = '\0';
  return *p == '"';
}

float jsonNumberField(const String &json, const char *field, float fallback) {
  char key[40];
  snprintf(key, sizeof(key), "\"%s\"", field);
  const char *p = strstr(json.c_str(), key);
  if (!p || !(p = strchr(p + strlen(key), ':'))) return fallback;
  char *end = nullptr;
  float value = strtof(p + 1, &end);
  return end == p + 1 ? fallback : value;
}

String escapeJsonString(const char *value) {
  String escaped;
  for (const char *p = value; *p; ++p) {
    if (*p == '"' || *p == '\\') escaped += '\\';
    if ((uint8_t)*p >= 0x20) escaped += *p;
  }
  return escaped;
}

bool idWasSeen(const String &id) {
  for (const String &seen : lastCommandIds) if (seen == id) return true;
  return false;
}
void rememberId(const String &id) {
  lastCommandIds[lastCommandIndex++ % 16] = id;
}
void ackCommand(const RemoteCommand &cmd, const char *status, const char *reason = "") {
  CommandAck ack{};
  strlcpy(ack.id, cmd.id, sizeof(ack.id));
  strlcpy(ack.status, status, sizeof(ack.status));
  strlcpy(ack.reason, reason, sizeof(ack.reason));
  xQueueSend(ackQueue, &ack, 0);
}

void handleCommandInLoop(const RemoteCommand &cmd) {
  if (cmd.action == ACTION_MODE || cmd.action == ACTION_SETTINGS) {
    ackCommand(cmd, "accepted");
    return;
  }
  if (cmd.action == ACTION_MEASURE) {
    if (runMode != MODE_MANUAL) { ackCommand(cmd, "rejected", "Measure requires MANUAL mode"); return; }
    if (doorState != DOOR_CLOSED) { ackCommand(cmd, "rejected", "Close the garage door before measuring"); return; }
    if (rfMeasurementActive) { ackCommand(cmd, "rejected", "Measurement already running"); return; }
    ackCommand(cmd, "accepted");
    return;
  }
  if (runMode != MODE_MANUAL) { ackCommand(cmd, "rejected", "Switch to MANUAL mode first"); return; }
  ackCommand(cmd, "accepted");
}

void executeCommandInLoop(const RemoteCommand &cmd) {
  if (cmd.action == ACTION_MODE) {
    runMode = cmd.mode;
    ackCommand(cmd, "completed");
    return;
  }
  if (cmd.action == ACTION_SETTINGS) {
    if (cmd.threshold < 10 || cmd.threshold > 100 || cmd.delaySec < 3 || cmd.delaySec > 60) {
      ackCommand(cmd, "rejected", "Settings out of range"); return;
    }
    detectionDistanceCm = cmd.threshold;
    releaseDistanceCm = cmd.threshold + 5.0f;
    closeDelayMs = (uint32_t)cmd.delaySec * 1000UL;
    ackCommand(cmd, "completed");
    return;
  }
  if (cmd.action == ACTION_MEASURE) {
    rfMeasurementCommand = cmd;
    rfMeasurementStarted = millis();
    rfLastSampleAt = 0;
    rfVoltageSum = 0;
    rfSampleCount = 0;
    rfMinimumMv = 3300;
    rfMaximumMv = 0;
    rfMeasurementActive = true;
    return;
  }
  if (cmd.action == ACTION_CLOSE) {
    // Explicit Manual close follows the user request despite the sensor reading.
    // Automatic closing still reopens when a vehicle is detected.
    manualCloseOverride = true;
    closeDoor();
  } else openDoor();
  // Door actions are acknowledged as completed by the main loop once the
  // servo reaches the requested angle (see maybeFinishDoorCommand).
}

void updateRfMeasurement() {
  if (!rfMeasurementActive) return;
  if (runMode != MODE_MANUAL || doorState != DOOR_CLOSED) {
    ackCommand(rfMeasurementCommand, "failed", "Measurement stopped: door or mode changed");
    rfMeasurementActive = false;
    return;
  }
  uint32_t now = millis();
  if (now - rfLastSampleAt >= 20) {
    rfLastSampleAt = now;
    uint16_t mv = (uint16_t)analogReadMilliVolts(RF_DETECTOR_PIN);
    rfVoltageSum += mv;
    ++rfSampleCount;
    if (mv < rfMinimumMv) rfMinimumMv = mv;
    if (mv > rfMaximumMv) rfMaximumMv = mv;
  }
  if (now - rfMeasurementStarted >= 5000) {
    RfMeasurement result{};
    strlcpy(result.commandId, rfMeasurementCommand.id, sizeof(result.commandId));
    result.durationMs = 5000;
    result.sampleCount = rfSampleCount;
    result.averageMv = rfSampleCount ? (uint16_t)(rfVoltageSum / rfSampleCount) : 0;
    result.minimumMv = rfMinimumMv;
    result.maximumMv = rfMaximumMv;
    if (!rfSampleCount || xQueueSend(measurementQueue, &result, 0) != pdTRUE)
      ackCommand(rfMeasurementCommand, "failed", "Could not save measurement");
    rfMeasurementActive = false;
  }
}

RemoteCommand activeDoorCommand{};
bool doorCommandExecuting = false;
void maybeFinishDoorCommand() {
  if (!doorCommandExecuting) return;
  if (activeDoorCommand.action == ACTION_CLOSE && carDetected && !manualCloseOverride) {
    openDoor(); ackCommand(activeDoorCommand, "rejected", "Vehicle detected while closing");
    doorCommandExecuting = false; return;
  }
  if ((activeDoorCommand.action == ACTION_OPEN && doorState == DOOR_OPEN) ||
      (activeDoorCommand.action == ACTION_CLOSE && doorState == DOOR_CLOSED)) {
    ackCommand(activeDoorCommand, "completed");
    if (activeDoorCommand.action == ACTION_CLOSE) manualCloseOverride = false;
    doorCommandExecuting = false;
  }
}

void networkTask(void *parameter) {
  (void)parameter;
  uint32_t lastTelemetry = 0, lastPoll = 0;
  bool active = false, awaitingExecute = false, haveHeldAck = false;
  uint8_t activeStage = 0;
  RemoteCommand activeCommand{};
  CommandAck heldAck{};
  uint32_t lastAckTry = 0;
  RfMeasurement pendingMeasurement{};
  bool haveMeasurement = false;
  uint32_t lastMeasurementTry = 0;

  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      networkOnline = false;
      if (runMode != MODE_AUTO) { runMode = MODE_AUTO; networkFallbackAuto = true; }
      WiFi.mode(WIFI_STA); WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      uint32_t start = millis();
      while (WiFi.status() != WL_CONNECTED && millis() - start < 12000) vTaskDelay(pdMS_TO_TICKS(250));
      if (WiFi.status() == WL_CONNECTED) {
        networkOnline = true; networkFallbackAuto = false;
        Serial.print("Wi-Fi connected. Device IP: "); Serial.println(WiFi.localIP());
      } else { vTaskDelay(pdMS_TO_TICKS(2500)); continue; }
    }

    uint32_t now = millis();
    if (now - lastTelemetry >= 1000) {
      lastTelemetry = now;
      int st, md, angle, rssi = WiFi.RSSI(); float dist; bool vehicle;
      portENTER_CRITICAL(&telemetryMux);
      st = stateSnapshot; md = modeSnapshot; angle = angleSnapshot;
      dist = distanceSnapshot; vehicle = vehicleSnapshot;
      portEXIT_CRITICAL(&telemetryMux);
      String status = doorName(st);
      String payload = "{";
      payload += "\"status\":\"" + status + "\",\"mode\":\"" + String(md == MODE_AUTO ? "AUTO" : "MANUAL") + "\",";
      payload += "\"distanceCm\":" + String(dist, 1) + ",\"vehicleDetected\":" + String(vehicle ? "true" : "false") + ",";
      payload += "\"thresholdCm\":" + String(detectionDistanceCm, 1) + ",\"releaseCm\":" + String(releaseDistanceCm, 1) + ",";
      payload += "\"closeDelaySec\":" + String(closeDelayMs / 1000) + ",\"servoAngle\":" + String(angle) + ",";
      payload += "\"rssi\":" + String(rssi) + ",\"firmware\":\"1.0.0\"}";
      if (!postJson("/api/device/telemetry", payload)) networkOnline = false;
    }

    if (haveHeldAck && now - lastAckTry >= 350) {
      lastAckTry = now;
      String body = "{\"id\":\"" + String(heldAck.id) + "\",\"status\":\"" +
        String(heldAck.status) + "\",\"reason\":\"" + escapeJsonString(heldAck.reason) + "\"}";
      int code = 0;
      if (postJson("/api/device/ack", body, &code)) {
        haveHeldAck = false;
        if (activeStage == 1 && strcmp(heldAck.status, "accepted") == 0) {
          xQueueSend(executeQueue, &activeCommand, 0); awaitingExecute = true; activeStage = 2;
        } else {
          if (activeStage == 2 || strcmp(heldAck.status, "rejected") == 0) {
            active = false; awaitingExecute = false; activeStage = 0; commandActive = false;
          }
        }
      } else if (code == 404 || code == 409) {
        // Expired/duplicate/finalized IDs cannot be executed.
        haveHeldAck = false; active = false; awaitingExecute = false; activeStage = 0; commandActive = false;
      }
    }

    if (!haveMeasurement && xQueueReceive(measurementQueue, &pendingMeasurement, 0) == pdTRUE) {
      haveMeasurement = true;
      lastMeasurementTry = 0;
    }
    if (haveMeasurement && now - lastMeasurementTry >= 500) {
      lastMeasurementTry = now;
      String body = "{\"commandId\":\"" + String(pendingMeasurement.commandId) + "\",\"durationMs\":" +
        String(pendingMeasurement.durationMs) + ",\"sampleCount\":" + String(pendingMeasurement.sampleCount) +
        ",\"averageMv\":" + String(pendingMeasurement.averageMv) + ",\"minimumMv\":" +
        String(pendingMeasurement.minimumMv) + ",\"maximumMv\":" + String(pendingMeasurement.maximumMv) + "}";
      if (postJson("/api/device/measurements", body)) {
        RemoteCommand finished{};
        strlcpy(finished.id, pendingMeasurement.commandId, sizeof(finished.id));
        ackCommand(finished, "completed");
        haveMeasurement = false;
      }
    }

    if (active && !haveHeldAck) {
      CommandAck incoming{};
      if (xQueueReceive(ackQueue, &incoming, 0) == pdTRUE) {
        heldAck = incoming; haveHeldAck = true; lastAckTry = 0;
      }
    }

    if (!active && !haveHeldAck && now - lastPoll >= 500) {
      lastPoll = now;
      // pollCommand() performs the authenticated request and parses its response.
      RemoteCommand received{};
      if (pollCommand(&received) && received.id[0] && !idWasSeen(received.id)) {
        rememberId(received.id);
        activeCommand = received; active = true; activeStage = 1; commandActive = true;
        if (xQueueSend(commandQueue, &activeCommand, 0) != pdTRUE) {
          CommandAck rejected{}; strlcpy(rejected.id, received.id, sizeof(rejected.id));
          strlcpy(rejected.status, "rejected", sizeof(rejected.status)); strlcpy(rejected.reason, "Device busy", sizeof(rejected.reason));
          heldAck = rejected; haveHeldAck = true;
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(40));
  }
}

bool pollCommand(RemoteCommand *out) {
  WiFiClient client; HTTPClient http;
  String url = String("http://") + GARAGE_API_HOST + ":" + API_PORT + "/api/device/poll";
  if (!http.begin(client, url)) return false;
  http.setConnectTimeout(500); http.setTimeout(800);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  int code = http.POST("{}");
  if (code != 200) {
    if (code < 0) Serial.printf("[API] /api/device/poll failed: %s\n", http.errorToString(code).c_str());
    else Serial.printf("[API] /api/device/poll returned HTTP %d: %s\n", code, http.getString().c_str());
    http.end(); return false;
  }
  String body = http.getString(); http.end();
  char idValue[40] = "", action[20] = "none", mode[16] = "AUTO";
  jsonStringField(body, "id", idValue, sizeof(idValue));
  jsonStringField(body, "action", action, sizeof(action));
  if (!idValue[0] || strcmp(action, "none") == 0) return true;
  strlcpy(out->id, idValue, sizeof(out->id));
  if (strcmp(action, "open") == 0) out->action = ACTION_OPEN;
  else if (strcmp(action, "close") == 0) out->action = ACTION_CLOSE;
  else if (strcmp(action, "mode") == 0) {
    out->action = ACTION_MODE;
    jsonStringField(body, "mode", mode, sizeof(mode));
    out->mode = strcmp(mode, "MANUAL") == 0 ? MODE_MANUAL : MODE_AUTO;
  } else if (strcmp(action, "settings") == 0) {
    out->action = ACTION_SETTINGS;
    out->threshold = jsonNumberField(body, "thresholdCm", 30.0f);
    out->delaySec = (uint16_t)jsonNumberField(body, "closeDelaySec", 3.0f);
  } else if (strcmp(action, "measure") == 0) {
    out->action = ACTION_MEASURE;
  } else return false;
  return true;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT); pinMode(ECHO_PIN, INPUT);
  pinMode(RED_LED_PIN, OUTPUT); pinMode(GREEN_LED_PIN, OUTPUT);
  digitalWrite(TRIG_PIN, LOW); digitalWrite(RED_LED_PIN, HIGH); digitalWrite(GREEN_LED_PIN, LOW);
  Wire.begin(OLED_SDA, OLED_SCL);
  oledAvailable = display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS);
  if (oledAvailable) { display.clearDisplay(); display.setTextSize(1); display.setTextColor(SSD1306_WHITE); display.setCursor(0,20); display.println("SMART GARAGE"); display.println("Starting..."); display.display(); }
  else Serial.println("OLED not found!");
  garageServo.setPeriodHertz(50); garageServo.attach(SERVO_PIN, 500, 2400);
  currentAngle = CLOSED_ANGLE; targetAngle = CLOSED_ANGLE; garageServo.write(CLOSED_ANGLE);
  buzzerAvailable = ledcAttach(BUZZER_PIN, 2000, 10);
  if (!buzzerAvailable) Serial.println("Buzzer PWM setup failed!");

  commandQueue = xQueueCreate(2, sizeof(RemoteCommand));
  executeQueue = xQueueCreate(2, sizeof(RemoteCommand));
  ackQueue = xQueueCreate(4, sizeof(CommandAck));
  measurementQueue = xQueueCreate(1, sizeof(RfMeasurement));
  analogReadResolution(12);
  analogSetPinAttenuation(RF_DETECTOR_PIN, ADC_11db);
  if (!commandQueue || !executeQueue || !ackQueue || !measurementQueue) { Serial.println("Command queue allocation failed"); while (true) delay(1000); }
  xTaskCreatePinnedToCore(networkTask, "garage-network", 10000, nullptr, 1, nullptr, 0);
  Serial.println("Smart garage started; local automation remains active.");
}

void loop() {
  updateSensor();
  updateDoor();
  updateMelody();
  updateLEDs();
  updateDisplay();
  updateRfMeasurement();

  // Publish a consistent, short snapshot for the low-priority network task.
  portENTER_CRITICAL(&telemetryMux);
  vehicleSnapshot = carDetected; angleSnapshot = currentAngle; stateSnapshot = doorState;
  modeSnapshot = runMode; distanceSnapshot = distanceCm;
  portEXIT_CRITICAL(&telemetryMux);

  RemoteCommand command{};
  if (xQueueReceive(commandQueue, &command, 0) == pdTRUE) handleCommandInLoop(command);
  if (xQueueReceive(executeQueue, &command, 0) == pdTRUE) {
    executeCommandInLoop(command);
    if (command.action == ACTION_OPEN || command.action == ACTION_CLOSE) {
      if (!(command.action == ACTION_CLOSE && carDetected)) {
        activeDoorCommand = command; doorCommandExecuting = true;
      }
    }
  }
  maybeFinishDoorCommand();

  static unsigned long lastDebugTime = 0;
  if (millis() - lastDebugTime >= 1000) {
    lastDebugTime = millis();
    Serial.printf("Distance: %.1f cm | Car: %s | Servo: %d | Mode: %s | Wi-Fi: %s\n",
      distanceCm, carDetected ? "YES" : "NO", currentAngle,
      runMode == MODE_AUTO ? "AUTO" : "MANUAL", networkOnline ? "online" : "offline");
  }
}
