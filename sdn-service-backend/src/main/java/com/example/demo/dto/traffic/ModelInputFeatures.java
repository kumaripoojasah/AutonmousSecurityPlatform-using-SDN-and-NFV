package com.example.demo.dto.traffic;

import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.window.FeatureVector;
import com.example.demo.ids.window.WindowFeatures;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * API/dashboard view of one closed window. The 11 canonical feature fields match
 * the training CSV and Kafka feature message. Timestamp and window bounds are
 * metadata; they are not part of the classifier's feature vector.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ModelInputFeatures {

    @JsonProperty("timestamp")
    private String timestamp;     // ISO-8601 UTC, message production time
    private String windowStart;   // ISO-8601 UTC, inclusive
    private String windowEnd;     // ISO-8601 UTC, exclusive

    private double packetsPerSec;
    private double bytesPerSec;
    private double meanPktLen;
    private long tcpCount;
    private long udpCount;
    private long icmpCount;
    private long uniqueSrcIpCount;
    private long uniqueDstIpCount;
    private long uniqueDstPortCount;
    private double topSrcShare;
    private double newFlowsPerSec;

    public static ModelInputFeatures from(WindowFeatures w) {
        FeatureVector f = w.features();
        return ModelInputFeatures.builder()
                .timestamp(w.timestamp())
                .windowStart(w.windowStart())
                .windowEnd(w.windowEnd())
                .packetsPerSec(f.packetsPerSec())
                .bytesPerSec(f.bytesPerSec())
                .meanPktLen(f.meanPktLen())
                .tcpCount(f.tcpCount())
                .udpCount(f.udpCount())
                .icmpCount(f.icmpCount())
                .uniqueSrcIpCount(f.uniqueSrcIpCount())
                .uniqueDstIpCount(f.uniqueDstIpCount())
                .uniqueDstPortCount(f.uniqueDstPortCount())
                .topSrcShare(f.topSrcShare())
                .newFlowsPerSec(f.newFlowsPerSec())
                .build();
    }

    /** The 11 values in canonical order (same order as FeatureSchema.FEATURE_NAMES). */
    public double[] toFeatureVector() {
        return new double[] {packetsPerSec, bytesPerSec, meanPktLen, tcpCount, udpCount, icmpCount,
                uniqueSrcIpCount, uniqueDstIpCount, uniqueDstPortCount, topSrcShare, newFlowsPerSec};
    }
}
