package com.example.demo.kafka.event;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.*;

import java.time.LocalDateTime;

/**
 * One OpenFlow flow-entry sample published by OdlFlowStatsService to traffic-event-topic.
 * It carries only raw counters and identity: the 11 canonical features are derived from these
 * per 1 s window by TrafficFeatureTransformerService. Unknown JSON fields are ignored, so older
 * producers that still send extra fields remain compatible.
 */
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class TrafficEvent {

    /** Event schema version, e.g. "1.0". */
    private String schemaVersion;
    /** Unique id per sample; used for duplicate suppression on Kafka redelivery. */
    private String messageId;
    /** Optional experiment/run identifier (lab runs only). */
    private String runId;
    /** Epoch milliseconds, UTC, taken when the ODL poll was made. Canonical event time. */
    private Long observedAtMs;
    /** "CUMULATIVE" (default; OpenFlow counters since flow install) or "DELTA". */
    private String counterType;

    /** Switch that reported the flow, e.g. "openflow:1". */
    private String deviceId;
    private String sourceIp;
    private String destinationIp;
    private Integer srcPort;
    private Integer dstPort;
    /** "TCP"/"UDP"/"ICMP" or IP protocol numbers 6/17/1. */
    private String protocol;

    /** Packets and bytes for this flow entry (cumulative unless counterType=DELTA). */
    private Long packetCount;
    private Long byteCount;
    /** Flow age in seconds (OpenFlow duration_sec + duration_nsec). null = unknown. */
    private Double flowDurationSec;

    /** Legacy wall-clock field; read as UTC only if observedAtMs is missing. */
    @JsonFormat(shape = JsonFormat.Shape.STRING, pattern = "yyyy-MM-dd'T'HH:mm:ss")
    private LocalDateTime timestamp;

    /** Device + 5-tuple. Used as the Kafka key so one flow stays ordered within a partition. */
    public String flowKey() {
        return deviceId + "|" + sourceIp + "|" + destinationIp + "|" + srcPort + "|" + dstPort + "|" + protocol;
    }
}
