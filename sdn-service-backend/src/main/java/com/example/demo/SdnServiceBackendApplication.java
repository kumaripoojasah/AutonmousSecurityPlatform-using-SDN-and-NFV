package com.example.demo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.kafka.annotation.EnableKafka;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.context.annotation.Bean;
import org.springframework.boot.CommandLineRunner;
import org.springframework.kafka.core.KafkaTemplate;

@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
@EnableKafka
public class SdnServiceBackendApplication {
    public static void main(String[] args) {
        SpringApplication.run(SdnServiceBackendApplication.class, args);
    }

    // Temporary test sender – sends a single TrafficEvent on startup so we can verify the whole pipeline.
    @Bean
    CommandLineRunner sendTestEvent(KafkaTemplate<String, com.example.demo.kafka.event.TrafficEvent> tmpl,
                                  com.example.demo.ids.IdsProperties ids) {
        return args -> {
            com.example.demo.kafka.event.TrafficEvent ev = com.example.demo.kafka.event.TrafficEvent.builder()
                    .messageId("test-boot-001")
                    .sourceIp("10.0.0.1")
                    .destinationIp("10.0.0.2")
                    .protocol("TCP")
                    .packetCount(5L)
                    .byteCount(2500L)
                    .observedAtMs(System.currentTimeMillis())
                    .counterType("CUMULATIVE")
                    .build();
            tmpl.send(ids.kafka().trafficTopic(), ev);
            System.out.println("🟢 Sent test TrafficEvent to topic " + ids.kafka().trafficTopic());
        };
    }
}