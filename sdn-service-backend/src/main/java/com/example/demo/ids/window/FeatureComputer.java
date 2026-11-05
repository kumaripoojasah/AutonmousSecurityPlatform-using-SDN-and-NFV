package com.example.demo.ids.window;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.UUID;

/** Pure function: window tallies -> 11 canonical features. No I/O, fully unit-testable. */
public final class FeatureComputer {//cannot be subclassed

    // convertor function
    private static final DateTimeFormatter ISO_MS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private FeatureComputer() {}


     // * Converts a millisecond epoch timestamp into an ISO-8601 UTC string.
    public static String iso(long epochMs) {
        return ISO_MS.format(Instant.ofEpochMilli(epochMs));
    }

    //WindowFeatures: This tells you what the method will hand back when it finishes
    // (a packaged object containing all 11 calculated features and metadata).
    public static WindowFeatures compute(WindowAggregate a, long startMs, long sizeMs,
                                         String schemaVersion, String runId, String source, long emittedAtMs) {

        //Converts the window duration from milliseconds into seconds so that subsequent metrics can be expressed as per-second rates
        double sec = sizeMs / 1000.0;

        //srcTotal (total packets across all sources) and
        // tracks topPk (highest packet count from a single source) along with topIp (the corresponding source IP).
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


        //Instantiates a vector containing the 11 canonical network traffic features:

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

        //: Builds and returns the final immutable record/object containing all the calculated features,
        // metadata, ISO timestamp strings, and contextual details (like topIp and topPk).
        return new WindowFeatures(schemaVersion, id, runId == null || runId.isBlank() ? null : runId, source,
                iso(startMs), iso(endMs), startMs, endMs, iso(emittedAtMs), a.isEmpty(), f,
                new WindowFeatures.Context(topIp, topPk));
    }
}
