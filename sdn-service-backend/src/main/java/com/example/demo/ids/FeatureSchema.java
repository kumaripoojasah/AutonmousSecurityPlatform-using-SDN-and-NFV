package com.example.demo.ids;

import java.util.List;

/**
 * Canonical feature schema. Names AND order are a contract shared by the
 * training CSV, the live Kafka messages and the model request. Do not rename
 * or reorder; bump VERSION for any change. Timestamp and window boundaries are
 * metadata and are deliberately excluded from FEATURE_NAMES.
 */

//FeatureSchema.java acts as the single source of truth and contract for the machine learning features across your entire system.
public final class FeatureSchema {

    public static final String VERSION = "1.0";

    public static final List<String> FEATURE_NAMES = List.of(
            "packetsPerSec",
            "bytesPerSec",
            "meanPktLen",
            "tcpCount",
            "udpCount",
            "icmpCount",
            "uniqueSrcIpCount",
            "uniqueDstIpCount",
            "uniqueDstPortCount",
            "topSrcShare",
            "newFlowsPerSec");

    private FeatureSchema() {}
}
