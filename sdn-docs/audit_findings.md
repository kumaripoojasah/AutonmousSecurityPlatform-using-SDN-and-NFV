# Audit Findings (Step 1)

**How this audit was done.** I read the source files by hand. I did **not** compile or run anything (no Maven, no network in my sandbox). Every finding below comes from reading the code, so please treat "bug" items as "very likely, confirm by running". I skipped `node_modules`, `venv`, `__pycache__`, `.git`, `dist`, `build`, `target`, `.idea`, `mockup-sandbox/src/components/ui`, and the 927 KB `traffic-events-sample.jsonl`.

**Reference documents used:** `icears.pdf` (paper) and `sdn-service-backend/docs/IDS_FEATURE_PIPELINE.md` (your own pipeline contract).

**Project layout found**

| Folder | What it really is |
|---|---|
| `SDN-IDS-backend/SDN-IDS-backend/sdn-service-backend/` | The real backend. Spring Boot (Java 21, Boot 4.1.1), port 9090. |
| `sdn-frontend/sdn-frontend/` | The real frontend. React 19 + Vite. |
| `SDN-IDS-backend/SDN-IDS-backend/artifacts/`, `lib/`, `scripts/` (TypeScript, pnpm) | Replit scaffold. Only a `/health` route. **Not used by anything.** |
| `*.zip` files inside `src/` (`controller.zip`, `entity1.zip`, `ids22.zip`, `service.zip`, `sdn-service-backend21.zip`) | Old backups. Dead weight. |
| `src/main/java/com/example/demo/ids/{features,odl,window,inference,api}/` | An empty folder whose name is literally the text `{features,odl,window,inference,api}` (a failed `mkdir`). Delete it. |

---

## 1. Missing endpoints and missing services

### 1.1 Missing services (whole programs that do not exist in the zip)

| # | Missing piece | Who expects it | Evidence |
|---|---|---|---|
| M1 | **Model service** (XGBoost HTTP API) | `DecisionModelService` posts to `ids.model.url` | Only 3 Python files exist (`compare_windows.py`, `generate_sample_events.py`, `pcap_reference_features.py`). No server, no training script, no saved model. |
| M2 | **Firewall VNF** (`POST /firewall/block`, `POST /firewall/unblock`) | `FirewallVnfClient` -> `vnf.firewall.base-url` (default `http://localhost:8085`) | No code, no Dockerfile, nothing in `docker-compose.yml`. |
| M3 | **Python "agentic-service"** | Comment in `MitigationController.agentBlock` says it is the caller | Not in the zip. The frontend buttons call this endpoint directly instead. |
| M4 | **Traffic generators for 6 classes** | Paper: NORMAL, FLOOD, PORTSCAN, BRUTEFORCE, BOTC2, SLOWDOS | `generate_sample_events.py` only fakes 4 attack types (SYN flood, UDP flood, ICMP flood, port scan) as synthetic events. No BRUTEFORCE, BOTC2, SLOWDOS. No real attack scripts. |
| M5 | **Labelled training data** | Paper: 1,049 train / 1,155 test records | `traffic.csv` (325 rows) has the 11 features but **no `label` column**. `canonical-sample.csv` is synthetic. |
| M6 | **Postgres, ODL, model, firewall in docker-compose** | Whole system | `docker-compose.yml` only starts Kafka and Redis. |
| M7 | **BNF / rule grammar and parser** | Your task list ("firewall rule parsing") | Nothing in the code. `SecurityRule` entity exists but nothing reads or writes it. |

### 1.2 Missing REST endpoints

| # | Endpoint (proposed) | Needed by | Why |
|---|---|---|---|
| E1 | `GET /api/live/snapshot` | All live views | Gives the latest traffic, prediction, status after a page reload or reconnect. |
| E2 | `GET /api/ids/predictions` (recent list) and `GET /api/ids/predictions/latest` | `AIEngine.jsx` | The AI Engine page shows a "threat signal" but the backend never exposes the model's class or score. |
| E3 | `GET /api/firewall/blocks`, `POST /api/firewall/unblock`, `GET/POST/DELETE /api/firewall/rules` | `Firewall.jsx` | Backend has `POST /api/ids/rollback` only. UI has no unblock. `SecurityRule` is unused. |
| E4 | `GET /api/topology` and `GET /api/devices` | `Topology.jsx` | Topology page invents 3 nodes from one traffic row. `Device` and `Network` entities exist but nothing fills them. |
| E5 | `GET /api/reports/summary?from=&to=` | `Reports.jsx` (2,257 lines) | Reports page counts rows from `getRecentAttacks()` which is capped at 10 rows (`findTop10By...`). |
| E6 | `GET /api/attacks?page=&size=&type=&from=&to=` | `AttackLog.jsx` | Current endpoint returns only the latest 10. |
| E7 | `GET /api/vnfs/{id}`, `GET /api/vnfs/{id}/health` and a real `POST /api/vnfs` that starts a container | `VNFManager.jsx` | Current VNF API only edits an in-memory map. |
| E8 | `POST /api/ids/runs/start`, `POST /api/ids/runs/stop`, `GET /api/ids/runs` | Training data collection | `ids.run-id` is a fixed config value, so you cannot label several runs without restarting. |
| E9 | `GET /api/model/health` | Dashboard status | Proxy to the model service. Today a dead model only shows in logs. |
| E10 | `WS /ws` (STOMP) | All views | `spring-boot-starter-websocket` is in `pom.xml` but **no WebSocket code exists**. |
| E11 | Frontend **reset-password page** | `POST /api/auth/reset-password` already exists | No `reset-password` string anywhere in `src/`. User gets a token that nothing can use. |

---

## 2. Static / mock / hard-coded data that must become live

| # | File | What is fake | Replace with |
|---|---|---|---|
| S1 | `sdn-frontend/src/api/client.js` (lines ~38-160) | `generateMockAttacks`, `generateMockTraffic`, `generateMockTrafficFeatures`, `generateMockMitigations`, `generateMockVnfs` use `Math.random()` and fixed IPs like `192.168.79.143`. | Real REST + WebSocket data. Show an empty/offline state instead of fake rows. |
| S2 | `client.js` (the `catch` in `getLiveTraffic`, `getTrafficFeatures`, `getRecentAttacks`, `getRecentMitigations`, `getVnfs`) | **Any** error or empty array returns mock data. A dead backend looks "healthy". | Let the error reach the view. |
| S3 | `client.js` `agentBlock`, `createVnf`, `scaleVnf`, `deleteVnf` | On failure they return `{ success: true }`. The UI says "blocked" when nothing was blocked. | Throw the error and show it. |
| S4 | `client.js` `getTrafficFeatures` | Fills missing fields with `65`, `55`, `12.4`, `0.65`, `"10.0.0.1"`, `"192.168.3.29"`. | Return exactly what the backend sends (the 11 features). |
| S5 | `client.js` lines ~360-909 | About 550 lines of commented-out older copies of the same file. | Delete. Use git history. |
| S6 | `views/AIEngine.jsx` | `ANALYSIS_STEPS` highlight cycles every 1.2 s with `setInterval`. It is an animation, not the pipeline state. Features shown (`forwardPacketRate`, `backwardPacketRate`, `packetLengthStdDev`, `interArrivalTimeMs`, `tcpFlagSynCount`, `synToAckRatio`) **are not the 11 model features**. `calculateSignalScore()` is computed in the browser, not by the model. | Show the 11 real features and the real `{prediction, score, model_version}`. |
| S7 | `views/Topology.jsx` `buildTopology()` | Node "SDN Controller" has address `localhost:9090` (that is your backend, not ODL). Only 1 device + 1 source + 1 destination, taken from one traffic row. | Real topology from ODL (`/api/topology`). |
| S8 | `components/Sidebar.jsx` | Uptime counter is a browser timer that restarts on every page load. | Backend uptime from `/api/ids/status`. |
| S9 | `service/VnfService.java` | Inventory is an in-memory map seeded with 4 fake VNFs. `load` and `throughput` come from a time-based formula (`floorMod(fiveSecondTick + id * 7, 54)`). | Real Docker/orchestrator status. |
| S10 | `controller/MitigationController.testVnfBlock` | Fake event (`10.0.0.5` -> `10.0.0.6`). | Keep only as an admin test, move behind a `test` profile. |
| S11 | `controller/SdnControllerClient.java` | URL `http://localhost:8181/restconf/config/sdn/flow-rule` and body `{targetIp, action, priority}` are guesses. They are not a real ODL RESTCONF flow-rule format. | Real ODL flow install, or remove. |
| S12 | `application.properties` | `opendaylight.url=http://10.167.38.142:8082/api/v1/traffic` (a teammate's laptop IP). `OdlFlowStatsService` also prints that same IP on every poll. | Environment variable. |
| S13 | `traffic.csv`, `canonical-sample.csv` | No labels / synthetic only. | Real labelled runs (Stage 1). |

---

## 3. Broken or missing connections

| # | Link | Problem |
|---|---|---|
| C1 | **Pipeline -> Database** | `WindowDecisionPipeline` -> `MitigationService.execute()` only logs and calls the firewall. **Nothing ever saves an `Attack` or `MitigationAction`.** `SecurityEventProducer.sendAttackEvent()` is never called. Nothing publishes to `mitigation-events`. The only code that saves attacks is `agent-block`. Result: `/api/attacks` and `/api/mitigations` are empty, so the frontend always shows mock rows (S2). |
| C2 | **Pipeline -> Frontend** | Only a pull API (`/api/traffic/live` = latest window). No push. Frontend polls every 2-5 s from 7 different views. |
| C3 | **Backend -> Model** | `ids.model.enabled=true` and `ids.model.url="http://localhost:5000"` (**with literal quote marks**; `.properties` files do not strip quotes). The URL is invalid, every call fails, every window becomes `MODEL_SERVICE_DOWN`. The doc says the default is `enabled=false`. Also no model server exists (M1). |
| C4 | **Backend -> Firewall VNF** | Service missing (M2). Also two different block paths exist: `FirewallVnfClient` (IDS pipeline) and `SdnControllerClient` (`agent-block`). They do not know about each other, and only the first one updates `BlockRegistry`. |
| C5 | **Backend -> ODL** | `OdlFlowStatsService` swallows all exceptions silently (`// Suppress the exception`). If ODL is down you see nothing. It also uses `System.out.println` every second. |
| C6 | **Frontend -> Backend roles** | `SecurityConfig`: `/api/mitigations/**` needs ADMIN or ANALYST; `agent-block` needs ADMIN. A VIEWER or ANALYST gets HTTP 403, and `client.js` then **hides it behind mock data or a fake success** (S2, S3). |
| C7 | **Class names** | Paper: `NORMAL, FLOOD, PORTSCAN, BRUTEFORCE, BOTC2, SLOWDOS` (and `BOT_C2`, `BRUTE_FORCE`, `PORT_SCAN`, `SLOW_DOS` in the per-class table). `Attack.AttackType` only has `DDOS, PORT_SCAN, TRAFFIC_ANOMALY`. `AttackEventConsumer` maps only `DDOS/DOS/PORT_SCAN/PORTSCAN/SCAN`. Frontend mocks use `SYN_FLOOD`, `UDP_FLOOD`. Four different vocabularies. |
| C8 | **Policy target** | `PolicyEngineService` always blocks `context.topSrcIp`. This is wrong for BOTC2 (the bad actor is the destination), SLOWDOS (low volume, many sources), and distributed FLOOD. Your own doc says it is "a heuristic and may be wrong". |
| C9 | **Docker compose** | Kafka advertises only `localhost:9092`. A model/firewall container or another laptop cannot reach it. |
| C10 | **CORS** | Allows only `http://localhost:5173` and headers `Authorization, Content-Type`. Fine for now, but any other host or WebSocket origin is blocked. `TrafficController` also has `@CrossOrigin(origins="*")` which disagrees with `CorsConfig`. |
| C11 | **Mail** | `UserService.requestPasswordReset` has `// TODO: send the actual email`. Token is only in DB/logs. `spring-boot-starter-mail` is in `pom.xml` but unused. |
| C12 | **Frontend API files** | `services/sdnApi.js` hard-codes `BACKEND_URL`, and has a **syntax error** (a dangling `import.meta.env.VITE_API_BASE_URL || ... ).replace(...)` expression with no opening). `components/traffic/TrafficStream.jsx` imports it, and **no file imports `TrafficStream`**, so it is dead code. `Forgotpasswordpage.jsx` hard-codes `http://localhost:9090` instead of using `client.js`. |

---

## 4. Bugs, risks, and security issues

| # | Severity | File | Issue |
|---|---|---|---|
| B1 | **High** | `application.properties` | DB password `info_123`, JWT secret placeholder `CHANGE_THIS_...`, ODL `admin/admin` are committed. A commented mail block also contains an email address and password `123`. Your pipeline doc says "no credentials are stored in application.properties". The file contradicts the doc. **Rotate anything real.** |
| B2 | High | `application.properties` | `spring.jpa.hibernate.ddl-auto=update` and `show-sql=true` against Postgres. Fine for a lab, risky for anything else. Use Flyway. |
| B3 | High | `OdlFlowStatsService` | Silent `catch (Exception e) {}`; `System.out.println` of a hard-coded URL every poll. |
| B4 | High | `client.js` | Mock fallbacks and fake success (S2, S3). This is the biggest "it looks like it works but it does not" risk. |
| B5 | High | `PolicyEngineService` | `streak`, `streakLabel`, `lastWindowStart`, `blockTimes` are plain fields. Safe only because one thread calls it. If you ever add a second caller (for example a replay endpoint) it breaks. Add a comment/assert or make it thread-safe. |
| B6 | Medium | `MitigationController.agentBlock` | Creates a `Network` named `agent-default` with `findAll().stream().filter(...)` (loads every network). Hard-codes `Attack.AttackType.TRAFFIC_ANOMALY`. Does not call `BlockRegistry`, so TTL expiry never unblocks it. Does not honour `ALERT_ONLY`. |
| B7 | Medium | `SdnControllerClient` | Lives in the `controller` package but is a `@Service`. `blockIpAddress` returns `true` even if the response body is an error, as long as HTTP is 2xx. |
| B8 | Medium | `AttackService`, `MitigationService` | `findTop10By...` only. `getActionById` and `getAttackById` throw `RuntimeException`, which becomes HTTP 500 instead of 404. |
| B9 | Medium | `FirewallVnfClient` | `.block()` with no timeout. A hung firewall blocks the single pipeline thread. Add `.timeout(Duration)` and a circuit breaker. |
| B10 | Medium | `JwtAuthFilter` | An invalid or expired token is silently ignored. Fine for security (request later gets 403), but the frontend cannot tell "expired" from "forbidden". Return 401 for a bad token. |
| B11 | Medium | Frontend auth | JWT is kept in `localStorage` (and the role in 3 more keys). XSS can steal it. Acceptable for a college demo, note it in the report. |
| B12 | Medium | `KafkaConfig` + `application.properties` | Global consumer setting `spring.json.value.default.type=...TrafficEvent` is applied to the `attack-events` and `mitigation-events` listeners too. It probably works only because the producer adds type headers. **Verify when you wire these topics.** |
| B13 | Low | `application.properties` | `ids.model.enabled=true` contradicts the doc default (`false`). Doc table also lists `IDS_MODEL_ENABLED`, but the properties file does not read that variable. |
| B14 | Low | `PcapRunner` | `arg.split("=")[1]` breaks on paths that contain `=`. |
| B15 | Low | Repo hygiene | `target/` is in the zip, plus `.idea/`, 5 backup zips, a duplicate nested folder (`SDN-IDS-backend/SDN-IDS-backend`, `sdn-frontend/sdn-frontend`). |
| B16 | Info | Paper vs. code | The paper (Section IX-C) says **176 test vectors are identical to training vectors**. Until that is audited, 98.87 % accuracy is not evidence of generalisation. Stage 1 fixes this by collecting fresh runs and checking duplicates before training. |
| B17 | Info | Validation | Pipeline doc Section 6 says validation against real captures is "not done". Your paper also says latency, false-alarm rate, missed-attack rate, throughput are unmeasured. Stage 5 covers it. |

---

## 5. What is already good (keep it)

* The window/feature pipeline (`FlowDelta`, `FeatureComputer`, `RedisWindowStore`, `TrafficFeatureTransformerService`) is carefully designed and unit-tested against an oracle.
* `PolicyEngineService` has real safety gates (`ALERT_ONLY` default, score threshold, 3-window confirmation, allowlist, rate limit, TTL, rollback).
* `MitigationService` re-checks `ENFORCE` mode ("defence in depth").
* `DecisionModelService` never treats a model failure as NORMAL.
* JWT auth, BCrypt, role-based `SecurityConfig`, Kafka producer idempotence.
