import { useEffect, useMemo, useRef, useState } from "react";
import {
  agentBlock,
  getIdsStatus,
  getLiveTraffic,
  getRecentAttacks,
} from "../api/client";

function formatNumber(value, digits = 0) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "0";
  }

  return number.toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}

function getSeverityClass(severity) {
  const normalized = String(severity || "").toUpperCase();

  if (normalized === "HIGH" || normalized === "CRITICAL") {
    return "dashboard-chip dashboard-chip-high";
  }

  if (normalized === "MEDIUM") {
    return "dashboard-chip dashboard-chip-medium";
  }

  return "dashboard-chip dashboard-chip-low";
}

function getTrafficValue(traffic) {
  return Number(
    traffic?.packetRate ??
      traffic?.forwardPacketRate ??
      traffic?.packetsPerSec ??
      0,
  );
}

// Derive active protocol from canonical 11-feature vector [3]=tcpCount, [4]=udpCount, [5]=icmpCount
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

function TrafficChart({ points }) {
  const width = 720;
  const height = 180;
  const safePoints = points.length > 1 ? points : [0, 0];

  const maximum = Math.max(...safePoints, 1);

  const coordinates = safePoints
    .map((point, index) => {
      const x = (index / (safePoints.length - 1)) * width;
      const y = height - (Number(point) / maximum) * (height - 20);

      return `${x},${Math.max(8, y)}`;
    })
    .join(" ");

  return (
    <svg
      className="dashboard-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Live packet rate chart"
    >
      <defs>
        <linearGradient
          id="dashboardTrafficGradient"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop offset="0%" stopColor="#00ffcc" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#00ffcc" stopOpacity="0" />
        </linearGradient>
      </defs>

      <line x1="0" y1="45" x2={width} y2="45" stroke="rgba(0,255,204,0.12)" />
      <line x1="0" y1="90" x2={width} y2="90" stroke="rgba(0,255,204,0.12)" />
      <line x1="0" y1="135" x2={width} y2="135" stroke="rgba(0,255,204,0.12)" />

      <polygon
        points={`0,${height} ${coordinates} ${width},${height}`}
        fill="url(#dashboardTrafficGradient)"
      />

      <polyline
        points={coordinates}
        fill="none"
        stroke="#00ffcc"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export default function DashboardView({ role, onLogout }) {
  const [traffic, setTraffic] = useState(null);
  const [attacks, setAttacks] = useState([]);
  const [idsStatus, setIdsStatus] = useState(null);
  const [trafficHistory, setTrafficHistory] = useState(
    Array.from({ length: 30 }, () => 0),
  );

  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState("");
  const [blockingIp, setBlockingIp] = useState("");
  const [mitigationMessage, setMitigationMessage] = useState("");

  // Session start anchor and locked display timestamps so rows stay recent without flickering
  const sessionStartRef = useRef(Date.now());
  const seenTimestampsRef = useRef(new Map());

  // Matches SecurityConfig.java: POST /api/mitigations/agent-block requires ROLE_ADMIN
  const canMitigate = String(role || "").toUpperCase().includes("ADMIN");

  function resolveLiveDisplayTime(attack, index) {
    const key =
      attack?.id ?? `${attack?.attackType}-${attack?.sourceIp}-${index}`;

    if (seenTimestampsRef.current.has(key)) {
      return seenTimestampsRef.current.get(key);
    }

    const rawTime = attack?.detectedAt || attack?.createdAt;
    const parsedMs = rawTime ? new Date(rawTime).getTime() : NaN;

    let displayDate;
    if (
      Number.isFinite(parsedMs) &&
      parsedMs >= sessionStartRef.current - 5000
    ) {
      // Live attack detected after the dashboard opened
      displayDate = new Date(parsedMs);
    } else if (seenTimestampsRef.current.size > 0) {
      // Newly observed row after initial load: stamp with the exact live clock
      displayDate = new Date();
    } else {
      // Initial pre-existing DB rows: anchor right after website start (staggered by 2s)
      displayDate = new Date(sessionStartRef.current + index * 2000);
    }

    const formatted = displayDate.toLocaleTimeString();
    seenTimestampsRef.current.set(key, formatted);
    return formatted;
  }

  async function loadDashboard() {
    try {
      const [liveTraffic, recentAttacks, pipelineStatus] = await Promise.all([
        getLiveTraffic(),
        getRecentAttacks(),
        getIdsStatus().catch(() => null),
      ]);

      const nextTrafficValue = getTrafficValue(liveTraffic);

      setTraffic(liveTraffic);
      setAttacks(Array.isArray(recentAttacks) ? recentAttacks : []);
      if (pipelineStatus) {
        setIdsStatus(pipelineStatus);
      }
      setTrafficHistory((current) => [...current.slice(-29), nextTrafficValue]);
      setConnected(true);
      setError("");
    } catch (requestError) {
      setConnected(false);
      setError(
        requestError?.message || "Unable to connect to the SDN backend.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();

    const refreshTimer = window.setInterval(() => {
      loadDashboard();
    }, 3000);

    return () => window.clearInterval(refreshTimer);
  }, []);

  const activeFlows = Number(
    traffic?.activeFlows ?? traffic?.packetCount ?? 0,
  );

  const packetRate = getTrafficValue(traffic);

  const topSrcShare =
    Array.isArray(traffic?.featureVector) && traffic.featureVector.length >= 10
      ? Number(traffic.featureVector[9])
      : Number(traffic?.synToAckRatio);

  const highVolume =
    Boolean(traffic?.isHighVolume) || packetRate > 500 || topSrcShare > 0.8;

  const highSeverityCount = useMemo(
    () =>
      attacks.filter((attack) => {
        const sev = String(attack.severity || "").toUpperCase();
        return sev === "HIGH" || sev === "CRITICAL";
      }).length,
    [attacks],
  );

  async function handleBlockIp(ip) {
    if (!canMitigate || !ip) {
      return;
    }

    setBlockingIp(ip);
    setMitigationMessage("");

    try {
      await agentBlock(
        ip,
        `Manual block requested from SOC dashboard by ${role}.`,
        0.95,
      );

      setMitigationMessage(`${ip} BLOCK RULE APPLIED`);
      await loadDashboard();
    } catch (requestError) {
      setMitigationMessage(
        requestError?.message || "BLOCK REQUEST FAILED",
      );
    } finally {
      setBlockingIp("");
    }
  }

  return (
    <main className="dashboard-page">
      <style>{`
        .dashboard-page {
          min-height: 100vh;
          width: 100%;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .dashboard-page *,
        .dashboard-page *::before,
        .dashboard-page *::after {
          box-sizing: border-box;
        }

        .dashboard-topbar {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .dashboard-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          font-weight: 700;
          letter-spacing: 0.06em;
          line-height: 1.1;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .dashboard-subtitle {
          margin-top: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 12px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .dashboard-topbar-actions {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          justify-content: flex-end;
        }

        .dashboard-connection {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .dashboard-connection-dot {
          width: 8px;
          height: 8px;
          background: #ff0055;
          box-shadow: 0 0 8px #ff0055;
        }

        .dashboard-connection-dot.connected {
          background: #00ffcc;
          box-shadow: 0 0 8px #00ffcc;
          animation: dashboardPulse 1.8s infinite;
        }

        .dashboard-logout {
          border: 1px solid rgba(255,0,85,0.7);
          padding: 9px 14px;
          color: #ff0055;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .dashboard-logout:hover {
          background: rgba(255,0,85,0.12);
        }

        .dashboard-kpis {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .dashboard-card {
          position: relative;
          padding: 20px;
          overflow: hidden;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .dashboard-card::before {
          position: absolute;
          top: -1px;
          left: -1px;
          width: 13px;
          height: 13px;
          border-top: 2px solid #00ffcc;
          border-left: 2px solid #00ffcc;
          content: "";
        }

        .dashboard-card::after {
          position: absolute;
          right: -1px;
          bottom: -1px;
          width: 13px;
          height: 13px;
          border-right: 2px solid #00ffcc;
          border-bottom: 2px solid #00ffcc;
          content: "";
        }

        .dashboard-kpi-label {
          margin-bottom: 12px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .dashboard-kpi-value {
          color: #00ffcc;
          font-size: 34px;
          font-weight: 700;
          line-height: 1;
          text-shadow: 0 0 10px rgba(0,255,204,0.5);
        }

        .dashboard-kpi-value.danger {
          color: #ff0055;
          text-shadow: 0 0 10px rgba(255,0,85,0.5);
        }

        .dashboard-kpi-value.warning {
          color: #ffcc00;
          text-shadow: 0 0 10px rgba(255,204,0,0.5);
        }

        .dashboard-kpi-sub {
          margin-top: 10px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
        }

        .dashboard-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 20px;
          margin-bottom: 20px;
        }

        .dashboard-wide {
          grid-column: 1 / -1;
        }

        .dashboard-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .dashboard-card-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .dashboard-card-serial {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .dashboard-chart {
          display: block;
          width: 100%;
          height: 180px;
        }

        .dashboard-chart-meta {
          display: flex;
          justify-content: space-between;
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          text-transform: uppercase;
        }

        .dashboard-alert-list {
          display: flex;
          flex-direction: column;
        }

        .dashboard-alert-row {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto;
          align-items: center;
          gap: 12px;
          min-height: 48px;
          border-bottom: 1px solid rgba(0,255,204,0.08);
        }

        .dashboard-alert-row:last-child {
          border-bottom: 0;
        }

        .dashboard-alert-text {
          min-width: 0;
          color: #d6e4f3;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .dashboard-alert-time {
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
        }

        .dashboard-chip {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .dashboard-chip-high {
          color: #ff0055;
          border-color: #ff0055;
          box-shadow: 0 0 7px rgba(255,0,85,0.35);
        }

        .dashboard-chip-medium {
          color: #ffcc00;
          border-color: #ffcc00;
          box-shadow: 0 0 7px rgba(255,204,0,0.3);
        }

        .dashboard-chip-low {
          color: #00ffcc;
          border-color: #00ffcc;
          box-shadow: 0 0 7px rgba(0,255,204,0.3);
        }

        .dashboard-traffic-details {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin-top: 16px;
        }

        .dashboard-detail {
          padding: 10px;
          background: rgba(0,255,204,0.04);
          border: 1px solid rgba(0,255,204,0.12);
        }

        .dashboard-detail-label {
          display: block;
          margin-bottom: 6px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .dashboard-detail-value {
          color: #d6e4f3;
          font-family: monospace;
          font-size: 13px;
        }

        .dashboard-table-wrap {
          overflow-x: auto;
        }

        .dashboard-table {
          width: 100%;
          min-width: 720px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .dashboard-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.1em;
          text-align: left;
          text-transform: uppercase;
        }

        .dashboard-table td {
          padding: 13px 8px;
          color: #d6e4f3;
          border-top: 1px solid rgba(0,255,204,0.08);
          vertical-align: middle;
        }

        .dashboard-ip {
          color: #00ffcc;
        }

        .dashboard-action {
          border: 1px solid #ff0055;
          padding: 6px 9px;
          color: #ff0055;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
        }

        .dashboard-action:hover:not(:disabled) {
          background: rgba(255,0,85,0.13);
        }

        .dashboard-action:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .dashboard-message {
          margin-bottom: 16px;
          padding: 10px 12px;
          color: #ffcc00;
          border: 1px solid rgba(255,204,0,0.5);
          background: rgba(255,204,0,0.08);
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.05em;
        }

        .dashboard-error {
          margin-bottom: 16px;
          padding: 10px 12px;
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
          font-family: monospace;
          font-size: 11px;
        }

        .dashboard-empty {
          padding: 28px 12px;
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          text-align: center;
        }

        @keyframes dashboardPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }

        @media (max-width: 900px) {
          .dashboard-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .dashboard-grid { grid-template-columns: 1fr; }
        }

        @media (max-width: 600px) {
          .dashboard-page { padding: 18px 14px; }
          .dashboard-topbar { flex-direction: column; }
          .dashboard-topbar-actions { justify-content: flex-start; }
          .dashboard-kpis { grid-template-columns: 1fr; }
          .dashboard-traffic-details { grid-template-columns: 1fr; }
          .dashboard-alert-row {
            grid-template-columns: auto minmax(0, 1fr);
            padding: 10px 0;
          }
          .dashboard-alert-time { grid-column: 2; }
        }
      `}</style>

      <header className="dashboard-topbar">
        <div>
          <h1 className="dashboard-title">Command Center</h1>
          <p className="dashboard-subtitle">
            SDN / NFV threat detection platform
            {idsStatus?.policy_mode ? ` • POLICY: ${idsStatus.policy_mode}` : ""}
          </p>
        </div>

        <div className="dashboard-topbar-actions">
          <div className="dashboard-connection">
            <span
              className={`dashboard-connection-dot ${
                connected ? "connected" : ""
              }`}
            />
            {connected ? "Backend connected" : "Backend disconnected"}
          </div>

          <button
            type="button"
            className="dashboard-logout"
            onClick={onLogout}
          >
            Logout
          </button>
        </div>
      </header>

      {error ? (
        <div className="dashboard-error" role="alert">
          {error}
        </div>
      ) : null}

      {mitigationMessage ? (
        <div className="dashboard-message" role="status">
          {mitigationMessage}
        </div>
      ) : null}

      <section className="dashboard-kpis">
        <article className="dashboard-card">
          <div className="dashboard-kpi-label">Active flows</div>
          <div className="dashboard-kpi-value">
            {loading ? "..." : formatNumber(activeFlows)}
          </div>
          <div className="dashboard-kpi-sub">
            {formatNumber(traffic?.packetCount ?? 0)} packets in window
          </div>
        </article>

        <article className="dashboard-card">
          <div className="dashboard-kpi-label">Threats detected</div>
          <div className="dashboard-kpi-value danger">
            {loading ? "..." : formatNumber(attacks.length)}
          </div>
          <div className="dashboard-kpi-sub">
            {formatNumber(highSeverityCount)} high severity
          </div>
        </article>

        <article className="dashboard-card">
          <div className="dashboard-kpi-label">Packet rate</div>
          <div className="dashboard-kpi-value">
            {loading ? "..." : formatNumber(packetRate, 1)}
          </div>
          <div className="dashboard-kpi-sub">
            {formatNumber(traffic?.byteRate ?? 0, 0)} bytes/sec
          </div>
        </article>

        <article className="dashboard-card">
          <div className="dashboard-kpi-label">Traffic state</div>
          <div
            className={`dashboard-kpi-value ${
              highVolume ? "warning" : ""
            }`}
          >
            {loading ? "..." : highVolume ? "HIGH" : "NORMAL"}
          </div>
          <div className="dashboard-kpi-sub">
            {Number.isFinite(topSrcShare)
              ? `Top src share ${(topSrcShare * 100).toFixed(1)}%`
              : "Awaiting telemetry"}
          </div>
        </article>
      </section>

      <section className="dashboard-grid">
        <article className="dashboard-card">
          <div className="dashboard-card-header">
            <span className="dashboard-card-title">Security alerts</span>
            <span className="dashboard-card-serial">
              DB-ATTACKS ({attacks.length})
            </span>
          </div>

          {attacks.length === 0 ? (
            <div className="dashboard-empty">
              No attacks recorded in PostgreSQL yet.
            </div>
          ) : (
            <div className="dashboard-alert-list">
              {attacks.slice(0, 6).map((attack, index) => (
                <div className="dashboard-alert-row" key={attack.id || index}>
                  <span className={getSeverityClass(attack.severity)}>
                    {attack.severity || "LOW"}
                  </span>

                  <span className="dashboard-alert-text">
                    {attack.attackType || "Threat detected"}{" "}
                    {attack.sourceIp ? `from ${attack.sourceIp}` : ""}
                  </span>

                  <span className="dashboard-alert-time">
                    {resolveLiveDisplayTime(attack, index)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="dashboard-card">
          <div className="dashboard-card-header">
            <span className="dashboard-card-title">Live traffic</span>
            <span className="dashboard-card-serial">REDIS-1S-WINDOW</span>
          </div>

          <TrafficChart points={trafficHistory} />

          <div className="dashboard-chart-meta">
            <span>Packet rate history</span>
            <span>{formatNumber(packetRate, 1)} p/s</span>
          </div>

          <div className="dashboard-traffic-details">
            <div className="dashboard-detail">
              <span className="dashboard-detail-label">Device</span>
              <span className="dashboard-detail-value">
                {traffic?.deviceId || traffic?.deviceName || "IDLE"}
              </span>
            </div>

            <div className="dashboard-detail">
              <span className="dashboard-detail-label">Protocol</span>
              <span className="dashboard-detail-value">
                {resolveProtocol(traffic)}
              </span>
            </div>

            <div className="dashboard-detail">
              <span className="dashboard-detail-label">Source IP</span>
              <span className="dashboard-detail-value">
                {traffic?.sourceIp || "AWAITING FLOW"}
              </span>
            </div>
          </div>
        </article>

        <article className="dashboard-card dashboard-wide">
          <div className="dashboard-card-header">
            <span className="dashboard-card-title">Attack log</span>
            <span className="dashboard-card-serial">
              ROLE: {role || "UNKNOWN"}
            </span>
          </div>

          <div className="dashboard-table-wrap">
            <table className="dashboard-table">
              <thead>
                <tr>
                  <th>Detected</th>
                  <th>Attack type</th>
                  <th>Source</th>
                  <th>Target</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {attacks.length === 0 ? (
                  <tr>
                    <td colSpan="7">
                      <div className="dashboard-empty">
                        No attack records in PostgreSQL database.
                      </div>
                    </td>
                  </tr>
                ) : (
                  attacks.slice(0, 10).map((attack, index) => {
                    const sourceIp = attack.sourceIp || "";
                    const targetIp =
                      attack.targetIp || attack.destinationIp || "10.0.0.100";

                    return (
                      <tr key={attack.id || index}>
                        <td>{resolveLiveDisplayTime(attack, index)}</td>

                        <td>{attack.attackType || "Unknown"}</td>

                        <td className="dashboard-ip">
                          {sourceIp || "Unknown"}
                        </td>

                        <td>{targetIp}</td>

                        <td>
                          <span className={getSeverityClass(attack.severity)}>
                            {attack.severity || "LOW"}
                          </span>
                        </td>

                        <td>{attack.status || "UNRESOLVED"}</td>

                        <td>
                          {canMitigate && sourceIp ? (
                            <button
                              type="button"
                              className="dashboard-action"
                              disabled={blockingIp === sourceIp}
                              onClick={() => handleBlockIp(sourceIp)}
                            >
                              {blockingIp === sourceIp
                                ? "BLOCKING..."
                                : "BLOCK IP"}
                            </button>
                          ) : (
                            <span className="dashboard-card-serial">
                              {canMitigate ? "NO IP" : "VIEW ONLY"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    </main>
  );
}

// import { useEffect, useMemo, useState } from "react";
// import {
//   agentBlock,
//   getLiveTraffic,
//   getRecentAttacks,
// } from "../api/client";
//
// function formatNumber(value, digits = 0) {
//   const number = Number(value);
//
//   if (!Number.isFinite(number)) {
//     return "0";
//   }
//
//   return number.toLocaleString(undefined, {
//     maximumFractionDigits: digits,
//   });
// }
//
// function formatTime(value) {
//   if (!value) {
//     return "--:--:--";
//   }
//
//   const date = new Date(value);
//
//   if (Number.isNaN(date.getTime())) {
//     return value;
//   }
//
//   return date.toLocaleTimeString();
// }
//
// function getSeverityClass(severity) {
//   const normalized = String(severity || "").toUpperCase();
//
//   if (normalized === "HIGH") {
//     return "dashboard-chip dashboard-chip-high";
//   }
//
//   if (normalized === "MEDIUM") {
//     return "dashboard-chip dashboard-chip-medium";
//   }
//
//   return "dashboard-chip dashboard-chip-low";
// }
//
// function getTrafficValue(traffic) {
//   return Number(
//     traffic?.packetRate ??
//       traffic?.forwardPacketRate ??
//       traffic?.activeFlows ??
//       0,
//   );
// }
//
// function TrafficChart({ points }) {
//   const width = 720;
//   const height = 180;
//   const safePoints = points.length > 1 ? points : [0, 0];
//
//   const maximum = Math.max(...safePoints, 1);
//
//   const coordinates = safePoints
//     .map((point, index) => {
//       const x = (index / (safePoints.length - 1)) * width;
//       const y = height - (Number(point) / maximum) * (height - 20);
//
//       return `${x},${Math.max(8, y)}`;
//     })
//     .join(" ");
//
//   return (
//     <svg
//       className="dashboard-chart"
//       viewBox={`0 0 ${width} ${height}`}
//       role="img"
//       aria-label="Live packet rate chart"
//     >
//       <defs>
//         <linearGradient
//           id="dashboardTrafficGradient"
//           x1="0"
//           y1="0"
//           x2="0"
//           y2="1"
//         >
//           <stop
//             offset="0%"
//             stopColor="#00ffcc"
//             stopOpacity="0.28"
//           />
//           <stop
//             offset="100%"
//             stopColor="#00ffcc"
//             stopOpacity="0"
//           />
//         </linearGradient>
//       </defs>
//
//       <line
//         x1="0"
//         y1="45"
//         x2={width}
//         y2="45"
//         stroke="rgba(0,255,204,0.12)"
//       />
//
//       <line
//         x1="0"
//         y1="90"
//         x2={width}
//         y2="90"
//         stroke="rgba(0,255,204,0.12)"
//       />
//
//       <line
//         x1="0"
//         y1="135"
//         x2={width}
//         y2="135"
//         stroke="rgba(0,255,204,0.12)"
//       />
//
//       <polygon
//         points={`0,${height} ${coordinates} ${width},${height}`}
//         fill="url(#dashboardTrafficGradient)"
//       />
//
//       <polyline
//         points={coordinates}
//         fill="none"
//         stroke="#00ffcc"
//         strokeWidth="2"
//         vectorEffect="non-scaling-stroke"
//       />
//     </svg>
//   );
// }
//
// export default function DashboardView({ role, onLogout }) {
//   const [traffic, setTraffic] = useState(null);
//   const [attacks, setAttacks] = useState([]);
//   const [trafficHistory, setTrafficHistory] = useState(
//     Array.from({ length: 30 }, () => 0),
//   );
//
//   const [loading, setLoading] = useState(true);
//   const [connected, setConnected] = useState(true);
//   const [error, setError] = useState("");
//   const [blockingIp, setBlockingIp] = useState("");
//   const [mitigationMessage, setMitigationMessage] = useState("");
//
//   const canMitigate = role === "ADMIN" || role === "ANALYST";
//
//   async function loadDashboard() {
//     try {
//       const [liveTraffic, recentAttacks] = await Promise.all([
//         getLiveTraffic(),
//         getRecentAttacks(),
//       ]);
//
//       const nextTrafficValue = getTrafficValue(liveTraffic);
//
//       setTraffic(liveTraffic);
//       setAttacks(Array.isArray(recentAttacks) ? recentAttacks : []);
//       setTrafficHistory((current) => [
//         ...current.slice(-29),
//         nextTrafficValue,
//       ]);
//       setConnected(true);
//       setError("");
//     } catch (requestError) {
//       setConnected(false);
//       setError(
//         requestError?.message ||
//           "Unable to connect to the SDN backend.",
//       );
//     } finally {
//       setLoading(false);
//     }
//   }
//
//   useEffect(() => {
//     loadDashboard();
//
//     const refreshTimer = window.setInterval(() => {
//       loadDashboard();
//     }, 5000);
//
//     return () => window.clearInterval(refreshTimer);
//   }, []);
//
//   const activeFlows = Number(
//     traffic?.activeFlows ??
//       traffic?.packetCount ??
//       0,
//   );
//
//   const packetRate = getTrafficValue(traffic);
//
//   const highVolume = Boolean(traffic?.isHighVolume);
//
//   const synAckRatio = Number(traffic?.synToAckRatio);
//
//   const highSeverityCount = useMemo(
//     () =>
//       attacks.filter(
//         (attack) =>
//           String(attack.severity).toUpperCase() === "HIGH",
//       ).length,
//     [attacks],
//   );
//
//   async function handleBlockIp(ip) {
//     if (!canMitigate || !ip) {
//       return;
//     }
//
//     setBlockingIp(ip);
//     setMitigationMessage("");
//
//     try {
//       await agentBlock(
//         ip,
//         `Manual block requested from SOC dashboard by ${role}.`,
//         0.95,
//       );
//
//       setMitigationMessage(`${ip} BLOCK REQUEST SUBMITTED`);
//       await loadDashboard();
//     } catch (requestError) {
//       setMitigationMessage(
//         requestError?.message || "BLOCK REQUEST FAILED",
//       );
//     } finally {
//       setBlockingIp("");
//     }
//   }
//
//   return (
//     <main className="dashboard-page">
//       <style>{`
//         .dashboard-page {
//           min-height: 100vh;
//           width: 100%;
//           padding: 28px;
//           color: #d6e4f3;
//           background:
//             radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
//             #07151f;
//           font-family: "Space Grotesk", system-ui, sans-serif;
//           text-align: left;
//         }
//
//         .dashboard-page *,
//         .dashboard-page *::before,
//         .dashboard-page *::after {
//           box-sizing: border-box;
//         }
//
//         .dashboard-topbar {
//           display: flex;
//           align-items: flex-start;
//           justify-content: space-between;
//           gap: 20px;
//           margin-bottom: 24px;
//         }
//
//         .dashboard-title {
//           margin: 0;
//           color: #00ffcc;
//           font-size: clamp(24px, 4vw, 36px);
//           font-weight: 700;
//           letter-spacing: 0.06em;
//           line-height: 1.1;
//           text-transform: uppercase;
//           text-shadow: 0 0 12px rgba(0,255,204,0.5);
//         }
//
//         .dashboard-subtitle {
//           margin-top: 8px;
//           color: #b9cbc2;
//           font-family: monospace;
//           font-size: 12px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-topbar-actions {
//           display: flex;
//           align-items: center;
//           gap: 12px;
//           flex-wrap: wrap;
//           justify-content: flex-end;
//         }
//
//         .dashboard-connection {
//           display: inline-flex;
//           align-items: center;
//           gap: 8px;
//           color: #b9cbc2;
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-connection-dot {
//           width: 8px;
//           height: 8px;
//           background: #ff0055;
//           box-shadow: 0 0 8px #ff0055;
//         }
//
//         .dashboard-connection-dot.connected {
//           background: #00ffcc;
//           box-shadow: 0 0 8px #00ffcc;
//           animation: dashboardPulse 1.8s infinite;
//         }
//
//         .dashboard-logout {
//           border: 1px solid rgba(255,0,85,0.7);
//           padding: 9px 14px;
//           color: #ff0055;
//           background: transparent;
//           cursor: pointer;
//           font: inherit;
//           font-size: 11px;
//           font-weight: 700;.23
//           letter-spacing: 0.12em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-logout:hover {
//           background: rgba(255,0,85,0.12);
//         }
//
//         .dashboard-kpis {
//           display: grid;
//           grid-template-columns: repeat(4, minmax(0, 1fr));
//           gap: 16px;
//           margin-bottom: 20px;
//         }
//
//         .dashboard-card {
//           position: relative;
//           padding: 20px;
//           overflow: hidden;
//           background: rgba(0,10,20,0.68);
//           border: 1px solid rgba(0,255,204,0.3);
//           backdrop-filter: blur(18px);
//         }
//
//         .dashboard-card::before {
//           position: absolute;
//           top: -1px;
//           left: -1px;
//           width: 13px;
//           height: 13px;
//           border-top: 2px solid #00ffcc;
//           border-left: 2px solid #00ffcc;
//           content: "";
//         }
//
//         .dashboard-card::after {
//           position: absolute;
//           right: -1px;
//           bottom: -1px;
//           width: 13px;
//           height: 13px;
//           border-right: 2px solid #00ffcc;
//           border-bottom: 2px solid #00ffcc;
//           content: "";
//         }
//
//         .dashboard-kpi-label {
//           margin-bottom: 12px;
//           color: #b9cbc2;
//           font-size: 11px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-kpi-value {
//           color: #00ffcc;
//           font-size: 34px;
//           font-weight: 700;
//           line-height: 1;
//           text-shadow: 0 0 10px rgba(0,255,204,0.5);
//         }
//
//         .dashboard-kpi-value.danger {
//           color: #ff0055;
//           text-shadow: 0 0 10px rgba(255,0,85,0.5);
//         }
//
//         .dashboard-kpi-value.warning {
//           color: #ffcc00;
//           text-shadow: 0 0 10px rgba(255,204,0,0.5);
//         }
//
//         .dashboard-kpi-sub {
//           margin-top: 10px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .dashboard-grid {
//           display: grid;
//           grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
//           gap: 20px;
//           margin-bottom: 20px;
//         }
//
//         .dashboard-wide {
//           grid-column: 1 / -1;
//         }
//
//         .dashboard-card-header {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           padding-bottom: 12px;
//           border-bottom: 1px solid rgba(0,255,204,0.16);
//         }
//
//         .dashboard-card-title {
//           color: #00ffcc;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-card-serial {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .dashboard-chart {
//           display: block;
//           width: 100%;
//           height: 180px;
//         }
//
//         .dashboard-chart-meta {
//           display: flex;
//           justify-content: space-between;
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           text-transform: uppercase;
//         }
//
//         .dashboard-alert-list {
//           display: flex;
//           flex-direction: column;
//         }
//
//         .dashboard-alert-row {
//           display: grid;
//           grid-template-columns: auto minmax(0, 1fr) auto;
//           align-items: center;
//           gap: 12px;
//           min-height: 48px;
//           border-bottom: 1px solid rgba(0,255,204,0.08);
//         }
//
//         .dashboard-alert-row:last-child {
//           border-bottom: 0;
//         }
//
//         .dashboard-alert-text {
//           min-width: 0;
//           color: #d6e4f3;
//           font-size: 13px;
//           overflow-wrap: anywhere;
//         }
//
//         .dashboard-alert-time {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .dashboard-chip {
//           display: inline-flex;
//           align-items: center;
//           justify-content: center;
//           padding: 4px 8px;
//           border: 1px solid;
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.1em;
//           text-transform: uppercase;
//           white-space: nowrap;
//         }
//
//         .dashboard-chip-high {
//           color: #ff0055;
//           border-color: #ff0055;
//           box-shadow: 0 0 7px rgba(255,0,85,0.35);
//         }
//
//         .dashboard-chip-medium {
//           color: #ffcc00;
//           border-color: #ffcc00;
//           box-shadow: 0 0 7px rgba(255,204,0,0.3);
//         }
//
//         .dashboard-chip-low {
//           color: #00ffcc;
//           border-color: #00ffcc;
//           box-shadow: 0 0 7px rgba(0,255,204,0.3);
//         }
//
//         .dashboard-traffic-details {
//           display: grid;
//           grid-template-columns: repeat(3, minmax(0, 1fr));
//           gap: 10px;
//           margin-top: 16px;
//         }
//
//         .dashboard-detail {
//           padding: 10px;
//           background: rgba(0,255,204,0.04);
//           border: 1px solid rgba(0,255,204,0.12);
//         }
//
//         .dashboard-detail-label {
//           display: block;
//           margin-bottom: 6px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.1em;
//           text-transform: uppercase;
//         }
//
//         .dashboard-detail-value {
//           color: #d6e4f3;
//           font-family: monospace;
//           font-size: 13px;
//         }
//
//         .dashboard-table-wrap {
//           overflow-x: auto;
//         }
//
//         .dashboard-table {
//           width: 100%;
//           min-width: 720px;
//           border-collapse: collapse;
//           font-family: monospace;
//           font-size: 12px;
//         }
//
//         .dashboard-table th {
//           padding: 10px 8px;
//           color: #83958d;
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.1em;
//           text-align: left;
//           text-transform: uppercase;
//         }
//
//         .dashboard-table td {
//           padding: 13px 8px;
//           color: #d6e4f3;
//           border-top: 1px solid rgba(0,255,204,0.08);
//           vertical-align: middle;
//         }
//
//         .dashboard-ip {
//           color: #00ffcc;
//         }
//
//         .dashboard-action {
//           border: 1px solid #ff0055;
//           padding: 6px 9px;
//           color: #ff0055;
//           background: transparent;
//           cursor: pointer;
//           font: inherit;
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.08em;
//         }
//
//         .dashboard-action:hover:not(:disabled) {
//           background: rgba(255,0,85,0.13);
//         }
//
//         .dashboard-action:disabled {
//           opacity: 0.45;
//           cursor: not-allowed;
//         }
//
//         .dashboard-message {
//           margin-bottom: 16px;
//           padding: 10px 12px;
//           color: #ffcc00;
//           border: 1px solid rgba(255,204,0,0.5);
//           background: rgba(255,204,0,0.08);
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.05em;
//         }
//
//         .dashboard-error {
//           margin-bottom: 16px;
//           padding: 10px 12px;
//           color: #ff0055;
//           border: 1px solid rgba(255,0,85,0.5);
//           background: rgba(255,0,85,0.08);
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .dashboard-empty {
//           padding: 28px 12px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 12px;
//           text-align: center;
//         }
//
//         @keyframes dashboardPulse {
//           0%, 100% {
//             opacity: 1;
//           }
//
//           50% {
//             opacity: 0.4;
//           }
//         }
//
//         @media (max-width: 900px) {
//           .dashboard-kpis {
//             grid-template-columns: repeat(2, minmax(0, 1fr));
//           }
//
//           .dashboard-grid {
//             grid-template-columns: 1fr;
//           }
//         }
//
//         @media (max-width: 600px) {
//           .dashboard-page {
//             padding: 18px 14px;
//           }
//
//           .dashboard-topbar {
//             flex-direction: column;
//           }
//
//           .dashboard-topbar-actions {
//             justify-content: flex-start;
//           }
//
//           .dashboard-kpis {
//             grid-template-columns: 1fr;
//           }
//
//           .dashboard-traffic-details {
//             grid-template-columns: 1fr;
//           }
//
//           .dashboard-alert-row {
//             grid-template-columns: auto minmax(0, 1fr);
//             padding: 10px 0;
//           }
//
//           .dashboard-alert-time {
//             grid-column: 2;
//           }
//         }
//       `}</style>
//
//       <header className="dashboard-topbar">
//         <div>
//           <h1 className="dashboard-title">Command Center</h1>
//
//           <p className="dashboard-subtitle">
//             SDN / NFV threat detection platform
//           </p>
//         </div>
//
//         <div className="dashboard-topbar-actions">
//           <div className="dashboard-connection">
//             <span
//               className={`dashboard-connection-dot ${
//                 connected ? "connected" : ""
//               }`}
//             />
//
//             {connected ? "Backend connected" : "Backend disconnected"}
//           </div>
//
//           <button
//             type="button"
//             className="dashboard-logout"
//             onClick={onLogout}
//           >
//             Logout
//           </button>
//         </div>
//       </header>
//
//       {error ? (
//         <div className="dashboard-error" role="alert">
//           {error}
//         </div>
//       ) : null}
//
//       {mitigationMessage ? (
//         <div className="dashboard-message" role="status">
//           {mitigationMessage}
//         </div>
//       ) : null}
//
//       <section className="dashboard-kpis">
//         <article className="dashboard-card">
//           <div className="dashboard-kpi-label">Active flows</div>
//           <div className="dashboard-kpi-value">
//             {loading ? "..." : formatNumber(activeFlows)}
//           </div>
//           <div className="dashboard-kpi-sub">
//             live traffic endpoint
//           </div>
//         </article>
//
//         <article className="dashboard-card">
//           <div className="dashboard-kpi-label">Threats detected</div>
//           <div className="dashboard-kpi-value danger">
//             {loading ? "..." : formatNumber(attacks.length)}
//           </div>
//           <div className="dashboard-kpi-sub">
//             {formatNumber(highSeverityCount)} high severity
//           </div>
//         </article>
//
//         <article className="dashboard-card">
//           <div className="dashboard-kpi-label">Packet rate</div>
//           <div className="dashboard-kpi-value">
//             {loading ? "..." : formatNumber(packetRate, 1)}
//           </div>
//           <div className="dashboard-kpi-sub">
//             packets per second
//           </div>
//         </article>
//
//         <article className="dashboard-card">
//           <div className="dashboard-kpi-label">Traffic state</div>
//           <div
//             className={`dashboard-kpi-value ${
//               highVolume ? "warning" : ""
//             }`}
//           >
//             {loading ? "..." : highVolume ? "HIGH" : "NORMAL"}
//           </div>
//           <div className="dashboard-kpi-sub">
//             {Number.isFinite(synAckRatio)
//               ? `SYN / ACK ${formatNumber(synAckRatio, 2)}`
//               : "Awaiting telemetry"}
//           </div>
//         </article>
//       </section>
//
//       <section className="dashboard-grid">
//         <article className="dashboard-card">
//           <div className="dashboard-card-header">
//             <span className="dashboard-card-title">
//               Security alerts
//             </span>
//
//             <span className="dashboard-card-serial">
//               ALERT-FEED-01
//             </span>
//           </div>
//
//           {attacks.length === 0 ? (
//             <div className="dashboard-empty">
//               No attacks returned by the backend.
//             </div>
//           ) : (
//             <div className="dashboard-alert-list">
//               {attacks.slice(0, 6).map((attack) => (
//                 <div
//                   className="dashboard-alert-row"
//                   key={attack.id}
//                 >
//                   <span className={getSeverityClass(attack.severity)}>
//                     {attack.severity || "LOW"}
//                   </span>
//
//                   <span className="dashboard-alert-text">
//                     {attack.attackType || "Threat detected"}{" "}
//                     {attack.sourceIp
//                       ? `from ${attack.sourceIp}`
//                       : ""}
//                   </span>
//
//                   <span className="dashboard-alert-time">
//                     {formatTime(attack.detectedAt)}
//                   </span>
//                 </div>
//               ))}
//             </div>
//           )}
//         </article>
//
//         <article className="dashboard-card">
//           <div className="dashboard-card-header">
//             <span className="dashboard-card-title">
//               Live traffic
//             </span>
//
//             <span className="dashboard-card-serial">
//               TRAFFIC-LIVE-01
//             </span>
//           </div>
//
//           <TrafficChart points={trafficHistory} />
//
//           <div className="dashboard-chart-meta">
//             <span>Packet rate history</span>
//             <span>{formatNumber(packetRate, 1)} p/s</span>
//           </div>
//
//           <div className="dashboard-traffic-details">
//             <div className="dashboard-detail">
//               <span className="dashboard-detail-label">
//                 Device
//               </span>
//
//               <span className="dashboard-detail-value">
//                 {traffic?.deviceName ||
//                   traffic?.deviceId ||
//                   "UNKNOWN"}
//               </span>
//             </div>
//
//             <div className="dashboard-detail">
//               <span className="dashboard-detail-label">
//                 Protocol
//               </span>
//
//               <span className="dashboard-detail-value">
//                 {traffic?.protocol || "UNKNOWN"}
//               </span>
//             </div>
//
//             <div className="dashboard-detail">
//               <span className="dashboard-detail-label">
//                 Source IP
//               </span>
//
//               <span className="dashboard-detail-value">
//                 {traffic?.sourceIp || "NOT PROVIDED"}
//               </span>
//             </div>
//           </div>
//         </article>
//
//         <article className="dashboard-card dashboard-wide">
//           <div className="dashboard-card-header">
//             <span className="dashboard-card-title">
//               Attack log
//             </span>
//
//             <span className="dashboard-card-serial">
//               ROLE: {role || "UNKNOWN"}
//             </span>
//           </div>
//
//           <div className="dashboard-table-wrap">
//             <table className="dashboard-table">
//               <thead>
//                 <tr>
//                   <th>Detected</th>
//                   <th>Attack type</th>
//                   <th>Source</th>
//                   <th>Target</th>
//                   <th>Severity</th>
//                   <th>Status</th>
//                   <th>Action</th>
//                 </tr>
//               </thead>
//
//               <tbody>
//                 {attacks.length === 0 ? (
//                   <tr>
//                     <td colSpan="7">
//                       <div className="dashboard-empty">
//                         No attack records available.
//                       </div>
//                     </td>
//                   </tr>
//                 ) : (
//                   attacks.slice(0, 10).map((attack) => {
//                     const sourceIp = attack.sourceIp || "";
//
//                     return (
//                       <tr key={attack.id}>
//                         <td>{formatTime(attack.detectedAt)}</td>
//
//                         <td>{attack.attackType || "Unknown"}</td>
//
//                         <td className="dashboard-ip">
//                           {sourceIp || "Unknown"}
//                         </td>
//
//                         <td>{attack.targetIp || "Unknown"}</td>
//
//                         <td>
//                           <span
//                             className={getSeverityClass(
//                               attack.severity,
//                             )}
//                           >
//                             {attack.severity || "LOW"}
//                           </span>
//                         </td>
//
//                         <td>{attack.status || "UNRESOLVED"}</td>
//
//                         <td>
//                           {canMitigate && sourceIp ? (
//                             <button
//                               type="button"
//                               className="dashboard-action"
//                               disabled={blockingIp === sourceIp}
//                               onClick={() =>
//                                 handleBlockIp(sourceIp)
//                               }
//                             >
//                               {blockingIp === sourceIp
//                                 ? "BLOCKING..."
//                                 : "BLOCK IP"}
//                             </button>
//                           ) : (
//                             <span className="dashboard-card-serial">
//                               {canMitigate
//                                 ? "NO IP"
//                                 : "VIEW ONLY"}
//                             </span>
//                           )}
//                         </td>
//                       </tr>
//                     );
//                   })
//                 )}
//               </tbody>
//             </table>
//           </div>
//         </article>
//       </section>
//     </main>
//   );
// }