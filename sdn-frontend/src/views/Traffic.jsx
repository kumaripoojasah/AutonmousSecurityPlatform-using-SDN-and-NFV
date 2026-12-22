import { useEffect, useMemo, useState } from "react";
import {
  agentBlock,
  getLiveTraffic,
  getTrafficFeatures,
} from "../api/client";

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatNumber(value, digits = 1) {
  return numberValue(value).toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}

function formatTime(value) {
  if (!value) {
    return "--:--:--";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleTimeString();
}

function isSuspiciousTraffic(data) {
  return Boolean(
    data?.isHighVolume ||
      numberValue(data?.packetsPerSec) > 400 ||
      numberValue(data?.topSrcShare) > 0.8 ||
      numberValue(data?.tcpFlagSynCount) > 35 ||
      numberValue(data?.synToAckRatio) > 5,
  );
}

function LineChart({ normalPoints, suspiciousPoints }) {
  const width = 760;
  const height = 220;
  const padding = 24;

  const allPoints = [
    ...normalPoints,
    ...suspiciousPoints,
    1,
  ];

  const maximum = Math.max(...allPoints);

  function getPoints(values) {
    if (values.length < 2) {
      return `${padding},${height - padding}`;
    }

    return values
      .map((value, index) => {
        const x =
          padding +
          (index / (values.length - 1)) *
            (width - padding * 2);

        const y =
          height -
          padding -
          (numberValue(value) / maximum) *
            (height - padding * 2);

        return `${x},${Math.max(padding, y)}`;
      })
      .join(" ");
  }

  const normalCoordinates = getPoints(normalPoints);
  const suspiciousCoordinates = getPoints(suspiciousPoints);

  return (
    <svg
      className="traffic-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Normal and suspicious traffic chart"
    >
      <defs>
        <linearGradient
          id="trafficNormalGradient"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop
            offset="0%"
            stopColor="#00ffcc"
            stopOpacity="0.22"
          />
          <stop
            offset="100%"
            stopColor="#00ffcc"
            stopOpacity="0"
          />
        </linearGradient>

        <linearGradient
          id="trafficSuspiciousGradient"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop
            offset="0%"
            stopColor="#ff0055"
            stopOpacity="0.22"
          />
          <stop
            offset="100%"
            stopColor="#ff0055"
            stopOpacity="0"
          />
        </linearGradient>
      </defs>

      {[0.25, 0.5, 0.75, 1].map((fraction) => {
        const y =
          height -
          padding -
          fraction * (height - padding * 2);

        return (
          <line
            key={fraction}
            x1={padding}
            y1={y}
            x2={width - padding}
            y2={y}
            stroke="rgba(0,255,204,0.1)"
          />
        );
      })}

      <polygon
        points={`${padding},${height - padding} ${normalCoordinates} ${
          width - padding
        },${height - padding}`}
        fill="url(#trafficNormalGradient)"
      />

      <polygon
        points={`${padding},${height - padding} ${suspiciousCoordinates} ${
          width - padding
        },${height - padding}`}
        fill="url(#trafficSuspiciousGradient)"
      />

      <polyline
        points={normalCoordinates}
        fill="none"
        stroke="#00ffcc"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />

      <polyline
        points={suspiciousCoordinates}
        fill="none"
        stroke="#ff0055"
        strokeWidth="2"
        strokeDasharray="6 4"
        vectorEffect="non-scaling-stroke"
      />

      <text
        x={padding}
        y="15"
        fill="#00ffcc"
        fontSize="10"
        fontFamily="monospace"
      >
        NORMAL TRAFFIC
      </text>

      <text
        x={padding + 145}
        y="15"
        fill="#ff0055"
        fontSize="10"
        fontFamily="monospace"
      >
        SUSPICIOUS TRAFFIC
      </text>

      <text
        x={padding}
        y={height - 5}
        fill="rgba(214,228,243,0.4)"
        fontSize="9"
        fontFamily="monospace"
      >
        -60s
      </text>

      <text
        x={width / 2}
        y={height - 5}
        textAnchor="middle"
        fill="rgba(214,228,243,0.4)"
        fontSize="9"
        fontFamily="monospace"
      >
        -30s
      </text>

      <text
        x={width - padding}
        y={height - 5}
        textAnchor="end"
        fill="rgba(214,228,243,0.4)"
        fontSize="9"
        fontFamily="monospace"
      >
        NOW
      </text>
    </svg>
  );
}

export default function Traffic({ role = "VIEWER" }) {
  const [trafficLogs, setTrafficLogs] = useState([]);
  const [normalPoints, setNormalPoints] = useState(
    Array.from({ length: 30 }, () => 0),
  );
  const [suspiciousPoints, setSuspiciousPoints] = useState(
    Array.from({ length: 30 }, () => 0),
  );

  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState("");
  const [protocolFilter, setProtocolFilter] = useState("");
  const [blockingIp, setBlockingIp] = useState("");
  const [message, setMessage] = useState("");

  const canMitigate = String(role || "").toUpperCase().includes("ADMIN") || String(role || "").toUpperCase().includes("ANALYST");

  async function loadTraffic() {
    try {
      const [liveResult, featureResult] =
        await Promise.allSettled([
          getLiveTraffic(),
          getTrafficFeatures(),
        ]);

      const liveData =
        liveResult.status === "fulfilled" && liveResult.value
          ? liveResult.value
          : {};

      const featureData =
        featureResult.status === "fulfilled" && featureResult.value
          ? featureResult.value
          : {};

      const hasLiveData =
        liveResult.status === "fulfilled" ||
        featureResult.status === "fulfilled";

      if (!hasLiveData) {
        throw new Error("TRAFFIC ENDPOINTS ARE UNAVAILABLE");
      }

      const mergedTraffic = {
        ...featureData,
        ...liveData,
      };

      const suspicious = isSuspiciousTraffic(mergedTraffic);
      const packetRate = numberValue(
        mergedTraffic.packetsPerSec ??
          mergedTraffic.packetRate ??
          mergedTraffic.forwardPacketRate,
      );

      const receivedAt = new Date().toISOString();

      const nextLog = {
        ...mergedTraffic,
        rowId: `${Date.now()}-${Math.random()}`,
        receivedAt,
        suspicious,
      };

      setTrafficLogs((current) => [
        ...current.slice(-49),
        nextLog,
      ]);

      setNormalPoints((current) => [
        ...current.slice(-29),
        suspicious ? 0 : packetRate,
      ]);

      setSuspiciousPoints((current) => [
        ...current.slice(-29),
        suspicious ? packetRate : 0,
      ]);

      setConnected(true);
      setError("");
    } catch (requestError) {
      setConnected(false);
      setError(
        requestError?.message ||
          "COULD NOT LOAD LIVE TRAFFIC TELEMETRY",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTraffic();

    const refreshTimer = window.setInterval(() => {
      loadTraffic();
    }, 3000);

    return () => window.clearInterval(refreshTimer);
  }, []);

  const latestTraffic =
    trafficLogs[trafficLogs.length - 1] || {};

  const filteredLogs = useMemo(() => {
    if (!protocolFilter) {
      return [...trafficLogs].reverse();
    }

    return trafficLogs
      .filter(
        (log) =>
          String(log.protocol || "").toUpperCase() ===
          protocolFilter,
      )
      .reverse();
  }, [trafficLogs, protocolFilter]);

  const suspiciousCount = trafficLogs.filter(
    (log) => log.suspicious,
  ).length;

  const currentPacketRate = numberValue(
    latestTraffic.packetsPerSec ??
      latestTraffic.packetRate ??
      latestTraffic.forwardPacketRate,
  );

  async function handleBlockIp(ip) {
    if (!canMitigate || !ip) {
      return;
    }

    setBlockingIp(ip);
    setMessage("");

    try {
      await agentBlock(
        ip,
        `Manual block requested from traffic monitor by ${role}.`,
        0.95,
      );

      setMessage(`${ip} BLOCK REQUEST SUBMITTED & APPLIED`);
      await loadTraffic();
    } catch (requestError) {
      setMessage(
        requestError?.message || "BLOCK REQUEST FAILED",
      );
    } finally {
      setBlockingIp("");
    }
  }

  return (
    <main className="traffic-page">
      <style>{`
        .traffic-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .traffic-page *,
        .traffic-page *::before,
        .traffic-page *::after {
          box-sizing: border-box;
        }

        .traffic-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .traffic-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .traffic-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .traffic-connection {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 11px;
          text-transform: uppercase;
        }

        .traffic-connection-dot {
          width: 8px;
          height: 8px;
          background: #ff0055;
          box-shadow: 0 0 8px #ff0055;
        }

        .traffic-connection-dot.connected {
          background: #00ffcc;
          box-shadow: 0 0 8px #00ffcc;
        }

        .traffic-summary {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .traffic-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .traffic-card::before,
        .traffic-card::after {
          position: absolute;
          width: 13px;
          height: 13px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .traffic-card::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .traffic-card::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .traffic-label {
          margin-bottom: 10px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .traffic-value {
          color: #00ffcc;
          font-size: 30px;
          font-weight: 700;
          text-shadow: 0 0 9px rgba(0,255,204,0.45);
        }

        .traffic-value.danger {
          color: #ff0055;
          text-shadow: 0 0 9px rgba(255,0,85,0.45);
        }

        .traffic-meta {
          margin-top: 9px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
        }

        .traffic-chart-card {
          margin-bottom: 20px;
        }

        .traffic-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .traffic-card-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .traffic-card-serial {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .traffic-chart {
          display: block;
          width: 100%;
          height: 230px;
        }

        .traffic-details {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 20px;
        }

        .traffic-detail {
          padding: 12px;
          background: rgba(0,255,204,0.04);
          border: 1px solid rgba(0,255,204,0.12);
        }

        .traffic-detail-label {
          display: block;
          margin-bottom: 6px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .traffic-detail-value {
          color: #d6e4f3;
          font-family: monospace;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .traffic-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }

        .traffic-select {
          min-width: 180px;
          border: 1px solid rgba(0,255,204,0.3);
          padding: 10px 12px;
          color: #d6e4f3;
          background: rgba(0,20,40,0.72);
          outline: none;
          font: inherit;
          font-size: 12px;
        }

        .traffic-hint {
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
        }

        .traffic-table-wrap {
          overflow-x: auto;
        }

        .traffic-table {
          width: 100%;
          min-width: 1080px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .traffic-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.09em;
          text-align: left;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .traffic-table td {
          padding: 13px 8px;
          color: #d6e4f3;
          border-top: 1px solid rgba(0,255,204,0.08);
          vertical-align: middle;
        }

        .traffic-table tr.suspicious-row {
          border-left: 2px solid #ff0055;
          background: rgba(255,0,85,0.045);
        }

        .traffic-table tr.normal-row {
          border-left: 2px solid rgba(0,255,204,0.25);
        }

        .traffic-ip {
          color: #00ffcc;
        }

        .traffic-status {
          display: inline-flex;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
          white-space: nowrap;
        }

        .traffic-status.normal {
          color: #00ffcc;
          border-color: #00ffcc;
        }

        .traffic-status.suspicious {
          color: #ff0055;
          border-color: #ff0055;
        }

        .traffic-action {
          border: 1px solid #ff0055;
          padding: 6px 9px;
          color: #ff0055;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 10px;
          font-weight: 700;
        }

        .traffic-action:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .traffic-error,
        .traffic-message {
          margin-bottom: 16px;
          padding: 11px 13px;
          font-family: monospace;
          font-size: 11px;
        }

        .traffic-error {
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
        }

        .traffic-message {
          color: #ffcc00;
          border: 1px solid rgba(255,204,0,0.5);
          background: rgba(255,204,0,0.08);
        }

        .traffic-empty {
          padding: 28px;
          color: #83958d;
          font-family: monospace;
          text-align: center;
        }

        @media (max-width: 950px) {
          .traffic-summary {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .traffic-details {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 600px) {
          .traffic-page {
            padding: 18px 14px;
          }

          .traffic-header {
            flex-direction: column;
          }

          .traffic-summary {
            grid-template-columns: 1fr;
          }

          .traffic-details {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <header className="traffic-header">
        <div>
          <h1 className="traffic-title">Traffic Monitor</h1>

          <p className="traffic-subtitle">
            Live SDN telemetry & 11-feature ML stream
          </p>
        </div>

        <div className="traffic-connection">
          <span
            className={`traffic-connection-dot ${
              connected ? "connected" : ""
            }`}
          />

          {connected ? "Stream connected" : "Stream disconnected"}
        </div>
      </header>

      {error ? (
        <div className="traffic-error" role="alert">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="traffic-message" role="status">
          {message}
        </div>
      ) : null}

      <section className="traffic-summary">
        <article className="traffic-card">
          <div className="traffic-label">Current packet rate</div>

          <div className="traffic-value">
            {loading ? "..." : formatNumber(currentPacketRate)}
          </div>

          <div className="traffic-meta">packets / second</div>
        </article>

        <article className="traffic-card">
          <div className="traffic-label">Suspicious samples</div>

          <div className="traffic-value danger">
            {suspiciousCount}
          </div>

          <div className="traffic-meta">
            current polling window
          </div>
        </article>

        <article className="traffic-card">
          <div className="traffic-label">SYN count</div>

          <div className="traffic-value">
            {loading
              ? "..."
              : formatNumber(latestTraffic.tcpFlagSynCount)}
          </div>

          <div className="traffic-meta">
            TCP feature telemetry
          </div>
        </article>

        <article className="traffic-card">
          <div className="traffic-label">Active flows</div>

          <div className="traffic-value">
            {loading
              ? "..."
              : formatNumber(latestTraffic.activeFlows ?? latestTraffic.uniqueSrcIpCount)}
          </div>

          <div className="traffic-meta">
            live endpoint snapshot
          </div>
        </article>
      </section>

      <section className="traffic-card traffic-chart-card">
        <div className="traffic-card-header">
          <span className="traffic-card-title">
            Normal vs suspicious packet feed
          </span>

          <span className="traffic-card-serial">
            TRAFFIC-LIVE / POLL 3S
          </span>
        </div>

        <LineChart
          normalPoints={normalPoints}
          suspiciousPoints={suspiciousPoints}
        />
      </section>

      <section className="traffic-details">
        <div className="traffic-detail">
          <span className="traffic-detail-label">Device</span>

          <span className="traffic-detail-value">
            {latestTraffic.deviceName ||
              latestTraffic.deviceId ||
              "openflow:1"}
          </span>
        </div>

        <div className="traffic-detail">
          <span className="traffic-detail-label">Protocol</span>

          <span className="traffic-detail-value">
            {latestTraffic.protocol || "TCP / IP"}
          </span>
        </div>

        <div className="traffic-detail">
          <span className="traffic-detail-label">Source IP</span>

          <span className="traffic-detail-value">
            {latestTraffic.sourceIp || "NOT PROVIDED"}
          </span>
        </div>

        <div className="traffic-detail">
          <span className="traffic-detail-label">Destination IP</span>

          <span className="traffic-detail-value">
            {latestTraffic.destinationIp || "10.0.0.100"}
          </span>
        </div>

        <div className="traffic-detail">
          <span className="traffic-detail-label">Top Src Share</span>

          <span className="traffic-detail-value">
            {latestTraffic.topSrcShare
              ? `${(numberValue(latestTraffic.topSrcShare) * 100).toFixed(1)}%`
              : "0.0%"}
          </span>
        </div>
      </section>

      <section className="traffic-card">
        <div className="traffic-card-header">
          <span className="traffic-card-title">
            Telemetry event history
          </span>

          <span className="traffic-card-serial">
            {trafficLogs.length} SAMPLES
          </span>
        </div>

        <div className="traffic-toolbar">
          <span className="traffic-hint">
            Detection status is derived from high-volume, packet rate, and SYN feature thresholds.
          </span>

          <select
            className="traffic-select"
            value={protocolFilter}
            onChange={(event) =>
              setProtocolFilter(event.target.value)
            }
          >
            <option value="">All protocols</option>

            {Array.from(
              new Set(
                trafficLogs
                  .map((log) =>
                    String(log.protocol || "").toUpperCase(),
                  )
                  .filter(Boolean),
              ),
            ).map((protocol) => (
              <option key={protocol} value={protocol}>
                {protocol}
              </option>
            ))}
          </select>
        </div>

        <div className="traffic-table-wrap">
          <table className="traffic-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Device</th>
                <th>Source → destination</th>
                <th>Packet rate</th>
                <th>SYN count</th>
                <th>Top Share</th>
                <th>Protocol</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading && trafficLogs.length === 0 ? (
                <tr>
                  <td colSpan="9">
                    <div className="traffic-empty">
                      Listening for telemetry...
                    </div>
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan="9">
                    <div className="traffic-empty">
                      No telemetry samples match the current filter.
                    </div>
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const sourceIp = log.sourceIp || "";
                  const packetRate = numberValue(
                    log.packetsPerSec ??
                      log.packetRate ??
                      log.forwardPacketRate,
                  );

                  return (
                    <tr
                      key={log.rowId}
                      className={
                        log.suspicious
                          ? "suspicious-row"
                          : "normal-row"
                      }
                    >
                      <td>{formatTime(log.receivedAt)}</td>

                      <td>{log.deviceId || "openflow:1"}</td>

                      <td>
                        <span className="traffic-ip">
                          {sourceIp || "NOT PROVIDED"}
                        </span>{" "}
                        →{" "}
                        {log.destinationIp || "10.0.0.100"}
                      </td>

                      <td>{formatNumber(packetRate)} p/s</td>

                      <td>
                        {formatNumber(log.tcpFlagSynCount)}
                      </td>

                      <td>
                        {log.topSrcShare
                          ? `${(numberValue(log.topSrcShare) * 100).toFixed(1)}%`
                          : "0.0%"}
                      </td>

                      <td>{log.protocol || "TCP"}</td>

                      <td>
                        <span
                          className={`traffic-status ${
                            log.suspicious
                              ? "suspicious"
                              : "normal"
                          }`}
                        >
                          {log.suspicious
                            ? "SUSPICIOUS"
                            : "NORMAL"}
                        </span>
                      </td>

                      <td>
                        {canMitigate && sourceIp ? (
                          <button
                            type="button"
                            className="traffic-action"
                            disabled={blockingIp === sourceIp}
                            onClick={() =>
                              handleBlockIp(sourceIp)
                            }
                          >
                            {blockingIp === sourceIp
                              ? "BLOCKING..."
                              : "BLOCK IP"}
                          </button>
                        ) : (
                          <span className="traffic-card-serial">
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
      </section>
    </main>
  );
}
// import { useEffect, useMemo, useState } from "react";
// import {
//   agentBlock,
//   getLiveTraffic,
//   getTrafficFeatures,
// } from "../api/client";
//
// function numberValue(value) {
//   const number = Number(value);
//   return Number.isFinite(number) ? number : 0;
// }
//
// function formatNumber(value, digits = 1) {
//   return numberValue(value).toLocaleString(undefined, {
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
// function isSuspiciousTraffic(data) {
//   return Boolean(
//     data?.isHighVolume ||
//       numberValue(data?.tcpFlagSynCount) > 35 ||
//       numberValue(data?.synToAckRatio) > 5,
//   );
// }
//
// function LineChart({ normalPoints, suspiciousPoints }) {
//   const width = 760;
//   const height = 220;
//   const padding = 24;
//
//   const allPoints = [
//     ...normalPoints,
//     ...suspiciousPoints,
//     1,
//   ];
//
//   const maximum = Math.max(...allPoints);
//
//   function getPoints(values) {
//     if (values.length < 2) {
//       return `${padding},${height - padding}`;
//     }
//
//     return values
//       .map((value, index) => {
//         const x =
//           padding +
//           (index / (values.length - 1)) *
//             (width - padding * 2);
//
//         const y =
//           height -
//           padding -
//           (numberValue(value) / maximum) *
//             (height - padding * 2);
//
//         return `${x},${Math.max(padding, y)}`;
//       })
//       .join(" ");
//   }
//
//   const normalCoordinates = getPoints(normalPoints);
//   const suspiciousCoordinates = getPoints(suspiciousPoints);
//
//   return (
//     <svg
//       className="traffic-chart"
//       viewBox={`0 0 ${width} ${height}`}
//       role="img"
//       aria-label="Normal and suspicious traffic chart"
//     >
//       <defs>
//         <linearGradient
//           id="trafficNormalGradient"
//           x1="0"
//           y1="0"
//           x2="0"
//           y2="1"
//         >
//           <stop
//             offset="0%"
//             stopColor="#00ffcc"
//             stopOpacity="0.22"
//           />
//           <stop
//             offset="100%"
//             stopColor="#00ffcc"
//             stopOpacity="0"
//           />
//         </linearGradient>
//
//         <linearGradient
//           id="trafficSuspiciousGradient"
//           x1="0"
//           y1="0"
//           x2="0"
//           y2="1"
//         >
//           <stop
//             offset="0%"
//             stopColor="#ff0055"
//             stopOpacity="0.22"
//           />
//           <stop
//             offset="100%"
//             stopColor="#ff0055"
//             stopOpacity="0"
//           />
//         </linearGradient>
//       </defs>
//
//       {[0.25, 0.5, 0.75, 1].map((fraction) => {
//         const y =
//           height -
//           padding -
//           fraction * (height - padding * 2);
//
//         return (
//           <line
//             key={fraction}
//             x1={padding}
//             y1={y}
//             x2={width - padding}
//             y2={y}
//             stroke="rgba(0,255,204,0.1)"
//           />
//         );
//       })}
//
//       <polygon
//         points={`${padding},${height - padding} ${normalCoordinates} ${
//           width - padding
//         },${height - padding}`}
//         fill="url(#trafficNormalGradient)"
//       />
//
//       <polygon
//         points={`${padding},${height - padding} ${suspiciousCoordinates} ${
//           width - padding
//         },${height - padding}`}
//         fill="url(#trafficSuspiciousGradient)"
//       />
//
//       <polyline
//         points={normalCoordinates}
//         fill="none"
//         stroke="#00ffcc"
//         strokeWidth="2"
//         vectorEffect="non-scaling-stroke"
//       />
//
//       <polyline
//         points={suspiciousCoordinates}
//         fill="none"
//         stroke="#ff0055"
//         strokeWidth="2"
//         strokeDasharray="6 4"
//         vectorEffect="non-scaling-stroke"
//       />
//
//       <text
//         x={padding}
//         y="15"
//         fill="#00ffcc"
//         fontSize="10"
//         fontFamily="monospace"
//       >
//         NORMAL TRAFFIC
//       </text>
//
//       <text
//         x={padding + 145}
//         y="15"
//         fill="#ff0055"
//         fontSize="10"
//         fontFamily="monospace"
//       >
//         SUSPICIOUS TRAFFIC
//       </text>
//
//       <text
//         x={padding}
//         y={height - 5}
//         fill="rgba(214,228,243,0.4)"
//         fontSize="9"
//         fontFamily="monospace"
//       >
//         -60s
//       </text>
//
//       <text
//         x={width / 2}
//         y={height - 5}
//         textAnchor="middle"
//         fill="rgba(214,228,243,0.4)"
//         fontSize="9"
//         fontFamily="monospace"
//       >
//         -30s
//       </text>
//
//       <text
//         x={width - padding}
//         y={height - 5}
//         textAnchor="end"
//         fill="rgba(214,228,243,0.4)"
//         fontSize="9"
//         fontFamily="monospace"
//       >
//         NOW
//       </text>
//     </svg>
//   );
// }
//
// export default function Traffic({ role = "VIEWER" }) {
//   const [trafficLogs, setTrafficLogs] = useState([]);
//   const [normalPoints, setNormalPoints] = useState(
//     Array.from({ length: 30 }, () => 0),
//   );
//   const [suspiciousPoints, setSuspiciousPoints] = useState(
//     Array.from({ length: 30 }, () => 0),
//   );
//
//   const [loading, setLoading] = useState(true);
//   const [connected, setConnected] = useState(true);
//   const [error, setError] = useState("");
//   const [protocolFilter, setProtocolFilter] = useState("");
//   const [blockingIp, setBlockingIp] = useState("");
//   const [message, setMessage] = useState("");
//
//   const canMitigate = role === "ADMIN" || role === "ANALYST";
//
//   async function loadTraffic() {
//     const [liveResult, featureResult] =
//       await Promise.allSettled([
//         getLiveTraffic(),
//         getTrafficFeatures(),
//       ]);
//
//     const liveData =
//       liveResult.status === "fulfilled"
//         ? liveResult.value
//         : {};
//
//     const featureData =
//       featureResult.status === "fulfilled"
//         ? featureResult.value
//         : {};
//
//     const hasLiveData =
//       liveResult.status === "fulfilled" ||
//       featureResult.status === "fulfilled";
//
//     if (!hasLiveData) {
//       throw new Error("TRAFFIC ENDPOINTS ARE UNAVAILABLE");
//     }
//
//     const mergedTraffic = {
//       ...featureData,
//       ...liveData,
//     };
//
//     const suspicious = isSuspiciousTraffic(mergedTraffic);
//     const packetRate = numberValue(
//       mergedTraffic.packetRate ??
//         mergedTraffic.forwardPacketRate,
//     );
//
//     const receivedAt = new Date().toISOString();
//
//     const nextLog = {
//       ...mergedTraffic,
//       rowId: `${Date.now()}-${trafficLogs.length}`,
//       receivedAt,
//       suspicious,
//     };
//
//     setTrafficLogs((current) => [
//       ...current.slice(-24),
//       nextLog,
//     ]);
//
//     setNormalPoints((current) => [
//       ...current.slice(-29),
//       suspicious ? 0 : packetRate,
//     ]);
//
//     setSuspiciousPoints((current) => [
//       ...current.slice(-29),
//       suspicious ? packetRate : 0,
//     ]);
//
//     setConnected(true);
//     setError("");
//     setLoading(false);
//   }
//
//   useEffect(() => {
//     let cancelled = false;
//
//     async function refresh() {
//       try {
//         if (!cancelled) {
//           await loadTraffic();
//         }
//       } catch (requestError) {
//         if (!cancelled) {
//           setConnected(false);
//           setLoading(false);
//           setError(
//             requestError?.message ||
//               "COULD NOT LOAD TRAFFIC DATA",
//           );
//         }
//       }
//     }
//
//     refresh();
//
//     const refreshTimer = window.setInterval(refresh, 4000);
//
//     return () => {
//       cancelled = true;
//       window.clearInterval(refreshTimer);
//     };
//   }, []);
//
//   const latestTraffic =
//     trafficLogs[trafficLogs.length - 1] || {};
//
//   const filteredLogs = useMemo(() => {
//     if (!protocolFilter) {
//       return [...trafficLogs].reverse();
//     }
//
//     return trafficLogs
//       .filter(
//         (log) =>
//           String(log.protocol || "").toUpperCase() ===
//           protocolFilter,
//       )
//       .reverse();
//   }, [trafficLogs, protocolFilter]);
//
//   const suspiciousCount = trafficLogs.filter(
//     (log) => log.suspicious,
//   ).length;
//
//   const currentPacketRate = numberValue(
//     latestTraffic.packetRate ??
//       latestTraffic.forwardPacketRate,
//   );
//
//   async function handleBlockIp(ip) {
//     if (!canMitigate || !ip) {
//       return;
//     }
//
//     setBlockingIp(ip);
//     setMessage("");
//
//     try {
//       await agentBlock(
//         ip,
//         `Manual block requested from traffic monitor by ${role}.`,
//         0.9,
//       );
//
//       setMessage(`${ip} BLOCK REQUEST SUBMITTED`);
//     } catch (requestError) {
//       setMessage(
//         requestError?.message || "BLOCK REQUEST FAILED",
//       );
//     } finally {
//       setBlockingIp("");
//     }
//   }
//
//   return (
//     <main className="traffic-page">
//       <style>{`
//         .traffic-page {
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
//         .traffic-page *,
//         .traffic-page *::before,
//         .traffic-page *::after {
//           box-sizing: border-box;
//         }
//
//         .traffic-header {
//           display: flex;
//           align-items: flex-start;
//           justify-content: space-between;
//           gap: 20px;
//           margin-bottom: 24px;
//         }
//
//         .traffic-title {
//           margin: 0;
//           color: #00ffcc;
//           font-size: clamp(24px, 4vw, 36px);
//           letter-spacing: 0.06em;
//           text-transform: uppercase;
//           text-shadow: 0 0 12px rgba(0,255,204,0.5);
//         }
//
//         .traffic-subtitle {
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .traffic-connection {
//           display: flex;
//           align-items: center;
//           gap: 8px;
//           color: #b9cbc2;
//           font-family: monospace;
//           font-size: 11px;
//           text-transform: uppercase;
//         }
//
//         .traffic-connection-dot {
//           width: 8px;
//           height: 8px;
//           background: #ff0055;
//           box-shadow: 0 0 8px #ff0055;
//         }
//
//         .traffic-connection-dot.connected {
//           background: #00ffcc;
//           box-shadow: 0 0 8px #00ffcc;
//         }
//
//         .traffic-summary {
//           display: grid;
//           grid-template-columns: repeat(4, minmax(0, 1fr));
//           gap: 16px;
//           margin-bottom: 20px;
//         }
//
//         .traffic-card {
//           position: relative;
//           padding: 20px;
//           background: rgba(0,10,20,0.68);
//           border: 1px solid rgba(0,255,204,0.3);
//           backdrop-filter: blur(18px);
//         }
//
//         .traffic-card::before,
//         .traffic-card::after {
//           position: absolute;
//           width: 13px;
//           height: 13px;
//           border-color: #00ffcc;
//           border-style: solid;
//           content: "";
//         }
//
//         .traffic-card::before {
//           top: -2px;
//           left: -2px;
//           border-width: 2px 0 0 2px;
//         }
//
//         .traffic-card::after {
//           right: -2px;
//           bottom: -2px;
//           border-width: 0 2px 2px 0;
//         }
//
//         .traffic-label {
//           margin-bottom: 10px;
//           color: #b9cbc2;
//           font-size: 11px;
//           font-weight: 700;
//           letter-spacing: 0.12em;
//           text-transform: uppercase;
//         }
//
//         .traffic-value {
//           color: #00ffcc;
//           font-size: 30px;
//           font-weight: 700;
//           text-shadow: 0 0 9px rgba(0,255,204,0.45);
//         }
//
//         .traffic-value.danger {
//           color: #ff0055;
//           text-shadow: 0 0 9px rgba(255,0,85,0.45);
//         }
//
//         .traffic-meta {
//           margin-top: 9px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .traffic-chart-card {
//           margin-bottom: 20px;
//         }
//
//         .traffic-card-header {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           padding-bottom: 12px;
//           border-bottom: 1px solid rgba(0,255,204,0.16);
//         }
//
//         .traffic-card-title {
//           color: #00ffcc;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .traffic-card-serial {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .traffic-chart {
//           display: block;
//           width: 100%;
//           height: 230px;
//         }
//
//         .traffic-details {
//           display: grid;
//           grid-template-columns: repeat(5, minmax(0, 1fr));
//           gap: 10px;
//           margin-bottom: 20px;
//         }
//
//         .traffic-detail {
//           padding: 12px;
//           background: rgba(0,255,204,0.04);
//           border: 1px solid rgba(0,255,204,0.12);
//         }
//
//         .traffic-detail-label {
//           display: block;
//           margin-bottom: 6px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .traffic-detail-value {
//           color: #d6e4f3;
//           font-family: monospace;
//           font-size: 13px;
//           overflow-wrap: anywhere;
//         }
//
//         .traffic-toolbar {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           flex-wrap: wrap;
//         }
//
//         .traffic-select {
//           min-width: 180px;
//           border: 1px solid rgba(0,255,204,0.3);
//           padding: 10px 12px;
//           color: #d6e4f3;
//           background: rgba(0,20,40,0.72);
//           outline: none;
//           font: inherit;
//           font-size: 12px;
//         }
//
//         .traffic-hint {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .traffic-table-wrap {
//           overflow-x: auto;
//         }
//
//         .traffic-table {
//           width: 100%;
//           min-width: 1080px;
//           border-collapse: collapse;
//           font-family: monospace;
//           font-size: 12px;
//         }
//
//         .traffic-table th {
//           padding: 10px 8px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.09em;
//           text-align: left;
//           text-transform: uppercase;
//           white-space: nowrap;
//         }
//
//         .traffic-table td {
//           padding: 13px 8px;
//           color: #d6e4f3;
//           border-top: 1px solid rgba(0,255,204,0.08);
//           vertical-align: middle;
//         }
//
//         .traffic-table tr.suspicious-row {
//           border-left: 2px solid #ff0055;
//           background: rgba(255,0,85,0.045);
//         }
//
//         .traffic-table tr.normal-row {
//           border-left: 2px solid rgba(0,255,204,0.25);
//         }
//
//         .traffic-ip {
//           color: #00ffcc;
//         }
//
//         .traffic-status {
//           display: inline-flex;
//           padding: 4px 8px;
//           border: 1px solid;
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.08em;
//           white-space: nowrap;
//         }
//
//         .traffic-status.normal {
//           color: #00ffcc;
//           border-color: #00ffcc;
//         }
//
//         .traffic-status.suspicious {
//           color: #ff0055;
//           border-color: #ff0055;
//         }
//
//         .traffic-action {
//           border: 1px solid #ff0055;
//           padding: 6px 9px;
//           color: #ff0055;
//           background: transparent;
//           cursor: pointer;
//           font: inherit;
//           font-size: 10px;
//           font-weight: 700;
//         }
//
//         .traffic-action:disabled {
//           opacity: 0.5;
//           cursor: not-allowed;
//         }
//
//         .traffic-error,
//         .traffic-message {
//           margin-bottom: 16px;
//           padding: 11px 13px;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .traffic-error {
//           color: #ff0055;
//           border: 1px solid rgba(255,0,85,0.5);
//           background: rgba(255,0,85,0.08);
//         }
//
//         .traffic-message {
//           color: #ffcc00;
//           border: 1px solid rgba(255,204,0,0.5);
//           background: rgba(255,204,0,0.08);
//         }
//
//         .traffic-empty {
//           padding: 28px;
//           color: #83958d;
//           font-family: monospace;
//           text-align: center;
//         }
//
//         @media (max-width: 950px) {
//           .traffic-summary {
//             grid-template-columns: repeat(2, minmax(0, 1fr));
//           }
//
//           .traffic-details {
//             grid-template-columns: repeat(2, minmax(0, 1fr));
//           }
//         }
//
//         @media (max-width: 600px) {
//           .traffic-page {
//             padding: 18px 14px;
//           }
//
//           .traffic-header {
//             flex-direction: column;
//           }
//
//           .traffic-summary {
//             grid-template-columns: 1fr;
//           }
//
//           .traffic-details {
//             grid-template-columns: 1fr;
//           }
//         }
//       `}</style>
//
//       <header className="traffic-header">
//         <div>
//           <h1 className="traffic-title">Traffic Monitor</h1>
//
//           <p className="traffic-subtitle">
//             Live SDN telemetry and ML feature stream
//           </p>
//         </div>
//
//         <div className="traffic-connection">
//           <span
//             className={`traffic-connection-dot ${
//               connected ? "connected" : ""
//             }`}
//           />
//
//           {connected ? "Stream connected" : "Stream disconnected"}
//         </div>
//       </header>
//
//       {error ? (
//         <div className="traffic-error" role="alert">
//           {error}
//         </div>
//       ) : null}
//
//       {message ? (
//         <div className="traffic-message" role="status">
//           {message}
//         </div>
//       ) : null}
//
//       <section className="traffic-summary">
//         <article className="traffic-card">
//           <div className="traffic-label">Current packet rate</div>
//
//           <div className="traffic-value">
//             {loading ? "..." : formatNumber(currentPacketRate)}
//           </div>
//
//           <div className="traffic-meta">packets / second</div>
//         </article>
//
//         <article className="traffic-card">
//           <div className="traffic-label">Suspicious samples</div>
//
//           <div className="traffic-value danger">
//             {suspiciousCount}
//           </div>
//
//           <div className="traffic-meta">
//             current polling window
//           </div>
//         </article>
//
//         <article className="traffic-card">
//           <div className="traffic-label">SYN count</div>
//
//           <div className="traffic-value">
//             {loading
//               ? "..."
//               : formatNumber(latestTraffic.tcpFlagSynCount)}
//           </div>
//
//           <div className="traffic-meta">
//             TCP feature telemetry
//           </div>
//         </article>
//
//         <article className="traffic-card">
//           <div className="traffic-label">Active flows</div>
//
//           <div className="traffic-value">
//             {loading
//               ? "..."
//               : formatNumber(latestTraffic.activeFlows)}
//           </div>
//
//           <div className="traffic-meta">
//             live endpoint snapshot
//           </div>
//         </article>
//       </section>
//
//       <section className="traffic-card traffic-chart-card">
//         <div className="traffic-card-header">
//           <span className="traffic-card-title">
//             Normal vs suspicious packet feed
//           </span>
//
//           <span className="traffic-card-serial">
//             TRAFFIC-LIVE / POLL 4S
//           </span>
//         </div>
//
//         <LineChart
//           normalPoints={normalPoints}
//           suspiciousPoints={suspiciousPoints}
//         />
//       </section>
//
//       <section className="traffic-details">
//         <div className="traffic-detail">
//           <span className="traffic-detail-label">Device</span>
//
//           <span className="traffic-detail-value">
//             {latestTraffic.deviceName ||
//               latestTraffic.deviceId ||
//               "NOT PROVIDED"}
//           </span>
//         </div>
//
//         <div className="traffic-detail">
//           <span className="traffic-detail-label">Protocol</span>
//
//           <span className="traffic-detail-value">
//             {latestTraffic.protocol || "NOT PROVIDED"}
//           </span>
//         </div>
//
//         <div className="traffic-detail">
//           <span className="traffic-detail-label">Source IP</span>
//
//           <span className="traffic-detail-value">
//             {latestTraffic.sourceIp || "NOT PROVIDED"}
//           </span>
//         </div>
//
//         <div className="traffic-detail">
//           <span className="traffic-detail-label">Destination IP</span>
//
//           <span className="traffic-detail-value">
//             {latestTraffic.destinationIp || "NOT PROVIDED"}
//           </span>
//         </div>
//
//         <div className="traffic-detail">
//           <span className="traffic-detail-label">SYN / ACK ratio</span>
//
//           <span className="traffic-detail-value">
//             {formatNumber(latestTraffic.synToAckRatio, 2)}
//           </span>
//         </div>
//       </section>
//
//       <section className="traffic-card">
//         <div className="traffic-card-header">
//           <span className="traffic-card-title">
//             Telemetry event history
//           </span>
//
//           <span className="traffic-card-serial">
//             {trafficLogs.length} SAMPLES
//           </span>
//         </div>
//
//         <div className="traffic-toolbar">
//           <span className="traffic-hint">
//             Detection status is derived from the returned high-volume,
//             SYN, and SYN/ACK fields.
//           </span>
//
//           <select
//             className="traffic-select"
//             value={protocolFilter}
//             onChange={(event) =>
//               setProtocolFilter(event.target.value)
//             }
//           >
//             <option value="">All protocols</option>
//
//             {Array.from(
//               new Set(
//                 trafficLogs
//                   .map((log) =>
//                     String(log.protocol || "").toUpperCase(),
//                   )
//                   .filter(Boolean),
//               ),
//             ).map((protocol) => (
//               <option key={protocol} value={protocol}>
//                 {protocol}
//               </option>
//             ))}
//           </select>
//         </div>
//
//         <div className="traffic-table-wrap">
//           <table className="traffic-table">
//             <thead>
//               <tr>
//                 <th>Received</th>
//                 <th>Device</th>
//                 <th>Source → destination</th>
//                 <th>Packet rate</th>
//                 <th>SYN count</th>
//                 <th>SYN / ACK</th>
//                 <th>Protocol</th>
//                 <th>Status</th>
//                 <th>Action</th>
//               </tr>
//             </thead>
//
//             <tbody>
//               {loading && trafficLogs.length === 0 ? (
//                 <tr>
//                   <td colSpan="9">
//                     <div className="traffic-empty">
//                       Listening for telemetry...
//                     </div>
//                   </td>
//                 </tr>
//               ) : filteredLogs.length === 0 ? (
//                 <tr>
//                   <td colSpan="9">
//                     <div className="traffic-empty">
//                       No telemetry samples match the current filter.
//                     </div>
//                   </td>
//                 </tr>
//               ) : (
//                 filteredLogs.map((log) => {
//                   const sourceIp = log.sourceIp || "";
//                   const packetRate = numberValue(
//                     log.packetRate ??
//                       log.forwardPacketRate,
//                   );
//
//                   return (
//                     <tr
//                       key={log.rowId}
//                       className={
//                         log.suspicious
//                           ? "suspicious-row"
//                           : "normal-row"
//                       }
//                     >
//                       <td>{formatTime(log.receivedAt)}</td>
//
//                       <td>{log.deviceId || "UNKNOWN"}</td>
//
//                       <td>
//                         <span className="traffic-ip">
//                           {sourceIp || "NOT PROVIDED"}
//                         </span>{" "}
//                         →{" "}
//                         {log.destinationIp || "NOT PROVIDED"}
//                       </td>
//
//                       <td>{formatNumber(packetRate)} p/s</td>
//
//                       <td>
//                         {formatNumber(log.tcpFlagSynCount)}
//                       </td>
//
//                       <td>
//                         {formatNumber(log.synToAckRatio, 2)}
//                       </td>
//
//                       <td>{log.protocol || "UNKNOWN"}</td>
//
//                       <td>
//                         <span
//                           className={`traffic-status ${
//                             log.suspicious
//                               ? "suspicious"
//                               : "normal"
//                           }`}
//                         >
//                           {log.suspicious
//                             ? "SUSPICIOUS"
//                             : "NORMAL"}
//                         </span>
//                       </td>
//
//                       <td>
//                         {canMitigate && sourceIp && log.suspicious ? (
//                           <button
//                             type="button"
//                             className="traffic-action"
//                             disabled={blockingIp === sourceIp}
//                             onClick={() =>
//                               handleBlockIp(sourceIp)
//                             }
//                           >
//                             {blockingIp === sourceIp
//                               ? "BLOCKING..."
//                               : "BLOCK IP"}
//                           </button>
//                         ) : (
//                           <span className="traffic-card-serial">
//                             {canMitigate ? "NO ACTION" : "VIEW ONLY"}
//                           </span>
//                         )}
//                       </td>
//                     </tr>
//                   );
//                 })
//               )}
//             </tbody>
//           </table>
//         </div>
//       </section>
//     </main>
//   );
// }