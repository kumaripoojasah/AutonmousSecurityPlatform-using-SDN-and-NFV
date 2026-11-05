#!/usr/bin/env python3
"""
Packet-level REFERENCE extractor: computes the 11 canonical features from a raw .pcap, per 1 s tumbling
window aligned to epoch seconds (UTC). Use it as the oracle when validating the live extractor.

  pip install scapy
  python3 scripts/pcap_reference_features.py capture.pcap --run-id benign-01 --label benign > ref.jsonl
  python3 scripts/compare_windows.py ref.jsonl live_windows.jsonl --rel 0.05 --abs 1

Definitions (identical to docs/IDS_FEATURE_PIPELINE.md):
  packets/bytes use the frame length; tcp/udp/icmp are packet counts; unique* count distinct values among
  packets in the window (dst ports only for TCP/UDP); topSrcShare = max per-src packets / total packets;
  a flow (src,dst,sport,dport,proto) is NEW in the window of its first packet in the capture.
Known, expected differences vs the flow-stat extractor: packets are attributed to the arrival second here
but to the poll second there (boundary jitter), and flows that existed before the live extractor started
are baseline-only there but 'new' here if the capture starts mid-flow.
"""
import argparse, json, math
from collections import defaultdict


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pcap")
    ap.add_argument("--run-id", default="")
    ap.add_argument("--label", default="")
    ap.add_argument("--window-ms", type=int, default=1000)
    a = ap.parse_args()

    from scapy.all import PcapReader, IP, TCP, UDP, ICMP  # imported late so --help works without scapy

    W = a.window_ms
    wins = defaultdict(lambda: {"pk": 0, "by": 0, "tcp": 0, "udp": 0, "icmp": 0, "new": 0,
                                "dst": set(), "dport": set(), "src": defaultdict(int)})
    seen = set()
    lo = hi = None
    with PcapReader(a.pcap) as rd:
        for p in rd:
            if IP not in p:
                continue
            ms = int(math.floor(float(p.time) * 1000))
            s = ms - ms % W
            lo = s if lo is None else min(lo, s)
            hi = s if hi is None else max(hi, s)
            ip = p[IP]
            w = wins[s]
            w["pk"] += 1
            w["by"] += len(p)
            sport = dport = None
            proto = "OTHER"
            if TCP in p:
                proto, sport, dport = "TCP", p[TCP].sport, p[TCP].dport
                w["tcp"] += 1
            elif UDP in p:
                proto, sport, dport = "UDP", p[UDP].sport, p[UDP].dport
                w["udp"] += 1
            elif ICMP in p:
                proto = "ICMP"
                w["icmp"] += 1
            w["src"][ip.src] += 1
            w["dst"].add(ip.dst)
            if dport is not None:
                w["dport"].add(dport)
            fk = (ip.src, ip.dst, sport, dport, proto)
            if fk not in seen:
                seen.add(fk)
                w["new"] += 1
    if lo is None:
        return
    sec = W / 1000.0
    for s in range(lo, hi + W, W):                       # include empty windows
        w = wins.get(s)
        if w is None:
            f = dict.fromkeys(["packetsPerSec", "bytesPerSec", "meanPktLen", "tcpCount", "udpCount", "icmpCount",
                               "uniqueSrcIpCount", "uniqueDstIpCount", "uniqueDstPortCount", "topSrcShare",
                               "newFlowsPerSec"], 0)
        else:
            f = {"packetsPerSec": w["pk"] / sec, "bytesPerSec": w["by"] / sec,
                 "meanPktLen": w["by"] / w["pk"] if w["pk"] else 0.0,
                 "tcpCount": w["tcp"], "udpCount": w["udp"], "icmpCount": w["icmp"],
                 "uniqueSrcIpCount": len(w["src"]), "uniqueDstIpCount": len(w["dst"]),
                 "uniqueDstPortCount": len(w["dport"]),
                 "topSrcShare": max(w["src"].values()) / w["pk"] if w["pk"] else 0.0,
                 "newFlowsPerSec": w["new"] / sec}
        print(json.dumps({"window_start_ms": s, "run_id": a.run_id, "label": a.label, "features": f}))


if __name__ == "__main__":
    main()
