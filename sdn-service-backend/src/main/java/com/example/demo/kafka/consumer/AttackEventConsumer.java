// REPLACES: sdn-service-backend/src/main/java/com/example/demo/kafka/consumer/AttackEventConsumer.java
//
// Listens on "attack-events" (published by SecurityEventProducer) and
// persists each one as a real Attack row via AttackRepository. This is
// what closes the loop: TrafficEventConsumer detects + broadcasts,
// AttackEventConsumer is the one that actually writes to the database —
// decoupled, as per the original design intent.
//
// Two mapping decisions worth knowing about:
//   1. AttackEvent.attackType/severity are free-text Strings (since the
//      ML model just returns a prediction string), but the Attack entity
//      uses strict enums (AttackType: DDOS/PORT_SCAN/TRAFFIC_ANOMALY,
//      Severity: LOW/MEDIUM/HIGH/CRITICAL). This consumer maps common
//      prediction strings to the closest enum value, and safely defaults
//      instead of throwing when the model returns something unmapped
//      (e.g. a generic "ATTACK") — logged clearly either way so nothing
//      silently misclassifies.
//   2. Attack requires a non-null Network. If AttackEvent doesn't carry a
//      real networkId (likely, since nothing sets it yet), this falls
//      back to the same "default placeholder network" pattern already
//      used in MitigationController — reusing NetworkRepository's
//      existing findByEnvironment() method rather than duplicating new
//      repository logic.

package com.example.demo.kafka.consumer;

import com.example.demo.entity.Attack;
import com.example.demo.entity.Network;
import com.example.demo.kafka.event.AttackEvent;
import com.example.demo.repository.AttackRepository;
import com.example.demo.repository.NetworkRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;

@Component
@RequiredArgsConstructor
public class AttackEventConsumer {

    private static final Logger logger = LoggerFactory.getLogger(AttackEventConsumer.class);

    private final AttackRepository attackRepository;
    private final NetworkRepository networkRepository;

    @KafkaListener(topics = "attack-events", groupId = "attack-persistence")
    public void consume(AttackEvent event) {

        Attack.AttackType attackType = mapAttackType(event.getAttackType());
        Attack.Severity severity = mapSeverity(event.getSeverity());
        Network network = resolveNetwork(event.getNetworkId());

        Attack attack = Attack.builder()
                .network(network)
                .attackType(attackType)
                .sourceIp(event.getSourceIp())
                .targetIp(event.getTargetIp())
                .severity(severity)
                .confidence(event.getConfidence())
                .detectedAt(event.getDetectedAt() != null ? event.getDetectedAt() : LocalDateTime.now())
                .description(event.getDescription())
                .build();

        Attack saved = attackRepository.save(attack);

        logger.info(">>> ATTACK PERSISTED [id={}] type={} severity={} src={} -> target={}",
                saved.getId(), attackType, severity, event.getSourceIp(), event.getTargetIp());
    }

    private Attack.AttackType mapAttackType(String raw) {
        if (raw == null) {
            return Attack.AttackType.TRAFFIC_ANOMALY;
        }
        String normalized = raw.trim().toUpperCase().replace(" ", "_");
        return switch (normalized) {
            case "DDOS", "DOS" -> Attack.AttackType.DDOS;
            case "PORT_SCAN", "PORTSCAN", "SCAN" -> Attack.AttackType.PORT_SCAN;
            default -> {
                // Covers generic predictions like "ATTACK" or "SUSPICIOUS"
                // that don't map to a specific known type yet.
                logger.warn("Unmapped attackType '{}' from AttackEvent — defaulting to TRAFFIC_ANOMALY", raw);
                yield Attack.AttackType.TRAFFIC_ANOMALY;
            }
        };
    }

    private Attack.Severity mapSeverity(String raw) {
        if (raw == null) {
            return Attack.Severity.MEDIUM;
        }
        try {
            return Attack.Severity.valueOf(raw.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            logger.warn("Unmapped severity '{}' from AttackEvent — defaulting to MEDIUM", raw);
            return Attack.Severity.MEDIUM;
        }
    }

    private Network resolveNetwork(Long networkId) {
        if (networkId != null) {
            return networkRepository.findById(networkId)
                    .orElseGet(this::getOrCreateDefaultNetwork);
        }
        return getOrCreateDefaultNetwork();
    }

    private Network getOrCreateDefaultNetwork() {
        List<Network> existing = networkRepository.findByEnvironment("agent-default");
        if (!existing.isEmpty()) {
            return existing.get(0);
        }
        return networkRepository.save(
                Network.builder()
                        .name("Agent Default Network")
                        .environment("agent-default")
                        .description("Auto-created placeholder network for events with no real network assigned.")
                        .status(Network.NetworkStatus.ACTIVE)
                        .build()
        );
    }
}
