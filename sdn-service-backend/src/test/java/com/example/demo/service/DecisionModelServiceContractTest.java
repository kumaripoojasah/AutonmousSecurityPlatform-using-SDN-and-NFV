package com.example.demo.service;

import com.example.demo.dto.traffic.ModelInputFeatures;
import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.window.FeatureComputer;
import com.example.demo.ids.window.WindowAggregate;
import com.example.demo.ids.window.WindowFeatures;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class DecisionModelServiceContractTest {

    @Test
    void timestampIsMetadataAndModelReceivesExactlyElevenFeatures() {
        WindowFeatures window = sampleWindow();
        Map<String, Object> payload = DecisionModelService.buildRequestPayload(window);

        assertEquals(window.timestamp(), payload.get("timestamp"));
        assertEquals(window.windowStart(), payload.get("window_start"));
        assertEquals(window.windowEnd(), payload.get("window_end"));
        assertEquals(FeatureSchema.FEATURE_NAMES, payload.get("feature_names"));

        List<?> features = (List<?>) payload.get("features");
        Map<?, ?> namedFeatures = (Map<?, ?>) payload.get("named_features");
        assertEquals(11, features.size());
        assertEquals(11, namedFeatures.size());
        assertFalse(features.contains(window.timestamp()));
    }

    @Test
    void liveTelemetryExposesTheSameElevenValuesAndWindowTimestamp() {
        WindowFeatures window = sampleWindow();
        LiveTelemetryService telemetry = new LiveTelemetryService();
        telemetry.update(window);

        ModelInputFeatures response = telemetry.getFeatures();
        assertEquals(window.timestamp(), response.getTimestamp());
        assertArrayEquals(window.features().toArray(), response.toFeatureVector());
        assertEquals(11, response.toFeatureVector().length);
        assertEquals(
                LocalDateTime.ofInstant(Instant.parse(window.timestamp()), ZoneOffset.UTC),
                telemetry.getTraffic().getTimestamp());
    }

    @Test
    void emptyTelemetryDoesNotInventATimestampOrFeatureValues() {
        LiveTelemetryService telemetry = new LiveTelemetryService();

        ModelInputFeatures response = telemetry.getFeatures();
        assertNull(response.getTimestamp());
        assertEquals(11, response.toFeatureVector().length);
        assertArrayEquals(new double[11], response.toFeatureVector());
        assertNull(telemetry.getTraffic().getTimestamp());
    }

    private static WindowFeatures sampleWindow() {
        WindowAggregate aggregate = new WindowAggregate(
                10, 1200, 7, 2, 1, 3, 2, 2, Map.of("192.0.2.10", 7L, "192.0.2.11", 3L));
        return FeatureComputer.compute(aggregate, 1_800_000_000_000L, 1000,
                FeatureSchema.VERSION, "contract-test", "unit-test", 1_800_000_001_250L);
    }
}
