package com.example.demo.ids.window;

import com.example.demo.ids.FlowSample;
import com.example.demo.ids.IdsProperties;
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
 * using Redis. It acts as the gatekeeper and accumulator for incoming network flow data. Specifically, it:

 * Deduplicates incoming messages to prevent double-counting.
 * Calculates deltas using FlowDelta to turn lifetime counters into interval-specific numbers.
 * Aggregates metrics into time windows (e.g., packing packets, bytes, TCP/UDP/ICMP counts, unique IPs, and destination ports into Redis hashes and sets).
 * Tracks window lifecycles, watermarks, and late-arriving event cut-offs so windows can be cleanly closed and emitted.

 * Redis layout (prefix "ids", all keys carry a TTL):
 *   ids:flow:{flowKey}        string  "pkts:bytes:observedAtMs"   last cumulative sample of a flow
 *   ids:dedup:{messageId}     string  "1"                          duplicate guard (120 s)
 *   ids:w:{start}:c           hash    pkts bytes tcp udp icmp newflows
 *   ids:w:{start}:dst         set     destination IPs with packets in the window
 *   ids:w:{start}:dport       set     TCP/UDP destination ports with packets in the window
 *   ids:w:{start}:src         hash    srcIp -> packets            (feeds uniqueSrcIpCount, topSrcShare)
 *   ids:open                  zset    window starts that still need closing
 *   ids:wm                    string  max event time seen (watermark)
 *   ids:lastArrival           string  wall-clock ms of last ingest (idle flush)
 *   ids:lastClosed            string  start of newest closed window (late-event cut-off)
 *   ids:lastEmitted           string  start of newest emitted window (gap filling)
 */
@Component
public class RedisWindowStore {
    /* public enum Outcome: Declares a public enumeration representing the possible final statuses when attempting to ingest a network flow sample.

APPLIED, DUPLICATE, STALE, LATE_DROPPED: The four distinct outcomes: successfully processed (APPLIED), rejected because
the message was already seen (DUPLICATE), ignored because the packet counter is outdated (STALE), or discarded because it arrived after its
time window was already closed (LATE_DROPPED).*/
    public enum Outcome { APPLIED, DUPLICATE, STALE, LATE_DROPPED }

    private static final DefaultRedisScript<Long> MAX_SCRIPT = new DefaultRedisScript<>(
            "local c = tonumber(redis.call('GET', KEYS[1])) "
          + "if (not c) or tonumber(ARGV[1]) > c then redis.call('SET', KEYS[1], ARGV[1]) end "
          + "return 1", Long.class);

    private final StringRedisTemplate redis;
    private final IdsProperties props;
    private final String p;

    public RedisWindowStore(StringRedisTemplate redis, IdsProperties props) {
        this.redis = redis;
        this.props = props;
        this.p = props.window().redisPrefix() + ":";
    }

    private String wkey(long start, String part) { return p + "w:" + start + ":" + part; }

    public Outcome ingest(FlowSample s, long nowMs) {
        long size = props.window().sizeMs();
        Duration winTtl = Duration.ofSeconds(props.window().windowTtlSec());

        if (s.messageId() != null) {
            Boolean first = redis.opsForValue().setIfAbsent(p + "dedup:" + s.messageId(), "1", Duration.ofSeconds(120));
            if (Boolean.FALSE.equals(first)) return Outcome.DUPLICATE;
        }

        String fk = p + "flow:" + s.flowKey();
        FlowDelta.State prev = FlowDelta.State.decode(redis.opsForValue().get(fk));
        FlowDelta.Result r = FlowDelta.compute(prev, s.packets(), s.bytes(), s.observedAtMs(),
                s.deltaMode(), s.ageSec(), props.window().newFlowMaxAgeSec());
        if (r.outcome() == FlowDelta.Outcome.STALE) return Outcome.STALE;

        // flow baseline always advances, even if the window it belongs to is already closed
        redis.opsForValue().set(fk, r.next().encode(), Duration.ofSeconds(props.window().flowTtlSec()));
        redis.opsForValue().set(p + "lastArrival", Long.toString(nowMs), Duration.ofHours(1));
        redis.execute(MAX_SCRIPT, List.of(p + "wm"), Long.toString(s.observedAtMs()));

        long start = s.observedAtMs() - Math.floorMod(s.observedAtMs(), size);
        String lc = redis.opsForValue().get(p + "lastClosed");
        if (lc != null && start <= Long.parseLong(lc)) return Outcome.LATE_DROPPED;

        // register the window even when nothing is counted so quiet seconds still emit a (zero) window
        redis.opsForZSet().add(p + "open", Long.toString(start), start);

        String c = wkey(start, "c");
        if (r.dPackets() > 0) {
            redis.opsForHash().increment(c, "pkts", r.dPackets());
            redis.opsForHash().increment(c, "bytes", r.dBytes());
            switch (s.proto()) {
                case TCP -> redis.opsForHash().increment(c, "tcp", r.dPackets());
                case UDP -> redis.opsForHash().increment(c, "udp", r.dPackets());
                case ICMP -> redis.opsForHash().increment(c, "icmp", r.dPackets());
                default -> { }
            }
            redis.opsForHash().increment(wkey(start, "src"), s.srcIp(), r.dPackets());
            redis.opsForSet().add(wkey(start, "dst"), s.dstIp());
            if (s.dstPort() != null && (s.proto() == FlowSample.Proto.TCP || s.proto() == FlowSample.Proto.UDP)) {
                redis.opsForSet().add(wkey(start, "dport"), Integer.toString(s.dstPort()));
            }
        }
        if (r.newFlow()) redis.opsForHash().increment(c, "newflows", 1);

        for (String part : new String[] {"c", "src", "dst", "dport"}) {
            redis.expire(wkey(start, part), winTtl);
        }
        return Outcome.APPLIED;
    }

    public Long watermark() { return getLong(p + "wm"); }

    public Long lastArrivalWall() { return getLong(p + "lastArrival"); }

    public Long lastEmittedStart() { return getLong(p + "lastEmitted"); }

    /** Open window starts, ascending. */
    public List<Long> openWindowStarts() {
        Set<String> m = redis.opsForZSet().range(p + "open", 0, -1);
        TreeSet<Long> out = new TreeSet<>();
        if (m != null) m.forEach(x -> out.add(Long.parseLong(x)));
        return List.copyOf(out);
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
