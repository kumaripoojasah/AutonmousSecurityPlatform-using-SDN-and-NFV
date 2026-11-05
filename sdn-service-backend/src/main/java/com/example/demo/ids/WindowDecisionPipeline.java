package com.example.demo.ids;

import com.example.demo.ids.policy.PolicyDecision;
import com.example.demo.ids.window.WindowFeatures;
import com.example.demo.service.DecisionModelService;
import com.example.demo.service.LiveTelemetryService;
import com.example.demo.service.DecisionModelService.ModelServiceUnavailableException;
import com.example.demo.service.MitigationService;
import com.example.demo.service.PolicyEngineService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Closed window -> DecisionModel -> PolicyEngine -> Mitigation.
 * Runs on ONE worker thread so windows are scored strictly in order and the model's latency
 * can never block window closing. The queue is bounded: if the model is slow the OLDEST
 * queued window is dropped (counted) because a stale decision is worse than none.
 */

//WindowDecisionPipeline.java serves as the core orchestrator and asynchronous pipeline that processes closed time windows (WindowFeatures). Once a network window is finalized, this component takes over to:
//Sends the features to the DecisionModelService for anomaly/attack prediction, passes the prediction to the PolicyEngineService to determine the appropriate response, and triggers mitigations via MitigationService.

@Component
public class WindowDecisionPipeline {

    private static final Logger log = LoggerFactory.getLogger(WindowDecisionPipeline.class);
    private static final int QUEUE_CAPACITY = 120;

    private final IdsProperties props;
    private final DecisionModelService model;
    private final PolicyEngineService policy;
    private final MitigationService mitigation;
    private final PipelineMetrics metrics;
    private final LiveTelemetryService liveTelemetry;
    private final KafkaTemplate<String, WindowFeatures> featureTemplate;

    private final ArrayBlockingQueue<Runnable> queue = new ArrayBlockingQueue<>(QUEUE_CAPACITY);
    private final ThreadPoolExecutor executor;
    private long lastWindowStart = -1;

    public WindowDecisionPipeline(IdsProperties props, DecisionModelService model, PolicyEngineService policy,
                                  MitigationService mitigation, PipelineMetrics metrics,
                                  LiveTelemetryService liveTelemetry, KafkaTemplate<String, WindowFeatures> featureTemplate) {
        this.props = props;
        this.model = model;
        this.policy = policy;
        this.mitigation = mitigation;
        this.metrics = metrics;
        this.liveTelemetry = liveTelemetry;
        this.featureTemplate = featureTemplate;
        this.executor = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, queue, r -> {
            Thread t = new Thread(r, "ids-pipeline");
            t.setDaemon(true);
            return t;
        }, (r, ex) -> {
            if (queue.poll() != null) metrics.inc("ids.pipeline.dropped_oldest");
            queue.offer(r);
        });
    }

    @EventListener
    public void onWindow(WindowFeatures w) {
        executor.execute(() -> {
            try {
                process(w);
            } catch (RuntimeException e) {
                metrics.inc("ids.pipeline.errors");
                log.error("Pipeline error for window {}: {}", w.windowStart(), e.toString());
            }
        });
    }

    private void process(WindowFeatures w) {
        long now = System.currentTimeMillis();
        long lag = now - w.windowEndMs();
        metrics.set("ids.lag.ms", lag);

        if (w.windowStartMs() <= lastWindowStart) {
            metrics.inc("ids.inference.out_of_order_skipped");
            return;
        }
        lastWindowStart = w.windowStartMs();

        if (!w.features().allFinite()) {
            metrics.inc("ids.features.missing_or_invalid");
            log.error("Window {} has non-finite features; not scored", w.windowStart());
            return;
        }

        liveTelemetry.update(w); // dashboard: /api/traffic/live and /api/traffic/traffic

        log.info("ids_window start={} empty={} features={} top_src={} lag_ms={}", w.windowStart(), w.empty(),
                Arrays.toString(w.features().toArray()), w.context().topSrcIp(), lag);

        if (props.features().publish()) {
            featureTemplate.send(props.kafka().featureTopic(), w.messageId(), w)
                    .whenComplete((r, ex) -> { if (ex != null) metrics.inc("ids.features.publish_errors"); });
        }

        if (!model.isEnabled()) return; // feature-extraction-only mode until the model URL is configured

        if (lag > props.model().maxStalenessMs()) {
            metrics.inc("ids.inference.stale_skipped");
            log.warn("Window {} is {} ms old; skipped (stale)", w.windowStart(), lag);
            return;
        }

        PolicyDecision decision;
        try {
            ModelPrediction p = model.predict(w);
            log.info("ids_prediction window={} class={} score={} model_version={}",
                    w.windowStart(), p.label(), p.score(), p.modelVersion());
            decision = policy.decide(w, p);
        } catch (ModelServiceUnavailableException e) {
            decision = PolicyDecision.of(PolicyDecision.Action.MODEL_SERVICE_DOWN, null, null, 0, e.getMessage());
        }
        mitigation.execute(decision, w);
    }

    @PreDestroy
    void shutdown() { executor.shutdownNow(); }
}
