import json
import random
import time
import uuid
from datetime import datetime, timezone

from confluent_kafka import Producer, KafkaException


# ============================================================
# 1. KAFKA CONFIGURATION
# ============================================================

KAFKA_BROKER = "localhost:9092"
TOPIC_NAME = "traffic-event-topic"

producer = Producer({
    "bootstrap.servers": KAFKA_BROKER,

    # Reliability settings
    "acks": "all",
    "retries": 5,

    # Message delivery timeout
    "delivery.timeout.ms": 120000,

    # Compression
    "compression.type": "snappy",

    # Identify this producer
    "client.id": "sdn-traffic-generator"
})


# ============================================================
# 2. KAFKA CONNECTION TEST
# ============================================================

def test_kafka_connection():

    print("\n" + "=" * 55)
    print("CHECKING KAFKA CONNECTION")
    print("=" * 55)

    try:
        metadata = producer.list_topics(
            timeout=10
        )

        print("[SUCCESS] Kafka broker is reachable")
        print(f"[INFO] Broker: {KAFKA_BROKER}")

        if TOPIC_NAME in metadata.topics:

            topic_metadata = metadata.topics[TOPIC_NAME]

            if topic_metadata.error:
                print(
                    f"[ERROR] Topic metadata error: "
                    f"{topic_metadata.error}"
                )
                return False

            print(f"[SUCCESS] Topic found: {TOPIC_NAME}")
            print(
                f"[INFO] Partitions: "
                f"{len(topic_metadata.partitions)}"
            )

            return True

        else:
            print(f"[ERROR] Topic not found: {TOPIC_NAME}")
            print("[INFO] Create the topic before running simulation.")
            return False

    except Exception as error:

        print("[ERROR] Kafka connection failed")
        print(f"[DETAILS] {error}")

        return False


# ============================================================
# 3. DELIVERY CALLBACK
# ============================================================

def delivery_report(err, msg):

    if err is not None:

        print(f"[ERROR] Message delivery failed: {err}")

    else:

        print(
            f"[SUCCESS] Message delivered | "
            f"Topic: {msg.topic()} | "
            f"Partition: {msg.partition()} | "
            f"Offset: {msg.offset()} | "
            f"Key: {msg.key().decode('utf-8') if msg.key() else None}"
        )


# ============================================================
# 4. TRAFFIC EVENT GENERATOR
# ============================================================

def generate_flow_event() -> dict:
    """
    Simulates a raw OpenFlow flow-stat sample matching TrafficEvent.java
    so TrafficFeatureTransformerService can aggregate 1s windows in Redis.
    """

    # 70% Normal, 20% DDoS, 10% Port Scan
    roll = random.random()

    if roll < 0.70:
        # Normal Traffic
        src_ip = f"10.0.0.{random.randint(2, 20)}"
        dst_ip = "10.0.0.100"
        src_port = random.randint(40000, 65000)
        dst_port = random.choice([80, 443, 53])
        proto = random.choice(["TCP", "UDP"])
        packets = random.randint(5, 30)
        bytes_count = packets * random.randint(400, 1200)
        duration_sec = round(random.uniform(2.5, 10.0), 2)

    elif roll < 0.90:
        # DDoS Attack (High packet/byte rate + fresh flows from single attacker IP)
        src_ip = "10.0.0.66"
        dst_ip = "10.0.0.100"
        src_port = random.randint(1024, 65535)
        dst_port = 80
        proto = "TCP"
        packets = random.randint(800, 2000)
        bytes_count = packets * 64
        duration_sec = round(random.uniform(0.1, 1.5), 2)

    else:
        # Port Scan (Probing multiple destination ports with small TCP packets)
        src_ip = "10.0.0.77"
        dst_ip = "10.0.0.100"
        src_port = random.randint(1024, 65535)
        dst_port = random.randint(1, 1024)
        proto = "TCP"
        packets = random.randint(1, 3)
        bytes_count = packets * 60
        duration_sec = round(random.uniform(0.1, 1.0), 2)

    now_utc = datetime.now(timezone.utc)
    now_ms = int(now_utc.timestamp() * 1000)

    return {
        "schemaVersion": "1.0",
        "messageId": str(uuid.uuid4()),
        "runId": "sim-run-1",
        "observedAtMs": now_ms,
        "counterType": "DELTA",
        "deviceId": "openflow:1",
        "sourceIp": src_ip,
        "destinationIp": dst_ip,
        "srcPort": src_port,
        "dstPort": dst_port,
        "protocol": proto,
        "packetCount": packets,
        "byteCount": bytes_count,
        "flowDurationSec": duration_sec,
        "timestamp": now_utc.strftime("%Y-%m-%dT%H:%M:%S")
    }


# ============================================================
# 5. PUBLISH EVENT TO KAFKA
# ============================================================

def publish_event(event: dict):

    # Matches TrafficEvent.flowKey() so a single flow stays ordered within one partition
    flow_key = (
        f"{event['deviceId']}|{event['sourceIp']}|{event['destinationIp']}|"
        f"{event['srcPort']}|{event['dstPort']}|{event['protocol']}"
    )

    try:

        producer.produce(
            topic=TOPIC_NAME,
            key=flow_key.encode("utf-8"),
            value=json.dumps(event).encode("utf-8"),
            callback=delivery_report
        )

        # Serve delivery callbacks and events
        producer.poll(0)

    except BufferError:

        print("[WARNING] Producer queue is full.")

        # Wait for queued messages to be delivered
        producer.poll(1)

        # Retry publishing this event
        producer.produce(
            topic=TOPIC_NAME,
            key=flow_key.encode("utf-8"),
            value=json.dumps(event).encode("utf-8"),
            callback=delivery_report
        )

        producer.poll(0)

    except KafkaException as error:

        print(f"[KAFKA ERROR] {error}")


# ============================================================
# 6. TRAFFIC SIMULATION
# ============================================================

def run_simulation(
    events_per_sec: int = 10,
    duration_sec: int = 10
):

    if events_per_sec <= 0:
        raise ValueError("events_per_sec must be greater than zero")

    if duration_sec <= 0:
        raise ValueError("duration_sec must be greater than zero")

    print("\n" + "=" * 55)
    print("STARTING SDN TRAFFIC GENERATOR")
    print("=" * 55)

    print(f"Kafka Broker : {KAFKA_BROKER}")
    print(f"Kafka Topic  : {TOPIC_NAME}")
    print(f"Event Rate   : {events_per_sec} events/sec")
    print(f"Duration     : {duration_sec} seconds")

    interval = 1.0 / events_per_sec

    end_time = time.monotonic() + duration_sec

    generated_count = 0

    try:

        while time.monotonic() < end_time:

            event = generate_flow_event()

            publish_event(event)

            generated_count += 1

            time.sleep(interval)

    except KeyboardInterrupt:

        print("\n[INFO] Simulation stopped by user.")

    finally:

        print("\n[INFO] Flushing pending Kafka messages...")

        remaining = producer.flush(15)

        print("\n" + "=" * 55)
        print("SIMULATION SUMMARY")
        print("=" * 55)

        print(f"Generated events : {generated_count}")
        print(f"Pending messages : {remaining}")

        if remaining == 0:

            print("[SUCCESS] All pending messages delivered.")

        else:

            print(
                f"[WARNING] {remaining} messages "
                "could not be confirmed as delivered."
            )


# ============================================================
# 7. MAIN ENTRY POINT
# ============================================================

if __name__ == "__main__":

    connection_successful = test_kafka_connection()

    if connection_successful:

        run_simulation(
            events_per_sec=10,
            duration_sec=2400
        )

    else:

        print("\n[STOPPED] Fix Kafka connectivity/topic issues first.")
