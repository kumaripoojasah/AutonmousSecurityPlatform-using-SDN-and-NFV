package com.example.demo.ids.window;

/** The 11 canonical features, in canonical order. Component names are the wire names. */
//Java Record (public record), which is a concise way to create immutable data classes in Java
// (automatically generating getters, equals, hashCode, and toString).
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

    //A utility method that bundles all 11 feature values into a primitive double[] array.
    //to pass  feature to ml model
    public double[] toArray() {
        return new double[] {packetsPerSec, bytesPerSec, meanPktLen, tcpCount, udpCount, icmpCount,
                uniqueSrcIpCount, uniqueDstIpCount, uniqueDstPortCount, topSrcShare, newFlowsPerSec};
    }
    //validation method that ensures data integrity.-to guarantee that every single one of the 11 calculated numbers
    // is a normal, valid, usable number.
    public boolean allFinite() {
        for (double v : toArray()) {
            if (Double.isNaN(v) || Double.isInfinite(v)) return false;
        }
        return true;
    }
}
