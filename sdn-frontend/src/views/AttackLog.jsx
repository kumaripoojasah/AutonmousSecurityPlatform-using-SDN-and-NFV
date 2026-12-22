import { useCallback, useEffect, useMemo, useState } from "react";
import {
  agentBlock,
  getAttack,
  getRecentAttacks,
} from "../api/client";

function formatTime(value) {
  if (!value) {
    return "UNKNOWN";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

function severityColor(severity) {
  const value = String(severity || "").toUpperCase();

  if (value === "CRITICAL" || value === "HIGH") {
    return "#ff0055";
  }

  if (value === "MEDIUM") {
    return "#ffcc00";
  }

  return "#00ffcc";
}

function statusColor(status) {
  const value = String(status || "").toUpperCase();

  if (
    value.includes("ACTIVE") ||
    value.includes("OPEN") ||
    value.includes("CRITICAL") ||
    value.includes("DETECTED")
  ) {
    return "#ff0055";
  }

  if (
    value.includes("MONITOR") ||
    value.includes("PENDING") ||
    value.includes("ALERT")
  ) {
    return "#ffcc00";
  }

  return "#00ffcc";
}

export default function AttackLog({ role = "ADMIN" }) {
  const [attacks, setAttacks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [sort, setSort] = useState({
    column: "detectedAt",
    direction: "desc",
  });

  const [selectedAttackId, setSelectedAttackId] = useState(null);
  const [selectedAttack, setSelectedAttack] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [blockingIp, setBlockingIp] = useState("");
  const [message, setMessage] = useState("");

  const normalizedRole = String(role || "").toUpperCase();
  const canMitigate =
    normalizedRole.includes("ADMIN") ||
    normalizedRole.includes("ANALYST");

  const loadAttacks = useCallback(async (isManual = false) => {
    if (isManual) {
      setSyncing(true);
    }

    try {
      const data = await getRecentAttacks();
      const records = Array.isArray(data) ? data : [];

      setAttacks(records);
      setLastSyncedAt(new Date());
      setError("");

      // Keep the open detail panel synchronized if the selected record updated
      setSelectedAttack((current) => {
        if (!current?.id) return current;
        const freshMatch = records.find((item) => item.id === current.id);
        return freshMatch ? { ...current, ...freshMatch } : current;
      });
    } catch (requestError) {
      setError(
        requestError?.message ||
          "COULD NOT LOAD ATTACK RECORDS FROM DATABASE",
      );
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    loadAttacks();

    const refreshTimer = window.setInterval(() => {
      loadAttacks(false);
    }, 2000);

    return () => window.clearInterval(refreshTimer);
  }, [loadAttacks]);

  async function openAttackDetails(attack) {
    setSelectedAttackId(attack.id);
    setSelectedAttack(attack);
    setDetailLoading(true);
    setMessage("");

    try {
      const detail = await getAttack(attack.id);
      setSelectedAttack(detail || attack);
    } catch {
      setSelectedAttack(attack);
    } finally {
      setDetailLoading(false);
    }
  }

  function toggleSort(column) {
    setSort((current) => ({
      column,
      direction:
        current.column === column && current.direction === "asc"
          ? "desc"
          : "asc",
    }));
  }

  const filteredAttacks = useMemo(() => {
    const query = search.trim().toLowerCase();

    const filtered = attacks.filter((attack) => {
      const searchableText = [
        attack.id,
        attack.attackType,
        attack.sourceIp,
        attack.targetIp,
        attack.status,
        attack.description,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch = !query || searchableText.includes(query);

      const matchesSeverity =
        !severityFilter ||
        String(attack.severity || "").toUpperCase() === severityFilter;

      const matchesStatus =
        !statusFilter ||
        String(attack.status || "").toUpperCase() === statusFilter;

      return matchesSearch && matchesSeverity && matchesStatus;
    });

    return filtered.sort((first, second) => {
      if (sort.column === "detectedAt") {
        const firstTs = new Date(first.detectedAt || 0).getTime();
        const secondTs = new Date(second.detectedAt || 0).getTime();
        return sort.direction === "asc"
          ? firstTs - secondTs
          : secondTs - firstTs;
      }

      const firstValue = first[sort.column] || "";
      const secondValue = second[sort.column] || "";

      const comparison = String(firstValue).localeCompare(
        String(secondValue),
        undefined,
        {
          numeric: true,
          sensitivity: "base",
        },
      );

      return sort.direction === "asc" ? comparison : comparison * -1;
    });
  }, [attacks, search, severityFilter, statusFilter, sort]);

  const highSeverityCount = attacks.filter((attack) => {
    const sev = String(attack.severity || "").toUpperCase();
    return sev === "HIGH" || sev === "CRITICAL";
  }).length;

  const activeThreatCount = attacks.filter((attack) => {
    const status = String(attack.status || "").toUpperCase();
    return (
      status.includes("ACTIVE") ||
      status.includes("OPEN") ||
      status.includes("CRITICAL") ||
      status.includes("ALERT") ||
      status.includes("DETECTED")
    );
  }).length;

  const resolvedCount = attacks.filter((attack) => {
    const status = String(attack.status || "").toUpperCase();
    return (
      status.includes("RESOLVED") ||
      status.includes("MITIGATED") ||
      status.includes("BLOCKED")
    );
  }).length;

  async function handleBlockIp(ip) {
    if (!canMitigate || !ip) {
      return;
    }

    setBlockingIp(ip);
    setMessage("");

    try {
      await agentBlock(
        ip,
        `Manual block requested from attack log by ${normalizedRole}.`,
        0.95,
      );

      setMessage(`${ip} BLOCK REQUEST SUBMITTED & ENFORCED`);
      await loadAttacks(true);
    } catch (requestError) {
      setMessage(requestError?.message || "BLOCK REQUEST FAILED");
    } finally {
      setBlockingIp("");
    }
  }

  function exportCsv() {
    const header = [
      "ID",
      "Detected At",
      "Attack Type",
      "Source IP",
      "Target IP",
      "Severity",
      "Confidence",
      "Status",
      "Description",
    ];

    const rows = filteredAttacks.map((attack) => [
      attack.id,
      attack.detectedAt,
      attack.attackType,
      attack.sourceIp,
      attack.targetIp,
      attack.severity,
      attack.confidence,
      attack.status,
      attack.description,
    ]);

    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((value) => {
            const safeValue = String(value ?? "").replaceAll('"', '""');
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
    link.download = "sdn-attack-log.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  function SortIndicator({ column }) {
    if (sort.column !== column) {
      return <span className="attack-sort-muted">↕</span>;
    }

    return <span>{sort.direction === "asc" ? "↑" : "↓"}</span>;
  }

  return (
    <main className="attack-page">
      <style>{`
        .attack-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .attack-page *,
        .attack-page *::before,
        .attack-page *::after {
          box-sizing: border-box;
        }

        .attack-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 24px;
        }

        .attack-header-actions {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .attack-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .attack-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .attack-button {
          border: 1px solid #00ffcc;
          padding: 10px 16px;
          color: #00ffcc;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .attack-button:hover:not(:disabled) {
          background: rgba(0,255,204,0.12);
          box-shadow: 0 0 12px rgba(0,255,204,0.3);
        }

        .attack-button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .attack-summary {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .attack-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .attack-card::before {
          position: absolute;
          top: -1px;
          left: -1px;
          width: 12px;
          height: 12px;
          border-top: 2px solid #00ffcc;
          border-left: 2px solid #00ffcc;
          content: "";
        }

        .attack-card::after {
          position: absolute;
          right: -1px;
          bottom: -1px;
          width: 12px;
          height: 12px;
          border-right: 2px solid #00ffcc;
          border-bottom: 2px solid #00ffcc;
          content: "";
        }

        .attack-summary-label {
          margin-bottom: 10px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .attack-summary-value {
          color: #00ffcc;
          font-size: 32px;
          font-weight: 700;
          text-shadow: 0 0 9px rgba(0,255,204,0.45);
        }

        .attack-summary-value.danger {
          color: #ff0055;
          text-shadow: 0 0 9px rgba(255,0,85,0.45);
        }

        .attack-summary-value.warning {
          color: #ffcc00;
          text-shadow: 0 0 9px rgba(255,204,0,0.45);
        }

        .attack-filter-card {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 180px 180px;
          gap: 12px;
          margin-bottom: 20px;
          padding: 16px 20px;
        }

        .attack-input,
        .attack-select {
          width: 100%;
          border: 1px solid rgba(0,255,204,0.3);
          padding: 11px 12px;
          color: #d6e4f3;
          background: rgba(0,20,40,0.72);
          outline: none;
          font: inherit;
          font-size: 12px;
        }

        .attack-input:focus,
        .attack-select:focus {
          border-color: #00ffcc;
          box-shadow: 0 0 8px rgba(0,255,204,0.22);
        }

        .attack-table-card {
          padding: 20px;
          overflow: hidden;
        }

        .attack-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .attack-card-heading {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .attack-card-meta {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .attack-table-wrap {
          overflow-x: auto;
        }

        .attack-table {
          width: 100%;
          min-width: 900px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .attack-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.1em;
          text-align: left;
          text-transform: uppercase;
          white-space: nowrap;
          user-select: none;
        }

        .attack-table th.sortable {
          cursor: pointer;
        }

        .attack-table th.sortable:hover {
          color: #00ffcc;
        }

        .attack-table td {
          padding: 13px 8px;
          color: #d6e4f3;
          border-top: 1px solid rgba(0,255,204,0.08);
          vertical-align: middle;
        }

        .attack-table tbody tr {
          border-left: 2px solid transparent;
          transition: background 0.2s ease;
          cursor: pointer;
        }

        .attack-table tbody tr:hover {
          background: rgba(0,255,204,0.04);
        }

        .attack-table tbody tr.selected-row {
          background: rgba(0,255,204,0.08);
        }

        .attack-table tbody tr.high-row {
          border-left-color: rgba(255,0,85,0.7);
        }

        .attack-time {
          color: #83958d;
          white-space: nowrap;
        }

        .attack-ip {
          color: #00ffcc;
        }

        .attack-muted {
          color: #83958d;
        }

        .attack-badge {
          display: inline-flex;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
          white-space: nowrap;
        }

        .attack-action {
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

        .attack-action:hover:not(:disabled) {
          background: rgba(255,0,85,0.12);
        }

        .attack-action:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .attack-sort-muted {
          opacity: 0.3;
        }

        .attack-empty,
        .attack-loading {
          padding: 30px 12px;
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          text-align: center;
        }

        .attack-error,
        .attack-message {
          margin-bottom: 16px;
          padding: 11px 13px;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.05em;
        }

        .attack-error {
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
        }

        .attack-message {
          color: #ffcc00;
          border: 1px solid rgba(255,204,0,0.5);
          background: rgba(255,204,0,0.08);
        }

        .attack-details {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          margin-top: 20px;
          padding: 20px;
        }

        .attack-details .attack-card-header {
          grid-column: 1 / -1;
          margin-bottom: 4px;
        }

        .attack-detail-item {
          padding: 12px;
          background: rgba(0,255,204,0.04);
          border: 1px solid rgba(0,255,204,0.12);
        }

        .attack-detail-label {
          display: block;
          margin-bottom: 6px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .attack-detail-value {
          color: #d6e4f3;
          font-family: monospace;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .attack-detail-description {
          grid-column: 1 / -1;
        }

        @media (max-width: 900px) {
          .attack-summary {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .attack-filter-card {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 600px) {
          .attack-page {
            padding: 18px 14px;
          }

          .attack-header {
            align-items: flex-start;
            flex-direction: column;
          }

          .attack-summary {
            grid-template-columns: 1fr;
          }

          .attack-details {
            grid-template-columns: 1fr;
          }

          .attack-detail-description {
            grid-column: auto;
          }
        }
      `}</style>

      <header className="attack-header">
        <div>
          <h1 className="attack-title">Attack Log</h1>

          <p className="attack-subtitle">
            Live threat event history (2s sync)
            {lastSyncedAt
              ? ` • Last synced: ${lastSyncedAt.toLocaleTimeString()}`
              : ""}
          </p>
        </div>

        <div className="attack-header-actions">
          <button
            type="button"
            className="attack-button"
            disabled={syncing}
            onClick={() => loadAttacks(true)}
          >
            {syncing ? "Syncing..." : "Sync now"}
          </button>

          <button
            type="button"
            className="attack-button"
            onClick={exportCsv}
          >
            Export log
          </button>
        </div>
      </header>

      {error ? (
        <div className="attack-error" role="alert">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="attack-message" role="status">
          {message}
        </div>
      ) : null}

      <section className="attack-summary">
        <article className="attack-card">
          <div className="attack-summary-label">Total events</div>
          <div className="attack-summary-value">{attacks.length}</div>
        </article>

        <article className="attack-card">
          <div className="attack-summary-label">High / Critical</div>
          <div className="attack-summary-value danger">
            {highSeverityCount}
          </div>
        </article>

        <article className="attack-card">
          <div className="attack-summary-label">Active threats</div>
          <div className="attack-summary-value warning">
            {activeThreatCount}
          </div>
        </article>

        <article className="attack-card">
          <div className="attack-summary-label">Resolved / Blocked</div>
          <div className="attack-summary-value">{resolvedCount}</div>
        </article>
      </section>

      <section className="attack-card attack-filter-card">
        <input
          className="attack-input"
          type="search"
          value={search}
          placeholder="Search attacks, IPs, targets..."
          onChange={(event) => setSearch(event.target.value)}
        />

        <select
          className="attack-select"
          value={severityFilter}
          onChange={(event) => setSeverityFilter(event.target.value)}
        >
          <option value="">All severity</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>

        <select
          className="attack-select"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="">All status</option>

          {Array.from(
            new Set(
              attacks
                .map((attack) => String(attack.status || "").toUpperCase())
                .filter(Boolean),
            ),
          ).map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </section>

      <section className="attack-card attack-table-card">
        <div className="attack-card-header">
          <span className="attack-card-heading">Threat event history</span>

          <span className="attack-card-meta">
            {filteredAttacks.length} RECORDS / ROLE: {normalizedRole}
          </span>
        </div>

        <div className="attack-table-wrap">
          <table className="attack-table">
            <thead>
              <tr>
                <th
                  className="sortable"
                  onClick={() => toggleSort("detectedAt")}
                >
                  Timestamp <SortIndicator column="detectedAt" />
                </th>

                <th
                  className="sortable"
                  onClick={() => toggleSort("attackType")}
                >
                  Attack type <SortIndicator column="attackType" />
                </th>

                <th
                  className="sortable"
                  onClick={() => toggleSort("sourceIp")}
                >
                  Source IP <SortIndicator column="sourceIp" />
                </th>

                <th>Target IP</th>

                <th
                  className="sortable"
                  onClick={() => toggleSort("severity")}
                >
                  Severity <SortIndicator column="severity" />
                </th>

                <th
                  className="sortable"
                  onClick={() => toggleSort("status")}
                >
                  Status <SortIndicator column="status" />
                </th>

                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading && attacks.length === 0 ? (
                <tr>
                  <td colSpan="7">
                    <div className="attack-loading">
                      Loading attack records from database...
                    </div>
                  </td>
                </tr>
              ) : filteredAttacks.length === 0 ? (
                <tr>
                  <td colSpan="7">
                    <div className="attack-empty">
                      No attack records match the current filters.
                    </div>
                  </td>
                </tr>
              ) : (
                filteredAttacks.map((attack) => {
                  const severity = String(
                    attack.severity || "LOW",
                  ).toUpperCase();

                  const status = String(
                    attack.status || "UNKNOWN",
                  ).toUpperCase();

                  const sourceIp = attack.sourceIp || "";
                  const isHigh =
                    severity === "HIGH" || severity === "CRITICAL";
                  const isSelected = selectedAttackId === attack.id;
                  const alreadyBlocked = status.includes("BLOCKED");

                  return (
                    <tr
                      key={attack.id || `${attack.detectedAt}-${sourceIp}`}
                      className={`${isHigh ? "high-row" : ""} ${
                        isSelected ? "selected-row" : ""
                      }`.trim()}
                      onClick={() => openAttackDetails(attack)}
                    >
                      <td className="attack-time">
                        {formatTime(attack.detectedAt)}
                      </td>

                      <td>{attack.attackType || "Unknown attack"}</td>

                      <td className="attack-ip">
                        {sourceIp || "UNKNOWN"}
                      </td>

                      <td className="attack-muted">
                        {attack.targetIp || "10.0.0.100"}
                      </td>

                      <td>
                        <span
                          className="attack-badge"
                          style={{
                            color: severityColor(severity),
                            borderColor: severityColor(severity),
                          }}
                        >
                          {severity}
                        </span>
                      </td>

                      <td>
                        <span
                          className="attack-badge"
                          style={{
                            color: statusColor(status),
                            borderColor: statusColor(status),
                          }}
                        >
                          {status}
                        </span>
                      </td>

                      <td>
                        {canMitigate && sourceIp ? (
                          <button
                            type="button"
                            className="attack-action"
                            disabled={
                              blockingIp === sourceIp || alreadyBlocked
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              handleBlockIp(sourceIp);
                            }}
                          >
                            {blockingIp === sourceIp
                              ? "BLOCKING..."
                              : alreadyBlocked
                                ? "BLOCKED"
                                : "BLOCK IP"}
                          </button>
                        ) : (
                          <span className="attack-muted">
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

      {selectedAttack ? (
        <section className="attack-card attack-details">
          <div className="attack-card-header">
            <span className="attack-card-heading">Attack details</span>

            <span className="attack-card-meta">
              RECORD ID: {selectedAttack.id || "N/A"}
              {detailLoading ? " / LOADING..." : ""}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Attack type</span>
            <span className="attack-detail-value">
              {selectedAttack.attackType || "Unknown"}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Detected at</span>
            <span className="attack-detail-value">
              {formatTime(selectedAttack.detectedAt)}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Source IP</span>
            <span className="attack-detail-value attack-ip">
              {selectedAttack.sourceIp || "Not provided"}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Target IP</span>
            <span className="attack-detail-value">
              {selectedAttack.targetIp || "10.0.0.100"}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Confidence Score</span>
            <span className="attack-detail-value">
              {selectedAttack.confidence == null
                ? "Not provided"
                : `${(Number(selectedAttack.confidence) * 100).toFixed(1)}%`}
            </span>
          </div>

          <div className="attack-detail-item">
            <span className="attack-detail-label">Status</span>
            <span className="attack-detail-value">
              {selectedAttack.status || "Unknown"}
            </span>
          </div>

          <div className="attack-detail-item attack-detail-description">
            <span className="attack-detail-label">
              Description & Telemetry
            </span>
            <span className="attack-detail-value">
              {selectedAttack.description ||
                "No description recorded by the policy engine."}
            </span>
          </div>
        </section>
      ) : null}
    </main>
  );
}