package com.example.demo.ids.window;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.UUID;

/** Pure function: window tallies -> 11 canonical features. No I/O, fully unit-testable. */
public final class FeatureComputer {

    private static final DateTimeFormatter ISO_MS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private FeatureComputer() {}

    public static String iso(long epochMs) {
        return ISO_MS.format(Instant.ofEpochMilli(epochMs));
    }

    public static WindowFeatures compute(WindowAggregate a, long startMs, long sizeMs,
                                         String schemaVersion, String runId, String source, long emittedAtMs) {
        double sec = sizeMs / 1000.0;

        long srcTotal = 0, topPk = 0;
        String topIp = null;
        for (Map.Entry<String, Long> e : a.srcPackets().entrySet()) {
            long v = e.getValue();
            srcTotal += v;
            // highest packets wins; ties -> lexicographically smallest IP (deterministic)
            if (v > topPk || (v == topPk && topIp != null && e.getKey().compareTo(topIp) < 0)) {
                topPk = v;
                topIp = e.getKey();
            }
        }

        FeatureVector f = new FeatureVector(
                a.packets() / sec,
                a.bytes() / sec,
                a.packets() > 0 ? (double) a.bytes() / a.packets() : 0.0,
                a.tcp(),
                a.udp(),
                a.icmp(),
                a.srcPackets().size(),
                a.uniqueDstIps(),
                a.uniqueDstPorts(),
                srcTotal > 0 ? (double) topPk / srcTotal : 0.0,
                a.newFlows() / sec);

        String id = UUID.nameUUIDFromBytes((source + "|" + startMs).getBytes(StandardCharsets.UTF_8)).toString();
        long endMs = startMs + sizeMs;
        return new WindowFeatures(schemaVersion, id, runId == null || runId.isBlank() ? null : runId, source,
                iso(startMs), iso(endMs), startMs, endMs, iso(emittedAtMs), a.isEmpty(), f,
                new WindowFeatures.Context(topIp, topPk));
    }
}
