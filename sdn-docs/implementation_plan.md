# tasks/implementation_plan.md

Staged roadmap. Do the stages **in order**. Do not start a stage until every "Verify" line of the previous stage passes.
Gap IDs (M1, C1, S2, B3 ...) point to `tasks/audit_findings.md`. Package and class choices are in `architecture.md`; message shapes are in `architecture.md` section 4.2.

**Paths used below** (shortened):
`BE` = `SDN-IDS-backend/SDN-IDS-backend/sdn-service-backend`
`JAVA` = `BE/src/main/java/com/example/demo`
`FE` = `sdn-frontend/sdn-frontend/src`
New top-level folders go next to `sdn-service-backend`: `model-service/`, `firewall-vnf/`, `scripts/traffic/`, `data/`.

**Assumptions I made (tell me if wrong):**
1. "BNF" in your task list means a **rule grammar (Backus-Naur Form) for firewall rules**, plus the firewall VNF that enforces them. If you meant "VNF", the Firewall module still covers it.
2. Enforcement path A (primary) = Dockerized firewall VNF with nftables, as in the paper. Path B (optional) = drop flows installed through ODL.
3. The topology is Mininet with ODL/Lighty.io (as in the paper). I did not see its setup in the zip.

| Stage | Goal |
|---|---|
| 0 | Stop hiding failures, remove secrets, clean the repo |
| 1 | Build the services that do not exist (traffic generators, model, firewall VNF) |
| 2 | Connect the backend (database writes, new REST endpoints, policy) |
| 3 | Live push (WebSocket) |
| 4 | Frontend: remove every mock, bind every view to real data |
| 5 | Validate with the paper's missing measurements, then promote to ENFORCE |

---

# STAGE 0: Make failures visible, remove secrets, clean up

### Foundation (applies to all modules)

**T0.1 Move secrets to environment variables** (B1)
* Files to modify: `BE/src/main/resources/application.properties`, `BE/docker-compose.yml`. Create: `BE/.env.example`, add `.env` to `BE/.gitignore`.
* Change: replace values with `${SPRING_DATASOURCE_URL}`, `${SPRING_DATASOURCE_USERNAME}`, `${SPRING_DATASOURCE_PASSWORD}`, `${JWT_SECRET}`, `${OPENDAYLIGHT_URL:}`, `${OPENDAYLIGHT_USERNAME:}`, `${OPENDAYLIGHT_PASSWORD:}`. Delete the commented mail block with the real email.
* Endpoints: none.
* Verify: `grep -rn "info_123\|CHANGE_THIS\|10.167.38.142" BE/src` returns nothing. App fails with a clear error if `JWT_SECRET` is missing. `./mvnw spring-boot:run` works with a `.env` loaded.
* Also: change the DB password and the mail password anywhere they were real.

**T0.2 Delete dead files** (B15)
* Delete: `JAVA/*.zip` (4 files), `BE/../sdn-service-backend21.zip`, folder `JAVA/ids/{features,odl,window,inference,api}`, all `target/`, all `.idea/`. Add them to `.gitignore`.
* Decide and delete (ask your team first): TypeScript scaffold `SDN-IDS-backend/artifacts/`, `lib/`, `scripts/`, `pnpm-*.yaml`, `package.json`, `tsconfig*.json`, `.replit*`, `replit.md`.
* Flatten the double folders (`SDN-IDS-backend/SDN-IDS-backend`, `sdn-frontend/sdn-frontend`) only if your team agrees (it changes IDE paths).
* Verify: `./mvnw -q test` and `npm run build` still pass after deletion.

**T0.3 Add Postgres + proper Kafka listener to docker-compose** (M6, C9)
* File: `BE/docker-compose.yml`. Add service `postgres:16` (volume, `POSTGRES_DB=sdn_db`, env password), healthcheck. In Kafka set `KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://${KAFKA_HOST:-localhost}:9092`.
* Verify: `docker compose up -d && docker compose ps` shows kafka, redis, postgres healthy; `psql` connects with the env password.

**T0.4 Consistent error handling** (B8, B10)
* Create: `JAVA/config/ApiExceptionHandler.java` (`@RestControllerAdvice`). Map `NoSuchElementException`/`EntityNotFoundException` -> 404, `MethodArgumentNotValidException` -> 400, bad JWT -> 401 (change `JwtAuthFilter` to call `response.sendError(401)` when a Bearer token is present but invalid).
* Modify: `AttackService.getAttackById`, `MitigationService.getActionById` to throw `NoSuchElementException`.
* Endpoint behaviour: `GET /api/attacks/99999` -> `404 {"message":"Attack not found: 99999"}`.
* Verify: curl with a garbage token -> 401; unknown id -> 404 (not 500).

### Module: Traffic Generation (ingestion side)

**T0.5 Stop swallowing ODL errors** (B3, C5)
* File: `JAVA/service/OdlFlowStatsService.java`. Delete the `System.out.println(...)` line. In the `catch`, log at WARN every 10th consecutive failure (keep a counter) and call `metrics.inc("ids.odl.errors")`. Reset counter on success and `metrics.inc("ids.odl.polls_ok")`. Add `lastSuccessMs` field with a getter for the status endpoint.
* File: `JAVA/controller/IdsController.java`. In `GET /api/ids/status` add `odl: { configured: bool, lastSuccessMs: long|null }`.
* Endpoint: `GET /api/ids/status` -> adds `"odl":{"configured":true,"lastSuccessMs":1792490401500}`.
* Verify: start the backend with a wrong `OPENDAYLIGHT_URL`; within 15 s a WARN appears and `/api/ids/status` shows `lastSuccessMs:null`.

### Module: Model Training & Features

**T0.6 Fix model configuration** (C3, B13)
* File: `application.properties`. Replace the two model lines with:
  `ids.model.enabled=${IDS_MODEL_ENABLED:false}` and `ids.model.url=${IDS_MODEL_URL:}` (no quote marks).
* Verify: with `IDS_MODEL_ENABLED=false` `/api/ids/status` shows `model_enabled:false` and the log has no `Model call failed`. With a bad URL it shows `MODEL_SERVICE_DOWN` decisions, not NORMAL.

### Module: The Mitigation Layer

**T0.7 Put a timeout on the firewall call** (B9)
* File: `JAVA/client/FirewallVnfClient.java`. Add `.timeout(Duration.ofSeconds(2))` before each `.block()`. Wrap in try/catch that throws `FirewallUnavailableException` (new, extends `RuntimeException`).
* Verify: point `VNF_FIREWALL_BASE_URL` at a black-hole address (e.g. `http://10.255.255.1:8085`); `MitigationService.blockIp` returns an error in about 2 s and the pipeline keeps scoring the next windows.

**T0.8 Make the manual block path honest** (B6, B7, C4)
* File: `JAVA/controller/MitigationController.java`. For now, change `agentBlock` to: (1) refuse with `409 {"message":"mode is ALERT_ONLY"}` unless `ids.policy.mode=ENFORCE`; (2) refuse allowlisted IPs; (3) call `FirewallVnfClient.blockIp` (not `SdnControllerClient`); (4) add the IP to `BlockRegistry` with the default TTL. Replace `networkRepository.findAll().stream()...` with `networkRepository.findByEnvironment("agent-default")` (method already exists).
* Endpoint (unchanged path, now correct): `POST /api/mitigations/agent-block` body `{"ip":"10.0.0.66","reasoningTrace":"...","confidence":0.93}` -> `200 MitigationActionResponse` or `409/422/502` with `{"message": "..."}`.
* Verify: in `ALERT_ONLY` the call returns 409 and nothing reaches the firewall; in `ENFORCE` with the firewall down it returns 502, status FAILED saved.

### Module: BNF / Firewall Features

**T0.9 Register the model/firewall as optional in tests**
* File: `BE/src/test/java/.../DecisionModelServiceContractTest.java` (extend). Add a test that an empty `ids.model.url` makes `isEnabled()` false.
* Verify: `./mvnw test` green.

### Frontend (Stage 0 part)

**T0.10 Remove every mock and fake success** (S1-S5, B4, C12)
* File: `FE/api/client.js`. Delete `generateMock*` functions and every `catch` that returns data. Delete all commented-out code (line ~360 to the end). `getLiveTraffic`, `getTrafficFeatures`, `getRecentAttacks`, `getRecentMitigations`, `getVnfs`, `agentBlock`, `createVnf`, `scaleVnf`, `deleteVnf` just `return request(...)`.
* File: `FE/services/sdnApi.js` and `FE/components/traffic/TrafficStream.jsx`: **delete both** (dead and syntax-broken). Check with `grep -rn TrafficStream FE` first.
* File: `FE/components/Authentication/Forgotpasswordpage.jsx`: replace the raw `fetch("http://localhost:9090...")` with a new `forgotPassword(email)` export in `client.js`.
* Verify: stop the backend; every view shows its error/empty state, not numbers. `npm run build` and `npm run lint` pass.

---

# STAGE 1: Build the services that do not exist

### Module: Traffic Generation

**T1.1 Mininet topology** (M4)
* Create: `scripts/traffic/topology.py` (Mininet Python API). Hosts: `h1` (server `10.0.0.100`), `h2`-`h4` (normal clients), `h5` (attacker 1), `h6` (attacker 2/bot), `h7` (C2 server `10.0.0.200`). One OpenFlow 1.3 switch `s1` connected to the remote ODL controller (`--controller=remote,ip=$ODL_IP,port=6653`).
* Create: `scripts/traffic/README.md` with how to start it (`sudo python3 topology.py`).
* Endpoint: none.
* Verify: `pingall` in the Mininet CLI shows 0 % loss. In ODL the switch appears. `GET $ODL_URL` returns flow entries with `ipv4_src` after a ping.

**T1.2 Six class generators** (M4, paper classes)
* Create under `scripts/traffic/`:

  | File | Class | Tool / behaviour (run on the named host) |
  |---|---|---|
  | `gen_normal.sh` | NORMAL | `iperf3` low rate + `curl` loops to `h1`, random 0.2-2 s pauses, plus `ping` |
  | `gen_flood.sh` | FLOOD | `hping3 -S --flood -p 80 10.0.0.100` (SYN), `hping3 --udp --flood`, `hping3 --icmp --flood` (rotate) from `h5` (and `h6` for a 2-source variant) |
  | `gen_portscan.sh` | PORTSCAN | `nmap -sS -p 1-1024 -T4 10.0.0.100` from `h5` |
  | `gen_bruteforce.py` | BRUTEFORCE | many failed logins against an SSH/FTP/HTTP login on `h1` (`hydra` with a small wordlist, or a Python loop) |
  | `gen_botc2.py` | BOTC2 | `h6` beacons to `h7` every N seconds (small packets, regular interval, optional jitter), occasional larger "task" transfer |
  | `gen_slowdos.sh` | SLOWDOS | `slowhttptest -c 500 -H -i 10 -r 50 -u http://10.0.0.100` from `h5` |

* Each script takes `DURATION` and writes nothing to disk. Labelling is done by T1.3.
* Verify: for each script, run 30 s and check `/api/traffic/traffic` (live window) shows the expected pattern (e.g. FLOOD: high `packetsPerSec`, high `newFlowsPerSec` for SYN; PORTSCAN: high `uniqueDstPortCount`; BOTC2: low steady `packetsPerSec`; SLOWDOS: low rate, long-lived flows).
* Check each script does not hit the allowlisted hosts (controller, Kafka, ODL, Postgres).

**T1.3 Labelled runs API** (E8)
* Create: `JAVA/entity/IdsRun.java`, `JAVA/repository/IdsRunRepository.java`, `JAVA/ids/RunContext.java`, `JAVA/controller/RunController.java`. Modify: `TrafficFeatureTransformerService` and `WindowFeatures` creation to read `RunContext.currentRunId()` instead of `ids.run-id`.
* Endpoints (ADMIN only; add `POST /api/ids/runs/**` is already covered by `POST /api/ids/**` ADMIN rule):
  * `POST /api/ids/runs/start` body `{"label":"FLOOD","notes":"hping3 syn, 60s"}` -> `201 {"runId":"flood-20261124-101500-ab12","label":"FLOOD","startedAt":"..."}`. Fails with 409 if a run is active.
  * `POST /api/ids/runs/stop` -> `200 {"runId":"...","endedAt":"...","windows":61}`.
  * `GET /api/ids/runs?label=&page=&size=` -> list. `GET /api/ids/runs/current`.
  * Labels must be one of `NORMAL, FLOOD, PORTSCAN, BRUTEFORCE, BOTC2, SLOWDOS` (reject others with 422).
* The label is **never** sent to the model or put in `WindowFeatures` (matches your rule in `IDS_FEATURE_PIPELINE.md` section 7).
* Verify: start a run, wait 10 s, stop it; `GET /api/ids/runs` shows 1 row with `windows >= 8`; windows on `traffic-feature-topic` carry the `run_id`.

**T1.4 Data collector + dataset checker** (M5, B16)
* Create: `scripts/traffic/run_campaign.py` (loops: for each class, calls `/api/ids/runs/start`, runs the generator in Mininet via `net.get('h5').cmd(...)` or a socket to the topology script, waits `N` seconds, calls `/stop`; at least **10 runs per class**, random order, 60-180 s each, with NORMAL runs interleaved).
* Create: `scripts/collect_features.py` (`confluent-kafka` consumer on `traffic-feature-topic`, writes `data/raw/<runId>.csv` with columns `window_start, run_id, label, <11 features>`; label looked up from `GET /api/ids/runs`).
* Create: `scripts/dataset_check.py`: drops `empty:true` windows; reports exact and rounded (6 dp) duplicates **across** runs; fails if any train/test overlap; builds a **GroupKFold / group split by `run_id`**; prints class counts.
* Set `IDS_PUBLISH_FEATURES=true` while collecting, and `IDS_DEVICE_IDS` to one vantage switch (your doc 5.3.1).
* Verify: `python scripts/dataset_check.py data/raw` prints per-class counts and `cross-split duplicates: 0` after a group split.

### Module: Model Training & Features

**T1.5 Add destination context to windows** (C8)
* Files: `JAVA/ids/window/WindowFeatures.java` (`Context`), `JAVA/ids/window/FeatureComputer.java`, `JAVA/ids/window/WindowAggregate.java`. Add `topDstIp`, `topDstPort`, `topDstPackets` (same deterministic tie-break as `topSrcShare`). **Do not** change the 11 features or their order.
* Extend tests: `BE/src/test/java/.../FeaturePipelineCoreTest.java`, and regenerate `expected-windows.jsonl` with `scripts/generate_sample_events.py` (update the script to emit the new context).
* Verify: `./mvnw test` green; `/api/live/...` JSON shows `context.topDstIp` (after T3.4) or the log line `ids_window` includes it.

**T1.6 Label normaliser**
* Create: `model-service/app/labels.py` and `JAVA/ids/policy/LabelNormalizer.java` with the alias table from `architecture.md` section 5. Unit-test both with the same table.
* Verify: `pytest` and `./mvnw test`: `BENIGN->NORMAL`, `BRUTE_FORCE->BRUTEFORCE`, `SLOW_DOS->SLOWDOS`, `Port_Scan->PORTSCAN`; unknown -> raises.

**T1.7 Training script** (M1)
* Create: `model-service/train.py`, `model-service/app/features.py` (the 11 names in canonical order, loaded from one constant that a test compares with `FeatureSchema.FEATURE_NAMES` text).
* Behaviour: read `data/raw/*.csv`; normalise labels; group split by `run_id` (train/val/test, test never touched until the end); `XGBClassifier(objective="multi:softprob", n_estimators=300, max_depth=5, learning_rate=0.05, subsample=0.8, colsample_bytree=0.9, min_child_weight=2, reg_lambda=1, tree_method="hist", random_state=42)` (your Table II) with class weights for imbalance; `early_stopping_rounds` on validation; repeat with 5 seeds; save `models/xgb_<date>.json`, `models/labels.json` (class order), `models/metrics.json` (accuracy, balanced accuracy, macro P/R/F1, per-class, confusion matrix, mean +/- std over seeds), `models/train_info.json` (dataset hash, row counts, run ids).
* Also train the Random Forest baseline (500 trees, `balanced_subsample`, seed 42) for the comparison in the paper.
* Verify: `python train.py --data ../data/raw --out models/` finishes; `metrics.json` exists; confusion matrix present; `dataset_check` reported 0 duplicates; the metrics file lists seeds.

**T1.8 Model service (HTTP)** (M1, C3)
* Create: `model-service/app/main.py` (FastAPI), `model-service/app/schemas.py` (Pydantic), `model-service/Dockerfile`, `model-service/requirements.txt`, `model-service/tests/test_predict.py`.
* Endpoints:
  * `POST /predict`, request = backend contract (`IDS_FEATURE_PIPELINE.md` section 9): `{"schema_version":"1.0","message_id":"...","feature_names":[11],"features":[11],"named_features":{...},...}`. Response `200 {"prediction":"FLOOD","score":0.97,"model_version":"xgb-2026-11-24","probabilities":{"NORMAL":0.01,"FLOOD":0.97,...}}`. `score` = probability of the predicted class (never 1.0 by default). `422` if `feature_names` differ from the canonical list/order or any value is NaN/inf.
  * `GET /health` -> `{"status":"ok","model_version":"...","classes":[...],"feature_names":[...]}`.
  * `GET /model-info` -> contents of `train_info.json` + `metrics.json`.
* Verify: `curl -s -X POST localhost:5000/predict -H 'content-type: application/json' -d @tests/sample_flood.json` returns a class and score; swapping two feature names returns 422; `pytest` green. Then set `IDS_MODEL_ENABLED=true IDS_MODEL_URL=http://localhost:5000/predict` and watch `ids_prediction` log lines.

**T1.9 Add model-service to docker-compose**
* File: `BE/docker-compose.yml` (service `model` build `../model-service`, port 5000, healthcheck `/health`).
* Verify: `docker compose up -d model` healthy.

### Module: The Mitigation Layer

*(Stage 1 has no new mitigation code beyond the firewall service below. Design decision to take now: use `ClassActionMap` defaults from `architecture.md` 4.1 and review them with your team.)*

### Module: BNF / Firewall Features

**T1.10 Firewall VNF service** (M2)
* Create: `firewall-vnf/app/main.py` (FastAPI), `firewall-vnf/app/nft.py` (wrapper that runs `nft` via `subprocess` with a fixed argument list, **never** a shell string), `firewall-vnf/app/store.py` (in-memory + JSON file of active rules), `firewall-vnf/Dockerfile` (`apt-get install nftables`), `firewall-vnf/tests/`.
* Create the nftables table once at start: `table inet ids_fw` with chain `forward` (hook forward, priority 0, policy accept) and a named set `blocked_src` (ipv4_addr, flags timeout) and `blocked_dst`. Block = add element with timeout; unblock = delete element.
* Endpoints (the first two are what `FirewallVnfClient` already calls, so they must keep this shape):
  * `POST /firewall/block` body `{"sourceIp":"10.0.0.66","ttlSec":300,"direction":"SRC","reason":"FLOOD 0.97"}` (only `sourceIp` is required) -> `200 {"status":"blocked","ruleId":"r-17","expiresAt":"..."}`; `403 {"status":"refused","reason":"allowlisted"}`; `422` for a bad IP.
  * `POST /firewall/unblock` body `{"sourceIp":"10.0.0.66"}` -> `200 {"status":"unblocked"}` (idempotent: unknown IP also 200).
  * `GET /firewall/rules` -> `[{ "id","text","action","proto","src","dst","createdAt","expiresAt","hits" }]`.
  * `GET /health` -> `{"status":"ok","nft":true,"rules":N}`.
* Environment: `FW_ALLOWLIST` (comma list/CIDR; default includes the controller, Kafka, ODL, Postgres, model-service IPs).
* Verify: `docker run --cap-add NET_ADMIN ...`; `POST /firewall/block` then `docker exec fw nft list ruleset` shows the element; `unblock` removes it; allowlisted IP gets 403; element disappears by itself after `ttlSec`.

**T1.11 BNF grammar and parser**
* Create: `firewall-vnf/app/grammar.lark`, `firewall-vnf/app/rules.py` (parse text -> typed object -> nft expression), `firewall-vnf/tests/test_rules.py`.
* Grammar (EBNF, lark-style):
  ```
  rule      : action WS proto WS "from" WS endpoint WS "to" WS endpoint (WS option)*
  action    : "ALLOW" | "DROP" | "REJECT" | "RATE_LIMIT" WS NUMBER "pps"
  proto     : "tcp" | "udp" | "icmp" | "any"
  endpoint  : addr (":" ports)?
  addr      : "any" | IPV4 | IPV4 "/" PREFIX
  ports     : PORT | PORT "-" PORT | PORT ("," PORT)+
  option    : "ttl=" NUMBER UNIT | "priority=" NUMBER | "comment=" QUOTED
  UNIT      : "s" | "m" | "h"
  ```
  Examples that must parse: `DROP tcp from 10.0.0.66 to 10.0.0.100:80 ttl=300s comment="flood"`, `RATE_LIMIT 100pps udp from any to 10.0.0.100:53`, `ALLOW any from 10.0.0.0/24 to any`.
  Examples that must be rejected with a position: `DROP tcp from 10.0.0.999 to any`, `DROP tcp from any`, `DROP icmp from any to any:80` (ports with icmp).
* Endpoints:
  * `POST /firewall/rules/validate` body `{"rule":"DROP tcp from ..."}` -> `200 {"valid":true,"parsed":{...}}` or `422 {"valid":false,"error":"...","line":1,"column":27}`.
  * `POST /firewall/rules` body `{"rule":"..."}` -> `201 {"id":"r-18",...}` (validates, then installs in nft).
  * `DELETE /firewall/rules/{id}` -> `204`.
* Rule safety: refuse a rule whose `src`/`dst` overlaps `FW_ALLOWLIST` with action `DROP/REJECT` (403).
* Verify: `pytest firewall-vnf/tests` covers 10 valid and 10 invalid rules; install `DROP icmp from 10.0.0.5 to any`, then `ping` from that host fails while another host's ping works; delete the rule and ping works again.

**T1.12 Add firewall-vnf to docker-compose**
* File: `BE/docker-compose.yml` (service `firewall`, `cap_add: [NET_ADMIN]`, port 8085, healthcheck `/health`). Note: for the rules to affect Mininet traffic, the VNF must be in the forwarding path (Mininet host or namespace with `ip_forward=1`, with switch flows steering traffic through it). Write the steering step in `scripts/traffic/README.md` once your team decides the exact topology.
* Verify: `curl localhost:8085/health` ok; `ping` between two Mininet hosts through the VNF works with no rules.

---

# STAGE 2: Connect the backend

### Module: Traffic Generation (topology and devices)

**T2.1 Real topology and device endpoints** (E4, S7)
* Create: `JAVA/service/TopologyService.java`, `JAVA/controller/TopologyController.java`, `JAVA/dto/topology/TopologyResponse.java`. Reads ODL RESTCONF topology (`GET {odl}/restconf/operational/network-topology:network-topology`; confirm the exact URL on your Lighty.io build) and maps to nodes/links; saves to `Device`/`Network`.
* Endpoints:
  * `GET /api/topology` -> `{"nodes":[{"id":"openflow:1","type":"SWITCH","label":"s1","ip":null,"status":"UP"},{"id":"host:10.0.0.100","type":"HOST","ip":"10.0.0.100","status":"UP"}],"links":[{"source":"openflow:1","target":"host:10.0.0.100"}]}`.
  * `GET /api/devices` -> list of `Device`.
* Security: any authenticated user (`/api/topology/**`, `/api/devices/**` are already covered by `.anyRequest().authenticated()`).
* Verify: with Mininet up, `/api/topology` returns 1 switch + 7 hosts; with ODL down it returns 502 with a message (not an empty fake topology).

### Module: Model Training & Features

**T2.2 Prediction log and model endpoints** (E2, E9)
* Create: `JAVA/entity/PredictionLog.java`, `JAVA/repository/PredictionLogRepository.java`, `JAVA/controller/PredictionController.java`, Flyway migration. Modify: `DecisionModelService` (implements `ModelPort`, add `health()`), `WindowDecisionPipeline` (measure `inferenceMs`, save `PredictionLog`).
* Endpoints:
  * `GET /api/ids/predictions?limit=50&runId=` -> `[{"windowStart":"...","label":"FLOOD","score":0.97,"modelVersion":"...","decision":"ALERT","inferenceMs":12,"lagMs":1620,"runId":"..."}]`.
  * `GET /api/ids/predictions/latest` -> one object (or `204` if none yet).
  * `GET /api/model/health` -> `{"up":true,"modelVersion":"...","classes":[...]}` (`502` + `{"up":false}` if unreachable).
* Verify: with model-service running and traffic flowing, `GET /api/ids/predictions?limit=5` returns 5 rows with scores; stopping the model gives `up:false` and `decision=MODEL_SERVICE_DOWN` rows (not NORMAL).

### Module: The Mitigation Layer

**T2.3 Persist every decision** (C1)
* Create: `JAVA/service/IdsEventRecorder.java`. Modify: `WindowDecisionPipeline.process` to call it after `policy.decide` and before/after `mitigation.execute`; modify `MitigationService.blockIp`, `unblock`, `expireBlocks` to save `MitigationAction` rows (status `APPLIED` / `FAILED` / `EXPIRED` / `ROLLED_BACK`).
* Rules: create **one** `Attack` per streak (same class, adjacent windows); update its `confidence`, `status`, `lastSeenAt` while the streak continues; close it when the benign window arrives. Link `MitigationAction.attack` to it. Delete `AttackEventConsumer`, `MitigationEventConsumer`, `SecurityEventProducer`, `AttackEvent`, `MitigationEvent` **or** keep them for external producers only (decide; do not leave unused).
* Verify: run a FLOOD run; `GET /api/attacks` shows exactly 1 attack for the run (not 60); in `ENFORCE` `GET /api/mitigations` shows the block and, 300 s later, the expiry row.

**T2.4 Per-class actions** (C8)
* Create: `JAVA/ids/policy/ClassActionMap.java` (`@ConfigurationProperties("ids.policy.actions")`). Modify: `PolicyEngineService.decide`, `PolicyDecision` (add `direction`), `MitigationService.blockIp`.
* Config:
  ```
  ids.policy.actions.FLOOD=BLOCK_SRC
  ids.policy.actions.PORTSCAN=BLOCK_SRC
  ids.policy.actions.BRUTEFORCE=BLOCK_SRC
  ids.policy.actions.BOTC2=BLOCK_DST
  ids.policy.actions.SLOWDOS=RATE_LIMIT   # or ALERT until a rate limiter exists
  ```
  `RATE_LIMIT` is **not implemented** today (your doc 10). Until T1.11's `RATE_LIMIT` rule is used by the backend, treat `SLOWDOS` as `ALERT`.
* Verify: unit tests in `PolicyEngineServiceTest` (new) for each class with a fake `WindowFeatures`: correct target IP/direction, confirm-windows respected, allowlist respected, rate limit respected.

**T2.5 Class enums and migrations** (C7)
* Files: `JAVA/entity/Attack.java` (`AttackType`: `FLOOD, PORTSCAN, BRUTEFORCE, BOTC2, SLOWDOS, UNKNOWN` and keep `DDOS, PORT_SCAN, TRAFFIC_ANOMALY` only if old rows exist), `JAVA/entity/MitigationAction.java` (add `BLOCK_DST`, `ISOLATE_HOST`, `EXPIRED`, `ROLLED_BACK`), `BE/src/main/resources/db/migration/V1__baseline.sql`, `V2__ids_events.sql`. Set `spring.jpa.hibernate.ddl-auto=validate`. Check first how enums are stored (`@Enumerated(EnumType.STRING)` vs ordinal) so the migration does not corrupt old rows.
* Verify: fresh DB boots with Flyway only; `ddl-auto=validate` passes.

**T2.6 Paging, filters, summary** (E5, E6)
* Files: `AttackRepository`, `MitigationActionRepository` (`Page<>` methods), `AttackController`, `MitigationController`, new `ReportController` + `ReportService`.
* Endpoints:
  * `GET /api/attacks?page=0&size=50&type=FLOOD&from=2026-11-24T00:00:00Z&to=...` -> `{"content":[AttackResponse],"page":0,"size":50,"totalElements":123}`. (Keep `GET /api/attacks` with no params returning the latest 10 until the frontend moves.)
  * `GET /api/mitigations?page&size&status&from&to` -> same shape.
  * `GET /api/reports/summary?from=&to=` -> `{"attacksTotal":12,"byType":{"FLOOD":8,"PORTSCAN":4},"mitigationsTotal":9,"blocksActive":2,"topSources":[{"ip":"10.0.0.66","count":8}],"timeline":[{"bucket":"2026-11-24T10:00:00Z","count":3}]}`.
  * Security: `/api/reports/**` -> ADMIN, ANALYST (add to `SecurityConfig`).
* Verify: after a campaign, summary numbers match `SELECT count(*)` queries exactly.

### Module: BNF / Firewall Features

**T2.7 `FirewallPort` refactor and firewall endpoints** (E3, C4)
* Create: `JAVA/ids/port/FirewallPort.java`, `JAVA/ids/port/ModelPort.java`, `JAVA/controller/FirewallController.java`, `JAVA/service/FirewallRuleService.java`, `JAVA/dto/firewall/*.java`. Modify: `FirewallVnfClient implements FirewallPort`. Delete `SdnControllerClient` (or implement the ODL drop-flow path later behind `ids.mitigation.backend=ODL`).
* Endpoints (ADMIN or ANALYST read; ADMIN write; add to `SecurityConfig`):
  * `GET /api/firewall/blocks` -> `[{"ip":"10.0.0.66","expiresAt":"...","class":"FLOOD","source":"AUTO|MANUAL"}]` (from `BlockRegistry`).
  * `POST /api/firewall/block` body `{"ip":"10.0.0.66","ttlSec":300,"reason":"manual"}` -> `200 MitigationActionResponse` / `409` (ALERT_ONLY) / `403` (allowlisted) / `502` (VNF down).
  * `POST /api/firewall/unblock` body `{"ip":"10.0.0.66"}` -> `200 {"unblocked":true}`.
  * `GET /api/firewall/rules` -> VNF rules + `SecurityRule` rows. `POST /api/firewall/rules` body `{"rule":"DROP tcp from ..."}` -> `201`/`422 {"error","line","column"}`. `DELETE /api/firewall/rules/{id}` -> `204`.
  * Keep `POST /api/mitigations/agent-block` as a thin alias to `POST /api/firewall/block` until the frontend is migrated, then delete.
* Verify: block, list, unblock round trip works end to end (backend -> VNF -> `nft list ruleset`); an invalid rule returns 422 with line/column; `MitigationAction` rows are written for each action.

**T2.8 Real VNF orchestration** (E7, S9)
* Create: `JAVA/service/VnfOrchestrator.java` (interface), `JAVA/service/DockerVnfOrchestrator.java` (first version: `ProcessBuilder("docker","compose",...)` or `docker-java`), `JAVA/entity/Vnf.java` + repository. Modify: `VnfService` to delegate, delete the time-based fake load.
* Endpoints (existing paths keep working): `GET /api/vnfs`, `POST /api/vnfs`, `POST /api/vnfs/{id}/scale`, `DELETE /api/vnfs/{id}`, new `GET /api/vnfs/{id}/health` -> `{"status":"HEALTHY","latencyMs":4,"checkedAt":"..."}`.
* Load/throughput come from the container (`docker stats --no-stream --format json`) or the VNF's `/health`; if unknown return `null`, never a formula.
* Verify: `docker compose stop firewall` -> within 10 s `GET /api/vnfs` shows the firewall VNF `DOWN`; start it -> `RUNNING/HEALTHY`.

**T2.9 Send the password-reset email** (C11)
* Files: `JAVA/service/UserService.java` (use `JavaMailSender`), add `spring.mail.*` env placeholders. In dev use MailHog/Mailpit container in compose.
* Verify: `POST /api/auth/forgot-password` -> mail appears in Mailpit with a link `http://localhost:5173/reset-password?token=...`.

---

# STAGE 3: Live streaming

Mechanism: **STOMP over WebSocket**, details in `dataflow.md` section 3.

### Foundation

**T3.1 WebSocket server** (E10)
* Create: `JAVA/config/WebSocketConfig.java` (`/ws` endpoint, simple broker `/topic`, app prefix `/app`, allowed origins from `app.cors.allowed-origins`), `JAVA/security/StompJwtChannelInterceptor.java` (validate JWT on `CONNECT`, per-topic role check on `SUBSCRIBE`), `JAVA/live/LiveEnvelope.java` (record `type, seq, ts, payload`), `JAVA/live/LiveEventPublisher.java`. Modify: `SecurityConfig` (permit `/ws/**`), `CorsConfig` (origins from property).
* Create dev tool: `scripts/dev/ws_listen.mjs` (Node, `@stomp/stompjs` + `ws`) that logs all topics.
* Verify: `node scripts/dev/ws_listen.mjs $TOKEN` connects and prints a `/topic/status` message within 5 s; with no token the connection is refused; a VIEWER token cannot subscribe to `/topic/attacks`.

**T3.2 Snapshot endpoint** (E1)
* Create: `JAVA/controller/LiveController.java`.
* Endpoint: `GET /api/live/snapshot` -> `{"traffic":TrafficMsg|null,"prediction":PredictionMsg|null,"status":StatusMsg,"attacks":[AttackMsg x20],"mitigations":[MitigationMsg x20],"vnfs":[VnfMsg]}`; `null` for "nothing yet", never fake zeros for the prediction.
* Verify: curl returns the latest window and prediction within 2 s of start of traffic.

### Module: Traffic Generation
**T3.3 `/topic/traffic`**: modify `WindowDecisionPipeline.process` right after `liveTelemetry.update(w)` to call `publisher.traffic(w)`. Verify: `ws_listen.mjs` prints 1 message per second while Mininet traffic runs; `empty:true` messages when idle.

### Module: Model Training & Features
**T3.4 `/topic/predictions`**: call `publisher.prediction(...)` after `PredictionLog` is saved (also for `MODEL_SERVICE_DOWN`). Verify: kill model-service: messages show `decision:"MODEL_SERVICE_DOWN"`.

### Module: The Mitigation Layer
**T3.5 `/topic/attacks` and `/topic/mitigations`**: `IdsEventRecorder` returns saved entities; call `publisher.attack(saved)` on create **and** update, `publisher.mitigation(saved)` on block/unblock/expire/fail. Include the DB `id` so the UI can upsert. Verify: start a FLOOD run in `ENFORCE`; see one `attack` create, several updates, one `mitigation APPLIED`, later one `mitigation EXPIRED`.

### Module: BNF / Firewall Features
**T3.6 `/topic/vnf` and `/topic/status`**: create `JAVA/live/StatusPublisher.java` (`@Scheduled(fixedRate=5000)`): model health, firewall health, ODL `lastSuccessMs`, Kafka/Redis ping, lag, policy mode, active blocks, uptime; and publish the VNF list. Verify: `docker compose stop redis` -> `redisUp:false` within 10 s on `/topic/status`.

---

# STAGE 4: Frontend (replace every mock, bind every view)

### Foundation

**T4.1 Live stream hook and store**
* `npm i @stomp/stompjs zustand @tanstack/react-query` in `sdn-frontend/sdn-frontend`.
* Create: `FE/live/useLiveStream.js` (one STOMP client, reconnect, seq check, snapshot on connect, REST polling fallback), `FE/live/store.js` (zustand slices: `traffic, prediction, attacks, mitigations, vnfs, status, connection`), `FE/live/types.js` (JSDoc typedefs for `TrafficMsg`, `PredictionMsg`, ... from `architecture.md`), `FE/components/ConnectionChip.jsx`, `FE/components/EmptyState.jsx`.
* Modify: `FE/App.jsx` (start the stream after login, stop on logout), `FE/api/client.js` (add `getSnapshot`, `getAttacksPage`, `getMitigationsPage`, `getReportSummary`, `getTopology`, `getPredictions`, `getBlocks`, `blockIp`, `unblockIp`, `getRules`, `createRule`, `deleteRule`, `resetPassword`, `forgotPassword`), `FE/vite.config.js` (dev proxy for `/api` and `/ws`, optional).
* Verify: open the app, DevTools -> Network -> WS shows one connection with frames each second; kill the backend: chip turns `OFFLINE/POLLING`, no numbers change; restart: chip returns to `LIVE`.

### Module: Traffic Generation
**T4.2 `views/DashboardView.jsx`, `views/Traffic.jsx`, `components/Sidebar.jsx`**
* Read from the store (`traffic.latest/history`, `status`) and stop calling `getLiveTraffic()` in `setInterval`. Replace fake fields (`activeFlows`, `synToAckRatio`, `tcpFlagSynCount`, `isHighVolume`) with the 11 real features. Sidebar uptime from `status.uptimeSec`.
* Verify: run `gen_flood.sh`; `packetsPerSec` and `newFlowsPerSec` jump within 2 s on both pages. Idle: values return near zero.

**T4.3 `views/Topology.jsx`**
* Use `GET /api/topology` once, then colour nodes from `traffic.latest.context` (top source/destination) and `attacks`. Remove `buildTopology()` that invents nodes and the `localhost:9090` "controller".
* Verify: topology shows the real 7 hosts and switch; the attacker node turns red during a FLOOD run.

### Module: Model Training & Features
**T4.4 `views/AIEngine.jsx`**
* Remove `ANALYSIS_STEPS` timer and `calculateSignalScore()`. Show: 11 real features (from `traffic.latest.features`), model class, score, model version, probabilities (if present), inference ms. Pipeline step highlight reflects the real stage of the last window (`traffic` -> `features` -> `model` -> `policy` -> `action`).
* Verify: when you stop the model-service the page shows "MODEL UNAVAILABLE" (red), not a score.

### Module: The Mitigation Layer
**T4.5 `views/AttackLog.jsx`, `views/Reports.jsx`**
* AttackLog: initial `getAttacksPage`, then upsert from `/topic/attacks`; filters call the paged API. Reports: use `GET /api/reports/summary` (delete the client-side counting of 10 rows and the commented duplicate code at the bottom of `Reports.jsx`).
* "Block" button on AttackLog calls `blockIp()` (T2.7). Show the real result (`409` text "mode is ALERT_ONLY", `403` allowlisted, `502` firewall down).
* Verify: after a campaign, Reports numbers equal `psql` counts; a new attack appears in AttackLog without refreshing.

### Module: BNF / Firewall Features
**T4.6 `views/Firewall.jsx`, `views/VNFManager.jsx`, auth pages**
* Firewall: active blocks table (with expiry countdown), mitigation history (live), unblock button, rule editor (text box -> `POST /api/firewall/rules`; show `422` line/column error inline). VNFManager: bind to `/topic/vnf`, create/scale/delete via REST, show real status.
* Create: `FE/components/Authentication/ResetPasswordPage.jsx` and route/state in `AuthFlow.jsx` reading `?token=` (E11). Calls `POST /api/auth/reset-password` body `{"token":"...","newPassword":"..."}` (check the exact field names in `ResetPasswordRequest.java`).
* Verify: block from the UI -> `nft list ruleset` shows it; unblock removes it; typing an invalid rule highlights the error; reset email link works end to end.

---

# STAGE 5: Validate, measure, then promote

Everything here fills the gaps the paper says are open (Sections X, XI).

### Module: Traffic Generation
**T5.1 Fresh, untouched test campaign** (B16)
* Run `run_campaign.py` again with **new** run ids: at least 5 runs per class that were never used in training or validation. Put them in `data/test_final/` and do not open them until the model is frozen. Run `dataset_check.py` between `data/raw` and `data/test_final`.
* Verify: `cross-split duplicates: 0`.

**T5.2 Latency harness**
* Create: `scripts/measure_latency.py` (starts a run, records the attack start time from the generator, polls `/api/ids/predictions` and the WebSocket for the first correct prediction and the first `mitigation APPLIED`).
* Output: median and 95th percentile for `attack start -> first prediction`, `-> alert`, `-> firewall rule active`, `-> UI event`.

### Module: Model Training & Features
**T5.3 Final offline test** (once, after freezing the model)
* `python train.py --evaluate-final data/test_final`. Save confusion matrix, per-class precision/recall/F1, mean +/- std over seeds; add bootstrap 95 % confidence intervals and a paired comparison (McNemar) XGBoost vs Random Forest.
* Verify: report file `docs/final_eval.md` exists, lists seeds, run ids, and duplicate count 0.

**T5.4 Live accuracy**
* Compare `PredictionLog.label` with `IdsRun.label` over the same time ranges (SQL or `scripts/live_accuracy.py`). Report false alarms per benign window, missed attacks per class, inference throughput (windows/s) and CPU/memory of backend + model-service (`docker stats`).

### Module: The Mitigation Layer
**T5.5 Shadow mode (ALERT_ONLY) for at least 1 hour of mixed traffic**
* `IDS_POLICY_MODE=ALERT_ONLY`. Review every alert against the run labels. Fix false positives (threshold `ids.policy.min-score`, `confirm-windows`) **before** enforcing.
* Verify: zero calls to the firewall in the logs/`nft` counters.

**T5.6 Controlled ENFORCE test**
* `IDS_POLICY_MODE=ENFORCE`, `IDS_BLOCK_CLASSES=FLOOD` only, `IDS_ALLOWLIST=<controller,gateway,DNS,Kafka,ODL,Postgres,model,firewall IPs>`. Run one FLOOD, confirm one block, TTL expiry, and **test `POST /api/ids/rollback` before widening** (your doc section 10). Then add `PORTSCAN`, then `BRUTEFORCE`, then `BOTC2` one at a time.
* Verify: after each class, normal hosts still ping/curl `h1` during the attack; blocked IP is dropped; rollback restores it.

### Module: BNF / Firewall Features
**T5.7 Firewall behaviour tests**
* Automate in `firewall-vnf/tests/test_e2e.py` (or a shell script in Mininet): block -> traffic dropped; unblock -> restored; TTL expiry; allowlisted IP refused; invalid rule rejected; 100 rules install under 1 s; VNF restart re-applies persisted rules (or documents that it does not).
* Verify: all tests green; results go into the paper's evaluation table.

**T5.8 Fallback path** (paper Section III)
* The paper promises static firewall policies when the decision engine is down. Create `firewall-vnf/static_rules.txt` (BNF rules), load them at VNF start, and test by stopping the model-service and backend: static rules must still be enforced.
* Verify: with model + backend stopped, `nft list ruleset` still shows the static rules.

---

## Definition of done (whole project)

1. No file in `FE/` contains `Math.random`, `generateMock`, or a `catch` that returns data.
2. `GET /api/attacks`, `/api/mitigations`, `/api/ids/predictions`, `/api/topology`, `/api/vnfs` return real data produced by a labelled run.
3. UI updates within 2 s of a backend event with no page refresh; disconnect shows `POLLING/OFFLINE`.
4. `ALERT_ONLY` stays the default; `ENFORCE` was tested class by class with rollback.
5. Paper metrics measured: end-to-end latency (median, p95), false alarms per benign window, missed attacks per class, inference throughput, CPU/memory, prediction-to-rule delay, and a duplicate-free test set.
6. No secret in git. `./mvnw test`, `pytest` (model, firewall), `npm run build` all pass.
