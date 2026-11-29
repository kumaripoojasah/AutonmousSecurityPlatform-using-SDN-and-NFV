package com.example.demo.service;

import com.example.demo.kafka.event.TrafficEvent;
import com.example.demo.kafka.producer.TrafficEventProducer;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;

/**
 * Polls OpenDaylight flow statistics and publishes one TrafficEvent per flow entry to Kafka.
 * No features are computed here: only raw identity + cumulative counters.
 * Counters are OpenFlow CUMULATIVE counters; the feature stage turns them into per-window deltas.
 * Poll interval should equal the window size (1000 ms) so each window gets about one sample per flow.
 */
@Service
public class OdlFlowStatsService {

    private static final Logger logger = LoggerFactory.getLogger(OdlFlowStatsService.class);

    private final TrafficEventProducer trafficEventProducer;
    private final RestClient restClient;
    private final ObjectMapper objectMapper = new ObjectMapper();
     //for  real_time_testing
   // @Value("${opendaylight.url:}")
    //private String odlUrl;

    //local testing
    @Value("${opendaylight.url:http://localhost:8181/restconf/operational/network-topology:network-topology/topology/flow:stats}")
    private String odlUrl;

    public OdlFlowStatsService(TrafficEventProducer trafficEventProducer,
                               @Value("${opendaylight.username}") String username,
                               @Value("${opendaylight.password}") String password) {
        this.trafficEventProducer = trafficEventProducer;
        String authHeader = "Basic " + Base64.getEncoder().encodeToString((username + ":" + password).getBytes());
        this.restClient = RestClient.builder()
                .defaultHeader("Authorization", authHeader)
                .defaultHeader("Accept", "application/json")
                .build();
    }

    @Scheduled(fixedRateString = "${ids.odl.poll-interval-ms:1000}")
    public void fetchAndPublishFlowStats() {
        System.out.println(
                "Fetched statistics from ODL http://10.167.38.142:8082/api/v1/traffic"
        );

        if (odlUrl == null || odlUrl.isBlank()) return;

        try {
            long pollTimeMs = System.currentTimeMillis();

            String response = restClient.get()
                    .uri(odlUrl)
                    .retrieve()
                    .body(String.class);

            if (response == null || response.isBlank()) return;

            JsonNode root = objectMapper.readTree(response);

            if (root.isArray()) {
                publishFlows(root, pollTimeMs);
            } else {
                trafficEventProducer.sendTrafficEvent(
                        buildEvent(root, pollTimeMs)
                );
            }

        } catch (Exception e) {
            // Suppress the exception; do not print an error message.
        }
    }

    /** One event per flow entry (5-tuple per switch). */
    private void publishFlows(JsonNode flowsArray, long pollTimeMs) {
        for (JsonNode flow : flowsArray) {
            if (text(flow, "ipv4_src", "sourceIp") == null || text(flow, "ipv4_dst", "destinationIp") == null) {
                continue; // not an IPv4 flow entry (e.g. ARP/LLDP rules)
            }
            trafficEventProducer.sendTrafficEvent(buildEvent(flow, pollTimeMs));
        }
    }

    private TrafficEvent buildEvent(JsonNode flow, long pollTimeMs) {
        boolean hasDuration = flow.has("duration_sec") || flow.has("durationSec");
        return TrafficEvent.builder()
                .schemaVersion("1.0")
                .messageId(UUID.randomUUID().toString())
                .observedAtMs(pollTimeMs)
                .counterType("CUMULATIVE")
                .deviceId(text(flow, "device_id", "deviceId"))
                .sourceIp(text(flow, "ipv4_src", "sourceIp"))
                .destinationIp(text(flow, "ipv4_dst", "destinationIp"))
                .srcPort(port(flow, true))
                .dstPort(port(flow, false))
                .protocol(text(flow, "ip_proto", "protocol"))
                .packetCount(longVal(flow, "packet_count", "packetCount"))
                .byteCount(longVal(flow, "byte_count", "byteCount"))
                .flowDurationSec(hasDuration ? durationSeconds(flow) : null) // null = age unknown (not 0)
                .timestamp(LocalDateTime.ofEpochSecond(pollTimeMs / 1000, 0, ZoneOffset.UTC)) // legacy field, UTC
                .build();
    }

    private Integer port(JsonNode flow, boolean source) {
        String[] keys = source
                ? new String[] {"tcp_src", "udp_src", "tp_src", "sourcePort", "srcPort"}
                : new String[] {"tcp_dst", "udp_dst", "tp_dst", "destinationPort", "dstPort"};
        for (String k : keys) {
            if (flow.has(k) && !flow.get(k).isNull()) return flow.get(k).asInt();
        }
        return null;
    }

    private double durationSeconds(JsonNode flow) {
        return doubleVal(flow, "duration_sec", "durationSec")
                + doubleVal(flow, "duration_nsec", "durationNsec") / 1_000_000_000.0;
    }

    private String text(JsonNode node, String... keys) {
        for (String k : keys) {
            if (node.has(k) && !node.get(k).isNull()) return node.get(k).asText();
        }
        return null;
    }

    private long longVal(JsonNode node, String... keys) {
        for (String k : keys) {
            if (node.has(k) && !node.get(k).isNull()) return node.get(k).asLong();
        }
        return 0L;
    }

    private double doubleVal(JsonNode node, String... keys) {
        for (String k : keys) {
            if (node.has(k) && !node.get(k).isNull()) return node.get(k).asDouble();
        }
        return 0.0;
    }
}
