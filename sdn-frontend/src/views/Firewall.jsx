import { useEffect, useMemo, useState } from "react";
import {
  agentBlock,
  getRecentMitigations,
  getSession,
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

function statusColor(status) {
  const value = String(status || "").toUpperCase();

  if (
    value.includes("FAILED") ||
    value.includes("ERROR") ||
    value.includes("REJECT")
  ) {
    return "#ff0055";
  }

  if (
    value.includes("PENDING") ||
    value.includes("RUNNING") ||
    value.includes("MONITOR")
  ) {
    return "#ffcc00";
  }

  return "#00ffcc";
}

function actionColor(action) {
  const value = String(action || "").toUpperCase();

  if (value.includes("BLOCK")) {
    return "#ff0055";
  }

  if (
    value.includes("LIMIT") ||
    value.includes("REDIRECT")
  ) {
    return "#ffcc00";
  }

  return "#00ffcc";
}

export default function Firewall({ role: propRole }) {
  const [mitigations, setMitigations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Automatically read user role from session if not explicitly passed as a prop
  const currentSession = getSession();
  const role = (propRole || currentSession?.role || "VIEWER").toUpperCase();
  const canMitigate = role === "ADMIN" || role === "ANALYST";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");

  const [ip, setIp] = useState("");
  const [reasoningTrace, setReasoningTrace] = useState("");
  const [confidence, setConfidence] = useState("0.95");

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  async function loadMitigations() {
    try {
      const data = await getRecentMitigations();

      setMitigations(Array.isArray(data) ? data : []);
      setError("");
    } catch (requestError) {
      setError(
        requestError?.message ||
          "COULD NOT LOAD MITIGATION HISTORY",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMitigations();

    const refreshTimer = window.setInterval(() => {
      loadMitigations();
    }, 10000);

    return () => window.clearInterval(refreshTimer);
  }, []);

  const filteredMitigations = useMemo(() => {
    const query = search.trim().toLowerCase();

    return mitigations.filter((mitigation) => {
      const searchableText = [
        mitigation.id,
        mitigation.attackId,
        mitigation.actionType,
        mitigation.actionTarget,
        mitigation.actionValue,
        mitigation.status,
        mitigation.executionDetails,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch =
        !query || searchableText.includes(query);

      const matchesStatus =
        !statusFilter ||
        String(mitigation.status || "").toUpperCase() ===
          statusFilter;

      const matchesAction =
        !actionFilter ||
        String(mitigation.actionType || "").toUpperCase() ===
          actionFilter;

      return (
        matchesSearch &&
        matchesStatus &&
        matchesAction
      );
    });
  }, [
    mitigations,
    search,
    statusFilter,
    actionFilter,
  ]);

  const successfulCount = mitigations.filter((mitigation) => {
    const status = String(
      mitigation.status || "",
    ).toUpperCase();

    return (
      status.includes("SUCCESS") ||
      status.includes("EXECUTED") ||
      status.includes("COMPLETED") ||
      status.includes("RESOLVED")
    );
  }).length;

  const activeCount = mitigations.filter((mitigation) => {
    const status = String(
      mitigation.status || "",
    ).toUpperCase();

    return (
      status.includes("ACTIVE") ||
      status.includes("PENDING") ||
      status.includes("RUNNING")
    );
  }).length;

  const blockCount = mitigations.filter((mitigation) =>
    String(mitigation.actionType || "")
      .toUpperCase()
      .includes("BLOCK"),
  ).length;

  async function handleAgentBlock(event) {
    event.preventDefault();

    if (!canMitigate) {
      setMessage("VIEWER ROLE CANNOT EXECUTE MITIGATIONS");
      return;
    }

    const cleanIp = ip.trim();
    const cleanTrace = reasoningTrace.trim();
    const numericConfidence = Number(confidence);

    if (!cleanIp) {
      setMessage("SOURCE IP IS REQUIRED");
      return;
    }

    if (
      !Number.isFinite(numericConfidence) ||
      numericConfidence < 0 ||
      numericConfidence > 1
    ) {
      setMessage("CONFIDENCE MUST BE BETWEEN 0 AND 1");
      return;
    }

    setSubmitting(true);
    setMessage("");

    try {
      await agentBlock(
        cleanIp,
        cleanTrace ||
          `Manual firewall block requested by ${role}.`,
        numericConfidence,
      );

      setMessage(`${cleanIp} BLOCK REQUEST SUBMITTED`);
      setIp("");
      setReasoningTrace("");
      setConfidence("0.95");

      await loadMitigations();
    } catch (requestError) {
      setMessage(
        requestError?.message || "BLOCK REQUEST FAILED",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="firewall-page">
      <style>{`
        .firewall-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .firewall-page *,
        .firewall-page *::before,
        .firewall-page *::after {
          box-sizing: border-box;
        }

        .firewall-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 24px;
        }

        .firewall-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .firewall-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .firewall-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .firewall-card::before,
        .firewall-card::after {
          position: absolute;
          width: 13px;
          height: 13px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .firewall-card::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .firewall-card::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .firewall-summary {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .firewall-summary-label {
          margin-bottom: 10px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .firewall-summary-value {
          color: #00ffcc;
          font-size: 32px;
          font-weight: 700;
          text-shadow: 0 0 9px rgba(0,255,204,0.45);
        }

        .firewall-summary-value.danger {
          color: #ff0055;
          text-shadow: 0 0 9px rgba(255,0,85,0.45);
        }

        .firewall-summary-value.warning {
          color: #ffcc00;
          text-shadow: 0 0 9px rgba(255,204,0,0.45);
        }

        .firewall-section {
          margin-bottom: 20px;
        }

        .firewall-section-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .firewall-section-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .firewall-section-meta {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .firewall-form {
          display: grid;
          grid-template-columns: 1fr 1.5fr 160px auto;
          gap: 12px;
          align-items: end;
        }

        .firewall-field-label {
          display: block;
          margin-bottom: 7px;
          color: #b9cbc2;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .firewall-input,
        .firewall-select {
          width: 100%;
          border: 1px solid rgba(0,255,204,0.3);
          padding: 11px 12px;
          color: #d6e4f3;
          background: rgba(0,20,40,0.72);
          outline: none;
          font: inherit;
          font-size: 12px;
        }

        .firewall-input:focus,
        .firewall-select:focus {
          border-color: #00ffcc;
          box-shadow: 0 0 8px rgba(0,255,204,0.22);
        }

        .firewall-submit {
          border: 1px solid #ff0055;
          padding: 11px 16px;
          color: #ff0055;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.1em;
          white-space: nowrap;
          text-transform: uppercase;
        }

        .firewall-submit:hover:not(:disabled) {
          background: rgba(255,0,85,0.12);
          box-shadow: 0 0 10px rgba(255,0,85,0.25);
        }

        .firewall-submit:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .firewall-readonly {
          color: #83958d;
          font-family: monospace;
          font-size: 12px;
          line-height: 1.7;
        }

        .firewall-filters {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 180px 180px;
          gap: 12px;
          margin-bottom: 20px;
        }

        .firewall-table-wrap {
          overflow-x: auto;
        }

        .firewall-table {
          width: 100%;
          min-width: 980px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .firewall-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.08em;
          text-align: left;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .firewall-table td {
          padding: 13px 8px;
          color: #d6e4f3;
          border-top: 1px solid rgba(0,255,204,0.08);
          vertical-align: middle;
        }

        .firewall-table tr:hover {
          background: rgba(0,255,204,0.04);
        }

        .firewall-badge {
          display: inline-flex;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
          white-space: nowrap;
        }

        .firewall-muted {
          color: #83958d;
        }

        .firewall-error,
        .firewall-message {
          margin-bottom: 16px;
          padding: 11px 13px;
          font-family: monospace;
          font-size: 11px;
        }

        .firewall-error {
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
        }

        .firewall-message {
          color: #ffcc00;
          border: 1px solid rgba(255,204,0,0.5);
          background: rgba(255,204,0,0.08);
        }

        .firewall-empty {
          padding: 28px;
          color: #83958d;
          font-family: monospace;
          text-align: center;
        }

        @media (max-width: 1050px) {
          .firewall-form {
            grid-template-columns: 1fr 1fr;
          }

          .firewall-submit {
            width: 100%;
          }
        }

        @media (max-width: 850px) {
          .firewall-summary {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .firewall-filters {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 600px) {
          .firewall-page {
            padding: 18px 14px;
          }

          .firewall-header {
            flex-direction: column;
          }

          .firewall-summary {
            grid-template-columns: 1fr;
          }

          .firewall-form {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <header className="firewall-header">
        <div>
          <h1 className="firewall-title">
            Firewall Control
          </h1>

          <p className="firewall-subtitle">
            Mitigation actions and agent block controls
          </p>
        </div>

        <div className="firewall-section-meta">
          ROLE: {role}
        </div>
      </header>

      {error ? (
        <div className="firewall-error" role="alert">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="firewall-message" role="status">
          {message}
        </div>
      ) : null}

      <section className="firewall-summary">
        <article className="firewall-card">
          <div className="firewall-summary-label">
            Total actions
          </div>

          <div className="firewall-summary-value">
            {mitigations.length}
          </div>
        </article>

        <article className="firewall-card">
          <div className="firewall-summary-label">
            Block actions
          </div>

          <div className="firewall-summary-value danger">
            {blockCount}
          </div>
        </article>

        <article className="firewall-card">
          <div className="firewall-summary-label">
            Active actions
          </div>

          <div className="firewall-summary-value warning">
            {activeCount}
          </div>
        </article>

        <article className="firewall-card">
          <div className="firewall-summary-label">
            Completed
          </div>

          <div className="firewall-summary-value">
            {successfulCount}
          </div>
        </article>
      </section>

      <section className="firewall-card firewall-section">
        <div className="firewall-section-header">
          <span className="firewall-section-title">
            Manual agent block
          </span>

          <span className="firewall-section-meta">
            POST /api/mitigations/agent-block
          </span>
        </div>

        {canMitigate ? (
          <form
            className="firewall-form"
            onSubmit={handleAgentBlock}
          >
            <label>
              <span className="firewall-field-label">
                Source IP
              </span>

              <input
                className="firewall-input"
                type="text"
                value={ip}
                placeholder="10.0.0.7"
                onChange={(event) => setIp(event.target.value)}
              />
            </label>

            <label>
              <span className="firewall-field-label">
                Reasoning trace
              </span>

              <input
                className="firewall-input"
                type="text"
                value={reasoningTrace}
                placeholder="Explain why this address should be blocked"
                onChange={(event) =>
                  setReasoningTrace(event.target.value)
                }
              />
            </label>

            <label>
              <span className="firewall-field-label">
                Confidence
              </span>

              <input
                className="firewall-input"
                type="number"
                min="0"
                max="1"
                step="0.01"
                value={confidence}
                onChange={(event) =>
                  setConfidence(event.target.value)
                }
              />
            </label>

            <button
              type="submit"
              className="firewall-submit"
              disabled={submitting}
            >
              {submitting ? "SUBMITTING..." : "BLOCK IP"}
            </button>
          </form>
        ) : (
          <p className="firewall-readonly">
            Viewer access is read-only. Analysts and administrators
            can submit manual mitigation actions.
          </p>
        )}
      </section>

      <section className="firewall-card firewall-section">
        <div className="firewall-section-header">
          <span className="firewall-section-title">
            Mitigation history
          </span>

          <span className="firewall-section-meta">
            {filteredMitigations.length} ACTIONS
          </span>
        </div>

        <div className="firewall-filters">
          <input
            className="firewall-input"
            type="search"
            value={search}
            placeholder="Search IPs, actions, attacks..."
            onChange={(event) => setSearch(event.target.value)}
          />

          <select
            className="firewall-select"
            value={actionFilter}
            onChange={(event) =>
              setActionFilter(event.target.value)
            }
          >
            <option value="">All actions</option>

            {Array.from(
              new Set(
                mitigations
                  .map((mitigation) =>
                    String(
                      mitigation.actionType || "",
                    ).toUpperCase(),
                  )
                  .filter(Boolean),
              ),
            ).map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>

          <select
            className="firewall-select"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value)
            }
          >
            <option value="">All statuses</option>

            {Array.from(
              new Set(
                mitigations
                  .map((mitigation) =>
                    String(
                      mitigation.status || "",
                    ).toUpperCase(),
                  )
                  .filter(Boolean),
              ),
            ).map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>

        <div className="firewall-table-wrap">
          <table className="firewall-table">
            <thead>
              <tr>
                <th>Executed</th>
                <th>Action</th>
                <th>Target</th>
                <th>Value</th>
                <th>Attack ID</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7">
                    <div className="firewall-empty">
                      Loading mitigation history...
                    </div>
                  </td>
                </tr>
              ) : filteredMitigations.length === 0 ? (
                <tr>
                  <td colSpan="7">
                    <div className="firewall-empty">
                      No mitigation actions match the current filters.
                    </div>
                  </td>
                </tr>
              ) : (
                filteredMitigations.map((mitigation) => {
                  const action = String(
                    mitigation.actionType || "UNKNOWN",
                  ).toUpperCase();

                  const status = String(
                    mitigation.status || "UNKNOWN",
                  ).toUpperCase();

                  return (
                    <tr key={mitigation.id}>
                      <td className="firewall-muted">
                        {formatTime(mitigation.executedAt)}
                      </td>

                      <td>
                        <span
                          className="firewall-badge"
                          style={{
                            color: actionColor(action),
                            borderColor: actionColor(action),
                          }}
                        >
                          {action}
                        </span>
                      </td>

                      <td>
                        {mitigation.actionTarget || "UNKNOWN"}
                      </td>

                      <td>{mitigation.actionValue || "UNKNOWN"}</td>

                      <td>
                        {mitigation.attackId || "MANUAL"}
                      </td>

                      <td>
                        <span
                          className="firewall-badge"
                          style={{
                            color: statusColor(status),
                            borderColor: statusColor(status),
                          }}
                        >
                          {status}
                        </span>
                      </td>

                      <td className="firewall-muted">
                        {mitigation.executionDetails ||
                          "No execution details returned."}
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