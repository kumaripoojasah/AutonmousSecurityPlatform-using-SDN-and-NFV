package com.example.demo.ids;

import com.example.demo.ids.policy.Allowlist;
import com.example.demo.ids.window.FeatureComputer;
import com.example.demo.ids.window.FlowDelta;
import com.example.demo.ids.window.WindowAggregate;
import com.example.demo.ids.window.WindowFeatures;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class FeaturePipelineCoreTest {

    @Test
    void featuresAreComputedPerSecondAndShareIsCorrect() {
        var agg = new WindowAggregate(10, 1000, 6, 3, 1, 2, 1, 2, Map.of("a", 7L, "b", 3L));
        WindowFeatures w = FeatureComputer.compute(agg, 0, 1000, "1.0", null, "t", 0);
        var f = w.features();
        assertEquals(10.0, f.packetsPerSec());
        assertEquals(1000.0, f.bytesPerSec());
        assertEquals(100.0, f.meanPktLen());
        assertEquals(2, f.uniqueSrcIpCount());
        assertEquals(0.7, f.topSrcShare(), 1e-12);
        assertEquals(2.0, f.newFlowsPerSec());
        assertEquals("a", w.context().topSrcIp());
    }

    @Test
    void ratesAreNormalisedByActualWindowDuration() {
        var agg = new WindowAggregate(10, 1000, 10, 0, 0, 2, 1, 1, Map.of("a", 10L));
        assertEquals(20.0, FeatureComputer.compute(agg, 0, 500, "1.0", null, "t", 0).features().packetsPerSec());
    }

    @Test
    void emptyWindowIsAllZeroAndFlagged() {
        WindowFeatures w = FeatureComputer.compute(WindowAggregate.empty(), 0, 1000, "1.0", null, "t", 0);
        assertTrue(w.empty());
        for (double v : w.features().toArray()) assertEquals(0.0, v);
        assertTrue(w.features().allFinite());
    }

    @Test
    void aggregateCountsAreNotClamped() {
        var agg = new WindowAggregate(5000, 5_000_000, 5000, 0, 0, 1, 1, 1, Map.of("a", 5000L));
        assertEquals(5000.0, FeatureComputer.compute(agg, 0, 1000, "1.0", null, "t", 0).features().packetsPerSec());
    }

    @Test
    void flowDeltaRules() {
        var base = new FlowDelta.State(100, 1000, 5000);
        assertEquals(50, FlowDelta.compute(base, 150, 1500, 6000, false, 9.0, 2.0).dPackets());
        assertEquals(FlowDelta.Outcome.STALE, FlowDelta.compute(base, 150, 1500, 5000, false, 9.0, 2.0).outcome());
        var reset = FlowDelta.compute(base, 20, 200, 6000, false, 0.5, 2.0);
        assertEquals(20, reset.dPackets());
        assertTrue(reset.newFlow());
        var old = FlowDelta.compute(null, 999, 9990, 1000, false, 100.0, 2.0);
        assertEquals(0, old.dPackets());
        assertFalse(old.newFlow());
        var young = FlowDelta.compute(null, 7, 70, 1000, false, 0.5, 2.0);
        assertEquals(7, young.dPackets());
        assertTrue(young.newFlow());
        assertEquals(0, FlowDelta.compute(null, 7, 70, 1000, false, null, 2.0).dPackets()); // unknown age = baseline
    }

    @Test
    void allowlistExactAndCidr() {
        assertTrue(Allowlist.matches("10.0.0.5", List.of("10.0.0.0/24")));
        assertFalse(Allowlist.matches("10.0.1.5", List.of("10.0.0.0/24")));
        assertTrue(Allowlist.matches("1.2.3.4", List.of("1.2.3.4")));
        assertFalse(Allowlist.matches("1.2.3.4", List.of()));
    }
}
