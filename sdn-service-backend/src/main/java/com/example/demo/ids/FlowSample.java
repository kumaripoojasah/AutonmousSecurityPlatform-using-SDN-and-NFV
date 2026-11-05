package com.example.demo.ids;
// normalized and validated network traffic sample received from an external data source
// (such as an OpenFlow switch or collector).
/** Normalised, validated flow-stat sample handed to the window store. */
public record FlowSample(
        String messageId,
        String deviceId,
        String srcIp,
        String dstIp,
        Integer srcPort,
        Integer dstPort,
        Proto proto,
        long packets,
        long bytes,
        long observedAtMs,
        boolean deltaMode,
        Double ageSec) {

    public enum Proto {
        TCP, UDP, ICMP, OTHER;

        public static Proto parse(String s) {
            if (s == null) return OTHER;
            switch (s.trim().toLowerCase()) {
                case "6": case "tcp": return TCP;
                case "17": case "udp": return UDP;
                case "1": case "icmp": return ICMP;
                default: return OTHER;
            }
        }
    }

    public String flowKey() {
        return deviceId + "|" + srcIp + "|" + dstIp + "|" + srcPort + "|" + dstPort + "|" + proto;
    }
}
