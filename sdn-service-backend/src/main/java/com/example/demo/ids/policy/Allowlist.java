package com.example.demo.ids.policy;

import java.util.List;

/** Exact-IP or IPv4 CIDR allowlist matching. */
public final class Allowlist {

    private Allowlist() {}

    public static boolean matches(String ip, List<String> entries) {
        if (ip == null || entries == null) return false;
        for (String raw : entries) {
            String e = raw == null ? "" : raw.trim();
            if (e.isEmpty()) continue;
            if (e.equals(ip)) return true;
            int slash = e.indexOf('/');
            if (slash > 0) {
                Long net = toLong(e.substring(0, slash));
                Long addr = toLong(ip);
                int bits;
                try { bits = Integer.parseInt(e.substring(slash + 1)); } catch (NumberFormatException x) { continue; }
                if (net == null || addr == null || bits < 0 || bits > 32) continue;
                long mask = bits == 0 ? 0 : (0xFFFFFFFFL << (32 - bits)) & 0xFFFFFFFFL;
                if ((net & mask) == (addr & mask)) return true;
            }
        }
        return false;
    }

    private static Long toLong(String ip) {
        String[] p = ip.split("\\.");
        if (p.length != 4) return null;
        long v = 0;
        try {
            for (String s : p) {
                int o = Integer.parseInt(s);
                if (o < 0 || o > 255) return null;
                v = (v << 8) | o;
            }
        } catch (NumberFormatException e) {
            return null;
        }
        return v;
    }
}
