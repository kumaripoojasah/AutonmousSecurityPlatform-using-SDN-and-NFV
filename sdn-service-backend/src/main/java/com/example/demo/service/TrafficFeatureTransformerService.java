package com.example.demo.service;

import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.FlowSample;
import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.PipelineMetrics;
import com.example.demo.ids.window.FeatureComputer;
import com.example.demo.ids.window.RedisWindowStore;
import com.example.demo.ids.window.WindowAggregate;
import com.example.demo.ids.window.WindowFeatures;
import com.example.demo.kafka.event.TrafficEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.ZoneOffset;
import java.util.List;

/**
 * Stage 2 of the pipeline: raw flow-stat events -> 1 s tumbling-window features.
 *
 *  ingest()            called by TrafficEventConsumer for every Kafka record; validates, normalises
 *                      and adds the sample to the Redis window state.
 *  closeReadyWindows() runs every ~200 ms; closes windows whose watermark/idle condition is met,
 *                      computes the 11 canonical features and publishes a WindowFeatures event
 *                      (consumed by WindowDecisionPipeline -> model -> policy -> mitigation).
 */
@Service
public class TrafficFeatureTransformerService {

    private static final Logger log = LoggerFactory.getLogger(TrafficFeatureTransformerService.class);

    private final RedisWindowStore store;
    private final IdsProperties props;
    private final PipelineMetrics metrics;
    private final ApplicationEventPublisher publisher;

    public TrafficFeatureTransformerService(RedisWindowStore store, IdsProperties props,
                                            PipelineMetrics metrics, ApplicationEventPublisher publisher) {
        this.store = store;
        this.props = props;
        this.metrics = metrics;
        this.publisher = publisher;
    }

    public void ingest(TrafficEvent e, long kafkaTimestampMs) {
        metrics.inc("ids.events.received");
        FlowSample s = toSample(e, kafkaTimestampMs);
        if (s == null) {
            metrics.inc("ids.events.invalid");
            return;
        }
        List<String> devices = props.window().includeDeviceIds();
        if (!devices.isEmpty() && !devices.contains(s.deviceId())) {
            metrics.inc("ids.events.skipped_device");
            return;
        }
        switch (store.ingest(s, System.currentTimeMillis())) {
            case DUPLICATE -> metrics.inc("ids.events.duplicate");
            case STALE -> metrics.inc("ids.events.stale");
            case LATE_DROPPED -> metrics.inc("ids.events.late_dropped");
            case APPLIED -> metrics.inc("ids.events.applied");
        }
    }


    private FlowSample toSample(TrafficEvent e, long kafkaTs) {
        if (e == null) {
            log.warn("TrafficEvent is null");
            return null;
        }
        // Basic mandatory field checks
        if (e.getSourceIp() == null || e.getDestinationIp() == null) {
            log.warn("Invalid TrafficEvent id={}: missing source or destination IP", e.getMessageId());
            return null;
        }
        if (e.getPacketCount() == null || e.getByteCount() == null) {
            log.warn("Invalid TrafficEvent id={}: null packetCount or byteCount", e.getMessageId());
            return null;
        }
        if (e.getPacketCount() < 0 || e.getByteCount() < 0) {
            log.warn("Invalid TrafficEvent id={}: negative counters (packetCount={}, byteCount={})",
                    e.getMessageId(), e.getPacketCount(), e.getByteCount());
            return null;
        }
        long observed;
        if (e.getObservedAtMs() != null) {
            observed = e.getObservedAtMs();
        } else if (e.getTimestamp() != null) {
            observed = e.getTimestamp().toInstant(ZoneOffset.UTC).toEpochMilli(); // legacy UTC
        } else {
            observed = kafkaTs;
        }
        boolean delta = "DELTA".equalsIgnoreCase(e.getCounterType());
        // Safe protocol parsing – unknown values fallback to UNKNOWN
        FlowSample.Proto proto;
        try {
            proto = FlowSample.Proto.parse(e.getProtocol());
        } catch (Exception ex) {
            log.warn("Unknown protocol '{}' in TrafficEvent id={}; defaulting to UNKNOWN", e.getProtocol(), e.getMessageId());
            proto = FlowSample.Proto.OTHER;
        }
        return new FlowSample(
                e.getMessageId(),
                e.getDeviceId() != null ? e.getDeviceId() : "UNKNOWN",
                e.getSourceIp(),
                e.getDestinationIp(),
                e.getSrcPort(),
                e.getDstPort(),
                proto,
                e.getPacketCount(),
                e.getByteCount(),
                observed,
                delta,
                e.getFlowDurationSec()
        );
    }

    @Scheduled(fixedDelayString = "${ids.window.close-interval-ms:200}")
    public void closeReadyWindows() {
        try {
            long size = props.window().sizeMs();
            long grace = props.window().graceMs();
            long now = System.currentTimeMillis();
            Long wm = store.watermark();
            Long lastArrival = store.lastArrivalWall();
            boolean idle = lastArrival != null && now - lastArrival >= props.window().idleFlushMs();

            for (long start : store.openWindowStarts()) {
                boolean ready = idle || (wm != null && wm >= start + size + grace);
                if (!ready) break; // ascending: later windows are not ready either
                if (!store.claim(start)) continue;
                try {
                    emitGapWindows(start, size, now);
                    WindowAggregate agg = store.read(start);
                    emit(agg, start, size, now);
                } catch (RuntimeException ex) {
                    metrics.inc("ids.windows.failed");
                    log.error("Failed to close window {}: {}", start, ex.toString());
                } finally {
                    store.finish(start);
                }
            }
        } catch (RuntimeException ex) {
            metrics.inc("ids.redis.errors");
            log.error("Window close loop error (Redis unavailable?): {}", ex.toString());
        }
    }

    private void emitGapWindows(long start, long size, long now) {
        Long last = store.lastEmittedStart();
        if (last == null || start <= last) return;
        long first = last + size;
        long from = Math.max(first, start - props.window().maxGapFill() * size);
        for (long s = from; s < start; s += size) {
            emit(WindowAggregate.empty(), s, size, now);
        }
    }

    private void emit(WindowAggregate agg, long start, long size, long now) {
        WindowFeatures w = FeatureComputer.compute(agg, start, size, FeatureSchema.VERSION,
                props.runId(), props.sourceId(), now);
        metrics.inc("ids.windows.emitted");
        if (w.empty()) metrics.inc("ids.windows.empty");
        publisher.publishEvent(w);
    }
}
