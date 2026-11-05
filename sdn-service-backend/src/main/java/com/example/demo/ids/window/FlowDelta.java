package com.example.demo.ids.window;

/**
 * Pure logic turning a cumulative OpenFlow counter sample into a per-sample delta.
 *
 * Rules (see docs/IDS_FEATURE_PIPELINE.md section 5):
 *  - Sample older than/equal to the stored one for this flow  -> STALE (ignored, state untouched)
 *  - First sighting, flow age <= newFlowMaxAgeSec             -> full counters counted, flow is NEW
 *  - First sighting, older flow (or age unknown)              -> baseline only: delta 0, not new
 *  - Counter went DOWN on a newer sample                      -> counter reset / flow reinstalled:
 *                                                                delta = current value
 *  - DELTA mode (producer already sends per-interval counts)  -> value used as-is
 */
//process raw network telemetry counters (specifically cumulative OpenFlow switch counters) and convert them into
// accurate per-interval deltas
// while handling edge cases like switch reboots, out-of-order packets, and new network flows.

public final class FlowDelta {

    public enum Outcome { APPLY, STALE }

    public record State(long packets, long bytes, long observedAtMs) {
        // Turns state data into a simple text string for storage
        public String encode() { return packets + ":" + bytes + ":" + observedAtMs; }
        // Rebuilds a State object safely from a text string
        public static State decode(String s) {
            if (s == null) return null;

            String[] p = s.split(":");
            if (p.length != 3) return null;
            try {
                return new State(Long.parseLong(p[0]), Long.parseLong(p[1]), Long.parseLong(p[2]));
            } catch (NumberFormatException e) {
                return null;
            }
        }
    }

    public record Result(Outcome outcome, long dPackets, long dBytes, boolean newFlow, State next) {}

    private FlowDelta() {}

    public static Result compute(State prev, long packets, long bytes, long observedAtMs,
                                 boolean deltaMode, Double ageSec, double newFlowMaxAgeSec) {
        State next = new State(packets, bytes, observedAtMs);
        boolean young = ageSec != null && ageSec <= newFlowMaxAgeSec;

        // 1. First time seeing this flow
        if (prev == null) {
            if (deltaMode) return new Result(Outcome.APPLY, packets, bytes, true, next);
            return young ? new Result(Outcome.APPLY, packets, bytes, true, next)
                         : new Result(Outcome.APPLY, 0, 0, false, next);
        }
        // 2. Reject old or duplicate samples
        if (observedAtMs <= prev.observedAtMs()) {
            return new Result(Outcome.STALE, 0, 0, false, prev);
        }
        // 3. Use data as-is if already in delta mode
        if (deltaMode) return new Result(Outcome.APPLY, packets, bytes, false, next);

        // 4. Calculate normal traffic difference from cumulative counters
        if (packets >= prev.packets() && bytes >= prev.bytes()) {
            return new Result(Outcome.APPLY, packets - prev.packets(), bytes - prev.bytes(), false, next);
        }
        // 5. Fallback: Router counter reset or rule reinstalled
        return new Result(Outcome.APPLY, packets, bytes, young, next);
    }
}
