package com.example.demo.ids;

import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/** Tiny in-process counters/gauges, exposed at GET /api/ids/status. */
@Component
public class PipelineMetrics {

    private final ConcurrentHashMap<String, AtomicLong> values = new ConcurrentHashMap<>();

    public void inc(String name) { add(name, 1); }

    public void add(String name, long delta) {
        values.computeIfAbsent(name, k -> new AtomicLong()).addAndGet(delta);
    }

    /** Gauge: last value wins. */
    public void set(String name, long value) {
        values.computeIfAbsent(name, k -> new AtomicLong()).set(value);
    }

    public long get(String name) {
        AtomicLong v = values.get(name);
        return v == null ? 0 : v.get();
    }

    public Map<String, Long> snapshot() {
        Map<String, Long> out = new TreeMap<>();
        values.forEach((k, v) -> out.put(k, v.get()));
        return out;
    }
}
