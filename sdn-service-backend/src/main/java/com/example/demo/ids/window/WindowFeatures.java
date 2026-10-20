package com.example.demo.ids.window;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonPropertyOrder;

/**
 * One closed 1-second window. This is the Kafka feature message (optional topic)
 * and the in-process object handed to the model. It NEVER carries a label.
 */
@JsonPropertyOrder({"schema_version", "message_id", "run_id", "source", "window_start", "window_end",
        "window_start_ms", "window_end_ms", "timestamp", "empty", "features", "context"})
public record WindowFeatures(
        @JsonProperty("schema_version") String schemaVersion,
        @JsonProperty("message_id") String messageId,
        @JsonProperty("run_id") String runId,
        @JsonProperty("source") String source,
        @JsonProperty("window_start") String windowStart,
        @JsonProperty("window_end") String windowEnd,
        @JsonProperty("window_start_ms") long windowStartMs,
        @JsonProperty("window_end_ms") long windowEndMs,
        @JsonProperty("timestamp") String timestamp,
        @JsonProperty("empty") boolean empty,
        @JsonProperty("features") FeatureVector features,
        @JsonProperty("context") Context context) {

    /** Non-feature context used by policy (target selection). Never a model input. */
    public record Context(
            @JsonProperty("top_src_ip") String topSrcIp,
            @JsonProperty("top_src_packets") long topSrcPackets) {}
}
