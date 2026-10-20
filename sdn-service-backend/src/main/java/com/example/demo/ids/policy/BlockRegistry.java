package com.example.demo.ids.policy;

import com.example.demo.ids.IdsProperties;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Active automated blocks, kept in Redis (zset ids:blocks: ip -> expiry epoch ms) so they survive restarts. */
@Component
public class BlockRegistry {

    private final StringRedisTemplate redis;
    private final String key;

    public BlockRegistry(StringRedisTemplate redis, IdsProperties props) {
        this.redis = redis;
        this.key = props.window().redisPrefix() + ":blocks";
    }

    public void add(String ip, long expiresAtMs) { redis.opsForZSet().add(key, ip, expiresAtMs); }

    public void remove(String ip) { redis.opsForZSet().remove(key, ip); }

    public boolean isBlocked(String ip) { return redis.opsForZSet().score(key, ip) != null; }

    public Set<String> expired(long nowMs) {
        Set<String> s = redis.opsForZSet().rangeByScore(key, 0, nowMs);
        return s == null ? Set.of() : s;
    }

    public Map<String, Long> all() {
        Map<String, Long> out = new LinkedHashMap<>();
        Set<ZSetOperations.TypedTuple<String>> t = redis.opsForZSet().rangeWithScores(key, 0, -1);
        if (t != null) t.forEach(x -> out.put(x.getValue(), x.getScore() == null ? 0L : x.getScore().longValue()));
        return out;
    }
}
