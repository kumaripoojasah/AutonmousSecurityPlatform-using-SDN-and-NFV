-- flush.lua
-- KEYS: none (all keys built from members)
-- ARGV[1]: current time in ms (now)

local active = 'ids:open'          -- same ZSET used by ingest.lua / RedisWindowStore
local now    = tonumber(ARGV[1])
local results = {}

-- Get up to 500 ready windows (score <= now)
local windows = redis.call('ZRANGEBYSCORE', active, '-inf', now, 'LIMIT', 0, 500)

for i, prefix in ipairs(windows) do
    local metaKey      = prefix .. 'cc'
    local srcIpsKey    = prefix .. 'src'
    local dstPortsKey  = prefix .. 'dst'
    local flowKeysKey  = prefix .. 'flow'
    local srcCountsKey = prefix .. 'srcCounts'

    -- claim window (prevent double processing)
    if redis.call('HSETNX', metaKey, 'claimed', '1') == 1 then
        local pkts   = tonumber(redis.call('HGET', metaKey, 'pkts')   or '0')
        local bytes  = tonumber(redis.call('HGET', metaKey, 'bytes')  or '0')
        local tcp    = tonumber(redis.call('HGET', metaKey, 'tcp')    or '0')
        local udp    = tonumber(redis.call('HGET', metaKey, 'udp')    or '0')
        local icmp   = tonumber(redis.call('HGET', metaKey, 'icmp')   or '0')
        local srcUni = redis.call('PFCOUNT', srcIpsKey)
        local dstPortUni = redis.call('PFCOUNT', dstPortsKey)
        local flowUni = redis.call('PFCOUNT', flowKeysKey)

        -- source‑IP count histogram → total & max per‑src
        local srcCountMap = redis.call('HGETALL', srcCountsKey)
        local totalSrc = 0
        local maxSrc   = 0
        for j = 1, #srcCountMap, 2 do
            local cnt = tonumber(srcCountMap[j+1]) or 0
            totalSrc = totalSrc + cnt
            if cnt > maxSrc then maxSrc = cnt end
        end

        -- extract epoch (seconds) from the prefix (ids:w:<windowStart>:)
        local parts = {}
        for token in string.gmatch(prefix, '([^:]+)') do table.insert(parts, token) end
        local windowStart = tonumber(parts[3]) or 0
        local epoch = math.floor(windowStart / 1000)

        local line = table.concat({
            epoch, pkts, bytes, tcp, udp, icmp,
            srcUni, dstPortUni, flowUni,
            maxSrc, totalSrc
        }, '|')
        table.insert(results, line)

        -- cleanup
        redis.call('ZREM', active, prefix)
        redis.call('DEL', metaKey, srcIpsKey, dstPortsKey, flowKeysKey, srcCountsKey)
    end
end

return results
