# IDS feature pipeline: contract & handoff (schema 1.0)

```
OdlFlowStatsService ─► Kafka "traffic-event-topic" ─► TrafficEventConsumer
   (poll ODL every 1 s)     (key = flow 5-tuple)          │ ingest()
                                                          ▼
                                     TrafficFeatureTransformerService ◄──► Redis (1 s tumbling windows)
                                                          │ window closed → WindowFeatures
                                                          ▼
                       WindowDecisionPipeline (1 ordered worker thread, bounded queue)
                          DecisionModelService ─► PolicyEngineService ─► MitigationService ─► Firewall VNF
                                  (HTTP, URL set later)
```
The consumer only *ingests*. A window can only be scored after its second has elapsed, so closing is done by a
scheduler inside the transformer (every 200 ms) and the result is handed to the pipeline.

## 0. Status

| Item | State |
|---|---|
| Extractor, Redis windows, Kafka contract, model client, policy, mitigation, rollback, ops endpoints | Written |
| Pure logic (`FlowDelta`, `FeatureComputer`, `Allowlist`) | **Run and verified**: 75 synthetic windows, 0 mismatches vs an independently computed oracle |
| Spring application | **Compiled; 9 unit tests pass.** The Spring context test is opt-in because it requires PostgreSQL; Kafka/Redis/Postgres replay was not run here |
| Validation against real raw captures (benign + each attack class) | **Not done**: no pcaps were provided. Tooling is ready (section 6); results must be filled in |
| Canonical sample | Synthetic only (`src/test/resources/replay/canonical-sample.csv`). Replace with real windows once captures are processed |
| Model endpoint | Not configured; pipeline runs in feature-extraction-only mode until `IDS_MODEL_URL` is set |

## 1. Run it

```bash
cd sdn-service-backend
docker compose up -d                       # kafka + redis
export IDS_PUBLISH_FEATURES=true           # optional: also publish windows to traffic-feature-topic
export JWT_SECRET='<set a 32+ character secret through your secret store>'
./mvnw spring-boot:run
curl -H "Authorization: Bearer <jwt>" localhost:9090/api/ids/status
```
Requirements: Java 21, Spring Boot 4.1.1 (pom), Kafka (apache/kafka image), Redis 7, PostgreSQL (existing app).
Scheduler pool is 4 threads (`spring.task.scheduling.pool.size`) so ODL polling cannot delay window closing.
Database, ODL, Kafka, Redis, and firewall endpoints are configured through environment variables; no credentials
are stored in `application.properties`.
ODL polling stays idle until `OPENDAYLIGHT_URL` is set.

| Variable | Default | Meaning |
|---|---|---|
| `IDS_TRAFFIC_TOPIC` / `IDS_FEATURE_TOPIC` / `IDS_CONSUMER_GROUP` | `traffic-event-topic` / `traffic-feature-topic` / `decision-engine` | |
| `IDS_POLL_INTERVAL_MS` | `1000` | ODL poll period; keep equal to the window size |
| `IDS_DEVICE_IDS` | empty (all) | comma list of switch ids to count. **Set this** (see 5.3) |
| `IDS_RUN_ID`, `IDS_SOURCE_ID` | empty, `odl-flow-stats` | stamped on every window |
| `IDS_PUBLISH_FEATURES` | `false` | publish closed windows to Kafka |
| `IDS_MODEL_ENABLED`, `IDS_MODEL_URL` | `false`, empty | model endpoint |
| `IDS_POLICY_MODE` | `ALERT_ONLY` | `ENFORCE` enables blocking |
| `IDS_BLOCK_CLASSES`, `IDS_ALLOWLIST` | empty | classes allowed to be auto-blocked; IPs/CIDRs never blocked |
| `JWT_SECRET` | required | JWT signing secret; provide through a secret store |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | local development defaults | PostgreSQL connection; password is environment-only |
| `SPRING_KAFKA_BOOTSTRAP_SERVERS`, `REDIS_HOST`, `REDIS_PORT` | localhost defaults | Kafka and Redis connection settings |
| `OPENDAYLIGHT_URL`, `OPENDAYLIGHT_USERNAME`, `OPENDAYLIGHT_PASSWORD` | empty | ODL endpoint and optional credentials |
| `VNF_FIREWALL_BASE_URL` | `http://localhost:8085` | Firewall VNF endpoint |

## 2. The 11 features (names and order are the contract)

Window = 1 s, epoch-aligned, UTC. Scope = **all counted flow entries of the monitored switch(es), aggregated**:
features describe the network in that second, not one host. "Packets" below means packets observed in the window
(delta of OpenFlow counters), regardless of any generator limit (section 5).

| # | Name | Formula | Unit | Kind | Zero / null behaviour |
|---|---|---|---|---|---|
| 1 | `packetsPerSec` | packets / window_sec | pkt/s | rate | 0 if no packets |
| 2 | `bytesPerSec` | bytes / window_sec | B/s | rate | 0 |
| 3 | `meanPktLen` | bytes / packets | B/pkt | ratio | **0 when packets = 0** (not NaN) |
| 4 | `tcpCount` | packets with IP proto 6 | pkt/window | count | 0 |
| 5 | `udpCount` | packets with IP proto 17 | pkt/window | count | 0 |
| 6 | `icmpCount` | packets with IP proto 1 | pkt/window | count | 0 |
| 7 | `uniqueSrcIpCount` | distinct source IPs with ≥1 packet | IPs/window | count | 0 |
| 8 | `uniqueDstIpCount` | distinct destination IPs with ≥1 packet | IPs/window | count | 0 |
| 9 | `uniqueDstPortCount` | distinct TCP/UDP destination ports with ≥1 packet (ICMP/other excluded) | ports/window | count | 0 |
| 10 | `topSrcShare` | max per-source packets / total packets | 0..1 | ratio | **0 when packets = 0** |
| 11 | `newFlowsPerSec` | flows first seen in the window / window_sec | flows/s | rate | 0 |

* Counts (4-9) are **per window**; 1, 2, 11 are **per second** (identical numerically for a 1 s window, but computed
  by dividing by the configured window length, so a different window size stays correct).
* `tcpCount+udpCount+icmpCount ≤ packets`; other protocols count toward totals only.
* A flow = (switch, srcIP, dstIP, srcPort, dstPort, proto). Ports are `null` for ICMP.
* Unknown protocol numbers → `OTHER`. IPv6 is not covered by this schema version.
* `topSrcShare` ties break to the lexicographically smallest IP (deterministic).

## 3. Naming

Exact camelCase names above, in this order, in the training CSV, the Kafka `features` object, the model request
(`feature_names`, `features`, `named_features`) and `FeatureSchema.FEATURE_NAMES`. No mapping layer exists; any
rename or reorder requires `schema_version` ≥ 1.1 and a coordinated model change.

## 4. Timestamp and window semantics

* **Time format**: ISO-8601 UTC with milliseconds and `Z` (`2026-10-20T10:00:01.000Z`). Inputs carry `observedAtMs`
  (epoch ms, UTC) taken when the ODL poll started. The legacy `timestamp` field is treated as UTC; a missing
  `observedAtMs` falls back to it, then to the Kafka record timestamp.
* **Window**: tumbling, duration 1000 ms, stride 1000 ms, start = `floor(t / 1000) * 1000`, **start inclusive, end
  exclusive**. `window_start`/`window_end` are the boundaries; `timestamp` is when the message was produced. It is
  metadata, not a classifier feature.
* **Event time** is used. A window closes when the maximum event time seen ≥ `window_end + 1500 ms` (grace). If no
  event arrives for 3 s of wall-clock, open windows are flushed.
* **Late events** (their window is already closed) are dropped and counted in `ids.events.late_dropped`. The flow's
  counter baseline is still advanced so later deltas stay correct, so those packets are *lost*, not deferred.
* **Duplicates** (same `message_id`) and **stale** samples (a flow sample not newer than the stored one) are ignored.
* **Empty windows are emitted** with all-zero features and `"empty": true` whenever the poller keeps running and ODL
  returns at least one flow entry per poll (every poll registers its window). Gaps (missed polls) are filled with empty windows, at most 30 in a row.
* **Normalisation**: rates divide by the configured window duration (1.0 s), not by measured wall time, because the
  window is an exact event-time bucket.

## 5. Count semantics

### 5.1 How packets are obtained
ODL exposes **cumulative** per-flow counters, so the extractor stores the previous sample of every flow in Redis
(`FlowDelta`): `delta = current − previous`.

| Situation | Treatment |
|---|---|
| First sighting, flow age ≤ 2 s | full counters counted; flow is **new** |
| First sighting, older or unknown age | baseline only: 0 packets, not new (avoids a startup spike) |
| Counter went down on a newer sample | reset/reinstall: delta = current value |
| Not newer than stored sample | stale, ignored |
| `counterType=DELTA` | value used as-is |

### 5.2 Observed packets vs attack-tool packets
The extractor never clamps or caps anything. `packetsPerSec` and the counts are what the switch actually forwarded
during the window. A generator's "~60 per burst" limit describes how the tool sends; it is **not** a property of the
extractor. 5 bursts of 60 in one window, or 3 attacking hosts, correctly yields ≈ 300 / 180+. Which scope the 60
limit applies to (burst, host, or window) must be confirmed with the attack-tool owner and recorded here:
**TODO: _____**. Drops before the switch, or OpenFlow sampling, make observed < generated; that is real and is
what the model must learn from.

### 5.3 Fidelity limits you must know
1. **Multi-switch double counting.** The same packet is counted by every switch on its path. Set `IDS_DEVICE_IDS` to one
   vantage point (e.g. the edge switch). Training data must use the same vantage point.
2. **Poll jitter.** Packets are attributed to the second of the *poll*, not of arrival; 1-packet shifts between
   adjacent windows are normal.
3. **Short-lived flows** created and expired between two polls are invisible. Flows removed by idle timeout stop
   appearing, their final increment can be missed.
4. **meanPktLen** uses OpenFlow byte counters (frame bytes, same as pcap frame length when the controller counts
   L2 frames; confirm for your switch).
5. **Training/live identity**: the strongest guarantee is to build the training CSV from *this extractor's output*
   (publish to `traffic-feature-topic`, or replay recorded ODL samples). A pcap-derived CSV is only equivalent within
   the tolerances in section 6.

## 6. Validating against raw captures (to be completed)

```bash
python3 scripts/pcap_reference_features.py benign.pcap --run-id benign-01 --label benign > ref_benign.jsonl
# capture the live windows for the same run (kafka-console-consumer on traffic-feature-topic) -> live_benign.jsonl
python3 scripts/compare_windows.py ref_benign.jsonl live_benign.jsonl --rel 0.05 --abs 1
```
Do this for one benign run and one run per attack class. **Proposed acceptance tolerances (to be agreed):**
counts and per-second features within `max(1, 5 %)` per window; unique counts within ±1; `meanPktLen` and
`topSrcShare` within 5 %; zero missing windows; and, because of poll jitter, a 5-window rolling-sum comparison of
packets/bytes within 2 %. Record the results below.

| Run id | Class | Windows | Max rel. error | Out of tolerance | Notes |
|---|---|---|---|---|---|
| _to fill_ | benign | | | | |
| _to fill_ | each attack class | | | | |

Expected, explainable discrepancies: boundary jitter (5.3.2); `newFlowsPerSec` in the first seconds (capture
starts mid-flow → "new" in pcap, baseline-only live); multi-switch scope (5.3.1).

Already verified without captures: `FlowDelta`+`FeatureComputer` reproduce an independently computed oracle for
5 synthetic scenarios (benign, SYN flood, UDP flood, ICMP flood, port scan) × 15 windows: 0 mismatches, one injected
duplicate suppressed.

## 7. Canonical sample and data dictionary

`src/test/resources/replay/`: `canonical-sample.csv` (75 consecutive windows, 15 per scenario, **synthetic**),
`traffic-events-sample.jsonl` (the raw events), `expected-windows.jsonl` (oracle). Regenerate with
`python3 scripts/generate_sample_events.py`.

| Column | Type | Description |
|---|---|---|
| `window_start`, `window_end` | ISO-8601 UTC | boundaries (start inclusive, end exclusive) |
| `run_id` | string | experiment/run identifier |
| `label` | string | scenario/class. **Offline only; never sent to the live path** |
| 11 feature columns | number | section 2, canonical order |

## 8. Kafka contract

| Topic | Key | Value | Partitions | Producer |
|---|---|---|---|---|
| `traffic-event-topic` | flow id `device\|src\|dst\|sport\|dport\|proto` | TrafficEvent JSON | 3 | OdlFlowStatsService |
| `traffic-feature-topic` (optional) | `message_id` | WindowFeatures JSON | 1 | WindowDecisionPipeline |

* Serialization JSON (Jackson); event schema 1.0; no Avro/Protobuf registry in this phase.
* Brokers: `spring.kafka.bootstrap-servers` (`localhost:9092` in dev). For non-dev, supply credentials only through
  environment/secret store (`SPRING_KAFKA_PROPERTIES_*`, `SPRING_KAFKA_SECURITY_PROTOCOL`), never in the repo.
* Consumer group `decision-engine`, `auto-offset-reset=latest`.
* **Ordering**: per flow (same key → same partition). No ordering across flows; the window store does not need it.
* **Delivery**: producer `acks=all`, idempotence on, 5 retries. Consumer is at-least-once; duplicates are removed
  by `messageId`. Listener failures retry twice (500 ms), then are logged and skipped; malformed JSON is not retried.

TrafficEvent (the complete schema; unknown extra fields from older producers are ignored):
```json
{"schemaVersion":"1.0","messageId":"7c0e…","runId":"benign-01","observedAtMs":1792490401500,
 "counterType":"CUMULATIVE","deviceId":"openflow:1","sourceIp":"10.0.0.66","destinationIp":"10.0.0.100",
 "srcPort":1064,"dstPort":80,"protocol":"6","packetCount":2,"byteCount":120,"flowDurationSec":0.5}
```
WindowFeatures (no label):
```json
{"schema_version":"1.0","message_id":"<uuid-v3 of source|window_start_ms>","run_id":"synthetic-syn_flood-01",
 "source":"odl-flow-stats","window_start":"2026-10-20T10:00:15.000Z","window_end":"2026-10-20T10:00:16.000Z",
 "window_start_ms":1792490415000,"window_end_ms":1792490416000,"timestamp":"2026-10-20T10:00:16.742Z","empty":false,
 "features":{"packetsPerSec":89.0,"bytesPerSec":9660.0,"meanPktLen":108.539326,"tcpCount":89,"udpCount":0,
 "icmpCount":0,"uniqueSrcIpCount":2,"uniqueDstIpCount":1,"uniqueDstPortCount":1,"topSrcShare":0.910112,
 "newFlowsPerSec":41.0},
 "context":{"top_src_ip":"10.0.0.66","top_src_packets":81}}
```
`context` is for policy target selection only; it is not a model input.

## 9. Live inference contract

`POST ${IDS_MODEL_URL}`, JSON, timeout 2 s (connect and read). Timestamp and window identifiers are sent for
traceability; only the 11 entries in `features` / `named_features` are classifier inputs.
```json
{"schema_version":"1.0","run_id":null,"message_id":"…","source":"odl-flow-stats",
  "timestamp":"2026-10-20T10:00:16.742Z","window_start":"…","window_end":"…",
 "feature_names":["packetsPerSec","…","newFlowsPerSec"],"features":[89.0,9660.0,…],
 "named_features":{"packetsPerSec":89.0,"…":0}}
```
Response 200: `{"prediction":"<class>","score":0.97,"model_version":"xgb-2026-10-20"}`
(`label`/`confidence` accepted as aliases). `score` is expected to be the model's probability of the predicted
class in 0..1; if it is absent, no automatic blocking can occur. Prediction classes are whatever the model returns;
benign labels are configured in `ids.policy.benign-labels` (`NORMAL, BENIGN, TRAFFIC_NORMAL`). **TODO: agree the class list.**

`GET /api/traffic/traffic` exposes those same 11 named values with `timestamp`, `windowStart`, and `windowEnd`.
Before a window arrives, the feature values are zero and the timestamp is null.

Errors: any non-2xx, timeout, or missing label → `ModelServiceUnavailableException` → decision `MODEL_SERVICE_DOWN`
(error log + metric, **never** treated as normal, never blocks). Windows older than 10 s at inference time are skipped
(`ids.inference.stale_skipped`); windows not newer than the last processed one are skipped
(`ids.inference.out_of_order_skipped`, covers duplicates); the queue holds 120 windows and drops the oldest on overflow.

## 10. Controller integration, policy and safety

Where predictions enter: `WindowDecisionPipeline` → `PolicyEngineService.decide()` → `MitigationService.execute()`.
The only enforcement path implemented is `FirewallVnfClient` (`POST /firewall/block|unblock`). Pushing OpenFlow rules
to ODL (with priority/idle timeout) and rate-limit meters are **not implemented** (the old `RATE_LIMIT` branch was
only a log line and is no longer produced). Rule priority is therefore N/A; **TTL is enforced by the backend** (block
registry in Redis + 5 s expiry sweep that calls unblock).

| Stage | Behaviour |
|---|---|
| Default | `ALERT_ONLY`: strongest outcome is an alert log; the firewall is never called |
| Benign class | no action; resets the confirmation streak |
| `ENFORCE` | block only if **all**: class ∈ `block-classes`; `score ≥ 0.90` (missing score fails); same attack class for **3 consecutive windows**; a `top_src_ip` exists, is not allowlisted, not already blocked; < 5 blocks in the last 60 s |
| Target | the window's top source IP. For distributed/spoofed floods this is a heuristic and may be wrong, which is why `block-classes` starts empty and the confirmation/rate limits exist |
| TTL | 300 s (`block-ttl-sec`) |
| Allowlist | exact IPv4 or CIDR (`IDS_ALLOWLIST`), checked before every block |
| Rollback | `POST /api/ids/rollback` (all) or `?ip=` (one), ADMIN only; or set `IDS_POLICY_MODE=ALERT_ONLY` and restart; registry survives restarts |
| Defence in depth | `MitigationService` refuses to block unless mode is `ENFORCE`, independent of the policy result |

The manual VNF test and agent-triggered block endpoints are admin-only. The test hook also honors `ALERT_ONLY`;
production IDS decisions must enter through the scored policy pipeline.

Promotion procedure: ALERT_ONLY on live traffic → review alerts against known runs → set `IDS_BLOCK_CLASSES` for one
class and `IDS_ALLOWLIST` (controller, gateway, DNS, monitoring hosts) → `ENFORCE` in a lab run, test
`/api/ids/rollback` → widen. Do not skip the rollback test.

## 11. Monitoring (`GET /api/ids/status`, plus structured logs)

Counters: `ids.events.{received,applied,invalid,duplicate,stale,late_dropped,skipped_device}`,
`ids.windows.{emitted,empty,failed}`, `ids.model.{calls,errors}`, `ids.inference.{stale_skipped,out_of_order_skipped}`,
`ids.features.{missing_or_invalid,publish_errors}`, `ids.pipeline.{dropped_oldest,errors}`,
`ids.policy.{decision.*,allowlist_hits,rate_limited}`, `ids.mitigation.{blocks,unblocks,errors}`, `ids.redis.errors`.
Gauge: `ids.lag.ms` (now − window_end at processing). Log events: `ids_window`, `ids_prediction`, `ids_decision`,
`ids_alert`, `ids_rule_installed`, `ids_rule_expired`, `ids_unblock_failed`, `ids_model_down`. Logs contain IPs,
counts and classes only: no payloads and no credentials. Kafka consumer lag: `kafka-consumer-groups.sh --describe
--group decision-engine`.

## 12. Deploy and test

* Health: `GET /api/ids/status` (needs JWT); Redis `redis-cli ping`; Kafka `kafka-topics.sh --list`.
* Restart: stop app → start app. Open windows live in Redis and flush on restart; Kafka offsets resume;
  active blocks persist and still expire.
* Unit: `./mvnw test` (nine pure unit/contract tests pass; the context test is skipped unless
  `RUN_SPRING_INTEGRATION_TESTS=true`).
* Context/integration test: set `RUN_SPRING_INTEGRATION_TESTS=true` only when PostgreSQL, Redis, Kafka, and required
  environment variables are available.
* Integration replay: start the app with `IDS_PUBLISH_FEATURES=true`, then `bash scripts/replay-test.sh`: clears `ids:*`
  keys, publishes the saved events to Kafka, reads `traffic-feature-topic`, and compares with the oracle (exact).

## 13. Handoff checklist

| Deliverable | Where / state |
|---|---|
| Extractor source + deps | `ids/`, `service/TrafficFeatureTransformerService`; deps in `pom.xml` (already contains kafka, redis) |
| Data dictionary + 11-feature schema 1.0 | sections 2, 3, 7 |
| Verified windows + matching raw capture/run ids | synthetic: done. **Real captures: pending (section 6)** |
| Kafka topics/schema/sample messages | section 8 (secrets excluded) |
| Controller integration point, policy mapping, alert-only, allowlist, rollback | section 10; **test evidence of rollback pending (needs the firewall VNF)** |

Open decisions: scope of the generator's 60-packet limit (5.2); class list and score semantics (9); capture vantage
switch `IDS_DEVICE_IDS` (5.3); tolerances (6).
