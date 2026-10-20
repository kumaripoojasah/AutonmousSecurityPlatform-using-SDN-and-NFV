package com.example.demo.dto.traffic;

import lombok.Builder;
import lombok.Getter;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Dashboard/API response. Live responses carry the 11 canonical features in
 * featureVector (order = featureNames); historical rows (TrafficService) carry the stored snapshot fields.
 */
@Getter
@Builder
public class TrafficResponse {

    private String deviceId;
    private String deviceName;
    private String sourceIp;        // live: the window's top source IP
    private String destinationIp;
    private LocalDateTime timestamp; // UTC

    private Long packetCount;
    private Long byteCount;
    private Double packetRate;
    private Double byteRate;
    private Double activeFlows;
    private Integer uniqueSources;
    private Integer uniquePorts;
    private String protocol;

    /** The 11 canonical feature values, in featureNames order. Empty for historical snapshot rows. */
    private double[] featureVector;
    private List<String> featureNames;
}
