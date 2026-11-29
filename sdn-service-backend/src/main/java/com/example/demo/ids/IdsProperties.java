package com.example.demo.ids;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

import java.util.List;

/** All IDS pipeline settings (prefix "ids."). Secrets never live here. */
@ConfigurationProperties(prefix = "ids")
public record IdsProperties(
        @DefaultValue Kafka kafka,
        @DefaultValue Window window,
        @DefaultValue Model model,
        @DefaultValue Policy policy,
        @DefaultValue Features features,
        @DefaultValue("") String runId,
        @DefaultValue("odl-flow-stats") String sourceId) {

    public record Kafka(
            @DefaultValue("traffic-event-topic") String trafficTopic,
            @DefaultValue("traffic-feature-topic") String featureTopic,
            @DefaultValue("decision-engine") String consumerGroup) {}

    public record Window(
            @DefaultValue("1000") long sizeMs,
            /** A window closes when max event time >= windowEnd + grace. */
            @DefaultValue("1500") long graceMs,
            /** Extra safety margin added to Redis key TTL to prevent premature eviction. */
            @DefaultValue("5000") long ttlMarginMs, // <--- Added here
            /** If no event arrives for this long (wall clock), open windows are flushed. */
            @DefaultValue("3000") long idleFlushMs,
            /** Max consecutive empty windows synthesised to fill a gap. */
            @DefaultValue("30") int maxGapFill,
            @DefaultValue("300") long windowTtlSec,
            @DefaultValue("600") long flowTtlSec,
            /** A flow first seen with age <= this counts as "new" and its full counters as in-window. */
            @DefaultValue("2.0") double newFlowMaxAgeSec,
            /** Only count flow stats from these switches (avoids multi-hop double counting). Empty = all. */
            @DefaultValue List<String> includeDeviceIds,
            @DefaultValue("ids") String redisPrefix) {}

    public record Model(
            @DefaultValue("false") boolean enabled,
            @DefaultValue("") String url,
            @DefaultValue("2000") int timeoutMs,
            /** Windows older than this at inference time are skipped, not scored. */
            @DefaultValue("10000") long maxStalenessMs) {}

    public enum Mode { ALERT_ONLY, ENFORCE }

    public record Policy(
            @DefaultValue("ALERT_ONLY") Mode mode,
            @DefaultValue("0.90") double minScore,
            @DefaultValue("3") int confirmWindows,
            @DefaultValue({"NORMAL", "BENIGN", "TRAFFIC_NORMAL"}) List<String> benignLabels,
            /** Only these classes may ever be auto-blocked. Empty = nothing is auto-blocked. */
            @DefaultValue List<String> blockClasses,
            /** Exact IPv4 or CIDR entries that must never be blocked. */
            @DefaultValue List<String> allowlist,
            @DefaultValue("300") long blockTtlSec,
            @DefaultValue("5") int maxBlocksPerMinute) {}

    public record Features(@DefaultValue("false") boolean publish) {}
}
