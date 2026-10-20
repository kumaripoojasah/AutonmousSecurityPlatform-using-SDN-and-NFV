# SDN IDS Backend

Spring Boot backend that converts OpenDaylight flow counters into versioned IDS feature windows, sends them to a model, and applies policy-gated mitigation.

## Run & Operate

- `cd sdn-service-backend && ./mvnw test` — compile and run unit/contract tests (Java 21).
- `cd sdn-service-backend && ./mvnw spring-boot:run` — start the service after configuring the required environment.
- `cd sdn-service-backend && RUN_SPRING_INTEGRATION_TESTS=true ./mvnw test` — opt into the context test when PostgreSQL, Kafka, Redis, and required settings are available.
- Keep database, ODL, Kafka, JWT, and firewall credentials in environment variables or workspace secrets, never in source control.
- The IDS policy defaults to `ALERT_ONLY`; do not enable `ENFORCE` before validating on known lab traffic and testing rollback.

## Stack

- Spring Boot 4.1.1, Java 21, Maven.
- Kafka for raw traffic and optional feature-window topics; Redis for deduplication and window state.
- PostgreSQL for existing application entities.
- The root pnpm workspace is Replit's project scaffold; this backend remains an independent Java service.

## Where things live

- `sdn-service-backend/src/main/java/com/example/demo/ids/` — IDS feature schema and pipeline.
- `sdn-service-backend/src/main/java/com/example/demo/service/` — telemetry, model, policy, and mitigation services.
- `sdn-service-backend/docs/IDS_FEATURE_PIPELINE.md` — formulas, timing, Kafka/model contracts, safety, and replay instructions.

## Architecture decisions

- The classifier contract is exactly 11 ordered features. Timestamp and window bounds are metadata, not classifier features.
- `WindowDecisionPipeline` updates `LiveTelemetryService`, sends the 11-value model request, then passes predictions through policy and mitigation.
- Mitigation defaults to `ALERT_ONLY`; enforcement requires explicit configuration and policy safeguards.

## Product

The backend builds event-time feature windows from flow counters, exposes the latest window through telemetry endpoints, supports model inference, and records policy decisions.

## User requirements

- Preserve the canonical 11 feature names and order; send timestamp separately as metadata.

## Gotchas

- `LiveTelemetryService` is a read-only latest-window snapshot; it does not call the model or mitigation itself.
- The Spring context test requires external infrastructure and is opt-in with `RUN_SPRING_INTEGRATION_TESTS=true`.
- ODL polling remains idle until `OPENDAYLIGHT_URL` is configured.
- Real packet-capture comparison and Kafka replay still need a configured lab environment.

## Pointers

- Full IDS contract: `sdn-service-backend/docs/IDS_FEATURE_PIPELINE.md`.
