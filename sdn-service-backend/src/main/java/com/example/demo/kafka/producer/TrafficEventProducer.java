package com.example.demo.kafka.producer;

import com.example.demo.ids.IdsProperties;
import com.example.demo.kafka.event.TrafficEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class TrafficEventProducer {

    private final KafkaTemplate<String, TrafficEvent> kafkaTemplate;
    private final IdsProperties ids;

    /** Keyed by flow identity so every sample of one flow lands in one partition, in order. */
    public void sendTrafficEvent(TrafficEvent event) {
        kafkaTemplate.send(ids.kafka().trafficTopic(), event.flowKey(), event);
    }
}
