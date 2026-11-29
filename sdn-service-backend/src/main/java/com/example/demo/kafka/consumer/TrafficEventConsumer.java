package com.example.demo.kafka.consumer;

import com.example.demo.kafka.event.TrafficEvent;
import com.example.demo.service.TrafficFeatureTransformerService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.stereotype.Component;

/**
 * Stage 1: Kafka -> feature extraction. The consumer only ingests; windows are closed by
 * TrafficFeatureTransformerService, which then drives DecisionModel -> Policy -> Mitigation
 * through WindowDecisionPipeline (a window can only be scored after its 1 s has elapsed).
 *
 * Delivery is at-least-once; duplicates are removed via messageId in the window store.
 */
@Component
public class TrafficEventConsumer {

    private static final Logger log = LoggerFactory.getLogger(TrafficEventConsumer.class);

    private final TrafficFeatureTransformerService transformer;

    public TrafficEventConsumer(TrafficFeatureTransformerService transformer) {
        this.transformer = transformer;
    }

    @KafkaListener(topics = "${ids.kafka.traffic-topic:traffic-event-topic}",
                   groupId = "${ids.kafka.consumer-group:ids-consumer}")
    public void consume(TrafficEvent event,
                        @Header(KafkaHeaders.RECEIVED_TIMESTAMP) long kafkaTimestampMs) {
        if (event == null) {
            log.warn("Null traffic event ignored");
            return;
        }
        // New clear log line for verification
        log.info("⚡️ Consumed traffic event id={}, src={}, dst={}, ts={}",
                event.getMessageId(), event.getSourceIp(), event.getDestinationIp(), kafkaTimestampMs);
        try {
            transformer.ingest(event, kafkaTimestampMs);
        } catch (Exception ex) {
            // Defensive: never let an exception escape the listener thread
            log.error("Error processing traffic event id={}: {}", event.getMessageId(), ex.toString(), ex);
        }
    }
}
