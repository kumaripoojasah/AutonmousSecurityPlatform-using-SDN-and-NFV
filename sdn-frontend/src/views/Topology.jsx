import { useEffect, useMemo, useState } from "react";
import {
  getIdsStatus,
  getLiveTraffic,
  getRecentAttacks,
} from "../api/client";

function nodeColor(node) {
  if (node.status === "alert" || node.status === "blocked") {
    return "#ff0055";
  }

  if (node.type === "controller") {
    return "#ffcc00";
  }

  if (node.type === "target") {
    return "#38bdf8";
  }

  return "#00ffcc";
}

function resolveProtocol(traffic) {
  if (traffic?.protocol && traffic.protocol !== "UNKNOWN") {
    return traffic.protocol;
  }
  const vec = Array.isArray(traffic?.featureVector) ? traffic.featureVector : [];
  if (vec.length >= 6) {
    const [tcp, udp, icmp] = [
      Number(vec[3]) || 0,
      Number(vec[4]) || 0,
      Number(vec[5]) || 0,
    ];
    if (tcp === 0 && udp === 0 && icmp === 0) return "IDLE";
    if (tcp >= udp && tcp >= icmp) return "TCP";
    if (udp >= tcp && udp >= icmp) return "UDP";
    return "ICMP";
  }
  return "TCP / IP";
}

function NodeShape({ node, selected, onSelect }) {
  const color = nodeColor(node);
  const isSelected = selected === node.id;

  return (
    <g
      style={{ cursor: "pointer" }}
      onClick={() => onSelect(isSelected ? null : node.id)}
    >
      {node.status === "alert" || node.status === "blocked" ? (
        <circle
          cx={node.x}
          cy={node.y}
          r="26"
          fill="none"
          stroke="#ff0055"
          strokeWidth="1.2"
          strokeDasharray="5 3"
          opacity="0.8"
        >
          <animateTransform
            attributeName="transform"
            attributeType="XML"
            type="rotate"
            from={`0 ${node.x} ${node.y}`}
            to={`360 ${node.x} ${node.y}`}
            dur="4s"
            repeatCount="indefinite"
          />
        </circle>
      ) : null}

      {node.type === "controller" ? (
        <polygon
          points={`${node.x},${node.y - 19} ${node.x + 19},${node.y} ${node.x},${
            node.y + 19
          } ${node.x - 19},${node.y}`}
          fill="rgba(255,204,0,0.14)"
          stroke={color}
          strokeWidth={isSelected ? 2.5 : 1.3}
          style={{
            filter: `drop-shadow(0 0 ${isSelected ? 10 : 4}px ${color})`,
          }}
        />
      ) : node.type === "device" ? (
        <rect
          x={node.x - 18}
          y={node.y - 18}
          width="36"
          height="36"
          rx="4"
          fill="rgba(0,255,204,0.1)"
          stroke={color}
          strokeWidth={isSelected ? 2.5 : 1.3}
          style={{
            filter: `drop-shadow(0 0 ${isSelected ? 10 : 4}px ${color})`,
          }}
        />
      ) : (
        <circle
          cx={node.x}
          cy={node.y}
          r="15"
          fill={`${color}18`}
          stroke={color}
          strokeWidth={isSelected ? 2.5 : 1.3}
          style={{
            filter: `drop-shadow(0 0 ${isSelected ? 10 : 4}px ${color})`,
          }}
        />
      )}

      <text
        x={node.x}
        y={node.y + 30}
        textAnchor="middle"
        fill={color}
        fontSize="10.5"
        fontFamily="Space Grotesk, sans-serif"
        fontWeight="700"
      >
        {node.label}
      </text>

      <text
        x={node.x}
        y={node.y + 43}
        textAnchor="middle"
        fill="rgba(214,228,243,0.75)"
        fontSize="9.5"
        fontFamily="monospace"
      >
        {node.address}
      </text>
    </g>
  );
}

function distributeY(index, total, minY, maxY) {
  if (total <= 1) return (minY + maxY) / 2;
  const step = (maxY - minY) / (total - 1);
  return minY + index * step;
}

function buildTopology(traffic, attacks, idsStatus) {
  const blockedSet = new Set(
    Array.isArray(idsStatus?.active_blocks) ? idsStatus.active_blocks : [],
  );

  // Aggregate unique source IPs and target IPs from live telemetry + attacks DB
  const sourceMap = new Map();
  const targetMap = new Map();
  const pairSet = new Set();

  const registerSource = (ip, meta = {}) => {
    if (!ip || ip === "UNKNOWN" || ip === "0.0.0.0") return;
    const existing = sourceMap.get(ip) || {
      ip,
      packets: 0,
      events: 0,
      attackTypes: new Set(),
      severities: new Set(),
      peers: new Set(),
      protocol: resolveProtocol(traffic),
      lastSeen: null,
    };
    existing.packets += Number(meta.packets) || 0;
    existing.events += 1;
    if (meta.attackType) existing.attackTypes.add(meta.attackType);
    if (meta.severity) existing.severities.add(String(meta.severity).toUpperCase());
    if (meta.peer) existing.peers.add(meta.peer);
    if (meta.protocol) existing.protocol = meta.protocol;
    if (meta.lastSeen) existing.lastSeen = meta.lastSeen;
    sourceMap.set(ip, existing);
  };

  const registerTarget = (ip, meta = {}) => {
    if (!ip || ip === "UNKNOWN" || ip === "0.0.0.0") return;
    const existing = targetMap.get(ip) || {
      ip,
      packets: 0,
      events: 0,
      attackTypes: new Set(),
      peers: new Set(),
      protocol: resolveProtocol(traffic),
      lastSeen: null,
    };
    existing.packets += Number(meta.packets) || 0;
    existing.events += 1;
    if (meta.attackType) existing.attackTypes.add(meta.attackType);
    if (meta.peer) existing.peers.add(meta.peer);
    if (meta.protocol) existing.protocol = meta.protocol;
    if (meta.lastSeen) existing.lastSeen = meta.lastSeen;
    targetMap.set(ip, existing);
  };

  // 1. Live window telemetry
  const liveSrc = traffic?.sourceIp;
  const liveDst = traffic?.destinationIp || "10.0.0.100";
  const liveProto = resolveProtocol(traffic);

  if (liveSrc) {
    registerSource(liveSrc, {
      packets: traffic?.packetCount ?? 0,
      peer: liveDst,
      protocol: liveProto,
      attackType: traffic?.isHighVolume ? "HIGH_VOLUME_FLOW" : null,
      severity: traffic?.isHighVolume ? "HIGH" : null,
    });
    pairSet.add(`${liveSrc}->${liveDst}`);
  }
  if (liveDst) {
    registerTarget(liveDst, {
      packets: traffic?.packetCount ?? 0,
      peer: liveSrc,
      protocol: liveProto,
    });
  }

  // 2. Recorded attacks from PostgreSQL (/api/attacks)
  (Array.isArray(attacks) ? attacks : []).forEach((atk) => {
    const src = atk.sourceIp;
    const dst = atk.targetIp || atk.destinationIp || "10.0.0.100";
    if (src) {
      registerSource(src, {
        packets: atk.packetCount ?? atk.synCount ?? 0,
        attackType: atk.attackType,
        severity: atk.severity,
        peer: dst,
        lastSeen: atk.detectedAt || atk.createdAt,
      });
      if (dst) pairSet.add(`${src}->${dst}`);
    }
    if (dst) {
      registerTarget(dst, {
        packets: atk.packetCount ?? 0,
        attackType: atk.attackType,
        peer: src,
        lastSeen: atk.detectedAt || atk.createdAt,
      });
    }
  });

  const sources = Array.from(sourceMap.values()).slice(0, 8);
  const targets = Array.from(targetMap.values()).slice(0, 8);
  const maxRows = Math.max(sources.length, targets.length, 1);
  const canvasHeight = Math.max(440, 150 + maxRows * 78);
  const centerY = canvasHeight / 2;

  const nodes = [
    {
      id: "controller",
      label: "SDN Controller",
      address: "localhost:9090",
      type: "controller",
      status: "active",
      x: 380,
      y: 56,
      flows: `${sources.length} SRC / ${targets.length} DST`,
      protocol: "RESTCONF / OpenFlow",
      details: {
        role: "Control Plane",
        policyMode: idsStatus?.policy_mode || "ACTIVE",
        activeBlocks: blockedSet.size,
      },
    },
    {
      id: "device",
      label: traffic?.deviceName || traffic?.deviceId || "OpenFlow Edge Switch",
      address: traffic?.deviceId || "of:0000000000000001",
      type: "device",
      status:
        traffic?.isHighVolume || sources.some((s) => s.attackTypes.size > 0)
          ? "alert"
          : "active",
      x: 380,
      y: centerY,
      flows: `${traffic?.activeFlows ?? sources.length + targets.length} flows (${
        traffic?.packetCount ?? 0
      } pkts)`,
      protocol: liveProto,
      details: {
        role: "Data Plane Switch",
        packetRate: `${Number(traffic?.packetRate ?? 0).toFixed(1)} p/s`,
        byteRate: `${Number(traffic?.byteRate ?? 0).toFixed(0)} B/s`,
      },
    },
  ];

  const connections = [
    { from: "controller", to: "device", alert: false },
  ];

  // Position Source IPs on Left (x = 135)
  sources.forEach((src, idx) => {
    const isBlocked = blockedSet.has(src.ip);
    const hasThreat = src.attackTypes.size > 0;
    const nodeId = `src-${src.ip}`;
    nodes.push({
      id: nodeId,
      label: isBlocked
        ? "Blocked Source"
        : hasThreat
        ? "Threat Source"
        : "Source Host",
      address: src.ip,
      type: "source",
      status: isBlocked ? "blocked" : hasThreat ? "alert" : "active",
      x: 135,
      y: distributeY(idx, sources.length, 130, canvasHeight - 60),
      flows: `${src.events} events / ${src.packets} pkts`,
      protocol: src.protocol,
      details: {
        role: "Source IP",
        mitigation: isBlocked ? "BLOCKED (DROP)" : "ALLOWED",
        threats:
          src.attackTypes.size > 0
            ? Array.from(src.attackTypes).join(", ")
            : "NONE",
        severity:
          src.severities.size > 0
            ? Array.from(src.severities).join(", ")
            : "NORMAL",
        connectedTargets:
          src.peers.size > 0 ? Array.from(src.peers).join(", ") : "N/A",
      },
    });

    connections.push({
      from: nodeId,
      to: "device",
      alert: hasThreat || isBlocked,
    });
  });

  // Position Target IPs on Right (x = 625)
  targets.forEach((dst, idx) => {
    const hasThreat = dst.attackTypes.size > 0;
    const nodeId = `dst-${dst.ip}`;
    nodes.push({
      id: nodeId,
      label: "Target Host",
      address: dst.ip,
      type: "target",
      status: hasThreat ? "alert" : "active",
      x: 625,
      y: distributeY(idx, targets.length, 130, canvasHeight - 60),
      flows: `${dst.events} events / ${dst.packets} pkts`,
      protocol: dst.protocol,
      details: {
        role: "Destination / Target IP",
        targetedBy:
          dst.peers.size > 0 ? Array.from(dst.peers).join(", ") : "NONE",
        detectedAttacks:
          dst.attackTypes.size > 0
            ? Array.from(dst.attackTypes).join(", ")
            : "NONE",
      },
    });

    connections.push({
      from: "device",
      to: nodeId,
      alert: hasThreat,
    });
  });

  return {
    nodes,
    connections,
    canvasHeight,
    sources,
    targets,
    blockedSet,
  };
}

export default function Topology() {
  const [traffic, setTraffic] = useState(null);
  const [attacks, setAttacks] = useState([]);
  const [idsStatus, setIdsStatus] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState("");

  async function loadTopologyData() {
    try {
      const [liveData, attackList, statusData] = await Promise.all([
        getLiveTraffic(),
        getRecentAttacks().catch(() => []),
        getIdsStatus().catch(() => null),
      ]);

      setTraffic(liveData);
      setAttacks(Array.isArray(attackList) ? attackList : []);
      if (statusData) setIdsStatus(statusData);
      setConnected(true);
      setError("");
    } catch (requestError) {
      setConnected(false);
      setError(
        requestError?.message || "COULD NOT LOAD LIVE TOPOLOGY DATA",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTopologyData();

    const refreshTimer = window.setInterval(() => {
      loadTopologyData();
    }, 4000);

    return () => window.clearInterval(refreshTimer);
  }, []);

  const topology = useMemo(
    () => buildTopology(traffic, attacks, idsStatus),
    [traffic, attacks, idsStatus],
  );

  const selectedNode = topology.nodes.find(
    (node) => node.id === selectedNodeId,
  );

  return (
    <main className="topology-page">
      <style>{`
        .topology-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .topology-page *,
        .topology-page *::before,
        .topology-page *::after {
          box-sizing: border-box;
        }

        .topology-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .topology-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .topology-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .topology-status {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 11px;
          text-transform: uppercase;
        }

        .topology-status-dot {
          width: 8px;
          height: 8px;
          background: #ff0055;
          box-shadow: 0 0 8px #ff0055;
        }

        .topology-status-dot.connected {
          background: #00ffcc;
          box-shadow: 0 0 8px #00ffcc;
        }

        .topology-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 320px;
          gap: 20px;
          align-items: start;
        }

        .topology-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .topology-card::before,
        .topology-card::after {
          position: absolute;
          width: 13px;
          height: 13px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .topology-card::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .topology-card::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .topology-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .topology-card-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .topology-card-meta {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .topology-map {
          width: 100%;
          min-height: 440px;
          background:
            linear-gradient(rgba(0,255,204,0.035) 1px, transparent 1px),
            linear-gradient(90deg, rgba(0,255,204,0.035) 1px, transparent 1px),
            rgba(0,5,14,0.85);
          background-size: 32px 32px;
        }

        .topology-link {
          stroke: rgba(0,255,204,0.38);
          stroke-width: 1.3;
          stroke-dasharray: 7 5;
        }

        .topology-link.alert {
          stroke: rgba(255,0,85,0.65);
          stroke-width: 1.6;
        }

        .topology-legend {
          display: flex;
          gap: 18px;
          padding-top: 14px;
          border-top: 1px solid rgba(0,255,204,0.12);
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
          flex-wrap: wrap;
        }

        .topology-legend-item {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }

        .topology-legend-dot {
          width: 8px;
          height: 8px;
          border: 1px solid currentColor;
        }

        .topology-inspector {
          min-height: 440px;
        }

        .topology-inspector-name {
          margin-bottom: 5px;
          color: #00ffcc;
          font-size: 19px;
          font-weight: 700;
          text-shadow: 0 0 8px rgba(0,255,204,0.45);
        }

        .topology-inspector-address {
          margin-bottom: 18px;
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .topology-inspector-row {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 9px 0;
          border-bottom: 1px solid rgba(0,255,204,0.08);
          font-size: 12px;
        }

        .topology-inspector-label {
          color: #83958d;
          white-space: nowrap;
        }

        .topology-inspector-value {
          color: #00ffcc;
          font-family: monospace;
          text-align: right;
          overflow-wrap: anywhere;
        }

        .topology-host-directory {
          margin-top: 20px;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }

        .topology-host-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .topology-host-item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 8px 10px;
          background: rgba(0,255,204,0.04);
          border: 1px solid rgba(0,255,204,0.14);
          font-family: monospace;
          font-size: 12px;
          cursor: pointer;
        }

        .topology-host-item:hover {
          border-color: #00ffcc;
        }

        .topology-empty {
          padding: 90px 20px;
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          line-height: 1.7;
          text-align: center;
        }

        .topology-error {
          margin-bottom: 16px;
          padding: 11px 13px;
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
          font-family: monospace;
          font-size: 11px;
        }

        @media (max-width: 900px) {
          .topology-layout {
            grid-template-columns: 1fr;
          }
          .topology-host-directory {
            grid-template-columns: 1fr;
          }
          .topology-inspector {
            min-height: auto;
          }
        }
      `}</style>

      <header className="topology-header">
        <div>
          <h1 className="topology-title">Network Topology</h1>
          <p className="topology-subtitle">
            Live source-to-target flow & threat relationship map
          </p>
        </div>

        <div className="topology-status">
          <span
            className={`topology-status-dot ${connected ? "connected" : ""}`}
          />
          {connected ? "Telemetry connected" : "Telemetry offline"}
        </div>
      </header>

      {error ? (
        <div className="topology-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="topology-layout">
        <article className="topology-card">
          <div className="topology-card-header">
            <span className="topology-card-title">Observed topology map</span>
            <span className="topology-card-meta">
              {loading
                ? "LOADING"
                : `${topology.sources.length} SOURCES • ${topology.targets.length} TARGETS`}
            </span>
          </div>

          {loading ? (
            <div className="topology-empty">
              Waiting for live traffic telemetry...
            </div>
          ) : (
            <>
              <svg
                className="topology-map"
                viewBox={`0 0 760 ${topology.canvasHeight}`}
                role="img"
                aria-label="Observed SDN topology"
              >
                <defs>
                  <marker
                    id="topologyArrow"
                    markerWidth="7"
                    markerHeight="7"
                    refX="5"
                    refY="3.5"
                    orient="auto"
                  >
                    <path
                      d="M0,0 L7,3.5 L0,7 Z"
                      fill="rgba(0,255,204,0.65)"
                    />
                  </marker>
                  <marker
                    id="topologyAlertArrow"
                    markerWidth="7"
                    markerHeight="7"
                    refX="5"
                    refY="3.5"
                    orient="auto"
                  >
                    <path
                      d="M0,0 L7,3.5 L0,7 Z"
                      fill="rgba(255,0,85,0.8)"
                    />
                  </marker>
                </defs>

                {topology.connections.map((edge) => {
                  const from = topology.nodes.find((n) => n.id === edge.from);
                  const to = topology.nodes.find((n) => n.id === edge.to);
                  if (!from || !to) return null;

                  return (
                    <line
                      key={`${edge.from}-${edge.to}`}
                      className={`topology-link ${edge.alert ? "alert" : ""}`}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      markerEnd={
                        edge.alert
                          ? "url(#topologyAlertArrow)"
                          : "url(#topologyArrow)"
                      }
                    >
                      <animate
                        attributeName="stroke-dashoffset"
                        from="0"
                        to="-24"
                        dur="1.5s"
                        repeatCount="indefinite"
                      />
                    </line>
                  );
                })}

                {topology.nodes.map((node) => (
                  <NodeShape
                    key={node.id}
                    node={node}
                    selected={selectedNodeId}
                    onSelect={setSelectedNodeId}
                  />
                ))}
              </svg>

              <div className="topology-legend">
                <span
                  className="topology-legend-item"
                  style={{ color: "#ffcc00" }}
                >
                  <span className="topology-legend-dot" />
                  Controller
                </span>

                <span
                  className="topology-legend-item"
                  style={{ color: "#00ffcc" }}
                >
                  <span className="topology-legend-dot" />
                  Switch / Normal Source
                </span>

                <span
                  className="topology-legend-item"
                  style={{ color: "#38bdf8" }}
                >
                  <span className="topology-legend-dot" />
                  Target Host
                </span>

                <span
                  className="topology-legend-item"
                  style={{ color: "#ff0055" }}
                >
                  <span className="topology-legend-dot" />
                  Threat / Blocked IP
                </span>
              </div>
            </>
          )}
        </article>

        <aside className="topology-card topology-inspector">
          <div className="topology-card-header">
            <span className="topology-card-title">Node inspector</span>
            <span className="topology-card-meta">INS-01</span>
          </div>

          {!selectedNode ? (
            <div className="topology-empty">
              <div style={{ fontSize: 30, opacity: 0.35 }}>◎</div>
              <div>
                Click any Source IP, Target IP, Switch, or Controller node to
                inspect its live telemetry and threat details.
              </div>
            </div>
          ) : (
            <>
              <div
                className="topology-inspector-name"
                style={{
                  color: nodeColor(selectedNode),
                  textShadow: `0 0 8px ${nodeColor(selectedNode)}`,
                }}
              >
                {selectedNode.label}
              </div>

              <div className="topology-inspector-address">
                {selectedNode.address}
              </div>

              <div className="topology-inspector-row">
                <span className="topology-inspector-label">Type</span>
                <span className="topology-inspector-value">
                  {selectedNode.type.toUpperCase()}
                </span>
              </div>

              <div className="topology-inspector-row">
                <span className="topology-inspector-label">Status</span>
                <span
                  className="topology-inspector-value"
                  style={{ color: nodeColor(selectedNode) }}
                >
                  {selectedNode.status.toUpperCase()}
                </span>
              </div>

              <div className="topology-inspector-row">
                <span className="topology-inspector-label">Traffic / Events</span>
                <span className="topology-inspector-value">
                  {selectedNode.flows}
                </span>
              </div>

              <div className="topology-inspector-row">
                <span className="topology-inspector-label">Protocol</span>
                <span className="topology-inspector-value">
                  {selectedNode.protocol}
                </span>
              </div>

              {selectedNode.details
                ? Object.entries(selectedNode.details).map(([key, val]) => (
                    <div className="topology-inspector-row" key={key}>
                      <span className="topology-inspector-label">
                        {key.replace(/([A-Z])/g, " $1").toUpperCase()}
                      </span>
                      <span className="topology-inspector-value">
                        {String(val)}
                      </span>
                    </div>
                  ))
                : null}
            </>
          )}
        </aside>
      </section>

      <section className="topology-host-directory">
        <article className="topology-card">
          <div className="topology-card-header">
            <span className="topology-card-title">Observed Source IPs</span>
            <span className="topology-card-meta">
              {topology.sources.length} HOSTS
            </span>
          </div>
          {topology.sources.length === 0 ? (
            <div className="topology-empty" style={{ padding: "24px" }}>
              No source IPs observed yet.
            </div>
          ) : (
            <div className="topology-host-list">
              {topology.sources.map((src) => {
                const isAlert =
                  src.attackTypes.size > 0 || topology.blockedSet.has(src.ip);
                return (
                  <div
                    key={src.ip}
                    className="topology-host-item"
                    onClick={() => setSelectedNodeId(`src-${src.ip}`)}
                  >
                    <span style={{ color: isAlert ? "#ff0055" : "#00ffcc" }}>
                      {src.ip}
                    </span>
                    <span style={{ color: "#83958d", fontSize: "11px" }}>
                      {topology.blockedSet.has(src.ip)
                        ? "BLOCKED"
                        : src.attackTypes.size > 0
                        ? Array.from(src.attackTypes).join(", ")
                        : `${src.events} events`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="topology-card">
          <div className="topology-card-header">
            <span className="topology-card-title">Observed Target IPs</span>
            <span className="topology-card-meta">
              {topology.targets.length} HOSTS
            </span>
          </div>
          {topology.targets.length === 0 ? (
            <div className="topology-empty" style={{ padding: "24px" }}>
              No target IPs observed yet.
            </div>
          ) : (
            <div className="topology-host-list">
              {topology.targets.map((dst) => (
                <div
                  key={dst.ip}
                  className="topology-host-item"
                  onClick={() => setSelectedNodeId(`dst-${dst.ip}`)}
                >
                  <span style={{ color: "#38bdf8" }}>{dst.ip}</span>
                  <span style={{ color: "#83958d", fontSize: "11px" }}>
                    {dst.peers.size} source(s) • {dst.events} events
                  </span>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>
    </main>
  );
}

// import { useEffect, useMemo, useState } from "react";
// import { getLiveTraffic } from "../api/client";
//
// function nodeColor(node) {
//   if (node.status === "alert") {
//     return "#ff0055";
//   }
//
//   if (node.type === "controller") {
//     return "#ffcc00";
//   }
//
//   return "#00ffcc";
// }
//
// function NodeShape({ node, selected, onSelect }) {
//   const color = nodeColor(node);
//   const isSelected = selected === node.id;
//
//   return (
//     <g
//       style={{ cursor: "pointer" }}
//       onClick={() =>
//         onSelect(isSelected ? null : node.id)
//       }
//     >
//       {node.status === "alert" ? (
//         <circle
//           cx={node.x}
//           cy={node.y}
//           r="29"
//           fill="none"
//           stroke="#ff0055"
//           strokeWidth="1"
//           strokeDasharray="5 3"
//           opacity="0.7"
//         >
//           <animateTransform
//             attributeName="transform"
//             attributeType="XML"
//             type="rotate"
//             from={`0 ${node.x} ${node.y}`}
//             to={`360 ${node.x} ${node.y}`}
//             dur="4s"
//             repeatCount="indefinite"
//           />
//         </circle>
//       ) : null}
//
//       {node.type === "controller" ? (
//         <polygon
//           points={`${node.x},${node.y - 19} ${
//             node.x + 19
//           },${node.y} ${node.x},${node.y + 19} ${
//             node.x - 19
//           },${node.y}`}
//           fill="rgba(255,204,0,0.14)"
//           stroke={color}
//           strokeWidth={isSelected ? 2.5 : 1.2}
//           style={{
//             filter: `drop-shadow(0 0 ${
//               isSelected ? 10 : 4
//             }px ${color})`,
//           }}
//         />
//       ) : node.type === "device" ? (
//         <rect
//           x={node.x - 18}
//           y={node.y - 18}
//           width="36"
//           height="36"
//           fill="rgba(0,255,204,0.1)"
//           stroke={color}
//           strokeWidth={isSelected ? 2.5 : 1.2}
//           style={{
//             filter: `drop-shadow(0 0 ${
//               isSelected ? 10 : 4
//             }px ${color})`,
//           }}
//         />
//       ) : (
//         <circle
//           cx={node.x}
//           cy={node.y}
//           r="17"
//           fill={`${color}18`}
//           stroke={color}
//           strokeWidth={isSelected ? 2.5 : 1.2}
//           style={{
//             filter: `drop-shadow(0 0 ${
//               isSelected ? 10 : 4
//             }px ${color})`,
//           }}
//         />
//       )}
//
//       <text
//         x={node.x}
//         y={node.y + 34}
//         textAnchor="middle"
//         fill={color}
//         fontSize="11"
//         fontFamily="Space Grotesk, sans-serif"
//         fontWeight="700"
//       >
//         {node.label}
//       </text>
//
//       <text
//         x={node.x}
//         y={node.y + 48}
//         textAnchor="middle"
//         fill="rgba(214,228,243,0.5)"
//         fontSize="9"
//         fontFamily="monospace"
//       >
//         {node.address}
//       </text>
//     </g>
//   );
// }
//
// function buildTopology(traffic) {
//   const nodes = [
//     {
//       id: "controller",
//       label: "SDN Controller",
//       address: "localhost:9090",
//       type: "controller",
//       status: "active",
//       x: 360,
//       y: 68,
//       flows: "API",
//     },
//   ];
//
//   const connections = [];
//
//   const deviceLabel =
//     traffic?.deviceName ||
//     traffic?.deviceId ||
//     "Observed device";
//
//   nodes.push({
//     id: "device",
//     label: deviceLabel,
//     address: traffic?.deviceId || "NOT PROVIDED",
//     type: "device",
//     status: traffic?.isHighVolume ? "alert" : "active",
//     x: 360,
//     y: 210,
//     flows: traffic?.activeFlows ?? 0,
//   });
//
//   connections.push(["controller", "device"]);
//
//   if (traffic?.sourceIp) {
//     nodes.push({
//       id: "source",
//       label: "Source",
//       address: traffic.sourceIp,
//       type: "host",
//       status: traffic.isHighVolume ? "alert" : "active",
//       x: 155,
//       y: 350,
//       flows: traffic?.packetCount ?? 0,
//     });
//
//     connections.push(["source", "device"]);
//   }
//
//   if (traffic?.destinationIp) {
//     nodes.push({
//       id: "destination",
//       label: "Destination",
//       address: traffic.destinationIp,
//       type: "host",
//       status: "active",
//       x: 565,
//       y: 350,
//       flows: traffic?.packetCount ?? 0,
//     });
//
//     connections.push(["device", "destination"]);
//   }
//
//   return {
//     nodes,
//     connections,
//   };
// }
//
// export default function Topology() {
//   const [traffic, setTraffic] = useState(null);
//   const [selectedNodeId, setSelectedNodeId] = useState(null);
//   const [loading, setLoading] = useState(true);
//   const [connected, setConnected] = useState(true);
//   const [error, setError] = useState("");
//
//   async function loadTopologyData() {
//     try {
//       const data = await getLiveTraffic();
//
//       setTraffic(data);
//       setConnected(true);
//       setError("");
//     } catch (requestError) {
//       setConnected(false);
//       setError(
//         requestError?.message ||
//           "COULD NOT LOAD LIVE TOPOLOGY DATA",
//       );
//     } finally {
//       setLoading(false);
//     }
//   }
//
//   useEffect(() => {
//     loadTopologyData();
//
//     const refreshTimer = window.setInterval(() => {
//       loadTopologyData();
//     }, 5000);
//
//     return () => window.clearInterval(refreshTimer);
//   }, []);
//
//   const topology = useMemo(
//     () => buildTopology(traffic),
//     [traffic],
//   );
//
//   const selectedNode = topology.nodes.find(
//     (node) => node.id === selectedNodeId,
//   );
//
//   return (
//     <main className="topology-page">
//       <style>{`
//         .topology-page {
//           min-height: 100vh;
//           padding: 28px;
//           color: #d6e4f3;
//           background:
//             radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
//             #07151f;
//           font-family: "Space Grotesk", system-ui, sans-serif;
//           text-align: left;
//         }
//
//         .topology-page *,
//         .topology-page *::before,
//         .topology-page *::after {
//           box-sizing: border-box;
//         }
//
//         .topology-header {
//           display: flex;
//           align-items: flex-start;
//           justify-content: space-between;
//           gap: 20px;
//           margin-bottom: 24px;
//         }
//
//         .topology-title {
//           margin: 0;
//           color: #00ffcc;
//           font-size: clamp(24px, 4vw, 36px);
//           letter-spacing: 0.06em;
//           text-transform: uppercase;
//           text-shadow: 0 0 12px rgba(0,255,204,0.5);
//         }
//
//         .topology-subtitle {
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .topology-status {
//           display: flex;
//           align-items: center;
//           gap: 8px;
//           color: #b9cbc2;
//           font-family: monospace;
//           font-size: 11px;
//           text-transform: uppercase;
//         }
//
//         .topology-status-dot {
//           width: 8px;
//           height: 8px;
//           background: #ff0055;
//           box-shadow: 0 0 8px #ff0055;
//         }
//
//         .topology-status-dot.connected {
//           background: #00ffcc;
//           box-shadow: 0 0 8px #00ffcc;
//         }
//
//         .topology-layout {
//           display: grid;
//           grid-template-columns: minmax(0, 1fr) 290px;
//           gap: 20px;
//           align-items: start;
//         }
//
//         .topology-card {
//           position: relative;
//           padding: 20px;
//           background: rgba(0,10,20,0.68);
//           border: 1px solid rgba(0,255,204,0.3);
//           backdrop-filter: blur(18px);
//         }
//
//         .topology-card::before,
//         .topology-card::after {
//           position: absolute;
//           width: 13px;
//           height: 13px;
//           border-color: #00ffcc;
//           border-style: solid;
//           content: "";
//         }
//
//         .topology-card::before {
//           top: -2px;
//           left: -2px;
//           border-width: 2px 0 0 2px;
//         }
//
//         .topology-card::after {
//           right: -2px;
//           bottom: -2px;
//           border-width: 0 2px 2px 0;
//         }
//
//         .topology-card-header {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           padding-bottom: 12px;
//           border-bottom: 1px solid rgba(0,255,204,0.16);
//         }
//
//         .topology-card-title {
//           color: #00ffcc;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .topology-card-meta {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .topology-map {
//           width: 100%;
//           min-height: 430px;
//           background:
//             linear-gradient(rgba(0,255,204,0.035) 1px, transparent 1px),
//             linear-gradient(90deg, rgba(0,255,204,0.035) 1px, transparent 1px),
//             rgba(0,5,14,0.85);
//           background-size: 32px 32px;
//         }
//
//         .topology-link {
//           stroke: rgba(0,255,204,0.35);
//           stroke-width: 1.2;
//           stroke-dasharray: 7 5;
//         }
//
//         .topology-legend {
//           display: flex;
//           gap: 18px;
//           padding-top: 14px;
//           border-top: 1px solid rgba(0,255,204,0.12);
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//           flex-wrap: wrap;
//         }
//
//         .topology-legend-item {
//           display: inline-flex;
//           align-items: center;
//           gap: 6px;
//         }
//
//         .topology-legend-dot {
//           width: 8px;
//           height: 8px;
//           border: 1px solid currentColor;
//         }
//
//         .topology-inspector {
//           min-height: 430px;
//         }
//
//         .topology-inspector-name {
//           margin-bottom: 5px;
//           color: #00ffcc;
//           font-size: 20px;
//           font-weight: 700;
//           text-shadow: 0 0 8px rgba(0,255,204,0.45);
//         }
//
//         .topology-inspector-address {
//           margin-bottom: 20px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           overflow-wrap: anywhere;
//         }
//
//         .topology-inspector-row {
//           display: flex;
//           justify-content: space-between;
//           gap: 12px;
//           padding: 10px 0;
//           border-bottom: 1px solid rgba(0,255,204,0.08);
//           font-size: 12px;
//         }
//
//         .topology-inspector-label {
//           color: #83958d;
//         }
//
//         .topology-inspector-value {
//           color: #00ffcc;
//           font-family: monospace;
//           text-align: right;
//         }
//
//         .topology-empty {
//           padding: 90px 20px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 12px;
//           line-height: 1.7;
//           text-align: center;
//         }
//
//         .topology-error {
//           margin-bottom: 16px;
//           padding: 11px 13px;
//           color: #ff0055;
//           border: 1px solid rgba(255,0,85,0.5);
//           background: rgba(255,0,85,0.08);
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .topology-note {
//           margin-top: 20px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           line-height: 1.7;
//         }
//
//         @media (max-width: 900px) {
//           .topology-layout {
//             grid-template-columns: 1fr;
//           }
//
//           .topology-inspector {
//             min-height: auto;
//           }
//         }
//
//         @media (max-width: 600px) {
//           .topology-page {
//             padding: 18px 14px;
//           }
//
//           .topology-header {
//             flex-direction: column;
//           }
//
//           .topology-map {
//             min-height: 360px;
//           }
//         }
//       `}</style>
//
//       <header className="topology-header">
//         <div>
//           <h1 className="topology-title">
//             Network Topology
//           </h1>
//
//           <p className="topology-subtitle">
//             Live flow relationship map
//           </p>
//         </div>
//
//         <div className="topology-status">
//           <span
//             className={`topology-status-dot ${
//               connected ? "connected" : ""
//             }`}
//           />
//
//           {connected ? "Telemetry connected" : "Telemetry offline"}
//         </div>
//       </header>
//
//       {error ? (
//         <div className="topology-error" role="alert">
//           {error}
//         </div>
//       ) : null}
//
//       <section className="topology-layout">
//         <article className="topology-card">
//           <div className="topology-card-header">
//             <span className="topology-card-title">
//               Observed topology map
//             </span>
//
//             <span className="topology-card-meta">
//               {loading
//                 ? "LOADING"
//                 : `${topology.nodes.length} NODES`}
//             </span>
//           </div>
//
//           {loading ? (
//             <div className="topology-empty">
//               Waiting for live traffic telemetry...
//             </div>
//           ) : (
//             <>
//               <svg
//                 className="topology-map"
//                 viewBox="0 0 720 430"
//                 role="img"
//                 aria-label="Observed SDN topology"
//               >
//                 <defs>
//                   <marker
//                     id="topologyArrow"
//                     markerWidth="7"
//                     markerHeight="7"
//                     refX="5"
//                     refY="3.5"
//                     orient="auto"
//                   >
//                     <path
//                       d="M0,0 L7,3.5 L0,7 Z"
//                       fill="rgba(0,255,204,0.55)"
//                     />
//                   </marker>
//                 </defs>
//
//                 {topology.connections.map(([fromId, toId]) => {
//                   const from = topology.nodes.find(
//                     (node) => node.id === fromId,
//                   );
//
//                   const to = topology.nodes.find(
//                     (node) => node.id === toId,
//                   );
//
//                   if (!from || !to) {
//                     return null;
//                   }
//
//                   return (
//                     <line
//                       key={`${fromId}-${toId}`}
//                       className="topology-link"
//                       x1={from.x}
//                       y1={from.y}
//                       x2={to.x}
//                       y2={to.y}
//                       markerEnd="url(#topologyArrow)"
//                     >
//                       <animate
//                         attributeName="stroke-dashoffset"
//                         from="0"
//                         to="-24"
//                         dur="1.5s"
//                         repeatCount="indefinite"
//                       />
//                     </line>
//                   );
//                 })}
//
//                 {topology.nodes.map((node) => (
//                   <NodeShape
//                     key={node.id}
//                     node={node}
//                     selected={selectedNodeId}
//                     onSelect={setSelectedNodeId}
//                   />
//                 ))}
//               </svg>
//
//               <div className="topology-legend">
//                 <span
//                   className="topology-legend-item"
//                   style={{ color: "#ffcc00" }}
//                 >
//                   <span className="topology-legend-dot" />
//                   Controller
//                 </span>
//
//                 <span
//                   className="topology-legend-item"
//                   style={{ color: "#00ffcc" }}
//                 >
//                   <span className="topology-legend-dot" />
//                   Active node
//                 </span>
//
//                 <span
//                   className="topology-legend-item"
//                   style={{ color: "#ff0055" }}
//                 >
//                   <span className="topology-legend-dot" />
//                   High-volume node
//                 </span>
//               </div>
//             </>
//           )}
//         </article>
//
//         <aside className="topology-card topology-inspector">
//           <div className="topology-card-header">
//             <span className="topology-card-title">
//               Node inspector
//             </span>
//
//             <span className="topology-card-meta">
//               INS-01
//             </span>
//           </div>
//
//           {!selectedNode ? (
//             <div className="topology-empty">
//               <div style={{ fontSize: 30, opacity: 0.35 }}>
//                 ◎
//               </div>
//
//               <div>
//                 Select a node to inspect its live telemetry.
//               </div>
//             </div>
//           ) : (
//             <>
//               <div
//                 className="topology-inspector-name"
//                 style={{
//                   color: nodeColor(selectedNode),
//                   textShadow: `0 0 8px ${nodeColor(
//                     selectedNode,
//                   )}`,
//                 }}
//               >
//                 {selectedNode.label}
//               </div>
//
//               <div className="topology-inspector-address">
//                 {selectedNode.address}
//               </div>
//
//               <div className="topology-inspector-row">
//                 <span className="topology-inspector-label">
//                   Type
//                 </span>
//
//                 <span className="topology-inspector-value">
//                   {selectedNode.type.toUpperCase()}
//                 </span>
//               </div>
//
//               <div className="topology-inspector-row">
//                 <span className="topology-inspector-label">
//                   Status
//                 </span>
//
//                 <span className="topology-inspector-value">
//                   {selectedNode.status.toUpperCase()}
//                 </span>
//               </div>
//
//               <div className="topology-inspector-row">
//                 <span className="topology-inspector-label">
//                   Flows / packets
//                 </span>
//
//                 <span className="topology-inspector-value">
//                   {selectedNode.flows}
//                 </span>
//               </div>
//
//               <div className="topology-inspector-row">
//                 <span className="topology-inspector-label">
//                   Protocol
//                 </span>
//
//                 <span className="topology-inspector-value">
//                   {traffic?.protocol || "NOT PROVIDED"}
//                 </span>
//               </div>
//             </>
//           )}
//         </aside>
//       </section>
//
//       <p className="topology-note">
//         The backend currently returns live flow telemetry, not a full
//         topology inventory. This map expands automatically when a
//         topology endpoint is added.
//       </p>
//     </main>
//   );
// }