package com.example.demo.ids.window;

import java.util.Map;

/** Raw per-window tallies read back from the store before feature computation. */
public record WindowAggregate(
        long packets,
        long bytes,
        long tcp,
        long udp,
        long icmp,
        long newFlows,
        long uniqueDstIps,
        long uniqueDstPorts,
        Map<String, Long> srcPackets) {

    public static WindowAggregate empty() {
        return new WindowAggregate(0, 0, 0, 0, 0, 0, 0, 0, Map.of());
    }

    public boolean isEmpty() {
        return packets == 0 && newFlows == 0;
    }
}
