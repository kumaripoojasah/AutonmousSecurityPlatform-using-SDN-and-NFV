package com.example.demo.config;

import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.window.WindowFeatures;
import com.example.demo.kafka.event.AttackEvent;
import com.example.demo.kafka.event.TrafficEvent;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.common.serialization.StringSerializer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.core.DefaultKafkaProducerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.core.ProducerFactory;

import org.springframework.kafka.listener.DefaultErrorHandler;


import org.apache.kafka.common.TopicPartition;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;

import org.springframework.kafka.support.serializer.JacksonJsonSerializer;
import org.springframework.util.backoff.FixedBackOff;
import org.springframework.kafka.listener.CommonErrorHandler;
import java.util.HashMap;
import java.util.Map;

@Configuration
public class KafkaConfig {

    public static final String ATTACK_TOPIC = "attack-events";
    public static final String MITIGATION_TOPIC = "mitigation-events";

    @Value("${spring.kafka.bootstrap-servers}")
    private String bootstrapServers;

    private final IdsProperties ids;

    public KafkaConfig(IdsProperties ids) {
        this.ids = ids;
    }

    @Bean
    public NewTopic trafficTopic() {
        return TopicBuilder.name(ids.kafka().trafficTopic()).partitions(3).replicas(1).build();
    }

    @Bean
    public NewTopic featureTopic() {
        return TopicBuilder.name(ids.kafka().featureTopic()).partitions(1).replicas(1).build();
    }

    @Bean
    public NewTopic attackTopic() {
        return TopicBuilder.name(ATTACK_TOPIC).partitions(3).replicas(1).build();
    }

    @Bean
    public NewTopic mitigationTopic() {
        return TopicBuilder.name(MITIGATION_TOPIC).partitions(3).replicas(1).build();
    }


    /**
     * Dead Letter Queue topic for traffic events that cannot be deserialized or processed.
     */
    @Bean
    public NewTopic trafficEventDlq() {
        // Convention: original topic + ".DLT"
        return TopicBuilder.name(ids.kafka().trafficTopic() + ".DLT")
                .partitions(1)
                .replicas(1)
                .build();
    }

    /**
     * Recoverer that publishes failed records to the DLQ topic.
     */
    /**
     * Recoverer that publishes failed records to the DLQ topic,
     * forcing them into partition 0 to match the DLT configuration.
     */
    @Bean
    public DeadLetterPublishingRecoverer trafficEventDlqRecoverer(KafkaTemplate<String, TrafficEvent> template) {
        return new DeadLetterPublishingRecoverer(template,
                (record, ex) -> new TopicPartition(record.topic() + ".DLT", 0));
    }

    /**
     * Listener error handling: retry a few times, then forward to DLQ.
     */
    @Bean
    public CommonErrorHandler kafkaErrorHandler(DeadLetterPublishingRecoverer trafficEventDlqRecoverer) {
        // 2 retries with 500ms backoff before sending to DLQ
        return new DefaultErrorHandler(trafficEventDlqRecoverer, new FixedBackOff(500L, 2L));
    }

    /**
     * Configure the listener container factory to use the custom error handler.
     */
    @Bean
    public ConcurrentKafkaListenerContainerFactory<String, TrafficEvent> kafkaListenerContainerFactory(
            ConsumerFactory<String, TrafficEvent> consumerFactory,
            CommonErrorHandler errorHandler) {
        ConcurrentKafkaListenerContainerFactory<String, TrafficEvent> factory = new ConcurrentKafkaListenerContainerFactory<>();
        factory.setConsumerFactory(consumerFactory);
        factory.setCommonErrorHandler(errorHandler);
        return factory;
    }


    // Reliable producer: acks=all + idempotence => no loss/dup on producer retry.
    private Map<String, Object> jsonProducerConfig() {
        Map<String, Object> config = new HashMap<>();
        config.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        config.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        config.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, JacksonJsonSerializer.class);
        config.put(ProducerConfig.ACKS_CONFIG, "all");
        config.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);
        config.put(ProducerConfig.RETRIES_CONFIG, 5);
        return config;
    }

    @Bean
    public ProducerFactory<String, TrafficEvent> trafficEventProducerFactory() {
        return new DefaultKafkaProducerFactory<>(jsonProducerConfig());
    }

    @Bean
    public KafkaTemplate<String, TrafficEvent> trafficEventKafkaTemplate() {
        return new KafkaTemplate<>(trafficEventProducerFactory());
    }

    @Bean
    public ProducerFactory<String, AttackEvent> attackEventProducerFactory() {
        return new DefaultKafkaProducerFactory<>(jsonProducerConfig());
    }

    @Bean
    public KafkaTemplate<String, AttackEvent> attackEventKafkaTemplate() {
        return new KafkaTemplate<>(attackEventProducerFactory());
    }

    @Bean
    public ProducerFactory<String, WindowFeatures> windowFeaturesProducerFactory() {
        return new DefaultKafkaProducerFactory<>(jsonProducerConfig());
    }

    @Bean
    public KafkaTemplate<String, WindowFeatures> windowFeaturesKafkaTemplate() {
        return new KafkaTemplate<>(windowFeaturesProducerFactory());
    }
}
