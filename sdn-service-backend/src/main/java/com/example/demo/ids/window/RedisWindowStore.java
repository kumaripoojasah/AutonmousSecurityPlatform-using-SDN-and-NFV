
package com.example.demo.ids.window;



import com.example.demo.ids.FlowSample;
import com.example.demo.ids.IdsProperties;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * RedisWindowStore manages the state and persistence layer for an intrusion detection system (IDS) time-window pipeline
 * using Redis. It acts as the gatekeeper and accumulator for incoming network flow data.
 */
@Component
public class RedisWindowStore {

    public enum Outcome { APPLIED, DUPLICATE, STALE, LATE_DROPPED }

    private static final DefaultRedisScript<Long> MAX_SCRIPT = new DefaultRedisScript<>(
            "local c = tonumber(redis.call('GET', KEYS[1])) "
                    + "if (not c) or tonumber(ARGV[1]) > c then redis.call('SET', KEYS[1], ARGV[1]) end "
                    + "return 1", Long.class);

    private final StringRedisTemplate redis;
    private final IdsProperties props;
    private final String p;

    private final DefaultRedisScript<Long> ingestScript;
    private final DefaultRedisScript<java.util.List> flushScript;

    public RedisWindowStore(StringRedisTemplate redis, IdsProperties props,
                            DefaultRedisScript<Long> ingestScript,
                            DefaultRedisScript<java.util.List> flushScript) {
        this.redis = redis;
        this.props = props;
        this.p = props.window().redisPrefix() + ":";
        this.ingestScript = ingestScript;
        this.flushScript = flushScript;
    }

    private String wkey(long start, String part) { return p + "w:" + start + ":" + part; }
    public Long watermark() {
        return getLong(p + "wm");
    }
    public Outcome ingest(FlowSample s, long nowMs) {
        // ---- Deduplication guard ----
        if (s.messageId() != null) {
            Boolean first = redis.opsForValue().setIfAbsent(p + "dedup:" + s.messageId(), "1", java.time.Duration.ofSeconds(120));
            if (Boolean.FALSE.equals(first)) return Outcome.DUPLICATE;
        }

        // ---- Flow delta computation ----
        String fk = p + "flow:" + s.flowKey();
        FlowDelta.State prev = FlowDelta.State.decode(redis.opsForValue().get(fk));
        FlowDelta.Result r = FlowDelta.compute(prev, s.packets(), s.bytes(), s.observedAtMs(),
                s.deltaMode(), s.ageSec(), props.window().newFlowMaxAgeSec());
        if (r.outcome() == FlowDelta.Outcome.STALE) return Outcome.STALE;

        // advance flow baseline
        redis.opsForValue().set(fk, r.next().encode(), java.time.Duration.ofSeconds(props.window().flowTtlSec()));
        redis.opsForValue().set(p + "lastArrival", Long.toString(nowMs), java.time.Duration.ofHours(1));
        redis.execute(MAX_SCRIPT, java.util.List.of(p + "wm"), Long.toString(s.observedAtMs()));

        // ---- Ingestion via Lua script (atomic counters, HLLs, ZSET registration) ----
        long windowSizeMs = props.window().sizeMs();
        long epoch = s.observedAtMs() / 1000L;
        long windowEndMs = (epoch + 1) * 1000L;
        long ttlMs = windowSizeMs + props.window().graceMs() + props.window().ttlMarginMs();
        String[] args = new String[]{
                s.dstIp(),
                Long.toString(epoch),
                Double.toString(s.packets()),
                Double.toString(s.bytes()),
                s.proto().name(),
                s.srcIp(),
                s.dstPort() != null ? s.dstPort().toString() : "",
                s.flowKey() != null ? s.flowKey() : "",
                Long.toString(ttlMs),
                Long.toString(windowEndMs),
                Long.toString(props.window().graceMs())
        };

        // Execute the Lua ingestion script
        redis.execute(ingestScript, java.util.Collections.emptyList(), args);

        // ---- Register window in the ZSET for compatibility ----
        long start = s.observedAtMs() - Math.floorMod(s.observedAtMs(), windowSizeMs);
        redis.opsForZSet().add(p + "open", Long.toString(start), start);
        return Outcome.APPLIED;
    }

    /** Flush all windows whose grace period has passed. */
    public java.util.List<String> flushReadyWindows(long nowMs) {
        java.util.List<String> raw = redis.execute(flushScript,
                java.util.Collections.emptyList(),
                java.util.Collections.singletonList(Long.toString(nowMs)));
        return raw != null ? raw : java.util.Collections.emptyList();
    }

    public Long lastArrivalWall() { return getLong(p + "lastArrival"); }

    /**
     * Returns the current watermark (maximum event timestamp seen) stored in Redis.
     * This value is maintained by {@code ingest(...)} via the {@code MAX_SCRIPT}.
     */


    public Long lastEmittedStart() { return getLong(p + "lastEmitted"); }

    /** Open window starts, ascending. */
    public List<Long> openWindowStarts() {
        Set<String> members = redis.opsForZSet().range(p + "open", 0, -1);
        TreeSet<Long> starts = new TreeSet<>();
        if (members != null) {
            for (String m : members) {
                if (m == null) continue;
                String cleaned = m;
                String prefix = p + "w:";
                if (cleaned.startsWith(prefix)) {
                    cleaned = cleaned.substring(prefix.length());
                }
                if (cleaned.endsWith(":")) {
                    cleaned = cleaned.substring(0, cleaned.length() - 1);
                }
                try {
                    starts.add(Long.parseLong(cleaned));
                } catch (NumberFormatException ignored) {
                    // Remove malformed entry from ZSET to keep it clean
                    redis.opsForZSet().remove(p + "open", m);
                }
            }
        }
        return List.copyOf(starts);
    }

    /** Claim a window for closing so only one instance emits it. */
    public boolean claim(long start) {
        return Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(wkey(start, "closing"), "1", Duration.ofSeconds(60)));
    }

    public WindowAggregate read(long start) {
        Map<Object, Object> c = redis.opsForHash().entries(wkey(start, "c"));
        Map<Object, Object> src = redis.opsForHash().entries(wkey(start, "src"));
        Map<String, Long> srcPk = new HashMap<>();
        src.forEach((k, v) -> srcPk.put((String) k, Long.parseLong((String) v)));
        Long dst = redis.opsForSet().size(wkey(start, "dst"));
        Long dport = redis.opsForSet().size(wkey(start, "dport"));
        return new WindowAggregate(num(c, "pkts"), num(c, "bytes"), num(c, "tcp"), num(c, "udp"),
                num(c, "icmp"), num(c, "newflows"), dst == null ? 0 : dst, dport == null ? 0 : dport, srcPk);
    }

    public void finish(long start) {
        redis.delete(List.of(wkey(start, "c"), wkey(start, "src"), wkey(start, "dst"),
                wkey(start, "dport"), wkey(start, "closing")));
        redis.opsForZSet().remove(p + "open", Long.toString(start));
        redis.execute(MAX_SCRIPT, List.of(p + "lastClosed"), Long.toString(start));
        redis.execute(MAX_SCRIPT, List.of(p + "lastEmitted"), Long.toString(start));
    }

    private static long num(Map<Object, Object> m, String k) {
        Object v = m.get(k);
        return v == null ? 0L : Long.parseLong((String) v);
    }

    private Long getLong(String key) {
        String v = redis.opsForValue().get(key);
        return v == null ? null : Long.parseLong(v);
    }
}