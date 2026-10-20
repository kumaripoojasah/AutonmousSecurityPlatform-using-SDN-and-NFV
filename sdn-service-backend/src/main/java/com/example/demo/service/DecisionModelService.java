package com.example.demo.service;

import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.IdsProperties;
import com.example.demo.ids.ModelPrediction;
import com.example.demo.ids.PipelineMetrics;
import com.example.demo.ids.window.FeatureVector;
import com.example.demo.ids.window.WindowFeatures;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Calls the external model endpoint (URL supplied later via ids.model.url / IDS_MODEL_URL).
 *
 * Request  POST {url}
 *   { "schema_version","run_id","message_id","source","timestamp","window_start","window_end",
 *     "feature_names":[11 names], "features":[11 numbers, canonical order],
 *     "named_features":{name:value} }
 *   timestamp and window identifiers are metadata, not classifier inputs.
 * Response 200
 *   { "prediction"|"label": "<class>", "score"|"confidence": 0..1 (optional), "model_version": "..." }
 */
@Service
public class DecisionModelService {

    private static final Logger logger = LoggerFactory.getLogger(DecisionModelService.class);

    private final IdsProperties props;
    private final PipelineMetrics metrics;
    private final RestTemplate restTemplate;

    public DecisionModelService(IdsProperties props, PipelineMetrics metrics) {
        this.props = props;
        this.metrics = metrics;
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofMillis(props.model().timeoutMs()));
        f.setReadTimeout(Duration.ofMillis(props.model().timeoutMs()));
        this.restTemplate = new RestTemplate(f);
    }

    public boolean isEnabled() {
        return props.model().enabled() && !props.model().url().isBlank();
    }

    /** Throws ModelServiceUnavailableException on any failure; callers must never treat that as NORMAL. */
    public ModelPrediction predict(WindowFeatures w) {
        Map<String, Object> payload = buildRequestPayload(w);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);

        metrics.inc("ids.model.calls");
        try {
            Map<?, ?> r = restTemplate.postForObject(props.model().url(), new HttpEntity<>(payload, headers), Map.class);
            Object label = r == null ? null : (r.get("prediction") != null ? r.get("prediction") : r.get("label"));
            if (label == null) {
                throw new ModelServiceUnavailableException("Model response has no prediction/label");
            }
            Object sc = r.get("score") != null ? r.get("score") : r.get("confidence");
            Double score = sc instanceof Number n ? n.doubleValue() : null;
            Object mv = r.get("model_version");
            return new ModelPrediction(label.toString(), score, mv == null ? null : mv.toString());
        } catch (RestClientException e) {
            metrics.inc("ids.model.errors");
            logger.error("Model call failed for window {}: {}", w.windowStart(), e.getMessage());
            throw new ModelServiceUnavailableException("Model service unreachable: " + e.getMessage(), e);
        } catch (ModelServiceUnavailableException e) {
            metrics.inc("ids.model.errors");
            throw e;
        }
    }

    /**
     * Build the wire request separately so the 11-feature boundary and metadata
     * can be tested without making an HTTP request.
     */
    static Map<String, Object> buildRequestPayload(WindowFeatures w) {
        FeatureVector fv = w.features();
        double[] arr = fv.toArray();

        List<Double> vector = new ArrayList<>(arr.length);
        Map<String, Double> named = new LinkedHashMap<>();
        for (int i = 0; i < arr.length; i++) {
            vector.add(arr[i]);
            named.put(FeatureSchema.FEATURE_NAMES.get(i), arr[i]);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("schema_version", w.schemaVersion());
        payload.put("run_id", w.runId());
        payload.put("message_id", w.messageId());
        payload.put("source", w.source());
        payload.put("timestamp", w.timestamp());
        payload.put("window_start", w.windowStart());
        payload.put("window_end", w.windowEnd());
        payload.put("feature_names", FeatureSchema.FEATURE_NAMES);
        payload.put("features", vector);
        payload.put("named_features", named);
        return payload;
    }

    public static class ModelServiceUnavailableException extends RuntimeException {
        public ModelServiceUnavailableException(String message) { super(message); }
        public ModelServiceUnavailableException(String message, Throwable cause) { super(message, cause); }
    }
}
