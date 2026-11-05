#!/usr/bin/env bash
# Integration test: replay saved TrafficEvents through Kafka -> app (Redis windows) -> feature topic,
# then compare the emitted windows with the independent oracle.
#
# Prereqs: docker compose up -d (kafka + redis), app running with  IDS_PUBLISH_FEATURES=true
set -euo pipefail
cd "$(dirname "$0")/.."
KAFKA_CTR=${KAFKA_CTR:-kafka}; REDIS_CTR=${REDIS_CTR:-redis}
IN_TOPIC=${IDS_TRAFFIC_TOPIC:-traffic-event-topic}; OUT_TOPIC=${IDS_FEATURE_TOPIC:-traffic-feature-topic}
DIR=src/test/resources/replay; K=/opt/kafka/bin

echo "[1/4] clearing IDS window state in Redis (keys ids:* only)"
docker exec "$REDIS_CTR" sh -c "redis-cli --scan --pattern 'ids:*' | xargs -r redis-cli del >/dev/null"

echo "[2/4] replaying $(wc -l < $DIR/traffic-events-sample.jsonl) events (keyed by flow, like the real producer)"
python3 - "$DIR/traffic-events-sample.jsonl" <<'PY' | docker exec -i "$KAFKA_CTR" $K/kafka-console-producer.sh \
    --bootstrap-server localhost:9092 --topic "$IN_TOPIC" --property parse.key=true --property key.separator=$'\t'
import json, sys
for l in open(sys.argv[1]):
    e = json.loads(l)
    print("|".join(str(e.get(k)) for k in ("deviceId", "sourceIp", "destinationIp", "srcPort", "dstPort", "protocol"))
          + "\t" + l.strip())
PY

echo "[3/4] waiting for the last windows to flush (grace + idle flush)"
sleep 8

echo "[4/4] reading $OUT_TOPIC and comparing"
docker exec "$KAFKA_CTR" $K/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic "$OUT_TOPIC" \
    --from-beginning --timeout-ms 15000 2>/dev/null > /tmp/ids_actual_windows.jsonl || true
python3 scripts/compare_windows.py "$DIR/expected-windows.jsonl" /tmp/ids_actual_windows.jsonl
