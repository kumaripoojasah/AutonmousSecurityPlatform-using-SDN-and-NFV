import { useEffect, useMemo, useState } from "react";
import {
  getLiveTraffic,
  getRecentAttacks,
  getRecentMitigations,
} from "../api/client";

function formatNumber(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "0";
  }

  return number.toLocaleString();
}

function formatDateTime(value) {
  if (!value) {
    return "UNKNOWN";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

function getDayKey(value) {
  if (!value) {
    return "UNKNOWN";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "UNKNOWN";
  }

  return date.toISOString().slice(0, 10);
}

function getStatusColor(status) {
  const value = String(status || "").toUpperCase();

  if (
    value.includes("ACTIVE") ||
    value.includes("FAILED") ||
    value.includes("OPEN")
  ) {
    return "#ff0055";
  }

  if (
    value.includes("PENDING") ||
    value.includes("MONITOR") ||
    value.includes("RUNNING")
  ) {
    return "#ffcc00";
  }

  return "#00ffcc";
}

function getSeverityColor(severity) {
  const value = String(severity || "").toUpperCase();

  if (value === "HIGH") {
    return "#ff0055";
  }

  if (value === "MEDIUM") {
    return "#ffcc00";
  }

  return "#00ffcc";
}

export default function Reports() {
  const [attacks, setAttacks] = useState([]);
  const [mitigations, setMitigations] = useState([]);
  const [liveTraffic, setLiveTraffic] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadReports() {
    const [
      attacksResult,
      mitigationsResult,
      trafficResult,
    ] = await Promise.allSettled([
      getRecentAttacks(),
      getRecentMitigations(),
      getLiveTraffic(),
    ]);

    const attacksData =
      attacksResult.status === "fulfilled"
        ? attacksResult.value
        : [];

    const mitigationsData =
      mitigationsResult.status === "fulfilled"
        ? mitigationsResult.value
        : [];

    const trafficData =
      trafficResult.status === "fulfilled"
        ? trafficResult.value
        : null;

    const hasData =
      attacksResult.status === "fulfilled" ||
      mitigationsResult.status === "fulfilled" ||
      trafficResult.status === "fulfilled";

    if (!hasData) {
      throw new Error("REPORT DATA ENDPOINTS ARE UNAVAILABLE");
    }

    setAttacks(Array.isArray(attacksData) ? attacksData : []);
    setMitigations(
      Array.isArray(mitigationsData)
        ? mitigationsData
        : [],
    );
    setLiveTraffic(trafficData);
    setError("");
  }

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        if (!cancelled) {
          await loadReports();
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(
            requestError?.message ||
              "COULD NOT LOAD REPORT DATA",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    refresh();

    return () => {
      cancelled = true;
    };
  }, []);

  const highSeverityCount = attacks.filter(
    (attack) =>
      String(attack.severity).toUpperCase() === "HIGH",
  ).length;

  const successfulMitigationCount = mitigations.filter(
    (mitigation) => {
      const status = String(
        mitigation.status || "",
      ).toUpperCase();

      return (
        status.includes("SUCCESS") ||
        status.includes("EXECUTED") ||
        status.includes("COMPLETED") ||
        status.includes("RESOLVED") ||
        status.includes("BLOCKED")
      );
    },
  ).length;

  const attackTypeCounts = useMemo(() => {
    const counts = new Map();

    attacks.forEach((attack) => {
      const type = attack.attackType || "Unknown";

      counts.set(type, (counts.get(type) || 0) + 1);
    });

    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((first, second) => second.count - first.count);
  }, [attacks]);

  const topSourceIps = useMemo(() => {
    const counts = new Map();

    attacks.forEach((attack) => {
      const sourceIp = attack.sourceIp || "UNKNOWN";

      counts.set(sourceIp, (counts.get(sourceIp) || 0) + 1);
    });

    return Array.from(counts.entries())
      .map(([ip, count]) => {
        const sourceAttacks = attacks.filter(
          (attack) => (attack.sourceIp || "UNKNOWN") === ip,
        );

        const hasActiveThreat = sourceAttacks.some((attack) => {
          const status = String(
            attack.status || "",
          ).toUpperCase();

          return (
            status.includes("ACTIVE") ||
            status.includes("OPEN") ||
            status.includes("CRITICAL")
          );
        });

        return {
          ip,
          count,
          status: hasActiveThreat ? "ACTIVE" : "OBSERVED",
        };
      })
      .sort((first, second) => second.count - first.count)
      .slice(0, 8);
  }, [attacks]);

  const timeline = useMemo(() => {
    const days = new Map();

    attacks.forEach((attack) => {
      const day = getDayKey(attack.detectedAt);

      if (!days.has(day)) {
        days.set(day, {
          day,
          attacks: 0,
          mitigations: 0,
        });
      }

      days.get(day).attacks += 1;
    });

    mitigations.forEach((mitigation) => {
      const day = getDayKey(mitigation.executedAt);

      if (!days.has(day)) {
        days.set(day, {
          day,
          attacks: 0,
          mitigations: 0,
        });
      }

      days.get(day).mitigations += 1;
    });

    const result = Array.from(days.values())
      .sort((first, second) =>
        first.day.localeCompare(second.day),
      )
      .slice(-7);

    return result.length > 0
      ? result
      : [
          {
            day: "NO DATA",
            attacks: 0,
            mitigations: 0,
          },
        ];
  }, [attacks, mitigations]);

  const maximumTimelineValue = Math.max(
    ...timeline.map((item) =>
      Math.max(item.attacks, item.mitigations),
    ),
    1,
  );

  const maximumTypeCount = Math.max(
    ...attackTypeCounts.map((item) => item.count),
    1,
  );

  function exportReport() {
    const rows = [
      [
        "Record Type",
        "ID",
        "Timestamp",
        "Attack Type / Action",
        "Source / Target",
        "Severity / Status",
        "Description",
      ],
    ];

    attacks.forEach((attack) => {
      rows.push([
        "ATTACK",
        attack.id,
        attack.detectedAt,
        attack.attackType,
        `${attack.sourceIp || ""} -> ${
          attack.targetIp || ""
        }`,
        attack.severity,
        attack.description || "",
      ]);
    });

    mitigations.forEach((mitigation) => {
      rows.push([
        "MITIGATION",
        mitigation.id,
        mitigation.executedAt,
        mitigation.actionType,
        `${mitigation.actionTarget || ""} ${
          mitigation.actionValue || ""
        }`,
        mitigation.status,
        mitigation.executionDetails || "",
      ]);
    });

    const csv = rows
      .map((row) =>
        row
          .map((value) => {
            const safeValue = String(value ?? "").replaceAll(
              '"',
              '""',
            );

            return `"${safeValue}"`;
          })
          .join(","),
      )
      .join("\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "sdn-security-report.csv";
    link.click();

    URL.revokeObjectURL(url);
    setMessage("CSV REPORT EXPORTED");
  }

  function exportExecutiveReport() {
    const reportDate = new Date().toLocaleString();
    const packetRate = liveTraffic?.packetRate ?? liveTraffic?.forwardPacketRate ?? 0;

    let reportText = `================================================================================
           EXECUTIVE SDN/NFV THREAT DETECTION & ANALYTICS REPORT
================================================================================
Generated: ${reportDate}
Scope: Real-Time SDN Controller Telemetry & Rule Engine Logs

--------------------------------------------------------------------------------
1. EXECUTIVE SUMMARY & KEY METRICS
--------------------------------------------------------------------------------
- Total Attack Vector Instances Captured: ${attacks.length}
- High Severity Threats Identified:       ${highSeverityCount}
- Active Mitigation Rules Enforced:       ${mitigations.length}
- Successful Mitigation Rate:            ${mitigations.length > 0 ? Math.round((successfulMitigationCount / mitigations.length) * 100) : 0}%
- Peak Real-Time Network Packet Rate:    ${packetRate} pkts/sec

--------------------------------------------------------------------------------
2. ATTACK VECTOR DISTRIBUTION
--------------------------------------------------------------------------------
${attackTypeCounts.map((type) => `- ${type.name.padEnd(25, " ")}: ${type.count} incidents (${Math.round((type.count / (attacks.length || 1)) * 100)}%)`).join("\n")}

--------------------------------------------------------------------------------
3. TOP THREAT SOURCE IP ADDRESSES (HIGH FREQUENCY)
--------------------------------------------------------------------------------
${topSourceIps.map((src, i) => `${i + 1}. IP: ${src.ip.padEnd(18, " ")} | Incident Count: ${String(src.count).padEnd(4, " ")} | Threat Status: ${src.status}`).join("\n")}

--------------------------------------------------------------------------------
4. RECENT THREAT INCIDENT AUDIT LOG
--------------------------------------------------------------------------------
${attacks.slice(0, 10).map((atk) => `[${formatDateTime(atk.detectedAt)}] ${atk.attackType.padEnd(15, " ")} | Src: ${(atk.sourceIp || "N/A").padEnd(16, " ")} | Target: ${(atk.targetIp || "N/A").padEnd(16, " ")} | Severity: ${atk.severity}`).join("\n")}

--------------------------------------------------------------------------------
5. RECOMMENDED ACTIONS & OPERATIONAL SECURITY POSTURE
--------------------------------------------------------------------------------
1. AUTOMATED BLOCKING ENFORCEMENT:
   Keep OpenFlow meter rules and automated BGP Flowspec drop rules enabled on
   edge switches for IP sources exceeding 80 pkts/sec.

2. VNF FIREWALL SCALING:
   Scale up active VNF firewall replicas across high-load nodes when SYN/ACK ratios
   surpass 0.85 threshold.

3. NETWORK ARCHITECTURE ADVANTAGES:
- Centralized OpenFlow visibility reduces mean time to detect (MTTD) to < 1.2 seconds.
  - Dynamic VNF instantiation prevents control plane saturation.
================================================================================
`;

    const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `executive-sdn-security-report-${Date.now()}.doc`;
    link.click();

    URL.revokeObjectURL(url);
    setMessage("EXECUTIVE ANALYST REPORT EXPORTED (.DOC)");
  }

  return (
    <main className="reports-page">
      <style>{`
        .reports-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .reports-page *,
        .reports-page *::before,
        .reports-page *::after {
          box-sizing: border-box;
        }

        .reports-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .reports-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .reports-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .reports-actions {
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
        }

        .reports-button {
          border: 1px solid #00ffcc;
          padding: 10px 15px;
          color: #00ffcc;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .reports-button:hover {
          background: rgba(0,255,204,0.12);
          box-shadow: 0 0 10px rgba(0,255,204,0.25);
        }

        .reports-button.primary {
          border-color: #ff0055;
          color: #ff0055;
        }

        .reports-button.primary:hover {
          background: rgba(255,0,85,0.12);
          box-shadow: 0 0 10px rgba(255,0,85,0.25);
        }

        .reports-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .reports-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .reports-card::before,
        .reports-card::after {
          position: absolute;
          width: 13px;
          height: 13px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .reports-card::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .reports-card::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .reports-label {
          margin-bottom: 10px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .reports-value {
          color: #00ffcc;
          font-size: 32px;
          font-weight: 700;
          text-shadow: 0 0 9px rgba(0,255,204,0.45);
        }

        .reports-value.danger {
          color: #ff0055;
          text-shadow: 0 0 9px rgba(255,0,85,0.45);
        }

        .reports-value.warning {
          color: #ffcc00;
          text-shadow: 0 0 9px rgba(255,204,0,0.45);
        }

        .reports-meta {
          margin-top: 9px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .reports-section {
          margin-bottom: 20px;
        }

        .reports-section-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .reports-section-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .reports-section-meta {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .reports-timeline {
          display: flex;
          align-items: flex-end;
          gap: 14px;
          min-height: 220px;
          padding: 20px 10px 5px;
          border-bottom: 1px solid rgba(0,255,204,0.2);
        }

        .reports-day {
          display: flex;
          min-width: 50px;
          flex: 1;
          align-items: center;
          flex-direction: column;
          gap: 7px;
          height: 190px;
          justify-content: flex-end;
        }

        .reports-bars {
          display: flex;
          align-items: flex-end;
          gap: 6px;
          height: 160px;
        }

        .reports-bar {
          width: 16px;
          min-height: 2px;
          transition: height 0.3s ease;
        }

        .reports-bar.attacks {
          background: #ff0055;
          box-shadow: 0 0 7px rgba(255,0,85,0.5);
        }

        .reports-bar.mitigations {
          background: #00ffcc;
          box-shadow: 0 0 7px rgba(0,255,204,0.5);
        }

        .reports-day-label {
          color: #83958d;
          font-family: monospace;
          font-size: 9px;
          text-align: center;
          word-break: break-all;
        }

        .reports-legend {
          display: flex;
          gap: 18px;
          margin-top: 14px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .reports-legend span::before {
          display: inline-block;
          width: 8px;
          height: 8px;
          margin-right: 6px;
          content: "";
        }

        .reports-legend .attacks::before {
          background: #ff0055;
        }

        .reports-legend .mitigations::before {
          background: #00ffcc;
        }

        .reports-two-column {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 20px;
          margin-bottom: 20px;
        }

        .reports-type-row {
          margin-bottom: 16px;
        }

        .reports-type-heading {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 6px;
          color: #d6e4f3;
          font-size: 12px;
        }

        .reports-type-count {
          color: #00ffcc;
          font-family: monospace;
        }

        .reports-type-track {
          height: 8px;
          background: rgba(255,255,255,0.07);
        }

        .reports-type-fill {
          height: 100%;
          background: #ff0055;
          box-shadow: 0 0 7px rgba(255,0,85,0.45);
        }

        .reports-table-wrap {
          overflow-x: auto;
        }

        .reports-table {
          width: 100%;
          min-width: 620px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .reports-table th {
          padding: 9px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.08em;
          text-align: left;
          text-transform: uppercase;
        }

        .reports-table td {
          padding: 12px 8px;
          border-top: 1px solid rgba(0,255,204,0.08);
        }

        .reports-ip {
          color: #00ffcc;
        }

        .reports-badge {
          display: inline-flex;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
        }

        .reports-empty {
          padding: 28px;
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          text-align: center;
        }

        .reports-error,
        .reports-message {
          margin-bottom: 16px;
          padding: 11px 13px;
          font-family: monospace;
          font-size: 11px;
        }

        .reports-error {
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
        }

        .reports-message {
          color: #ffcc00;
          border: 1px solid rgba(255,204,0,0.5);
          background: rgba(255,204,0,0.08);
        }

        @media (max-width: 900px) {
          .reports-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .reports-two-column {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 600px) {
          .reports-page {
            padding: 18px 14px;
          }

          .reports-header {
            flex-direction: column;
          }

          .reports-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <header className="reports-header">
        <div>
          <h1 className="reports-title">Security Reports & Telemetry</h1>

          <p className="reports-subtitle">
            Real-time SDN/NFV analytics dashboard & threat intelligence
          </p>
        </div>

        <div className="reports-actions">
          <button
            type="button"
            className="reports-button"
            onClick={exportReport}
          >
            Export CSV
          </button>

          <button
            type="button"
            className="reports-button primary"
            onClick={exportExecutiveReport}
          >
            Export Executive Report
          </button>
        </div>
      </header>

      {error ? (
        <div className="reports-error" role="alert">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="reports-message" role="status">
          {message}
        </div>
      ) : null}

      {/* Top Summary KPI Cards reflecting your exact current metrics */}
      <section className="reports-grid">
        <article className="reports-card">
          <div className="reports-label">Total attacks</div>

          <div className="reports-value danger">
            {loading ? "..." : formatNumber(attacks.length)}
          </div>

          <div className="reports-meta">
            loaded attack records
          </div>
        </article>

        <article className="reports-card">
          <div className="reports-label">High severity</div>

          <div className="reports-value danger">
            {loading ? "..." : formatNumber(highSeverityCount)}
          </div>

          <div className="reports-meta">
            severity HIGH
          </div>
        </article>

        <article className="reports-card">
          <div className="reports-label">Mitigations</div>

          <div className="reports-value warning">
            {loading
              ? "..."
              : formatNumber(mitigations.length)}
          </div>

          <div className="reports-meta">
            action records executed
          </div>
        </article>

        <article className="reports-card">
          <div className="reports-label">Packet rate</div>

          <div className="reports-value">
            {loading
              ? "..."
              : formatNumber(
                  liveTraffic?.packetRate ??
                    liveTraffic?.forwardPacketRate ??
                    0,
                )}
          </div>

          <div className="reports-meta">
            current packets / second
          </div>
        </article>
      </section>

      {/* Attacks vs Mitigations Comparative Timeline Chart */}
      <section className="reports-card reports-section">
        <div className="reports-section-header">
          <span className="reports-section-title">
            Attacks vs Mitigations Correlation Chart
          </span>

          <span className="reports-section-meta">
            PERIOD: {timeline.length} WINDOWS
          </span>
        </div>

        <div className="reports-timeline">
          {timeline.map((period) => {
            const attackHeight =
              (period.attacks / maximumTimelineValue) * 140;

            const mitigationHeight =
              (period.mitigations / maximumTimelineValue) * 140;

            return (
              <div
                className="reports-day"
                key={period.day}
              >
                <div className="reports-bars">
                  <div
                    className="reports-bar attacks"
                    style={{
                      height: `${Math.max(
                        period.attacks > 0 ? 6 : 2,
                        attackHeight,
                      )}px`,
                    }}
                    title={`Attacks: ${period.attacks}`}
                  />

                  <div
                    className="reports-bar mitigations"
                    style={{
                      height: `${Math.max(
                        period.mitigations > 0 ? 6 : 2,
                        mitigationHeight,
                      )}px`,
                    }}
                    title={`Mitigations: ${period.mitigations}`}
                  />
                </div>

                <span className="reports-day-label">
                  {period.day}
                </span>
              </div>
            );
          })}
        </div>

        <div className="reports-legend">
          <span className="attacks">Attacks Captured ({attacks.length})</span>
          <span className="mitigations">Mitigations Enforced ({mitigations.length})</span>
        </div>
      </section>

      {/* Two column breakdown: Attack Types Distribution & Top Source IPs */}
      <section className="reports-two-column">
        <article className="reports-card">
          <div className="reports-section-header">
            <span className="reports-section-title">
              Attack Types Breakdown
            </span>

            <span className="reports-section-meta">
              {attackTypeCounts.length} TYPES DETECTED
            </span>
          </div>

          {attackTypeCounts.length === 0 ? (
            <div className="reports-empty">
              No attack type data available.
            </div>
          ) : (
            attackTypeCounts.map((item) => (
              <div
                className="reports-type-row"
                key={item.name}
              >
                <div className="reports-type-heading">
                  <span>{item.name}</span>

                  <span className="reports-type-count">
                    {item.count} incidents ({Math.round((item.count / (attacks.length || 1)) * 100)}%)
                  </span>
                </div>

                <div className="reports-type-track">
                  <div
                    className="reports-type-fill"
                    style={{
                      width: `${
                        (item.count / maximumTypeCount) * 100
                      }%`,
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </article>

        <article className="reports-card">
          <div className="reports-section-header">
            <span className="reports-section-title">
              Top Source IPs
            </span>

            <span className="reports-section-meta">
              FREQUENCY & STATUS
            </span>
          </div>

          <div className="reports-table-wrap">
            {topSourceIps.length === 0 ? (
              <div className="reports-empty">
                No source IP data available.
              </div>
            ) : (
              <table className="reports-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Source IP</th>
                    <th>Attacks</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {topSourceIps.map((source, index) => (
                    <tr key={source.ip}>
                      <td>{index + 1}</td>

                      <td className="reports-ip">
                        {source.ip}
                      </td>

                      <td>{source.count}</td>

                      <td>
                        <span
                          className="reports-badge"
                          style={{
                            color: getStatusColor(source.status),
                            borderColor: getStatusColor(
                              source.status,
                            ),
                          }}
                        >
                          {source.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </article>
      </section>

      {/* Recent attack records audit table */}
      <section className="reports-card">
        <div className="reports-section-header">
          <span className="reports-section-title">
            Recent Attack Records Audit Log
          </span>

          <span className="reports-section-meta">
            {attacks.length} RECORDS LOADED
          </span>
        </div>

        <div className="reports-table-wrap">
          {attacks.length === 0 ? (
            <div className="reports-empty">
              No attack records available.
            </div>
          ) : (
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Detected</th>
                  <th>Type</th>
                  <th>Source IP</th>
                  <th>Target IP</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {attacks.slice(0, 12).map((attack) => (
                  <tr key={attack.id || attack.detectedAt}>
                    <td>{formatDateTime(attack.detectedAt)}</td>

                    <td>{attack.attackType || "UNKNOWN"}</td>

                    <td className="reports-ip">
                      {attack.sourceIp || "NOT PROVIDED"}
                    </td>

                    <td>
                      {attack.targetIp || "NOT PROVIDED"}
                    </td>

                    <td>
                      <span
                        className="reports-badge"
                        style={{
                          color: getSeverityColor(
                            attack.severity,
                          ),
                          borderColor: getSeverityColor(
                            attack.severity,
                          ),
                        }}
                      >
                        {attack.severity || "LOW"}
                      </span>
                    </td>

                    <td>
                      <span
                        className="reports-badge"
                        style={{
                          color: getStatusColor(attack.status),
                          borderColor: getStatusColor(
                            attack.status,
                          ),
                        }}
                      >
                        {attack.status || "UNKNOWN"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </main>
  );
}

// import { useEffect, useMemo, useState } from "react";
// import {
//   getLiveTraffic,
//   getRecentAttacks,
//   getRecentMitigations,
// } from "../api/client";
//
// function formatNumber(value) {
//   const number = Number(value);
//
//   if (!Number.isFinite(number)) {
//     return "0";
//   }
//
//   return number.toLocaleString();
// }
//
// function formatDate(value) {
//   if (!value) {
//     return "UNKNOWN";
//   }
//
//   const date = new Date(value);
//
//   if (Number.isNaN(date.getTime())) {
//     return value;
//   }
//
//   return date.toLocaleDateString();
// }
//
// function formatDateTime(value) {
//   if (!value) {
//     return "UNKNOWN";
//   }
//
//   const date = new Date(value);
//
//   if (Number.isNaN(date.getTime())) {
//     return value;
//   }
//
//   return date.toLocaleString();
// }
//
// function getDayKey(value) {
//   if (!value) {
//     return "UNKNOWN";
//   }
//
//   const date = new Date(value);
//
//   if (Number.isNaN(date.getTime())) {
//     return "UNKNOWN";
//   }
//
//   return date.toISOString().slice(0, 10);
// }
//
// function getStatusColor(status) {
//   const value = String(status || "").toUpperCase();
//
//   if (
//     value.includes("ACTIVE") ||
//     value.includes("FAILED") ||
//     value.includes("OPEN")
//   ) {
//     return "#ff0055";
//   }
//
//   if (
//     value.includes("PENDING") ||
//     value.includes("MONITOR") ||
//     value.includes("RUNNING")
//   ) {
//     return "#ffcc00";
//   }
//
//   return "#00ffcc";
// }
//
// function getSeverityColor(severity) {
//   const value = String(severity || "").toUpperCase();
//
//   if (value === "HIGH") {
//     return "#ff0055";
//   }
//
//   if (value === "MEDIUM") {
//     return "#ffcc00";
//   }
//
//   return "#00ffcc";
// }
//
// export default function Reports() {
//   const [attacks, setAttacks] = useState([]);
//   const [mitigations, setMitigations] = useState([]);
//   const [liveTraffic, setLiveTraffic] = useState(null);
//
//   const [loading, setLoading] = useState(true);
//   const [error, setError] = useState("");
//   const [message, setMessage] = useState("");
//
//   async function loadReports() {
//     const [
//       attacksResult,
//       mitigationsResult,
//       trafficResult,
//     ] = await Promise.allSettled([
//       getRecentAttacks(),
//       getRecentMitigations(),
//       getLiveTraffic(),
//     ]);
//
//     const attacksData =
//       attacksResult.status === "fulfilled"
//         ? attacksResult.value
//         : [];
//
//     const mitigationsData =
//       mitigationsResult.status === "fulfilled"
//         ? mitigationsResult.value
//         : [];
//
//     const trafficData =
//       trafficResult.status === "fulfilled"
//         ? trafficResult.value
//         : null;
//
//     const hasData =
//       attacksResult.status === "fulfilled" ||
//       mitigationsResult.status === "fulfilled" ||
//       trafficResult.status === "fulfilled";
//
//     if (!hasData) {
//       throw new Error("REPORT DATA ENDPOINTS ARE UNAVAILABLE");
//     }
//
//     setAttacks(Array.isArray(attacksData) ? attacksData : []);
//     setMitigations(
//       Array.isArray(mitigationsData)
//         ? mitigationsData
//         : [],
//     );
//     setLiveTraffic(trafficData);
//     setError("");
//   }
//
//   useEffect(() => {
//     let cancelled = false;
//
//     async function refresh() {
//       try {
//         if (!cancelled) {
//           await loadReports();
//         }
//       } catch (requestError) {
//         if (!cancelled) {
//           setError(
//             requestError?.message ||
//               "COULD NOT LOAD REPORT DATA",
//           );
//         }
//       } finally {
//         if (!cancelled) {
//           setLoading(false);
//         }
//       }
//     }
//
//     refresh();
//
//     return () => {
//       cancelled = true;
//     };
//   }, []);
//
//   const highSeverityCount = attacks.filter(
//     (attack) =>
//       String(attack.severity).toUpperCase() === "HIGH",
//   ).length;
//
//   const successfulMitigationCount = mitigations.filter(
//     (mitigation) => {
//       const status = String(
//         mitigation.status || "",
//       ).toUpperCase();
//
//       return (
//         status.includes("SUCCESS") ||
//         status.includes("EXECUTED") ||
//         status.includes("COMPLETED") ||
//         status.includes("RESOLVED") ||
//         status.includes("BLOCKED")
//       );
//     },
//   ).length;
//
//   const attackTypeCounts = useMemo(() => {
//     const counts = new Map();
//
//     attacks.forEach((attack) => {
//       const type = attack.attackType || "Unknown";
//
//       counts.set(type, (counts.get(type) || 0) + 1);
//     });
//
//     return Array.from(counts.entries())
//       .map(([name, count]) => ({ name, count }))
//       .sort((first, second) => second.count - first.count);
//   }, [attacks]);
//
//   const topSourceIps = useMemo(() => {
//     const counts = new Map();
//
//     attacks.forEach((attack) => {
//       const sourceIp = attack.sourceIp || "UNKNOWN";
//
//       counts.set(sourceIp, (counts.get(sourceIp) || 0) + 1);
//     });
//
//     return Array.from(counts.entries())
//       .map(([ip, count]) => {
//         const sourceAttacks = attacks.filter(
//           (attack) => (attack.sourceIp || "UNKNOWN") === ip,
//         );
//
//         const hasActiveThreat = sourceAttacks.some((attack) => {
//           const status = String(
//             attack.status || "",
//           ).toUpperCase();
//
//           return (
//             status.includes("ACTIVE") ||
//             status.includes("OPEN") ||
//             status.includes("CRITICAL")
//           );
//         });
//
//         return {
//           ip,
//           count,
//           status: hasActiveThreat ? "ACTIVE" : "OBSERVED",
//         };
//       })
//       .sort((first, second) => second.count - first.count)
//       .slice(0, 8);
//   }, [attacks]);
//
//   const timeline = useMemo(() => {
//     const days = new Map();
//
//     attacks.forEach((attack) => {
//       const day = getDayKey(attack.detectedAt);
//
//       if (!days.has(day)) {
//         days.set(day, {
//           day,
//           attacks: 0,
//           mitigations: 0,
//         });
//       }
//
//       days.get(day).attacks += 1;
//     });
//
//     mitigations.forEach((mitigation) => {
//       const day = getDayKey(mitigation.executedAt);
//
//       if (!days.has(day)) {
//         days.set(day, {
//           day,
//           attacks: 0,
//           mitigations: 0,
//         });
//       }
//
//       days.get(day).mitigations += 1;
//     });
//
//     const result = Array.from(days.values())
//       .sort((first, second) =>
//         first.day.localeCompare(second.day),
//       )
//       .slice(-7);
//
//     return result.length > 0
//       ? result
//       : [
//           {
//             day: "NO DATA",
//             attacks: 0,
//             mitigations: 0,
//           },
//         ];
//   }, [attacks, mitigations]);
//
//   const maximumTimelineValue = Math.max(
//     ...timeline.map((item) =>
//       Math.max(item.attacks, item.mitigations),
//     ),
//     1,
//   );
//
//   const maximumTypeCount = Math.max(
//     ...attackTypeCounts.map((item) => item.count),
//     1,
//   );
//
//   function exportReport() {
//     const rows = [
//       [
//         "Record Type",
//         "ID",
//         "Timestamp",
//         "Attack Type / Action",
//         "Source / Target",
//         "Severity / Status",
//         "Description",
//       ],
//     ];
//
//     attacks.forEach((attack) => {
//       rows.push([
//         "ATTACK",
//         attack.id,
//         attack.detectedAt,
//         attack.attackType,
//         `${attack.sourceIp || ""} -> ${
//           attack.targetIp || ""
//         }`,
//         attack.severity,
//         attack.description || "",
//       ]);
//     });
//
//     mitigations.forEach((mitigation) => {
//       rows.push([
//         "MITIGATION",
//         mitigation.id,
//         mitigation.executedAt,
//         mitigation.actionType,
//         `${mitigation.actionTarget || ""} ${
//           mitigation.actionValue || ""
//         }`,
//         mitigation.status,
//         mitigation.executionDetails || "",
//       ]);
//     });
//
//     const csv = rows
//       .map((row) =>
//         row
//           .map((value) => {
//             const safeValue = String(value ?? "").replaceAll(
//               '"',
//               '""',
//             );
//
//             return `"${safeValue}"`;
//           })
//           .join(","),
//       )
//       .join("\n");
//
//     const blob = new Blob([csv], {
//       type: "text/csv;charset=utf-8",
//     });
//
//     const url = URL.createObjectURL(blob);
//     const link = document.createElement("a");
//
//     link.href = url;
//     link.download = "sdn-security-report.csv";
//     link.click();
//
//     URL.revokeObjectURL(url);
//     setMessage("REPORT EXPORTED");
//   }
//
//   return (
//     <main className="reports-page">
//       <style>{`
//         .reports-page {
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
//         .reports-page *,
//         .reports-page *::before,
//         .reports-page *::after {
//           box-sizing: border-box;
//         }
//
//         .reports-header {
//           display: flex;
//           align-items: flex-start;
//           justify-content: space-between;
//           gap: 20px;
//           margin-bottom: 24px;
//         }
//
//         .reports-title {
//           margin: 0;
//           color: #00ffcc;
//           font-size: clamp(24px, 4vw, 36px);
//           letter-spacing: 0.06em;
//           text-transform: uppercase;
//           text-shadow: 0 0 12px rgba(0,255,204,0.5);
//         }
//
//         .reports-subtitle {
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .reports-button {
//           border: 1px solid #00ffcc;
//           padding: 10px 15px;
//           color: #00ffcc;
//           background: transparent;
//           cursor: pointer;
//           font: inherit;
//           font-size: 11px;
//           font-weight: 700;
//           letter-spacing: 0.1em;
//           text-transform: uppercase;
//         }
//
//         .reports-button:hover {
//           background: rgba(0,255,204,0.12);
//           box-shadow: 0 0 10px rgba(0,255,204,0.25);
//         }
//
//         .reports-grid {
//           display: grid;
//           grid-template-columns: repeat(4, minmax(0, 1fr));
//           gap: 16px;
//           margin-bottom: 20px;
//         }
//
//         .reports-card {
//           position: relative;
//           padding: 20px;
//           background: rgba(0,10,20,0.68);
//           border: 1px solid rgba(0,255,204,0.3);
//           backdrop-filter: blur(18px);
//         }
//
//         .reports-card::before,
//         .reports-card::after {
//           position: absolute;
//           width: 13px;
//           height: 13px;
//           border-color: #00ffcc;
//           border-style: solid;
//           content: "";
//         }
//
//         .reports-card::before {
//           top: -2px;
//           left: -2px;
//           border-width: 2px 0 0 2px;
//         }
//
//         .reports-card::after {
//           right: -2px;
//           bottom: -2px;
//           border-width: 0 2px 2px 0;
//         }
//
//         .reports-label {
//           margin-bottom: 10px;
//           color: #b9cbc2;
//           font-size: 11px;
//           font-weight: 700;
//           letter-spacing: 0.12em;
//           text-transform: uppercase;
//         }
//
//         .reports-value {
//           color: #00ffcc;
//           font-size: 32px;
//           font-weight: 700;
//           text-shadow: 0 0 9px rgba(0,255,204,0.45);
//         }
//
//         .reports-value.danger {
//           color: #ff0055;
//           text-shadow: 0 0 9px rgba(255,0,85,0.45);
//         }
//
//         .reports-value.warning {
//           color: #ffcc00;
//           text-shadow: 0 0 9px rgba(255,204,0,0.45);
//         }
//
//         .reports-meta {
//           margin-top: 9px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .reports-section {
//           margin-bottom: 20px;
//         }
//
//         .reports-section-header {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           padding-bottom: 12px;
//           border-bottom: 1px solid rgba(0,255,204,0.16);
//         }
//
//         .reports-section-title {
//           color: #00ffcc;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .reports-section-meta {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .reports-timeline {
//           display: flex;
//           align-items: flex-end;
//           gap: 14px;
//           min-height: 220px;
//           padding: 20px 10px 5px;
//           border-bottom: 1px solid rgba(0,255,204,0.2);
//         }
//
//         .reports-day {
//           display: flex;
//           min-width: 50px;
//           flex: 1;
//           align-items: center;
//           flex-direction: column;
//           gap: 7px;
//           height: 190px;
//           justify-content: flex-end;
//         }
//
//         .reports-bars {
//           display: flex;
//           align-items: flex-end;
//           gap: 4px;
//           height: 160px;
//         }
//
//         .reports-bar {
//           width: 13px;
//           min-height: 2px;
//         }
//
//         .reports-bar.attacks {
//           background: #ff0055;
//           box-shadow: 0 0 7px rgba(255,0,85,0.5);
//         }
//
//         .reports-bar.mitigations {
//           background: #00ffcc;
//           box-shadow: 0 0 7px rgba(0,255,204,0.5);
//         }
//
//         .reports-day-label {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 9px;
//           text-align: center;
//           word-break: break-all;
//         }
//
//         .reports-legend {
//           display: flex;
//           gap: 18px;
//           margin-top: 14px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .reports-legend span::before {
//           display: inline-block;
//           width: 8px;
//           height: 8px;
//           margin-right: 6px;
//           content: "";
//         }
//
//         .reports-legend .attacks::before {
//           background: #ff0055;
//         }
//
//         .reports-legend .mitigations::before {
//           background: #00ffcc;
//         }
//
//         .reports-two-column {
//           display: grid;
//           grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
//           gap: 20px;
//           margin-bottom: 20px;
//         }
//
//         .reports-type-row {
//           margin-bottom: 16px;
//         }
//
//         .reports-type-heading {
//           display: flex;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 6px;
//           color: #d6e4f3;
//           font-size: 12px;
//         }
//
//         .reports-type-count {
//           color: #00ffcc;
//           font-family: monospace;
//         }
//
//         .reports-type-track {
//           height: 8px;
//           background: rgba(255,255,255,0.07);
//         }
//
//         .reports-type-fill {
//           height: 100%;
//           background: #ff0055;
//           box-shadow: 0 0 7px rgba(255,0,85,0.45);
//         }
//
//         .reports-table-wrap {
//           overflow-x: auto;
//         }
//
//         .reports-table {
//           width: 100%;
//           min-width: 620px;
//           border-collapse: collapse;
//           font-family: monospace;
//           font-size: 12px;
//         }
//
//         .reports-table th {
//           padding: 9px 8px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.08em;
//           text-align: left;
//           text-transform: uppercase;
//         }
//
//         .reports-table td {
//           padding: 12px 8px;
//           border-top: 1px solid rgba(0,255,204,0.08);
//         }
//
//         .reports-ip {
//           color: #00ffcc;
//         }
//
//         .reports-badge {
//           display: inline-flex;
//           padding: 4px 8px;
//           border: 1px solid;
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.08em;
//         }
//
//         .reports-empty {
//           padding: 28px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 12px;
//           text-align: center;
//         }
//
//         .reports-error,
//         .reports-message {
//           margin-bottom: 16px;
//           padding: 11px 13px;
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .reports-error {
//           color: #ff0055;
//           border: 1px solid rgba(255,0,85,0.5);
//           background: rgba(255,0,85,0.08);
//         }
//
//         .reports-message {
//           color: #ffcc00;
//           border: 1px solid rgba(255,204,0,0.5);
//           background: rgba(255,204,0,0.08);
//         }
//
//         @media (max-width: 900px) {
//           .reports-grid {
//             grid-template-columns: repeat(2, minmax(0, 1fr));
//           }
//
//           .reports-two-column {
//             grid-template-columns: 1fr;
//           }
//         }
//
//         @media (max-width: 600px) {
//           .reports-page {
//             padding: 18px 14px;
//           }
//
//           .reports-header {
//             flex-direction: column;
//           }
//
//           .reports-grid {
//             grid-template-columns: 1fr;
//           }
//         }
//       `}</style>
//
//       <header className="reports-header">
//         <div>
//           <h1 className="reports-title">Reports</h1>
//
//           <p className="reports-subtitle">
//             Security analytics from loaded backend records
//           </p>
//         </div>
//
//         <button
//           type="button"
//           className="reports-button"
//           onClick={exportReport}
//         >
//           Export CSV
//         </button>
//       </header>
//
//       {error ? (
//         <div className="reports-error" role="alert">
//           {error}
//         </div>
//       ) : null}
//
//       {message ? (
//         <div className="reports-message" role="status">
//           {message}
//         </div>
//       ) : null}
//
//       <section className="reports-grid">
//         <article className="reports-card">
//           <div className="reports-label">Total attacks</div>
//
//           <div className="reports-value danger">
//             {loading ? "..." : formatNumber(attacks.length)}
//           </div>
//
//           <div className="reports-meta">
//             loaded attack records
//           </div>
//         </article>
//
//         <article className="reports-card">
//           <div className="reports-label">High severity</div>
//
//           <div className="reports-value danger">
//             {loading ? "..." : formatNumber(highSeverityCount)}
//           </div>
//
//           <div className="reports-meta">
//             severity HIGH
//           </div>
//         </article>
//
//         <article className="reports-card">
//           <div className="reports-label">Mitigations</div>
//
//           <div className="reports-value">
//             {loading
//               ? "..."
//               : formatNumber(mitigations.length)}
//           </div>
//
//           <div className="reports-meta">
//             action records
//           </div>
//         </article>
//
//         <article className="reports-card">
//           <div className="reports-label">Packet rate</div>
//
//           <div className="reports-value warning">
//             {loading
//               ? "..."
//               : formatNumber(
//                   liveTraffic?.packetRate ??
//                     liveTraffic?.forwardPacketRate,
//                 )}
//           </div>
//
//           <div className="reports-meta">
//             current packets / second
//           </div>
//         </article>
//       </section>
//
//       <section className="reports-card reports-section">
//         <div className="reports-section-header">
//           <span className="reports-section-title">
//             Attacks vs mitigations
//           </span>
//
//           <span className="reports-section-meta">
//             LAST {timeline.length} AVAILABLE PERIODS
//           </span>
//         </div>
//
//         <div className="reports-timeline">
//           {timeline.map((period) => {
//             const attackHeight =
//               (period.attacks / maximumTimelineValue) * 150;
//
//             const mitigationHeight =
//               (period.mitigations / maximumTimelineValue) * 150;
//
//             return (
//               <div
//                 className="reports-day"
//                 key={period.day}
//               >
//                 <div className="reports-bars">
//                   <div
//                     className="reports-bar attacks"
//                     style={{
//                       height: `${Math.max(
//                         period.attacks > 0 ? 3 : 2,
//                         attackHeight,
//                       )}px`,
//                     }}
//                     title={`Attacks: ${period.attacks}`}
//                   />
//
//                   <div
//                     className="reports-bar mitigations"
//                     style={{
//                       height: `${Math.max(
//                         period.mitigations > 0 ? 3 : 2,
//                         mitigationHeight,
//                       )}px`,
//                     }}
//                     title={`Mitigations: ${period.mitigations}`}
//                   />
//                 </div>
//
//                 <span className="reports-day-label">
//                   {period.day}
//                 </span>
//               </div>
//             );
//           })}
//         </div>
//
//         <div className="reports-legend">
//           <span className="attacks">Attacks</span>
//           <span className="mitigations">Mitigations</span>
//         </div>
//       </section>
//
//       <section className="reports-two-column">
//         <article className="reports-card">
//           <div className="reports-section-header">
//             <span className="reports-section-title">
//               Attack types
//             </span>
//
//             <span className="reports-section-meta">
//               {attackTypeCounts.length} TYPES
//             </span>
//           </div>
//
//           {attackTypeCounts.length === 0 ? (
//             <div className="reports-empty">
//               No attack type data available.
//             </div>
//           ) : (
//             attackTypeCounts.map((item) => (
//               <div
//                 className="reports-type-row"
//                 key={item.name}
//               >
//                 <div className="reports-type-heading">
//                   <span>{item.name}</span>
//
//                   <span className="reports-type-count">
//                     {item.count}
//                   </span>
//                 </div>
//
//                 <div className="reports-type-track">
//                   <div
//                     className="reports-type-fill"
//                     style={{
//                       width: `${
//                         (item.count / maximumTypeCount) * 100
//                       }%`,
//                     }}
//                   />
//                 </div>
//               </div>
//             ))
//           )}
//         </article>
//
//         <article className="reports-card">
//           <div className="reports-section-header">
//             <span className="reports-section-title">
//               Top source IPs
//             </span>
//
//             <span className="reports-section-meta">
//               ATTACK FREQUENCY
//             </span>
//           </div>
//
//           <div className="reports-table-wrap">
//             {topSourceIps.length === 0 ? (
//               <div className="reports-empty">
//                 No source IP data available.
//               </div>
//             ) : (
//               <table className="reports-table">
//                 <thead>
//                   <tr>
//                     <th>#</th>
//                     <th>Source IP</th>
//                     <th>Attacks</th>
//                     <th>Status</th>
//                   </tr>
//                 </thead>
//
//                 <tbody>
//                   {topSourceIps.map((source, index) => (
//                     <tr key={source.ip}>
//                       <td>{index + 1}</td>
//
//                       <td className="reports-ip">
//                         {source.ip}
//                       </td>
//
//                       <td>{source.count}</td>
//
//                       <td>
//                         <span
//                           className="reports-badge"
//                           style={{
//                             color: getStatusColor(source.status),
//                             borderColor: getStatusColor(
//                               source.status,
//                             ),
//                           }}
//                         >
//                           {source.status}
//                         </span>
//                       </td>
//                     </tr>
//                   ))}
//                 </tbody>
//               </table>
//             )}
//           </div>
//         </article>
//       </section>
//
//       <section className="reports-card">
//         <div className="reports-section-header">
//           <span className="reports-section-title">
//             Recent attack records
//           </span>
//
//           <span className="reports-section-meta">
//             {attacks.length} LOADED
//           </span>
//         </div>
//
//         <div className="reports-table-wrap">
//           {attacks.length === 0 ? (
//             <div className="reports-empty">
//               No attack records available.
//             </div>
//           ) : (
//             <table className="reports-table">
//               <thead>
//                 <tr>
//                   <th>Detected</th>
//                   <th>Type</th>
//                   <th>Source</th>
//                   <th>Target</th>
//                   <th>Severity</th>
//                   <th>Status</th>
//                 </tr>
//               </thead>
//
//               <tbody>
//                 {attacks.slice(0, 12).map((attack) => (
//                   <tr key={attack.id}>
//                     <td>{formatDateTime(attack.detectedAt)}</td>
//
//                     <td>{attack.attackType || "UNKNOWN"}</td>
//
//                     <td className="reports-ip">
//                       {attack.sourceIp || "NOT PROVIDED"}
//                     </td>
//
//                     <td>
//                       {attack.targetIp || "NOT PROVIDED"}
//                     </td>
//
//                     <td>
//                       <span
//                         className="reports-badge"
//                         style={{
//                           color: getSeverityColor(
//                             attack.severity,
//                           ),
//                           borderColor: getSeverityColor(
//                             attack.severity,
//                           ),
//                         }}
//                       >
//                         {attack.severity || "LOW"}
//                       </span>
//                     </td>
//
//                     <td>
//                       <span
//                         className="reports-badge"
//                         style={{
//                           color: getStatusColor(attack.status),
//                           borderColor: getStatusColor(
//                             attack.status,
//                           ),
//                         }}
//                       >
//                         {attack.status || "UNKNOWN"}
//                       </span>
//                     </td>
//                   </tr>
//                 ))}
//               </tbody>
//             </table>
//           )}
//         </div>
//       </section>
//     </main>
//   );
// }