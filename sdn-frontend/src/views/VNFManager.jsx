import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createVnf,
  deleteVnf,
  getVnfs,
  scaleVnf,
  getSession,
} from "../api/client";

const EMPTY_FORM = {
  name: "",
  type: "FIREWALL",
  image: "",
  version: "stable",
  replicas: 1,
  cpuCores: 1,
  memoryMb: 512,
};

function formatNumber(value, digits = 0) {
  const number = Number(value);

  return Number.isFinite(number)
    ? number.toLocaleString(undefined, {
        maximumFractionDigits: digits,
      })
    : "0";
}

function statusClass(status) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "RUNNING" || normalized === "HEALTHY") {
    return "vnf-badge vnf-badge-good";
  }

  if (normalized === "STOPPED" || normalized === "OFFLINE") {
    return "vnf-badge vnf-badge-muted";
  }

  return "vnf-badge vnf-badge-warn";
}

export default function VNFManager({ role: propRole }) {
  const [vnfs, setVnfs] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // Automatically read user role from session if not explicitly passed as a prop
  const currentSession = getSession();
  const role = (propRole || currentSession?.role || "VIEWER").toUpperCase();
  const canManage = role === "ADMIN" || role === "ANALYST";

  const loadVnfs = useCallback(async () => {
    try {
      const data = await getVnfs();

      setVnfs(Array.isArray(data) ? data : []);
      setConnected(true);
      setError("");
    } catch (requestError) {
      setConnected(false);
      setError(requestError?.message || "VNF API IS UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVnfs();

    const timer = window.setInterval(loadVnfs, 5000);

    return () => window.clearInterval(timer);
  }, [loadVnfs]);

  const runningCount = useMemo(
    () => vnfs.filter((vnf) => vnf.status === "RUNNING").length,
    [vnfs],
  );

  const highLoadCount = useMemo(
    () => vnfs.filter((vnf) => Number(vnf.loadPercent) >= 70).length,
    [vnfs],
  );

  function updateForm(event) {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleCreate(event) {
    event.preventDefault();

    if (!canManage) {
      setMessage("VIEWER ROLE CANNOT CREATE VNFS");
      return;
    }

    setSaving(true);
    setMessage("");
    setError("");

    try {
      await createVnf({
        ...form,
        replicas: Number(form.replicas),
        cpuCores: Number(form.cpuCores),
        memoryMb: Number(form.memoryMb),
      });

      setForm(EMPTY_FORM);
      setMessage("VNF CREATED");

      await loadVnfs();
    } catch (requestError) {
      setError(requestError?.message || "VNF CREATE FAILED");
    } finally {
      setSaving(false);
    }
  }

  async function handleScale(vnf, replicas) {
    if (!canManage) {
      setMessage("VIEWER ROLE CANNOT SCALE VNFS");
      return;
    }

    try {
      const nextReplicas = Math.max(0, Math.min(50, replicas));

      await scaleVnf(vnf.id, nextReplicas);

      setMessage(`${vnf.name} SCALED`);

      await loadVnfs();
    } catch (requestError) {
      setError(requestError?.message || "VNF SCALE FAILED");
    }
  }

  async function handleDelete(vnf) {
    if (!canManage) {
      setMessage("VIEWER ROLE CANNOT TERMINATE VNFS");
      return;
    }

    if (!window.confirm(`Terminate ${vnf.name}?`)) {
      return;
    }

    try {
      await deleteVnf(vnf.id);

      setMessage(`${vnf.name} TERMINATED`);

      await loadVnfs();
    } catch (requestError) {
      setError(requestError?.message || "VNF TERMINATION FAILED");
    }
  }

  return (
    <main className="vnf-page">
      <style>{`
        .vnf-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(
              circle at 80% 0%,
              rgba(0, 255, 204, 0.08),
              transparent 32rem
            ),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .vnf-page *,
        .vnf-page *::before,
        .vnf-page *::after {
          box-sizing: border-box;
        }

        .vnf-header,
        .vnf-section-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 18px;
        }

        .vnf-header {
          margin-bottom: 24px;
        }

        .vnf-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0, 255, 204, 0.5);
        }

        .vnf-subtitle,
        .vnf-meta,
        .vnf-help {
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .vnf-subtitle {
          margin-top: 8px;
        }

        .vnf-connection {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 11px;
          text-transform: uppercase;
        }

        .vnf-connection-dot {
          width: 8px;
          height: 8px;
          background: #ff0055;
          box-shadow: 0 0 8px #ff0055;
        }

        .vnf-connection-dot.connected {
          background: #00ffcc;
          box-shadow: 0 0 8px #00ffcc;
        }

        .vnf-card {
          margin-bottom: 20px;
          padding: 20px;
          background: rgba(0, 10, 20, 0.68);
          border: 1px solid rgba(0, 255, 204, 0.3);
          backdrop-filter: blur(18px);
        }

        .vnf-section-header {
          align-items: center;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0, 255, 204, 0.16);
        }

        .vnf-section-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .vnf-summary {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }

        .vnf-summary-value {
          color: #00ffcc;
          font-size: 30px;
          font-weight: 700;
        }

        .vnf-summary-label {
          margin-bottom: 9px;
          color: #b9cbc2;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .vnf-summary-meta {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .vnf-form {
          display: grid;
          grid-template-columns:
            1.4fr
            1fr
            1.4fr
            0.8fr
            0.8fr
            0.8fr
            auto;
          gap: 10px;
          align-items: end;
        }

        .vnf-field label {
          display: block;
          margin-bottom: 6px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
          text-transform: uppercase;
        }

        .vnf-input,
        .vnf-select,
        .vnf-button {
          width: 100%;
          min-height: 38px;
          border: 1px solid rgba(0, 255, 204, 0.3);
          padding: 9px 10px;
          color: #d6e4f3;
          background: rgba(0, 20, 40, 0.72);
          font: inherit;
          font-size: 12px;
        }

        .vnf-button {
          color: #00ffcc;
          cursor: pointer;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .vnf-button:hover:not(:disabled) {
          background: rgba(0, 255, 204, 0.1);
        }

        .vnf-button:disabled {
          cursor: not-allowed;
          opacity: 0.45;
        }

        .vnf-button.danger {
          color: #ff0055;
          border-color: #ff0055;
        }

        .vnf-button.small {
          width: auto;
          min-height: 30px;
          padding: 5px 8px;
        }

        .vnf-notice,
        .vnf-message,
        .vnf-error {
          margin-bottom: 16px;
          padding: 11px 13px;
          font-family: monospace;
          font-size: 11px;
        }

        .vnf-notice,
        .vnf-message {
          color: #ffcc00;
          border: 1px solid rgba(255, 204, 0, 0.5);
          background: rgba(255, 204, 0, 0.08);
        }

        .vnf-error {
          color: #ff0055;
          border: 1px solid rgba(255, 0, 85, 0.5);
          background: rgba(255, 0, 85, 0.08);
        }

        .vnf-table-wrap {
          overflow-x: auto;
        }

        .vnf-table {
          width: 100%;
          min-width: 980px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .vnf-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.08em;
          text-align: left;
          text-transform: uppercase;
        }

        .vnf-table td {
          padding: 13px 8px;
          color: #d6e4f3;
          border-top: 1px solid rgba(0, 255, 204, 0.08);
          vertical-align: middle;
        }

        .vnf-name {
          color: #00ffcc;
          font-weight: 700;
        }

        .vnf-badge {
          display: inline-flex;
          padding: 4px 8px;
          border: 1px solid;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
        }

        .vnf-badge-good {
          color: #00ffcc;
          border-color: #00ffcc;
        }

        .vnf-badge-warn {
          color: #ffcc00;
          border-color: #ffcc00;
        }

        .vnf-badge-muted {
          color: #83958d;
          border-color: #83958d;
        }

        .vnf-actions {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .vnf-empty {
          padding: 28px;
          color: #83958d;
          font-family: monospace;
          text-align: center;
        }

        @media (max-width: 1100px) {
          .vnf-form {
            grid-template-columns: repeat(4, 1fr);
          }
        }

        @media (max-width: 800px) {
          .vnf-page {
            padding: 18px 14px;
          }

          .vnf-summary {
            grid-template-columns: repeat(2, 1fr);
          }

          .vnf-header {
            flex-direction: column;
          }
        }

        @media (max-width: 560px) {
          .vnf-summary,
          .vnf-form {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <header className="vnf-header">
        <div>
          <h1 className="vnf-title">VNF Manager</h1>

          <p className="vnf-subtitle">
            Live virtual network function control plane
          </p>
        </div>

        <div className="vnf-connection">
          <span
            className={`vnf-connection-dot ${
              connected ? "connected" : ""
            }`}
          />

          {connected ? "VNF API connected" : "VNF API disconnected"}
        </div>
      </header>

      {error ? (
        <div className="vnf-error" role="alert">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="vnf-message" role="status">
          {message}
        </div>
      ) : null}

      {!canManage ? (
        <div className="vnf-notice">
          Viewer access is read-only. Analysts and administrators can create,
          scale, and terminate VNFs.
        </div>
      ) : null}

      <section className="vnf-summary">
        <article className="vnf-card">
          <div className="vnf-summary-label">Inventory</div>
          <div className="vnf-summary-value">
            {loading ? "..." : vnfs.length}
          </div>
          <div className="vnf-summary-meta">GET /api/vnfs</div>
        </article>

        <article className="vnf-card">
          <div className="vnf-summary-label">Running</div>
          <div className="vnf-summary-value">
            {loading ? "..." : runningCount}
          </div>
          <div className="vnf-summary-meta">
            healthy runtime instances
          </div>
        </article>

        <article className="vnf-card">
          <div className="vnf-summary-label">High load</div>
          <div className="vnf-summary-value">
            {loading ? "..." : highLoadCount}
          </div>
          <div className="vnf-summary-meta">
            load at or above 70%
          </div>
        </article>

        <article className="vnf-card">
          <div className="vnf-summary-label">Role</div>
          <div className="vnf-summary-value">{role}</div>
          <div className="vnf-summary-meta">current session</div>
        </article>
      </section>

      {canManage ? (
        <section className="vnf-card">
          <div className="vnf-section-header">
            <span className="vnf-section-title">Provision VNF</span>
            <span className="vnf-meta">POST /api/vnfs</span>
          </div>

          <form className="vnf-form" onSubmit={handleCreate}>
            <div className="vnf-field">
              <label htmlFor="vnf-name">Name</label>

              <input
                className="vnf-input"
                id="vnf-name"
                name="name"
                value={form.name}
                onChange={updateForm}
                placeholder="Edge Firewall 2"
                required
              />
            </div>

            <div className="vnf-field">
              <label htmlFor="vnf-type">Type</label>

              <select
                className="vnf-select"
                id="vnf-type"
                name="type"
                value={form.type}
                onChange={updateForm}
              >
                <option>FIREWALL</option>
                <option>IDS</option>
                <option>NAT</option>
                <option>DPI</option>
                <option>LOAD_BALANCER</option>
              </select>
            </div>

            <div className="vnf-field">
              <label htmlFor="vnf-image">Image</label>

              <input
                className="vnf-input"
                id="vnf-image"
                name="image"
                value={form.image}
                onChange={updateForm}
                placeholder="optional"
              />
            </div>

            <div className="vnf-field">
              <label htmlFor="vnf-replicas">Replicas</label>

              <input
                className="vnf-input"
                id="vnf-replicas"
                name="replicas"
                type="number"
                min="1"
                max="50"
                value={form.replicas}
                onChange={updateForm}
              />
            </div>

            <div className="vnf-field">
              <label htmlFor="vnf-cpu">CPU</label>

              <input
                className="vnf-input"
                id="vnf-cpu"
                name="cpuCores"
                type="number"
                min="0.1"
                step="0.1"
                value={form.cpuCores}
                onChange={updateForm}
              />
            </div>

            <div className="vnf-field">
              <label htmlFor="vnf-memory">Memory MB</label>

              <input
                className="vnf-input"
                id="vnf-memory"
                name="memoryMb"
                type="number"
                min="128"
                value={form.memoryMb}
                onChange={updateForm}
              />
            </div>

            <button
              className="vnf-button"
              type="submit"
              disabled={saving}
            >
              {saving ? "Creating..." : "Create"}
            </button>
          </form>
        </section>
      ) : null}

      <section className="vnf-card">
        <div className="vnf-section-header">
          <span className="vnf-section-title">Runtime inventory</span>
          <span className="vnf-meta">POLLING EVERY 5 SECONDS</span>
        </div>

        <div className="vnf-table-wrap">
          <table className="vnf-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Status</th>
                <th>Replicas</th>
                <th>Load</th>
                <th>Throughput</th>
                <th>Resources</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading && vnfs.length === 0 ? (
                <tr>
                  <td colSpan="8">
                    <div className="vnf-empty">
                      Loading VNF inventory...
                    </div>
                  </td>
                </tr>
              ) : vnfs.length === 0 ? (
                <tr>
                  <td colSpan="8">
                    <div className="vnf-empty">
                      No VNFs in the inventory.
                    </div>
                  </td>
                </tr>
              ) : (
                vnfs.map((vnf) => (
                  <tr key={vnf.id}>
                    <td>
                      <div className="vnf-name">{vnf.name}</div>

                      <div className="vnf-help">
                        {vnf.image}:{vnf.version}
                      </div>
                    </td>

                    <td>{vnf.type}</td>

                    <td>
                      <span className={statusClass(vnf.status)}>
                        {vnf.status}
                      </span>
                    </td>

                    <td>{vnf.replicas}</td>

                    <td>
                      {formatNumber(vnf.loadPercent, 1)}%
                    </td>

                    <td>
                      {formatNumber(vnf.throughputMbps, 1)} Mbps
                    </td>

                    <td>
                      {formatNumber(vnf.cpuCores, 1)} CPU /{" "}
                      {formatNumber(vnf.memoryMb)} MB
                    </td>

                    <td>
                                          <div className="vnf-actions" style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                                            <button
                                              className="vnf-button small"
                                              disabled={!canManage}
                                              onClick={() =>
                                                handleScale(vnf, vnf.replicas - 1)
                                              }
                                              type="button"
                                              title="Decrease Replicas"
                                            >
                                              −
                                            </button>

                                            <span style={{ fontFamily: "monospace", fontSize: "11px", minWidth: "16px", textAlign: "center" }}>
                                              {vnf.replicas}
                                            </span>

                                            <button
                                              className="vnf-button small"
                                              disabled={!canManage}
                                              onClick={() =>
                                                handleScale(vnf, vnf.replicas + 1)
                                              }
                                              type="button"
                                              title="Increase Replicas"
                                            >
                                              +
                                            </button>

                                            <button
                                              className="vnf-button small danger"
                                              disabled={!canManage}
                                              onClick={() => handleDelete(vnf)}
                                              type="button"
                                              style={{
                                                background: "rgba(255,0,85,0.15)",
                                                borderColor: "#ff0055",
                                                color: "#ff0055",
                                                fontWeight: "bold",
                                                marginLeft: "4px"
                                              }}
                                            >
                                              Delete
                                            </button>
                                          </div>
                                        </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
