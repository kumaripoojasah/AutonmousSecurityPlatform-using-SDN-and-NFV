// REPLACES: sdn-service-backend/src/main/java/com/example/demo/kafka/producer/SecurityEventProducer.java
//
// Matches the exact style of your existing TrafficEventProducer.java.
// Publishes AttackEvent objects to the "attack-events" topic, keyed by
// sourceIp (so all events from the same attacker land on the same
// partition, keeping them in order for anyone consuming them later).

package com.example.demo.kafka.producer;

import com.example.demo.config.KafkaConfig;
import com.example.demo.kafka.event.AttackEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class SecurityEventProducer {

    private final KafkaTemplate<String, AttackEvent> attackEventKafkaTemplate;

    public void sendAttackEvent(AttackEvent event) {

        String key = event.getSourceIp();

        attackEventKafkaTemplate.send(
                KafkaConfig.ATTACK_TOPIC,
                key,
                event
        );
    }
}
