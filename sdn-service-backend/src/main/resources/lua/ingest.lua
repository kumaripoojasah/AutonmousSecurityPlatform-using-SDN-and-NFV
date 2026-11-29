-- ingest.lua
-- KEYS: none (script builds keys internally)
-- ARGV sequence:
-- 1  dstIp
-- 2  epochSecond               (seconds since epoch)
-- 3  packetCount (float)
-- 4  byteCount   (float)
-- 5  protocol (TCP|UDP|ICMP|OTHER)
-- 6  srcIp
-- 7  dstPort (string, empty if none)
-- 8  flowKey (string, empty if none)
-- 9  ttlMs   (window TTL)
--10  windowEndMs (epochSecond*1000 + windowSizeMs)
--11  graceMs

local dstIp   = ARGV[1]
local epoch   = tonumber(ARGV[2])
local ttlMs   = tonumber(ARGV[9])
local windowEnd = tonumber(ARGV[10])
local grace   = tonumber(ARGV[11])

-- compute the *window start* in ms (aligned to the configured size)
local windowSizeMs = 1000  -- 1 s tumbling window (hard‑coded to match Java default)
local windowStart = (epoch * 1000) - (epoch * 1000) % windowSizeMs

-- key prefix that matches RedisWindowStore.wkey()
local prefix = "ids:w:" .. windowStart .. ":"

-- keys expected by RedisWindowStore.read()
local metaKey      = prefix .. "c"          -- hash for counters (pkts, bytes, tcp, udp, icmp, newflows)
local srcHashKey   = prefix .. "src"        -- hash srcIp -> packet count (new flow detection)
local dstSetKey    = prefix .. "dst"        -- set of distinct destination IPs
local dportSetKey  = prefix .. "dport"      -- set of distinct destination ports

-- increment numeric counters (use HINCRBYFLOAT for floating point values)
redis.call('HINCRBYFLOAT', metaKey, 'pkts', ARGV[3])
redis.call('HINCRBYFLOAT', metaKey, 'bytes', ARGV[4])

local pktInt = math.floor(tonumber(ARGV[3]) or 0)
if ARGV[5] == 'TCP' then
    redis.call('HINCRBY', metaKey, 'tcp', pktInt)
elseif ARGV[5] == 'UDP' then
    redis.call('HINCRBY', metaKey, 'udp', pktInt)
elseif ARGV[5] == 'ICMP' then
    redis.call('HINCRBY', metaKey, 'icmp', pktInt)
end

-- track src IP packet counts (new flows)
redis.call('HINCRBY', srcHashKey, ARGV[6], pktInt)

-- track unique destination IPs and ports
redis.call('SADD', dstSetKey, ARGV[1])
if ARGV[7] ~= '' then
    redis.call('SADD', dportSetKey, ARGV[7])
end

-- set TTL on all keys
redis.call('PEXPIRE', metaKey, ttlMs)
redis.call('PEXPIRE', srcHashKey, ttlMs)
redis.call('PEXPIRE', dstSetKey, ttlMs)
redis.call('PEXPIRE', dportSetKey, ttlMs)

-- register the window in the active ZSET that Java later scans
local activeZset = 'ids:open'                     -- matches RedisWindowStore.openWindowStarts()
redis.call('ZADD', activeZset, windowEnd + grace, prefix)

return 1