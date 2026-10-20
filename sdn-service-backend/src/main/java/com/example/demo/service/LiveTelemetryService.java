package com.example.demo.service;

import com.example.demo.dto.traffic.ModelInputFeatures;
import com.example.demo.dto.traffic.TrafficResponse;
import com.example.demo.ids.FeatureSchema;
import com.example.demo.ids.window.WindowFeatures;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.Instant;
import java.time.ZoneOffset;

/**
 * Holds the most recent closed 1 s window for the dashboard API. Updated by
 * WindowDecisionPipeline. Before the first window arrives, endpoints return an all-zero
 * response (no fabricated demo numbers).
 */
@Service
public class LiveTelemetryService {

    private volatile WindowFeatures latest;

    public void update(WindowFeatures w) {
        this.latest = w;
    }

    public ModelInputFeatures getFeatures() {
        WindowFeatures w = latest;
        return w == null ? new ModelInputFeatures() : ModelInputFeatures.from(w);
    }

    public TrafficResponse getTraffic() {
        WindowFeatures w = latest;
        if (w == null) {
            return TrafficResponse.builder()
                    .deviceId("network").deviceName("network")
                    .timestamp(null)
                    .featureVector(new double[11])
                    .featureNames(FeatureSchema.FEATURE_NAMES)
                    .build();
        }
        var f = w.features();
        double sec = (w.windowEndMs() - w.windowStartMs()) / 1000.0;
        return TrafficResponse.builder()
                .deviceId("network")
                .deviceName("network (all counted flows)")
                .sourceIp(w.context().topSrcIp())
                .timestamp(LocalDateTime.ofInstant(Instant.parse(w.timestamp()), ZoneOffset.UTC))
                .packetCount(Math.round(f.packetsPerSec() * sec))
                .byteCount(Math.round(f.bytesPerSec() * sec))
                .packetRate(f.packetsPerSec())
                .byteRate(f.bytesPerSec())
                .uniqueSources((int) f.uniqueSrcIpCount())
                .uniquePorts((int) f.uniqueDstPortCount())
                .protocol(dominantProtocol(f.tcpCount(), f.udpCount(), f.icmpCount()))
                .featureVector(f.toArray())
                .featureNames(FeatureSchema.FEATURE_NAMES)
                .build();
    }

    private static String dominantProtocol(long tcp, long udp, long icmp) {
        if (tcp == 0 && udp == 0 && icmp == 0) return "NONE";
        if (tcp >= udp && tcp >= icmp) return "TCP";
        return udp >= icmp ? "UDP" : "ICMP";
    }
}
