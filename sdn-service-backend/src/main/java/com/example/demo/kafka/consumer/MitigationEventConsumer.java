// REPLACES: sdn-service-backend/src/main/java/com/example/demo/kafka/consumer/MitigationEventConsumer.java
//
// Listens on "mitigation-events" and persists each one as a MitigationAction
// row, linked to its parent Attack.
//
// IMPORTANT DIFFERENCE from AttackEventConsumer: MitigationAction.attack is
// a required link to a SPECIFIC, already-existing Attack (not a general
// grouping like Network was). There is no sensible "default" to fall back
// on here — if event.attackId is missing or doesn't match a real Attack
// row, fabricating a fake link would corrupt your data (a mitigation
// pointing at the wrong attack, or an unrelated placeholder). So this
// consumer logs an ERROR and skips the event instead of guessing.
//
// This also means: for this consumer to ever receive a usable event, your
// MitigationEvent publisher (not yet written — nothing publishes to
// mitigation-events yet) MUST set a real attackId, which in practice means
// publishing AFTER AttackEventConsumer has saved the Attack and you have
// its generated id. Worth keeping in mind when you build that producer.

package com.example.demo.kafka.consumer;

import com.example.demo.entity.Attack;
import com.example.demo.entity.MitigationAction;
import com.example.demo.kafka.event.MitigationEvent;
import com.example.demo.repository.AttackRepository;
import com.example.demo.repository.MitigationActionRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.Optional;

@Component
@RequiredArgsConstructor
public class MitigationEventConsumer {

    private static final Logger logger = LoggerFactory.getLogger(MitigationEventConsumer.class);

    private final MitigationActionRepository mitigationActionRepository;
    private final AttackRepository attackRepository;

    @KafkaListener(topics = "mitigation-events", groupId = "mitigation-persistence")
    public void consume(MitigationEvent event) {

        if (event.getAttackId() == null) {
            logger.error(">>> DROPPED MitigationEvent — no attackId provided, cannot link to an Attack. " +
                    "actionType={}, actionTarget={}", event.getActionType(), event.getActionTarget());
            return;
        }

        Optional<Attack> attackOpt = attackRepository.findById(event.getAttackId());
        if (attackOpt.isEmpty()) {
            logger.error(">>> DROPPED MitigationEvent — no Attack found with id={}. This mitigation " +
                    "cannot be persisted without a valid parent attack.", event.getAttackId());
            return;
        }

        MitigationAction.ActionType actionType = mapActionType(event.getActionType());
        MitigationAction.ActionStatus status = mapStatus(event.getStatus());

        MitigationAction action = MitigationAction.builder()
                .attack(attackOpt.get())
                .actionType(actionType)
                .actionTarget(event.getActionTarget())
                .actionValue(event.getActionValue())
                .status(status)
                .executedAt(event.getExecutedAt() != null ? event.getExecutedAt() : LocalDateTime.now())
                .executionDetails(event.getExecutionDetails())
                .build();

        MitigationAction saved = mitigationActionRepository.save(action);

        logger.info(">>> MITIGATION PERSISTED [id={}] attackId={} type={} status={} target={}",
                saved.getId(), event.getAttackId(), actionType, status, event.getActionTarget());
    }

    private MitigationAction.ActionType mapActionType(String raw) {
        if (raw == null) {
            logger.warn("MitigationEvent had null actionType — defaulting to RATE_LIMIT (least destructive default)");
            return MitigationAction.ActionType.RATE_LIMIT;
        }
        try {
            return MitigationAction.ActionType.valueOf(raw.trim().toUpperCase().replace(" ", "_"));
        } catch (IllegalArgumentException e) {
            logger.warn("Unmapped actionType '{}' from MitigationEvent — defaulting to RATE_LIMIT", raw);
            return MitigationAction.ActionType.RATE_LIMIT;
        }
    }

    private MitigationAction.ActionStatus mapStatus(String raw) {
        if (raw == null) {
            return MitigationAction.ActionStatus.PENDING;
        }
        try {
            return MitigationAction.ActionStatus.valueOf(raw.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            logger.warn("Unmapped status '{}' from MitigationEvent — defaulting to PENDING", raw);
            return MitigationAction.ActionStatus.PENDING;
        }
    }
}
