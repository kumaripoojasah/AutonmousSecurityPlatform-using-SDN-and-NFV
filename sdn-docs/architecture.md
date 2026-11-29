# architecture.md

Current vs. target architecture, plus the exact packages, classes and interfaces needed to close the gaps.
Gap IDs (M1, C1, S2, ...) refer to `tasks/audit_findings.md`.

> **Version warning.** `pom.xml` uses Spring Boot **4.1.1** (Spring Framework 7, Spring Security 7, Spring Kafka 4). Some library versions below are from my general knowledge and I could not check them against the Boot 4 BOM here. Before adding any dependency, run `./mvnw dependency:tree` and let the Boot BOM pick the version wherever possible (omit `<version>` for Spring-managed libraries).

---

## 1. Current architecture (what exists today)

```
 Mininet / ODL (Lighty.io)                         [NOT in repo, run by a teammate]
        |  GET flow stats (REST, Basic auth, every 1 s)
        v
 OdlFlowStatsService ---> Kafka "traffic-event-topic" ---> TrafficEventConsumer
        (Spring @Scheduled)      (3 partitions)                  |
                                                                  v
                                       TrafficFeatureTransformerService <--> Redis (1 s windows)
                                                                  | closed WindowFeatures (11 features)
                                                                  v   (Spring ApplicationEvent)
                                            WindowDecisionPipeline (1 worker thread)
                                              |           |
                          LiveTelemetryService|           | DecisionModelService --HTTP--> [MODEL SERVICE: MISSING, M1]
                       (latest window, in RAM)|           v
                                              |      PolicyEngineService
                                              |           v
                                              |      MitigationService --HTTP--> [FIREWALL VNF: MISSING, M2]
                                              |           |
                                              |           +--> BlockRegistry (Redis)    (NO database writes, C1)
                                              v
   REST (pull only): /api/traffic/live  /api/traffic/traffic  /api/ids/status  /api/ids/rollback
   REST (DB, empty): /api/attacks  /api/mitigations  /api/vnfs(in-memory fake)  /api/auth/*
                                              ^
                                              | polling 2-5 s, falls back to Math.random() data (S1, S2)
                                      React + Vite frontend (8 views)

 PostgreSQL (users, attacks, devices, rules ... mostly unused tables)
```

## 2. Target architecture (what to build)

```
 Traffic generators (Mininet hosts: normal + 5 attack scripts)           [NEW: scripts/traffic/]
        |
        v
 Mininet switches (OpenFlow) <---> ODL / Lighty.io  <---- RESTCONF flow install (optional path B)
        |  flow stats (1 s)                               ^
        v                                                 |
 OdlFlowStatsService -> Kafka traffic-event-topic -> TrafficEventConsumer -> Redis windows
                                                                  |
                                                         WindowDecisionPipeline
                      +------------------+-----------------+------+-----------------+
                      v                  v                 v                        v
              LiveEventPublisher    ModelPort          PolicyEngine           IdsEventRecorder
              (WebSocket STOMP)   (HTTP client)        (per-class rules)       (JPA: Attack,
                      |                  |                 |                     MitigationAction,
                      |                  v                 v                     PredictionLog)
                      |        MODEL SERVICE (FastAPI)  FirewallPort ---------------> Postgres
                      |        XGBoost, /predict        (HTTP client)
                      |                                      v
                      |                           FIREWALL VNF (FastAPI + nftables, Docker)
                      |                           /firewall/block|unblock|rules, BNF rule parser
                      v
        /ws (STOMP) topics:  /topic/traffic  /topic/predictions  /topic/attacks
                             /topic/mitigations  /topic/vnf  /topic/status
                      |
                      v
              React frontend: one `useLiveStream()` hook, REST only for history + commands.
              No mock fallback anywhere. Disconnected = visible banner + REST polling.
```

### Component map: current -> target

| Component | Today | Target | Gap |
|---|---|---|---|
| Traffic generation | Synthetic sample script only | `scripts/traffic/` (Mininet + 6 class generators + campaign runner + labelled run registry) | M4, M5, E8 |
| Feature extraction | Done, tested | Keep. Add `top_dst_ip`, `top_dst_port` to `context` | C8 |
| Model | Missing | `model-service/` FastAPI + XGBoost (same contract as `IDS_FEATURE_PIPELINE.md` section 9) | M1 |
| Policy | Source-IP only | Per-class action table (BLOCK_SRC, BLOCK_DST, RATE_LIMIT, ALERT) | C8 |
| Mitigation | Calls missing VNF; no DB | `FirewallPort` interface; records `MitigationAction`; WebSocket event | C1, C4 |
| Firewall | Missing | `firewall-vnf/` container, nftables, BNF rule grammar | M2, M7 |
| Persistence | Attack/Mitigation tables never written | `IdsEventRecorder` writes after every decision | C1 |
| Live push | None | STOMP over WebSocket (`/ws`) | E10, C2 |
| Frontend data | Mock fallbacks | Real data only | S1-S9 |
| Ops | `docker-compose` has Kafka + Redis | Add Postgres, model-service, firewall-vnf; env-based secrets | M6, B1 |

---

## 3. Packages and libraries

### 3.1 Backend (`sdn-service-backend/pom.xml`)

| Purpose | Dependency | Status | Used for |
|---|---|---|---|
| WebSocket | `org.springframework.boot:spring-boot-starter-websocket` | **already present** | STOMP broker, `SimpMessagingTemplate` |
| STOMP auth | `org.springframework.security:spring-security-messaging` | add (version from BOM) | Authorise `CONNECT`/`SUBSCRIBE` frames by role |
| Metrics | `spring-boot-starter-actuator`, `io.micrometer:micrometer-registry-prometheus` | add | Replace hand-made `PipelineMetrics`; expose latency histograms for the paper's metrics |
| DB migrations | `org.flywaydb:flyway-core`, `org.flywaydb:flyway-database-postgresql` | add | Replace `ddl-auto=update` (B2) |
| Resilience | `io.github.resilience4j:resilience4j-spring-boot3` *(verify Boot 4 support first; otherwise use Spring Framework 7 `@Retryable`/`@ConcurrencyLimit`)* | add | Timeout + circuit breaker on model/firewall calls (B9) |
| API docs | `org.springdoc:springdoc-openapi-starter-webmvc-ui` *(verify Boot 4 compatible release)* | optional | Swagger page for the new endpoints |
| Tests | `org.testcontainers:postgresql`, `org.testcontainers:kafka`, `org.testcontainers:junit-jupiter`, `spring-boot-starter-websocket-test` (present) | add | Integration tests per stage |
| Already present, keep | `spring-boot-starter-kafka`, `-data-jpa`, `-data-redis`, `-webmvc`, `-webflux`, `-validation`, `jjwt-*`, `lombok`, `pcap4j-*`, `postgresql` | keep | |
| Remove or use | `spring-boot-starter-mail` | **use it** (T2.7) | Password reset email |

### 3.2 Model service (`model-service/requirements.txt`, Python 3.11+)

`fastapi`, `uvicorn[standard]`, `pydantic>=2`, `xgboost`, `scikit-learn`, `pandas`, `numpy`, `joblib`, `pytest`, `httpx` (for tests), `confluent-kafka` (only for the collector script).

### 3.3 Firewall VNF (`firewall-vnf/requirements.txt`)

`fastapi`, `uvicorn[standard]`, `pydantic>=2`, `lark` (BNF grammar parser), `pytest`. Enforcement uses the `nft` command from the OS package `nftables` (install in the Dockerfile) through `subprocess`. Run the container with `--cap-add NET_ADMIN`.

### 3.4 Traffic generation (host tools, not pip)

`mininet`, `hping3`, `nmap`, `hydra` (or `medusa`), `slowhttptest`, `iperf3`, `curl`, `python3-scapy`, `tcpdump`. Python helper deps: `scapy`, `confluent-kafka`, `pandas`.

### 3.5 Frontend (`sdn-frontend/package.json`)

| Package | Why |
|---|---|
| `@stomp/stompjs` | STOMP client for the Spring WebSocket broker |
| `zustand` | Small global store so every view reads the same live data |
| `@tanstack/react-query` | REST caching for history pages (attacks, reports) |
| `recharts` | Replace hand-drawn SVG charts (optional, nice to have) |
| `vitest`, `@testing-library/react`, `msw` | Component tests with a mocked server (so tests never use random data) |

---

## 4. Classes and interfaces to create or extend

### 4.1 Backend (package `com.example.demo`)

**New interfaces (ports), so VNF/ODL/model can be swapped:**

```java
// ids/port/ModelPort.java
public interface ModelPort {
    boolean isEnabled();
    ModelPrediction predict(WindowFeatures w);        // existing contract; throws ModelServiceUnavailableException
    ModelHealth health();                             // new: {up, modelVersion, classes[]}
}

// ids/port/FirewallPort.java
public interface FirewallPort {
    void block(BlockCommand cmd);                     // {ip, direction SRC|DST, ttlSec, reason, ruleText?}
    void unblock(String ip);
    List<FirewallRule> listRules();
    FirewallHealth health();
}
```

* `DecisionModelService implements ModelPort` (extend the existing class; add `health()` calling `GET {model}/health`).
* `FirewallVnfClient implements FirewallPort` (extend the existing class; add timeout, `listRules`, `health`).
* `SdnControllerClient` **delete or** `implements FirewallPort` as an "OpenFlow drop rule" backend selected by `ids.mitigation.backend=VNF|ODL` (path B).

**New classes:**

| Class | Package | Extends / implements | Job |
|---|---|---|---|
| `LiveEventPublisher` | `live` | uses `SimpMessagingTemplate` | One method per topic: `traffic(WindowFeatures)`, `prediction(...)`, `attack(...)`, `mitigation(...)`, `vnf(...)`, `status(...)`. Wraps every payload in `LiveEnvelope`. |
| `WebSocketConfig` | `config` | `implements WebSocketMessageBrokerConfigurer` | `/ws` endpoint, `/topic` broker, allowed origins, inbound channel interceptor. |
| `StompJwtChannelInterceptor` | `security` | `implements ChannelInterceptor` | Reads `Authorization` from the STOMP `CONNECT` frame, reuses `JwtUtil`, sets the user. Browsers cannot set headers on a raw WebSocket handshake, so auth is done in the STOMP frame. |
| `IdsEventRecorder` | `service` | `@Service` | Called by `WindowDecisionPipeline` after each decision. Saves `PredictionLog` (optional), creates/updates one `Attack` per **streak**, saves `MitigationAction` on block/unblock/expire. Returns saved entities so the publisher can send ids. |
| `RunContext` | `ids` | `@Component` (thread-safe) | Holds the current `runId` and `label` (set via `/api/ids/runs/start`). `TrafficFeatureTransformerService` stamps windows from here instead of the static `ids.run-id`. |
| `IdsRun` (entity) + `IdsRunRepository` | `entity`, `repository` | JPA | `runId, label, startedAt, endedAt, notes`. Ground truth for training and for latency/false-alarm measurement. |
| `PredictionLog` (entity) + repository | `entity`, `repository` | JPA | `windowStart, label, score, modelVersion, lagMs, inferenceMs, runId, decision`. Needed for the paper's metrics. |
| `ClassActionMap` | `ids.policy` | `@ConfigurationProperties` record | `NORMAL->NONE, FLOOD->BLOCK_SRC, PORTSCAN->BLOCK_SRC, BRUTEFORCE->BLOCK_SRC, BOTC2->BLOCK_DST (or ISOLATE_SRC), SLOWDOS->RATE_LIMIT/ALERT`. Replaces the single `topSrcIp` rule. |
| `TopologyService` | `service` | `@Service` | Calls ODL topology RESTCONF, maps to `{nodes[], links[]}` and saves `Device`/`Network`. |
| `FirewallRuleService` | `service` | `@Service` | CRUD over `SecurityRule`; calls `FirewallPort`. |
| `VnfOrchestrator` (interface) + `DockerVnfOrchestrator` | `service` | implements | Real start/stop/scale/health of VNF containers (Docker Engine API through `docker-java`, or `ProcessBuilder docker ...` for a first version). `VnfService` becomes a thin wrapper. |
| `ApiExceptionHandler` | `config` | `@RestControllerAdvice` | 404 for "not found", 401 for bad JWT, consistent JSON `{message, code}`. Fixes B8, B10. |

**Extend (do not rewrite):**

* `WindowDecisionPipeline.process()` -> after `policy.decide(...)` call `recorder.record(...)` then `publisher.*`. Also time `model.predict()` (inference ms).
* `WindowFeatures.Context` -> add `topDstIp`, `topDstPort`, `topDstPackets` (needed for BOTC2/SLOWDOS actions).
* `PolicyEngineService.decide()` -> look up `ClassActionMap`; return a `PolicyDecision` carrying `target` and `direction`.
* `Attack.AttackType` enum -> `FLOOD, PORTSCAN, BRUTEFORCE, BOTC2, SLOWDOS, UNKNOWN` (plus a Flyway migration; keep old values until old rows are migrated).
* `MitigationAction.ActionType` -> add `BLOCK_DST`, `ISOLATE_HOST`, keep `BLOCK_IP`, `RATE_LIMIT`.
* `CorsConfig` -> read allowed origins from `app.cors.allowed-origins`; add `PATCH`.
* `SecurityConfig` -> permit `/ws/**` handshake (STOMP interceptor authenticates), add rules for the new routes.

### 4.2 Message types (shared contract, JSON)

```ts
// Same shapes on backend (Java records) and frontend (JSDoc/TS)
interface LiveEnvelope<T> { type: string; seq: number; ts: string /*ISO-8601 UTC*/; payload: T }

interface TrafficMsg {            // /topic/traffic   (1 per closed window)
  windowStart: string; windowEnd: string; runId: string|null; empty: boolean;
  features: { packetsPerSec:number; bytesPerSec:number; meanPktLen:number; tcpCount:number;
              udpCount:number; icmpCount:number; uniqueSrcIpCount:number; uniqueDstIpCount:number;
              uniqueDstPortCount:number; topSrcShare:number; newFlowsPerSec:number };
  context: { topSrcIp:string|null; topDstIp:string|null; topDstPort:number|null };
}
interface PredictionMsg {         // /topic/predictions
  windowStart: string; label: string; score: number|null; modelVersion: string|null;
  decision: 'NO_ACTION'|'ALERT'|'BLOCK_IP'|'MODEL_SERVICE_DOWN'; reason: string; streak: number; inferenceMs: number;
}
interface AttackMsg {             // /topic/attacks   (created / updated)
  id:number; attackType:string; severity:string; sourceIp:string|null; targetIp:string|null;
  confidence:number|null; status:string; detectedAt:string; description:string|null;
}
interface MitigationMsg {         // /topic/mitigations
  id:number; attackId:number|null; actionType:string; actionTarget:string; status:string;
  executedAt:string; expiresAt:string|null; executionDetails:string|null;
}
interface VnfMsg { id:number; name:string; type:string; status:string; health:string; replicas:number; loadPercent:number; throughputMbps:number }
interface StatusMsg {             // /topic/status    (every 5 s)
  policyMode:'ALERT_ONLY'|'ENFORCE'; modelUp:boolean; modelVersion:string|null; firewallUp:boolean;
  odlUp:boolean; kafkaUp:boolean; redisUp:boolean; lagMs:number; uptimeSec:number; activeBlocks:number;
}
```

---

## 5. Class vocabulary (decide once, use everywhere)

Use the paper's Section V names as the single canonical set and normalise aliases at the edges.

| Canonical | Aliases to accept from data/model |
|---|---|
| `NORMAL` | `BENIGN`, `TRAFFIC_NORMAL` |
| `FLOOD` | `DDOS`, `DOS`, `SYN_FLOOD`, `UDP_FLOOD`, `ICMP_FLOOD` |
| `PORTSCAN` | `PORT_SCAN`, `SCAN` |
| `BRUTEFORCE` | `BRUTE_FORCE` |
| `BOTC2` | `BOT_C2` |
| `SLOWDOS` | `SLOW_DOS` |

Put the alias map in one place (`LabelNormalizer` in Java, `labels.py` in Python) and test it.

---

## 6. Security and config rules

* No secret in `application.properties`. Use `${ENV_VAR}` only (`SPRING_DATASOURCE_PASSWORD`, `JWT_SECRET`, `OPENDAYLIGHT_PASSWORD`, `MAIL_PASSWORD`). Add `.env.example`; commit that, not `.env`.
* Keep `ALERT_ONLY` as the default. `ENFORCE` only after Stage 5.
* The firewall VNF must refuse to block anything on the allowlist (controller, gateway, DNS, Kafka, ODL, Postgres hosts), even if the backend asks. Defence in depth.
* Browser WebSocket origin must be in `app.cors.allowed-origins`.
