#!/usr/bin/env python3
"""
Deterministic SYNTHETIC replay set (NOT a real capture) for the IDS window pipeline.

Writes, into --out (default src/test/resources/replay):
  traffic-events-sample.jsonl   TrafficEvent messages (cumulative OpenFlow counters, polled at window+500 ms)
  expected-windows.jsonl        expected feature values per window, computed from the per-flow per-window
                                ground truth (NOT by running the delta logic) - the test oracle
  canonical-sample.csv          offline training-style rows: window_start,window_end,run_id,label + 11 features

5 scenarios x 15 contiguous 1-second windows. One duplicate event is injected (same messageId) to prove
duplicate suppression; it must not change any expected value.
"""
import argparse, csv, json, os, random
from collections import defaultdict
from datetime import datetime, timezone

FEATURES = ["packetsPerSec", "bytesPerSec", "meanPktLen", "tcpCount", "udpCount", "icmpCount",
            "uniqueSrcIpCount", "uniqueDstIpCount", "uniqueDstPortCount", "topSrcShare", "newFlowsPerSec"]
T0 = int(datetime(2026, 10, 20, 10, 0, 0, tzinfo=timezone.utc).timestamp() * 1000)
N = 15
WIN = 1000
SERVER = "10.0.0.100"


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


class Flow:
    def __init__(self, src, dst, sport, dport, proto, start, pk_fn, size, age0=None, linger=0, last=None):
        self.src, self.dst, self.sport, self.dport, self.proto = src, dst, sport, dport, proto
        self.start, self.pk_fn, self.size = start, pk_fn, size
        self.age0 = age0          # pre-existing flow age (seconds) at its first poll, else None
        self.linger = linger      # extra polls after the last active window (counters unchanged)
        self.last = last if last is not None else start


def scenarios(rnd):
    S = {}
    # ---- benign
    fl = []
    for i, ip in enumerate(["10.0.0.1", "10.0.0.2", "10.0.0.3"]):
        fl.append(Flow(ip, SERVER, 40000 + i, 80, "TCP", 0, lambda k, r=rnd: r.randint(5, 15), 600, last=N - 1))
    fl.append(Flow("10.0.0.2", "10.0.0.53", 5353, 53, "UDP", 0, lambda k: 2, 90, last=N - 1))
    fl.append(Flow("10.0.0.3", SERVER, 40010, 443, "TCP", 0, lambda k: 4, 1200, age0=100.0, last=N - 1))
    S["benign"] = fl
    # ---- syn_flood: 40 short flows per window from one attacker + 1 benign client
    fl = [Flow("10.0.0.1", SERVER, 40000, 80, "TCP", 0, lambda k: 8, 600, last=N - 1)]
    for k in range(N):
        for j in range(40):
            fl.append(Flow("10.0.0.66", SERVER, 1024 + k * 40 + j, 80, "TCP", k, lambda kk, r=rnd: r.randint(1, 3), 60,
                           linger=2, last=k))
    S["syn_flood"] = fl
    # ---- udp_flood: 3 attackers x 4 persistent flows
    fl = [Flow("10.0.0.1", SERVER, 40000, 80, "TCP", 0, lambda k: 8, 600, last=N - 1)]
    for a in (77, 78, 79):
        for j in range(4):
            fl.append(Flow(f"10.0.0.{a}", SERVER, 30000 + j, 1000 + j, "UDP", 0,
                           lambda k, r=rnd: r.randint(150, 250), 1100, last=N - 1))
    S["udp_flood"] = fl
    # ---- icmp_flood: single attacker, ICMP has no ports
    fl = [Flow("10.0.0.1", SERVER, 40000, 80, "TCP", 0, lambda k: 8, 600, last=N - 1),
          Flow("10.0.0.88", SERVER, None, None, "ICMP", 0, lambda k, r=rnd: r.randint(250, 350), 98, last=N - 1)]
    S["icmp_flood"] = fl
    # ---- port_scan: 20 new destination ports per window, 1 packet each
    fl = [Flow("10.0.0.1", SERVER, 40000, 80, "TCP", 0, lambda k: 8, 600, last=N - 1)]
    for k in range(N):
        for j in range(20):
            fl.append(Flow("10.0.0.55", SERVER, 50000 + k * 20 + j, 1 + k * 20 + j, "TCP", k, lambda kk: 1, 60,
                           linger=1, last=k))
    S["port_scan"] = fl
    return S


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="src/test/resources/replay")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    rnd = random.Random(42)

    events, expected, canonical = [], [], []
    mid = 0
    for si, (label, flows) in enumerate(scenarios(rnd).items()):
        run_id = f"synthetic-{label}-01"
        base = si * N                                   # contiguous windows across scenarios
        truth = defaultdict(lambda: defaultdict(list))  # window -> list of (flow, pkts, bytes, is_new)
        polls = []                                      # (window_idx, flow, cum_pk, cum_bytes, age)
        for f in flows:
            cum_pk = cum_b = 0
            for k in range(f.start, min(N, f.last + 1 + f.linger)):
                active = k <= f.last
                pk = f.pk_fn(k) if active else 0
                cum_pk += pk
                cum_b += pk * f.size
                first = (k == f.start)
                age = (f.age0 if f.age0 is not None else (k - f.start) + 0.5)
                polls.append((k, f, cum_pk, cum_b, age))
                if first and f.age0 is not None:
                    pk_in, b_in, new = 0, 0, False      # baseline-only rule: pre-existing flow counts from 2nd poll
                elif first:
                    pk_in, b_in, new = pk, pk * f.size, True
                else:
                    pk_in, b_in, new = pk, pk * f.size, False
                truth[k][id(f)] = (f, pk_in, b_in, new)
        for k, f, cpk, cb, age in sorted(polls, key=lambda x: (x[0], x[1].src, str(x[1].sport), x[1].proto)):
            mid += 1
            ev = {"schemaVersion": "1.0", "messageId": f"{run_id}-{mid:06d}", "runId": run_id,
                  "observedAtMs": T0 + (base + k) * WIN + 500, "counterType": "CUMULATIVE",
                  "deviceId": "openflow:1", "sourceIp": f.src, "destinationIp": f.dst,
                  "srcPort": f.sport, "dstPort": f.dport,
                  "protocol": {"TCP": "6", "UDP": "17", "ICMP": "ICMP"}[f.proto],
                  "packetCount": cpk, "byteCount": cb, "flowDurationSec": age}
            events.append(ev)
        for k in range(N):
            rows = [r for r in truth[k].values() if r[1] > 0 or r[3]]
            pk = sum(r[1] for r in rows)
            by = sum(r[2] for r in rows)
            act = [r for r in rows if r[1] > 0]
            src = defaultdict(int)
            for f, p_, b_, n_ in act:
                src[f.src] += p_
            top = max(src.values()) if src else 0
            ports = {f.dport for f, *_ in act if f.proto in ("TCP", "UDP") and f.dport is not None}
            feat = {
                "packetsPerSec": pk / (WIN / 1000), "bytesPerSec": by / (WIN / 1000),
                "meanPktLen": by / pk if pk else 0.0,
                "tcpCount": sum(r[1] for r in act if r[0].proto == "TCP"),
                "udpCount": sum(r[1] for r in act if r[0].proto == "UDP"),
                "icmpCount": sum(r[1] for r in act if r[0].proto == "ICMP"),
                "uniqueSrcIpCount": len(src), "uniqueDstIpCount": len({f.dst for f, *_ in act}),
                "uniqueDstPortCount": len(ports), "topSrcShare": top / pk if pk else 0.0,
                "newFlowsPerSec": sum(1 for r in rows if r[3]) / (WIN / 1000)}
            ws = T0 + (base + k) * WIN
            expected.append({"window_start_ms": ws, "run_id": run_id, "label": label, "features": feat})
            canonical.append({"window_start": iso(ws), "window_end": iso(ws + WIN), "run_id": run_id,
                              "label": label, **{n: round(feat[n], 6) for n in FEATURES}})

    events.sort(key=lambda e: e["observedAtMs"])
    events.insert(len(events) // 2, dict(events[len(events) // 2]))   # exact duplicate (same messageId)
    with open(os.path.join(a.out, "traffic-events-sample.jsonl"), "w") as fh:
        for e in events:
            fh.write(json.dumps(e) + "\n")
    with open(os.path.join(a.out, "expected-windows.jsonl"), "w") as fh:
        for e in expected:
            fh.write(json.dumps(e) + "\n")
    with open(os.path.join(a.out, "canonical-sample.csv"), "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["window_start", "window_end", "run_id", "label"] + FEATURES)
        w.writeheader()
        w.writerows(canonical)
    print(f"{len(events)} events, {len(expected)} windows -> {a.out}")


if __name__ == "__main__":
    main()
