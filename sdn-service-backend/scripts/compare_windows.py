#!/usr/bin/env python3
"""
Compare expected vs actual window features (JSONL, one object per line, keyed by window_start_ms,
with a "features" object holding the 11 canonical names).

  expected: expected-windows.jsonl  (generator oracle OR pcap_reference_features.py output)
  actual:   messages from the Kafka feature topic (live extractor output)

Pass rule per feature:  |actual - expected| <= max(--abs, --rel * |expected|)
Exit code 1 if any window is missing or any feature is out of tolerance.
"""
import argparse, json, sys

FEATURES = ["packetsPerSec", "bytesPerSec", "meanPktLen", "tcpCount", "udpCount", "icmpCount",
            "uniqueSrcIpCount", "uniqueDstIpCount", "uniqueDstPortCount", "topSrcShare", "newFlowsPerSec"]


def load(path):
    out = {}
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line.startswith("{"):
                continue
            o = json.loads(line)
            out[o["window_start_ms"]] = o          # later duplicates win
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("expected")
    ap.add_argument("actual")
    ap.add_argument("--abs", type=float, default=1e-6, help="absolute tolerance (default 1e-6 = exact)")
    ap.add_argument("--rel", type=float, default=0.0, help="relative tolerance, e.g. 0.05 for 5%%")
    a = ap.parse_args()

    exp, act = load(a.expected), load(a.actual)
    missing = sorted(set(exp) - set(act))
    extra_nonempty = [k for k in set(act) - set(exp) if not act[k].get("empty", False)]
    bad, worst = 0, {}
    for k in sorted(set(exp) & set(act)):
        for n in FEATURES:
            e, v = exp[k]["features"][n], act[k]["features"][n]
            if abs(v - e) > max(a.abs, a.rel * abs(e)):
                bad += 1
                print(f"OUT OF TOLERANCE window={k} {n}: expected={e} actual={v}")
            worst[n] = max(worst.get(n, 0.0), abs(v - e))
    print(f"compared={len(set(exp) & set(act))} missing={len(missing)} unexpected_non_empty={len(extra_nonempty)} "
          f"out_of_tolerance={bad}")
    if missing:
        print("missing windows:", missing[:10], "..." if len(missing) > 10 else "")
    print("max abs error per feature:", {n: round(v, 6) for n, v in worst.items()})
    sys.exit(1 if (bad or missing) else 0)


if __name__ == "__main__":
    main()
