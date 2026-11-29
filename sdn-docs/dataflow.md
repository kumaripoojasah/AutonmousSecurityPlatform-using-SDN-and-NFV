# dataflow.md

How data moves from a packet on the wire to a pixel on the screen. Numbers in brackets (like `[7]`) are the steps in the diagram.

---

## 1. End-to-end flow (target)

```
[1] Traffic generator host sends packets (normal or attack, labelled by RunContext)
        |
[2] Mininet/OpenFlow switch forwards them and keeps CUMULATIVE per-flow counters
        |
[3] OdlFlowStatsService polls ODL every 1000 ms -> one TrafficEvent per flow -> Kafka "traffic-event-topic"
        |   key = flow id, JSON, schema 1.0 (messageId removes duplicates)
        |
[4] TrafficEventConsumer -> TrafficFeatureTransformerService
        |   FlowDelta turns cumulative counters into per-window deltas (Redis)
        |   1 s tumbling windows, closed after 1500 ms grace
        |
[5] Window closed -> WindowFeatures {11 features + context{topSrcIp, topDstIp, topDstPort}} (Spring event)
        |
[6] WindowDecisionPipeline (single ordered thread)
        |-- (a) LiveEventPublisher.traffic(w)            -> /topic/traffic          ===> UI
        |-- (b) optional: publish window to "traffic-feature-topic" (training capture)
        |-- (c) ModelPort.predict(w)  --HTTP POST--> model-service /predict  -> {prediction, score, model_version}
        |-- (d) PredictionLog saved; LiveEventPublisher.prediction(...) -> /topic/predictions   ===> UI
        |-- (e) PolicyEngineService.decide(w, prediction) -> NO_ACTION | ALERT | BLOCK_*
        |-- (f) IdsEventRecorder: save/extend Attack (one per streak)  -> /topic/attacks          ===> UI
        |-- (g) MitigationService.execute(decision):
        |          ALERT_ONLY -> log + alert only
        |          ENFORCE    -> FirewallPort.block(...) --HTTP--> firewall-vnf /firewall/block -> nftables rule
        |                        BlockRegistry(Redis) TTL; MitigationAction saved -> /topic/mitigations   ===> UI
        |-- (h) Scheduled expiry every 5 s -> FirewallPort.unblock -> MitigationAction updated -> /topic/mitigations
        |
[7] StatusPublisher (every 5 s) -> /topic/status  (model, firewall, ODL, Kafka, Redis health, lag, mode)  ===> UI
[8] VnfStatusPublisher (every 5 s) -> /topic/vnf                                                          ===> UI
        |
[9] React: one STOMP connection -> zustand store -> views re-render from the store
        REST (axios/fetch) only for: login, history lists, reports, commands (block/unblock/rules/VNF)
```

### What is stored where

| Data | Store | Written by | Read by |
|---|---|---|---|
| Per-flow counter baselines, open windows | Redis | `RedisWindowStore` | Transformer |
| Active blocks + expiry | Redis (`BlockRegistry`) | `MitigationService` | Policy, `/api/firewall/blocks` |
| `Attack`, `MitigationAction`, `PredictionLog`, `IdsRun`, `SecurityRule`, `Device`, `Network`, `User` | PostgreSQL | `IdsEventRecorder`, services | REST history, Reports |
| Training CSVs | `data/raw/*.csv` (files) | `scripts/collect_features.py` | `model-service/train.py` |
| Model file | `model-service/models/xgb_<date>.json` + `labels.json` | `train.py` | `model-service` at start-up |
| Firewall rules in force | nftables table `inet ids_fw` inside the VNF | `firewall-vnf` | `GET /firewall/rules` |

---

## 2. Training / data-collection flow (offline)

```
run_campaign.py  --POST /api/ids/runs/start {label:"FLOOD"}-->  RunContext (backend)
   |  runs attack tool inside Mininet host for N seconds
   v
backend stamps every window with runId + (label stored in IdsRun, NOT sent to the model)
   |  IDS_PUBLISH_FEATURES=true -> Kafka "traffic-feature-topic"
   v
collect_features.py (Kafka consumer) -> joins window_start with IdsRun(start,end,label) -> data/raw/<runId>.csv
   |        columns: window_start, run_id, label, 11 features (exact camelCase names, canonical order)
   v
dataset_check.py -> drops empty windows, checks exact + near duplicates ACROSS runs, makes GROUP split by run_id
   v
train.py -> xgb model + metrics (per-class, confusion matrix) + labels.json -> model-service
```

Why this matters: the paper reports **176 test vectors identical to training vectors**. The only fix is new runs, a run-level split, and duplicate checks before training.

---

## 3. Live frontend updates (the exact mechanism)

### 3.1 Choice: STOMP over WebSocket (server push)

| Option | Verdict |
|---|---|
| **STOMP over WebSocket** | **Chosen.** `spring-boot-starter-websocket` is already in `pom.xml`. Topics map one-to-one to UI areas. One connection for all views. |
| Server-Sent Events (SSE) | Good fallback. Needs a fetch-based client (e.g. `@microsoft/fetch-event-source`) to send the `Authorization` header. One-way only. |
| Polling | Keep **only** as a visible fallback when the socket is down. Current 2-5 s polling in 7 views is what we are replacing. |

### 3.2 Connection and auth

1. After login the frontend has the JWT.
2. `useLiveStream()` creates one `@stomp/stompjs` `Client` with `brokerURL = ws://<host>:9090/ws`, `connectHeaders: { Authorization: 'Bearer <jwt>' }`, `reconnectDelay: 3000`, heartbeats 10 s.
3. Backend `StompJwtChannelInterceptor` validates the JWT on `CONNECT`. `SUBSCRIBE` to `/topic/attacks`, `/topic/mitigations`, `/topic/vnf` requires ADMIN or ANALYST; `/topic/traffic`, `/topic/predictions`, `/topic/status` allowed for any authenticated user (match the REST rules in `SecurityConfig`).
4. On `connect`: call `GET /api/live/snapshot` once, fill the store, then apply pushed messages. Use `seq` to drop old or duplicate messages.
5. On `disconnect`: set `connection = 'POLLING'`, show the banner, poll `/api/live/snapshot` every 5 s, keep retrying the socket. **Never generate fake data.**

### 3.3 Which backend event updates which UI element

| Backend event (where it happens) | Topic | Store slice | UI that updates |
|---|---|---|---|
| Window closed, step [6a] | `/topic/traffic` | `traffic.latest`, `traffic.history` (last 120) | `DashboardView` cards + live chart; `Traffic.jsx` table/chart; `Topology.jsx` node colour/flow count; `AIEngine.jsx` "model input features" rows |
| Prediction returned, step [6d] | `/topic/predictions` | `prediction.latest`, `prediction.history` | `AIEngine.jsx` threat gauge, class + score, model version, **real** pipeline step highlight; `DashboardView` threat level |
| Attack opened/updated, step [6f] | `/topic/attacks` | `attacks[]` (upsert by id) | `AttackLog.jsx` rows; `DashboardView` alert list; `Sidebar` red badge; `Reports.jsx` counters |
| Block / unblock / expire, steps [6g], [6h] | `/topic/mitigations` | `mitigations[]` (upsert by id) | `Firewall.jsx` mitigation history + active blocks; `Reports.jsx`; toast "IP x.x.x.x blocked for 300 s" |
| VNF health tick, step [8] | `/topic/vnf` | `vnfs[]` | `VNFManager.jsx` cards (status, load, replicas) |
| Status tick, step [7] | `/topic/status` | `status` | Top bar chips: policy mode, model up/down, firewall up/down, ODL up/down, lag; Sidebar uptime |

### 3.4 What stays REST

| Call | Why REST |
|---|---|
| `POST /api/auth/login`, `/signup`, `/forgot-password`, `/reset-password` | One-time actions |
| `GET /api/attacks?page&size&type&from&to`, `GET /api/mitigations?...`, `GET /api/reports/summary` | History and paging |
| `POST /api/firewall/block`, `POST /api/firewall/unblock`, `POST/DELETE /api/firewall/rules` | Operator commands, need a clear success/failure answer |
| `POST /api/vnfs`, `POST /api/vnfs/{id}/scale`, `DELETE /api/vnfs/{id}` | Commands |
| `POST /api/ids/rollback`, `POST /api/ids/runs/start|stop` | Admin commands |
| `GET /api/live/snapshot` | First paint + reconnect + polling fallback |

After a command, **do not** update the UI optimistically. Wait for the WebSocket event (or the REST response) and render that.

### 3.5 Frontend rules that make it "honestly live"

* `src/api/client.js`: no `catch` that returns data. Errors propagate; views show `error` or "no data yet".
* Every list shows an explicit empty state ("No attacks recorded yet").
* Every live widget shows `lastUpdated` and turns grey when older than 5 s.
* The connection chip shows `LIVE` / `POLLING` / `OFFLINE`.

---

## 4. Failure behaviour (what should happen when a part is down)

| Part down | Backend behaviour | UI behaviour |
|---|---|---|
| ODL | `OdlFlowStatsService` logs a WARN every 10th failure (not silent), `odlUp=false` in `/topic/status`; windows are emitted empty after the idle flush | Chip "ODL OFFLINE"; traffic charts show gaps |
| Kafka | Producer errors counted; consumer stops; `kafkaUp=false` | Chip "KAFKA OFFLINE" |
| Model service | `MODEL_SERVICE_DOWN` decision, never "normal", never blocks | Gauge shows "MODEL UNAVAILABLE" |
| Firewall VNF | Block fails -> `MitigationAction.status=FAILED`, retry by expiry sweep for unblocks; pipeline thread is not blocked (timeout) | Firewall page shows FAILED row + reason |
| Postgres | Recorder error counted; pipeline continues; WebSocket events still sent without ids | Banner "history unavailable" |
| WebSocket | n/a | `POLLING` banner, REST snapshot every 5 s |
| Redis | Windows cannot close; `redisUp=false` | Chip "REDIS OFFLINE" |

---

## 5. Latency budget points (needed for the paper's missing measurements)

Record a timestamp at each point and store the differences in `PredictionLog`:

`t0` window end -> `t1` window closed in backend (`lagMs`) -> `t2` model request sent -> `t3` model response (`inferenceMs`) -> `t4` decision made -> `t5` firewall call returned -> `t6` UI event received (measure in the browser, send back via `POST /api/ids/telemetry/ui-latency` or log in console during tests).

Report median and 95th percentile of `t0 -> t5` and `t0 -> t6`.
