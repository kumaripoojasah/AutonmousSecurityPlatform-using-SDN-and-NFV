package com.example.demo.ids.window;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonPropertyOrder;

/**
 * WindowFeatures.java defines the data structure for a fully processed, closed time window of network traffic.
 * It serves two primary functions:

 * Kafka Message / Serialization: It acts as the canonical schema for feature messages emitted to Kafka or other
 * downstream consumers, using Jackson annotations (@JsonProperty and @JsonPropertyOrder) to enforce strict snake_case
 * naming and field ordering.


 * Model Input & Context Separation: It cleanly separates quantitative metrics meant for the machine learning model
 * (FeatureVector) from operational metadata and policy context (Context, such as top source IP info), ensuring the
 * model never gets confused by administrative labels or routing data.

 * One closed 1-second window. This is the Kafka feature message (optional topic)
 * and the in-process object handed to the model. It NEVER carries a label.
 */

//@JsonPropertyOrder(...): Forces Jackson to serialize the fields into JSON in this exact specified sequence.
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
