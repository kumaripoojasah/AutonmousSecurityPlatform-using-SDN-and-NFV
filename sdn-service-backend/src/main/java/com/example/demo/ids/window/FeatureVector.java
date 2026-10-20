package com.example.demo.ids.window;

/** The 11 canonical features, in canonical order. Component names are the wire names. */
public record FeatureVector(
        double packetsPerSec,
        double bytesPerSec,
        double meanPktLen,
        long tcpCount,
        long udpCount,
        long icmpCount,
        long uniqueSrcIpCount,
        long uniqueDstIpCount,
        long uniqueDstPortCount,
        double topSrcShare,
        double newFlowsPerSec) {

    public double[] toArray() {
        return new double[] {packetsPerSec, bytesPerSec, meanPktLen, tcpCount, udpCount, icmpCount,
                uniqueSrcIpCount, uniqueDstIpCount, uniqueDstPortCount, topSrcShare, newFlowsPerSec};
    }

    public boolean allFinite() {
        for (double v : toArray()) {
            if (Double.isNaN(v) || Double.isInfinite(v)) return false;
        }
        return true;
    }
}
