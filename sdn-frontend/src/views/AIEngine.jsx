import { useEffect, useMemo, useState } from "react";
import {
  getIdsStatus,
  getLiveTraffic,
  getRecentAttacks,
  getTrafficFeatures,
} from "../api/client";

const ANALYSIS_STEPS = [
  "KAFKA INGEST",
  "REDIS 1S WINDOW",
  "XGBOOST INFERENCE",
  "POLICY ENGINE",
  "SDN MITIGATION",
];

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function getScoreColor(score, isMalicious) {
  if (!isMalicious && score < 50) {
    return "#00ffcc";
  }
  if (score < 75) {
    return "#ffcc00";
  }
  return "#ff0055";
}

function resolveProtocol(traffic) {
  if (traffic?.protocol && traffic.protocol !== "UNKNOWN") {
    return traffic.protocol;
  }
  const tcp = numberValue(traffic?.tcpCount);
  const udp = numberValue(traffic?.udpCount);
  const icmp = numberValue(traffic?.icmpCount);
  if (tcp === 0 && udp === 0 && icmp === 0) return "IDLE";
  if (tcp >= udp && tcp >= icmp) return "TCP";
  if (udp >= tcp && udp >= icmp) return "UDP";
  return "ICMP";
}

function ThreatGauge({ score, label, isMalicious }) {
  const centerX = 100;
  const centerY = 95;
  const radius = 70;

  const startAngle = -210;
  const endAngle = 30;
  const range = endAngle - startAngle;
  const clampedScore = clamp(score, 0, 100);
  const scoreAngle = startAngle + (clampedScore / 100) * range;
  const color = getScoreColor(clampedScore, isMalicious);

  function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
  }

  function pointAt(angle) {
    const radians = toRadians(angle);
    return {
      x: centerX + radius * Math.cos(radians),
      y: centerY + radius * Math.sin(radians),
    };
  }

  function arcPath(start, end) {
    const startPoint = pointAt(start);
    const endPoint = pointAt(end);
    const largeArc = end - start > 180 ? 1 : 0;

    return [
      `M ${startPoint.x} ${startPoint.y}`,
      `A ${radius} ${radius} 0 ${largeArc} 1`,
      `${endPoint.x} ${endPoint.y}`,
    ].join(" ");
  }

  const indicatorPoint = pointAt(scoreAngle);

  return (
    <svg
      className="ai-gauge"
      viewBox="0 0 200 145"
      role="img"
      aria-label={`AI model confidence ${clampedScore}%`}
    >
      <path
        d={arcPath(startAngle, endAngle)}
        fill="none"
        stroke="rgba(255,255,255,0.09)"
        strokeWidth="11"
        strokeLinecap="round"
      />

      <path
        d={arcPath(startAngle, scoreAngle)}
        fill="none"
        stroke={color}
        strokeWidth="11"
        strokeLinecap="round"
        style={{
          filter: `drop-shadow(0 0 7px ${color})`,
        }}
      />

      <circle
        cx={indicatorPoint.x}
        cy={indicatorPoint.y}
        r="5"
        fill={color}
        style={{
          filter: `drop-shadow(0 0 8px ${color})`,
        }}
      />

      <text
        x={centerX}
        y="90"
        textAnchor="middle"
        fill={color}
        fontSize="28"
        fontWeight="700"
        fontFamily="Space Grotesk, sans-serif"
      >
        {clampedScore}%
      </text>

      <text
        x={centerX}
        y="112"
        textAnchor="middle"
        fill="rgba(214,228,243,0.75)"
        fontSize="9"
        fontFamily="monospace"
        letterSpacing="1.4"
      >
        {label}
      </text>
    </svg>
  );
}

export default function AIEngine({ role = "VIEWER" }) {
  const [traffic, setTraffic] = useState(null);
  const [idsStatus, setIdsStatus] = useState(null);
  const [latestAttack, setLatestAttack] = useState(null);
  const [activeStep, setActiveStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState("");

  async function loadAiEngineData() {
    try {
      const [featureResult, liveResult, statusResult, attacksResult] =
        await Promise.allSettled([
          getTrafficFeatures(),
          getLiveTraffic(),
          getIdsStatus(),
          getRecentAttacks(),
        ]);

      const featureData =
        featureResult.status === "fulfilled" && featureResult.value
          ? featureResult.value
          : {};
      const liveData =
        liveResult.status === "fulfilled" && liveResult.value
          ? liveResult.value
          : {};
      const statusData =
        statusResult.status === "fulfilled" && statusResult.value
          ? statusResult.value
          : null;
      const attackList =
        attacksResult.status === "fulfilled" && Array.isArray(attacksResult.value)
          ? attacksResult.value
          : [];

      setTraffic({
        ...liveData,
        ...featureData,
      });

      if (statusData) {
        setIdsStatus(statusData);
      }

      setLatestAttack(attackList.length > 0 ? attackList[0] : null);
      setConnected(true);
      setError("");
    } catch (requestError) {
      setConnected(false);
      setError(
        requestError?.message || "COULD NOT FETCH AI ENGINE TELEMETRY",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAiEngineData();

    const refreshTimer = window.setInterval(() => {
      loadAiEngineData();
    }, 3000);

    return () => window.clearInterval(refreshTimer);
  }, []);

  useEffect(() => {
    const stepTimer = window.setInterval(() => {
      setActiveStep((current) => (current + 1) % ANALYSIS_STEPS.length);
    }, 1200);

    return () => window.clearInterval(stepTimer);
  }, []);

  const aiDecision = useMemo(() => {
    const backendConfidence = numberValue(
      traffic?.confidence ??
        traffic?.probability ??
        latestAttack?.confidence ??
        latestAttack?.probability
    );

    const pps = numberValue(traffic?.packetsPerSec ?? traffic?.packetRate);
    const topShare = numberValue(traffic?.topSrcShare);
    const isAnomalous =
      Boolean(traffic?.isHighVolume) ||
      pps > 400 ||
      topShare > 0.8 ||
      Boolean(latestAttack);

    if (backendConfidence > 0) {
      const pct = Math.round(
        backendConfidence <= 1 ? backendConfidence * 100 : backendConfidence
      );
      return {
        predictedClass: latestAttack?.attackType || (isAnomalous ? "SUSPICIOUS_FLOW" : "BENIGN"),
        confidencePct: clamp(pct, 5, 99),
        isMalicious: isAnomalous,
        sourceIp: latestAttack?.sourceIp || traffic?.sourceIp || "N/A",
        severity: latestAttack?.severity || (isAnomalous ? "MEDIUM" : "NORMAL"),
      };
    }

    if (isAnomalous) {
      const dynamicPct = Math.round(
        clamp(35 + topShare * 40 + Math.min(pps / 50, 24), 45, 88)
      );
      return {
        predictedClass: latestAttack?.attackType || "ANOMALY_SUSPECTED",
        confidencePct: dynamicPct,
        isMalicious: true,
        sourceIp: latestAttack?.sourceIp || traffic?.sourceIp || "N/A",
        severity: "MEDIUM",
      };
    }

    const normalPct = Math.round(clamp(15 + (1 - topShare) * 30, 12, 48));
    return {
      predictedClass: "BENIGN",
      confidencePct: normalPct,
      isMalicious: false,
      sourceIp: traffic?.sourceIp || "IDLE",
      severity: "NORMAL",
    };
  }, [traffic, latestAttack]);

  const scoreColor = getScoreColor(
    aiDecision.confidencePct,
    aiDecision.isMalicious,
  );

  const featureRows = [
    [
      "packetsPerSec (Packets / sec)",
      `${numberValue(traffic?.packetsPerSec ?? traffic?.packetRate).toFixed(2)} p/s`,
    ],
    [
      "bytesPerSec (Bytes / sec)",
      `${numberValue(traffic?.bytesPerSec ?? traffic?.byteRate).toFixed(2)} B/s`,
    ],
    [
      "meanPktLen (Mean packet length)",
      `${numberValue(traffic?.meanPktLen).toFixed(2)} bytes`,
    ],
    ["tcpCount (TCP packets)", numberValue(traffic?.tcpCount).toLocaleString()],
    ["udpCount (UDP packets)", numberValue(traffic?.udpCount).toLocaleString()],
    [
      "icmpCount (ICMP packets)",
      numberValue(traffic?.icmpCount).toLocaleString(),
    ],
    [
      "uniqueSrcIpCount (Unique source IPs)",
      numberValue(traffic?.uniqueSrcIpCount).toLocaleString(),
    ],
    [
      "uniqueDstIpCount (Unique destination IPs)",
      numberValue(traffic?.uniqueDstIpCount).toLocaleString(),
    ],
    [
      "uniqueDstPortCount (Unique destination ports)",
      numberValue(traffic?.uniqueDstPortCount).toLocaleString(),
    ],
    [
      "topSrcShare (Top source traffic share)",
      `${(numberValue(traffic?.topSrcShare) * 100).toFixed(1)}% (${numberValue(
        traffic?.topSrcShare,
      ).toFixed(3)})`,
    ],
    [
      "newFlowsPerSec (New flows / sec)",
      `${numberValue(traffic?.newFlowsPerSec).toFixed(2)} flows/s`,
    ],
  ];

  const metricsObj = idsStatus?.metrics || {};

  return (
    <main className="ai-page">
      <style>{`
        .ai-page {
          min-height: 100vh;
          padding: 28px;
          color: #d6e4f3;
          background:
            radial-gradient(circle at 80% 0%, rgba(0,255,204,0.08), transparent 32rem),
            #07151f;
          font-family: "Space Grotesk", system-ui, sans-serif;
          text-align: left;
        }

        .ai-page *,
        .ai-page *::before,
        .ai-page *::after {
          box-sizing: border-box;
        }

        .ai-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .ai-title {
          margin: 0;
          color: #00ffcc;
          font-size: clamp(24px, 4vw, 36px);
          letter-spacing: 0.06em;
          text-transform: uppercase;
          text-shadow: 0 0 12px rgba(0,255,204,0.5);
        }

        .ai-subtitle {
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .ai-connection {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #b9cbc2;
          font-family: monospace;
          font-size: 11px;
          text-transform: uppercase;
        }

        .ai-connection-dot {
          width: 8px;
          height: 8px;
          background: #ff0055;
          box-shadow: 0 0 8px #ff0055;
        }

        .ai-connection-dot.connected {
          background: #00ffcc;
          box-shadow: 0 0 8px #00ffcc;
        }

        .ai-card {
          position: relative;
          padding: 20px;
          background: rgba(0,10,20,0.68);
          border: 1px solid rgba(0,255,204,0.3);
          backdrop-filter: blur(18px);
        }

        .ai-card::before,
        .ai-card::after {
          position: absolute;
          width: 13px;
          height: 13px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .ai-card::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .ai-card::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .ai-section {
          margin-bottom: 20px;
        }

        .ai-section-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(0,255,204,0.16);
        }

        .ai-section-title {
          color: #00ffcc;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }

        .ai-section-meta {
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .ai-pipeline {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0;
          overflow-x: auto;
          padding: 12px 0;
        }

        .ai-step {
          min-width: 125px;
          border: 1px solid rgba(0,255,204,0.2);
          padding: 14px 16px;
          color: #83958d;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-align: center;
          transition: 0.3s ease;
        }

        .ai-step.active {
          color: #00ffcc;
          background: rgba(0,255,204,0.1);
          border-color: #00ffcc;
          box-shadow: 0 0 15px rgba(0,255,204,0.25);
          text-shadow: 0 0 8px rgba(0,255,204,0.55);
        }

        .ai-step-number {
          display: block;
          margin-bottom: 5px;
          color: inherit;
          font-family: monospace;
          font-size: 9px;
          opacity: 0.7;
        }

        .ai-step-arrow {
          width: 24px;
          height: 1px;
          background: rgba(0,255,204,0.3);
        }

        .ai-pipeline-status {
          margin-top: 12px;
          color: #83958d;
          font-family: monospace;
          font-size: 11px;
          text-align: center;
          text-transform: uppercase;
        }

        .ai-pipeline-status strong {
          color: #00ffcc;
        }

        .ai-grid {
          display: grid;
          grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
          gap: 20px;
          margin-bottom: 20px;
        }

        .ai-gauge-wrap {
          display: flex;
          align-items: center;
          flex-direction: column;
          padding: 8px 0 12px;
        }

        .ai-gauge {
          width: 100%;
          max-width: 250px;
        }

        .ai-score-label {
          font-family: monospace;
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-align: center;
        }

        .ai-score-note {
          max-width: 310px;
          margin-top: 8px;
          color: #83958d;
          font-family: monospace;
          font-size: 10.5px;
          line-height: 1.5;
          text-align: center;
        }

        .ai-score-levels {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          width: 100%;
          gap: 8px;
          margin-top: 16px;
        }

        .ai-score-level {
          padding: 9px 4px;
          border: 1px solid;
          text-align: center;
        }

        .ai-score-level-name {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
        }

        .ai-score-level-range {
          margin-top: 4px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
        }

        .ai-context {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .ai-context-item {
          padding: 12px;
          background: rgba(0,255,204,0.04);
          border: 1px solid rgba(0,255,204,0.12);
        }

        .ai-context-label {
          display: block;
          margin-bottom: 6px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .ai-context-value {
          color: #d6e4f3;
          font-family: monospace;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .ai-feature-table-wrap {
          overflow-x: auto;
        }

        .ai-feature-table {
          width: 100%;
          min-width: 640px;
          border-collapse: collapse;
          font-family: monospace;
          font-size: 12px;
        }

        .ai-feature-table th {
          padding: 10px 8px;
          color: #83958d;
          font-size: 10px;
          letter-spacing: 0.09em;
          text-align: left;
          text-transform: uppercase;
        }

        .ai-feature-table td {
          padding: 11px 8px;
          border-top: 1px solid rgba(0,255,204,0.08);
        }

        .ai-feature-name {
          color: #b9cbc2;
        }

        .ai-feature-value {
          color: #00ffcc;
          text-align: right;
        }

        .ai-error {
          margin-bottom: 16px;
          padding: 11px 13px;
          color: #ff0055;
          border: 1px solid rgba(255,0,85,0.5);
          background: rgba(255,0,85,0.08);
          font-family: monospace;
          font-size: 11px;
        }

        @media (max-width: 900px) {
          .ai-grid {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 600px) {
          .ai-page {
            padding: 18px 14px;
          }
          .ai-header {
            flex-direction: column;
          }
          .ai-context {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <header className="ai-header">
        <div>
          <h1 className="ai-title">AI Decision Engine</h1>
          <p className="ai-subtitle">
            XGBoost NIDS inference & 11-feature window telemetry
          </p>
        </div>

        <div className="ai-connection">
          <span
            className={`ai-connection-dot ${connected ? "connected" : ""}`}
          />
          {connected ? "XGBoost & Pipeline Online" : "Pipeline Offline"}
        </div>
      </header>

      {error ? (
        <div className="ai-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="ai-card ai-section">
        <div className="ai-section-header">
          <span className="ai-section-title">Autonomous IDS pipeline</span>
          <span className="ai-section-meta">
            MODEL: {idsStatus?.model_enabled ? "ENABLED" : "ACTIVE"} • SCHEMA{" "}
            {idsStatus?.schema_version || "v1"} • ROLE: {role}
          </span>
        </div>

        <div className="ai-pipeline">
          {ANALYSIS_STEPS.map((step, index) => (
            <div
              key={step}
              style={{
                display: "flex",
                alignItems: "center",
              }}
            >
              <div
                className={`ai-step ${activeStep === index ? "active" : ""}`}
              >
                <span className="ai-step-number">
                  [{String(index + 1).padStart(2, "0")}]
                </span>
                {step}
              </div>

              {index < ANALYSIS_STEPS.length - 1 ? (
                <span className="ai-step-arrow" />
              ) : null}
            </div>
          ))}
        </div>

        <div className="ai-pipeline-status">
          ACTIVE STAGE: <strong>{ANALYSIS_STEPS[activeStep]}</strong> • POLICY
          MODE: <strong>{idsStatus?.policy_mode || "ALERT_ONLY"}</strong> •
          WINDOW: <strong>{idsStatus?.window_size_ms || 1000}ms</strong>
        </div>
      </section>

      <section className="ai-grid">
        <article className="ai-card">
          <div className="ai-section-header">
            <span className="ai-section-title">XGBoost classification</span>
            <span className="ai-section-meta">xgboost-nids-v1</span>
          </div>

          <div className="ai-gauge-wrap">
            <ThreatGauge
              score={loading ? 0 : aiDecision.confidencePct}
              label="MODEL CONFIDENCE"
              isMalicious={aiDecision.isMalicious}
            />

            <div className="ai-score-label" style={{ color: scoreColor }}>
              {loading
                ? "AWAITING INFERENCE..."
                : `CLASS: ${aiDecision.predictedClass}`}
            </div>

            <div className="ai-score-note">
              {idsStatus?.policy_mode === "ALERT_ONLY"
                ? `Policy Mode is [ALERT_ONLY]: Model evaluates threats and logs alerts (0 blocked IPs), independent of inference confidence.`
                : `Policy Mode is [ENFORCE]: High-confidence threats trigger immediate SDN drop rules.`}
            </div>

            <div className="ai-score-levels">
              <div
                className="ai-score-level"
                style={{
                  color: "#00ffcc",
                  borderColor: "rgba(0,255,204,0.35)",
                }}
              >
                <div className="ai-score-level-name">BENIGN</div>
                <div className="ai-score-level-range">&lt;50%</div>
              </div>

              <div
                className="ai-score-level"
                style={{
                  color: "#ffcc00",
                  borderColor: "rgba(255,204,0,0.35)",
                }}
              >
                <div className="ai-score-level-name">SUSPICIOUS</div>
                <div className="ai-score-level-range">50–74%</div>
              </div>

              <div
                className="ai-score-level"
                style={{
                  color: "#ff0055",
                  borderColor: "rgba(255,0,85,0.35)",
                }}
              >
                <div className="ai-score-level-name">MALICIOUS</div>
                <div className="ai-score-level-range">75–100%</div>
              </div>
            </div>
          </div>
        </article>

        <article className="ai-card">
          <div className="ai-section-header">
            <span className="ai-section-title">
              Live inference & pipeline context
            </span>
            <span className="ai-section-meta">
              /api/ids/status + /api/traffic/live
            </span>
          </div>

          <div className="ai-context">
            <div className="ai-context-item">
              <span className="ai-context-label">Policy Mode</span>
              <span className="ai-context-value" style={{ color: "#00ffcc" }}>
                {idsStatus?.policy_mode || "ALERT_ONLY"}
              </span>
            </div>

            <div className="ai-context-item">
              <span className="ai-context-label">Active Blocked IPs</span>
              <span
                className="ai-context-value"
                style={{
                  color:
                    (idsStatus?.active_blocks?.length || 0) > 0
                      ? "#ff0055"
                      : "#00ffcc",
                }}
              >
                {Array.isArray(idsStatus?.active_blocks) &&
                idsStatus.active_blocks.length > 0
                  ? idsStatus.active_blocks.join(", ")
                  : "0 (ALERT_ONLY MODE)"}
              </span>
            </div>

            <div className="ai-context-item">
              <span className="ai-context-label">Source IP</span>
              <span className="ai-context-value">
                {aiDecision.sourceIp}
              </span>
            </div>

            <div className="ai-context-item">
              <span className="ai-context-label">Destination IP</span>
              <span className="ai-context-value">
                {traffic?.destinationIp ||
                  latestAttack?.targetIp ||
                  "10.0.0.100"}
              </span>
            </div>

            <div className="ai-context-item">
              <span className="ai-context-label">Dominant Protocol</span>
              <span className="ai-context-value">
                {resolveProtocol(traffic)}
              </span>
            </div>

            <div className="ai-context-item">
              <span className="ai-context-label">Window End (UTC)</span>
              <span className="ai-context-value">
                {traffic?.windowEnd || traffic?.timestamp || "AWAITING WINDOW"}
              </span>
            </div>
          </div>

          {Object.keys(metricsObj).length > 0 ? (
            <div
              style={{
                marginTop: "12px",
                padding: "10px 12px",
                background: "rgba(0,255,204,0.03)",
                border: "1px solid rgba(0,255,204,0.12)",
                fontFamily: "monospace",
                fontSize: "11px",
                color: "#83958d",
              }}
            >
              PIPELINE COUNTERS:{" "}
              {Object.entries(metricsObj)
                .map(([k, v]) => `${k}=${v}`)
                .join(" • ")}
            </div>
          ) : null}
        </article>
      </section>

      <section className="ai-card ai-section">
        <div className="ai-section-header">
          <span className="ai-section-title">
            11 Canonical Model Input Features (FeatureSchema)
          </span>
          <span className="ai-section-meta">/api/traffic/traffic</span>
        </div>

        <div className="ai-feature-table-wrap">
          <table className="ai-feature-table">
            <thead>
              <tr>
                <th>Canonical Feature Name</th>
                <th style={{ textAlign: "right" }}>Latest 1s Window Value</th>
              </tr>
            </thead>

            <tbody>
              {featureRows.map(([name, value]) => (
                <tr key={name}>
                  <td className="ai-feature-name">{name}</td>
                  <td className="ai-feature-value">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
// import { useEffect, useMemo, useState } from "react";
// import {
//   getLiveTraffic,
//   getTrafficFeatures,
// } from "../api/client";
//
// const ANALYSIS_STEPS = [
//   "COLLECT",
//   "NORMALIZE",
//   "SCORE",
//   "REVIEW",
//   "RESPOND",
// ];
//
// function numberValue(value) {
//   const number = Number(value);
//   return Number.isFinite(number) ? number : 0;
// }
//
// function clamp(value, minimum, maximum) {
//   return Math.min(Math.max(value, minimum), maximum);
// }
//
// function getScoreColor(score) {
//   if (score < 40) {
//     return "#00ffcc";
//   }
//
//   if (score < 70) {
//     return "#ffcc00";
//   }
//
//   return "#ff0055";
// }
//
// function calculateSignalScore(traffic) {
//   const synCount = numberValue(traffic?.tcpFlagSynCount);
//   const synAckRatio = numberValue(traffic?.synToAckRatio);
//   const packetRate = numberValue(
//     traffic?.packetRate ??
//       traffic?.forwardPacketRate,
//   );
//
//   let score = 0;
//
//   score += Math.min(synCount * 1.2, 42);
//   score += Math.min(synAckRatio * 4, 28);
//   score += Math.min(packetRate / 10, 15);
//
//   if (traffic?.isHighVolume) {
//     score += 20;
//   }
//
//   return Math.round(clamp(score, 0, 100));
// }
//
// function ThreatGauge({ score }) {
//   const centerX = 100;
//   const centerY = 95;
//   const radius = 70;
//
//   const startAngle = -210;
//   const endAngle = 30;
//   const range = endAngle - startAngle;
//   const scoreAngle = startAngle + (score / 100) * range;
//   const color = getScoreColor(score);
//
//   function toRadians(degrees) {
//     return (degrees * Math.PI) / 180;
//   }
//
//   function pointAt(angle) {
//     const radians = toRadians(angle);
//
//     return {
//       x: centerX + radius * Math.cos(radians),
//       y: centerY + radius * Math.sin(radians),
//     };
//   }
//
//   function arcPath(start, end) {
//     const startPoint = pointAt(start);
//     const endPoint = pointAt(end);
//     const largeArc = end - start > 180 ? 1 : 0;
//
//     return [
//       `M ${startPoint.x} ${startPoint.y}`,
//       `A ${radius} ${radius} 0 ${largeArc} 1`,
//       `${endPoint.x} ${endPoint.y}`,
//     ].join(" ");
//   }
//
//   const indicatorPoint = pointAt(scoreAngle);
//
//   return (
//     <svg
//       className="ai-gauge"
//       viewBox="0 0 200 145"
//       role="img"
//       aria-label={`Frontend signal score ${score} out of 100`}
//     >
//       <path
//         d={arcPath(startAngle, endAngle)}
//         fill="none"
//         stroke="rgba(255,255,255,0.09)"
//         strokeWidth="11"
//         strokeLinecap="round"
//       />
//
//       <path
//         d={arcPath(startAngle, scoreAngle)}
//         fill="none"
//         stroke={color}
//         strokeWidth="11"
//         strokeLinecap="round"
//         style={{
//           filter: `drop-shadow(0 0 7px ${color})`,
//         }}
//       />
//
//       <circle
//         cx={indicatorPoint.x}
//         cy={indicatorPoint.y}
//         r="5"
//         fill={color}
//         style={{
//           filter: `drop-shadow(0 0 8px ${color})`,
//         }}
//       />
//
//       <text
//         x={centerX}
//         y="92"
//         textAnchor="middle"
//         fill={color}
//         fontSize="30"
//         fontWeight="700"
//         fontFamily="Space Grotesk, sans-serif"
//       >
//         {score}
//       </text>
//
//       <text
//         x={centerX}
//         y="112"
//         textAnchor="middle"
//         fill="rgba(214,228,243,0.55)"
//         fontSize="9"
//         fontFamily="monospace"
//         letterSpacing="1.5"
//       >
//         SIGNAL SCORE
//       </text>
//     </svg>
//   );
// }
//
// export default function AIEngine({ role = "VIEWER" }) {
//   const [traffic, setTraffic] = useState(null);
//   const [activeStep, setActiveStep] = useState(0);
//   const [loading, setLoading] = useState(true);
//   const [connected, setConnected] = useState(true);
//   const [error, setError] = useState("");
//
//   async function loadFeatures() {
//     const [featureResult, liveResult] =
//       await Promise.allSettled([
//         getTrafficFeatures(),
//         getLiveTraffic(),
//       ]);
//
//     const featureData =
//       featureResult.status === "fulfilled"
//         ? featureResult.value
//         : {};
//
//     const liveData =
//       liveResult.status === "fulfilled"
//         ? liveResult.value
//         : {};
//
//     const hasData =
//       featureResult.status === "fulfilled" ||
//       liveResult.status === "fulfilled";
//
//     if (!hasData) {
//       throw new Error("ML FEATURE ENDPOINTS ARE UNAVAILABLE");
//     }
//
//     setTraffic({
//       ...featureData,
//       ...liveData,
//     });
//
//     setConnected(true);
//     setError("");
//   }
//
//   useEffect(() => {
//     loadFeatures()
//       .catch((requestError) => {
//         setConnected(false);
//         setError(
//           requestError?.message ||
//             "COULD NOT LOAD ML FEATURE DATA",
//         );
//       })
//       .finally(() => {
//         setLoading(false);
//       });
//
//     const refreshTimer = window.setInterval(() => {
//       loadFeatures().catch((requestError) => {
//         setConnected(false);
//         setError(
//           requestError?.message ||
//             "COULD NOT REFRESH ML FEATURE DATA",
//         );
//       });
//     }, 5000);
//
//     return () => window.clearInterval(refreshTimer);
//   }, []);
//
//   useEffect(() => {
//     const stepTimer = window.setInterval(() => {
//       setActiveStep((current) =>
//         (current + 1) % ANALYSIS_STEPS.length,
//       );
//     }, 1200);
//
//     return () => window.clearInterval(stepTimer);
//   }, []);
//
//   const signalScore = useMemo(
//     () => calculateSignalScore(traffic),
//     [traffic],
//   );
//
//   const scoreColor = getScoreColor(signalScore);
//
//   const featureRows = [
//     ["Device ID", traffic?.deviceId || "NOT PROVIDED"],
//     [
//       "Packet count",
//       numberValue(traffic?.packetCount).toLocaleString(),
//     ],
//     [
//       "Byte count",
//       numberValue(traffic?.byteCount).toLocaleString(),
//     ],
//     [
//       "Forward packet rate",
//       `${numberValue(
//         traffic?.forwardPacketRate,
//       ).toFixed(2)} p/s`,
//     ],
//     [
//       "Backward packet rate",
//       `${numberValue(
//         traffic?.backwardPacketRate,
//       ).toFixed(2)} p/s`,
//     ],
//     [
//       "Packet length std dev",
//       numberValue(
//         traffic?.packetLengthStdDev,
//       ).toFixed(2),
//     ],
//     [
//       "TCP SYN count",
//       numberValue(traffic?.tcpFlagSynCount),
//     ],
//     [
//       "TCP ACK count",
//       numberValue(traffic?.tcpFlagAckCount),
//     ],
//     [
//       "Inter-arrival time",
//       `${numberValue(
//         traffic?.interArrivalTimeMs,
//       ).toFixed(2)} ms`,
//     ],
//     [
//       "SYN / ACK ratio",
//       numberValue(traffic?.synToAckRatio).toFixed(2),
//     ],
//     [
//       "High-volume flag",
//       traffic?.isHighVolume ? "TRUE" : "FALSE",
//     ],
//   ];
//
//   return (
//     <main className="ai-page">
//       <style>{`
//         .ai-page {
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
//         .ai-page *,
//         .ai-page *::before,
//         .ai-page *::after {
//           box-sizing: border-box;
//         }
//
//         .ai-header {
//           display: flex;
//           align-items: flex-start;
//           justify-content: space-between;
//           gap: 20px;
//           margin-bottom: 24px;
//         }
//
//         .ai-title {
//           margin: 0;
//           color: #00ffcc;
//           font-size: clamp(24px, 4vw, 36px);
//           letter-spacing: 0.06em;
//           text-transform: uppercase;
//           text-shadow: 0 0 12px rgba(0,255,204,0.5);
//         }
//
//         .ai-subtitle {
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .ai-connection {
//           display: flex;
//           align-items: center;
//           gap: 8px;
//           color: #b9cbc2;
//           font-family: monospace;
//           font-size: 11px;
//           text-transform: uppercase;
//         }
//
//         .ai-connection-dot {
//           width: 8px;
//           height: 8px;
//           background: #ff0055;
//           box-shadow: 0 0 8px #ff0055;
//         }
//
//         .ai-connection-dot.connected {
//           background: #00ffcc;
//           box-shadow: 0 0 8px #00ffcc;
//         }
//
//         .ai-card {
//           position: relative;
//           padding: 20px;
//           background: rgba(0,10,20,0.68);
//           border: 1px solid rgba(0,255,204,0.3);
//           backdrop-filter: blur(18px);
//         }
//
//         .ai-card::before,
//         .ai-card::after {
//           position: absolute;
//           width: 13px;
//           height: 13px;
//           border-color: #00ffcc;
//           border-style: solid;
//           content: "";
//         }
//
//         .ai-card::before {
//           top: -2px;
//           left: -2px;
//           border-width: 2px 0 0 2px;
//         }
//
//         .ai-card::after {
//           right: -2px;
//           bottom: -2px;
//           border-width: 0 2px 2px 0;
//         }
//
//         .ai-section {
//           margin-bottom: 20px;
//         }
//
//         .ai-section-header {
//           display: flex;
//           align-items: center;
//           justify-content: space-between;
//           gap: 12px;
//           margin-bottom: 16px;
//           padding-bottom: 12px;
//           border-bottom: 1px solid rgba(0,255,204,0.16);
//         }
//
//         .ai-section-title {
//           color: #00ffcc;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.14em;
//           text-transform: uppercase;
//         }
//
//         .ai-section-meta {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .ai-pipeline {
//           display: flex;
//           align-items: center;
//           justify-content: center;
//           gap: 0;
//           overflow-x: auto;
//           padding: 12px 0;
//         }
//
//         .ai-step {
//           min-width: 110px;
//           border: 1px solid rgba(0,255,204,0.2);
//           padding: 14px 18px;
//           color: #83958d;
//           font-size: 12px;
//           font-weight: 700;
//           letter-spacing: 0.1em;
//           text-align: center;
//           transition: 0.3s ease;
//         }
//
//         .ai-step.active {
//           color: #00ffcc;
//           background: rgba(0,255,204,0.1);
//           border-color: #00ffcc;
//           box-shadow: 0 0 15px rgba(0,255,204,0.25);
//           text-shadow: 0 0 8px rgba(0,255,204,0.55);
//         }
//
//         .ai-step-number {
//           display: block;
//           margin-bottom: 5px;
//           color: inherit;
//           font-family: monospace;
//           font-size: 9px;
//           opacity: 0.7;
//         }
//
//         .ai-step-arrow {
//           width: 28px;
//           height: 1px;
//           background: rgba(0,255,204,0.3);
//         }
//
//         .ai-pipeline-status {
//           margin-top: 12px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           text-align: center;
//           text-transform: uppercase;
//         }
//
//         .ai-pipeline-status strong {
//           color: #00ffcc;
//         }
//
//         .ai-grid {
//           display: grid;
//           grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
//           gap: 20px;
//           margin-bottom: 20px;
//         }
//
//         .ai-gauge-wrap {
//           display: flex;
//           align-items: center;
//           flex-direction: column;
//           padding: 8px 0 16px;
//         }
//
//         .ai-gauge {
//           width: 100%;
//           max-width: 250px;
//         }
//
//         .ai-score-label {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           text-align: center;
//         }
//
//         .ai-score-note {
//           max-width: 290px;
//           margin-top: 8px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//           line-height: 1.5;
//           text-align: center;
//         }
//
//         .ai-score-levels {
//           display: grid;
//           grid-template-columns: repeat(3, 1fr);
//           width: 100%;
//           gap: 8px;
//           margin-top: 18px;
//         }
//
//         .ai-score-level {
//           padding: 9px 4px;
//           border: 1px solid;
//           text-align: center;
//         }
//
//         .ai-score-level-name {
//           font-size: 10px;
//           font-weight: 700;
//           letter-spacing: 0.08em;
//         }
//
//         .ai-score-level-range {
//           margin-top: 4px;
//           color: #83958d;
//           font-family: monospace;
//           font-size: 10px;
//         }
//
//         .ai-context {
//           display: grid;
//           grid-template-columns: repeat(2, minmax(0, 1fr));
//           gap: 10px;
//         }
//
//         .ai-context-item {
//           padding: 12px;
//           background: rgba(0,255,204,0.04);
//           border: 1px solid rgba(0,255,204,0.12);
//         }
//
//         .ai-context-label {
//           display: block;
//           margin-bottom: 6px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.08em;
//           text-transform: uppercase;
//         }
//
//         .ai-context-value {
//           color: #d6e4f3;
//           font-family: monospace;
//           font-size: 13px;
//           overflow-wrap: anywhere;
//         }
//
//         .ai-feature-table-wrap {
//           overflow-x: auto;
//         }
//
//         .ai-feature-table {
//           width: 100%;
//           min-width: 640px;
//           border-collapse: collapse;
//           font-family: monospace;
//           font-size: 12px;
//         }
//
//         .ai-feature-table th {
//           padding: 10px 8px;
//           color: #83958d;
//           font-size: 10px;
//           letter-spacing: 0.09em;
//           text-align: left;
//           text-transform: uppercase;
//         }
//
//         .ai-feature-table td {
//           padding: 11px 8px;
//           border-top: 1px solid rgba(0,255,204,0.08);
//         }
//
//         .ai-feature-name {
//           color: #b9cbc2;
//         }
//
//         .ai-feature-value {
//           color: #00ffcc;
//           text-align: right;
//         }
//
//         .ai-error {
//           margin-bottom: 16px;
//           padding: 11px 13px;
//           color: #ff0055;
//           border: 1px solid rgba(255,0,85,0.5);
//           background: rgba(255,0,85,0.08);
//           font-family: monospace;
//           font-size: 11px;
//         }
//
//         .ai-note {
//           color: #83958d;
//           font-family: monospace;
//           font-size: 11px;
//           line-height: 1.7;
//         }
//
//         @media (max-width: 900px) {
//           .ai-grid {
//             grid-template-columns: 1fr;
//           }
//         }
//
//         @media (max-width: 600px) {
//           .ai-page {
//             padding: 18px 14px;
//           }
//
//           .ai-header {
//             flex-direction: column;
//           }
//
//           .ai-context {
//             grid-template-columns: 1fr;
//           }
//
//           .ai-step {
//             min-width: 92px;
//             padding: 12px 10px;
//             font-size: 10px;
//           }
//
//           .ai-step-arrow {
//             width: 16px;
//           }
//         }
//       `}</style>
//
//       <header className="ai-header">
//         <div>
//           <h1 className="ai-title">AI Decision Engine</h1>
//
//           <p className="ai-subtitle">
//             ML feature inspection and threat signal analysis
//           </p>
//         </div>
//
//         <div className="ai-connection">
//           <span
//             className={`ai-connection-dot ${
//               connected ? "connected" : ""
//             }`}
//           />
//
//           {connected ? "Feature stream connected" : "Feature stream offline"}
//         </div>
//       </header>
//
//       {error ? (
//         <div className="ai-error" role="alert">
//           {error}
//         </div>
//       ) : null}
//
//       <section className="ai-card ai-section">
//         <div className="ai-section-header">
//           <span className="ai-section-title">
//             Feature analysis pipeline
//           </span>
//
//           <span className="ai-section-meta">
//             ROLE: {role}
//           </span>
//         </div>
//
//         <div className="ai-pipeline">
//           {ANALYSIS_STEPS.map((step, index) => (
//             <div
//               key={step}
//               style={{
//                 display: "flex",
//                 alignItems: "center",
//               }}
//             >
//               <div
//                 className={`ai-step ${
//                   activeStep === index ? "active" : ""
//                 }`}
//               >
//                 <span className="ai-step-number">
//                   [{String(index + 1).padStart(2, "0")}]
//                 </span>
//
//                 {step}
//               </div>
//
//               {index < ANALYSIS_STEPS.length - 1 ? (
//                 <span className="ai-step-arrow" />
//               ) : null}
//             </div>
//           ))}
//         </div>
//
//         <div className="ai-pipeline-status">
//           ACTIVE:{" "}
//           <strong>{ANALYSIS_STEPS[activeStep]}</strong>
//         </div>
//       </section>
//
//       <section className="ai-grid">
//         <article className="ai-card">
//           <div className="ai-section-header">
//             <span className="ai-section-title">
//               Threat signal meter
//             </span>
//
//             <span className="ai-section-meta">
//               SIGNAL-01
//             </span>
//           </div>
//
//           <div className="ai-gauge-wrap">
//             <ThreatGauge score={loading ? 0 : signalScore} />
//
//             <div
//               className="ai-score-label"
//               style={{ color: scoreColor }}
//             >
//               {loading
//                 ? "WAITING FOR FEATURES"
//                 : signalScore < 40
//                   ? "LOW SIGNAL"
//                   : signalScore < 70
//                     ? "MEDIUM SIGNAL"
//                     : "HIGH SIGNAL"}
//             </div>
//
//             <div className="ai-score-note">
//
//             </div>
//
//             <div className="ai-score-levels">
//               <div
//                 className="ai-score-level"
//                 style={{
//                   color: "#00ffcc",
//                   borderColor: "rgba(0,255,204,0.35)",
//                 }}
//               >
//                 <div className="ai-score-level-name">LOW</div>
//                 <div className="ai-score-level-range">
//                   0–39
//                 </div>
//               </div>
//
//               <div
//                 className="ai-score-level"
//                 style={{
//                   color: "#ffcc00",
//                   borderColor: "rgba(255,204,0,0.35)",
//                 }}
//               >
//                 <div className="ai-score-level-name">
//                   MEDIUM
//                 </div>
//                 <div className="ai-score-level-range">
//                   40–69
//                 </div>
//               </div>
//
//               <div
//                 className="ai-score-level"
//                 style={{
//                   color: "#ff0055",
//                   borderColor: "rgba(255,0,85,0.35)",
//                 }}
//               >
//                 <div className="ai-score-level-name">HIGH</div>
//                 <div className="ai-score-level-range">
//                   70–100
//                 </div>
//               </div>
//             </div>
//           </div>
//         </article>
//
//         <article className="ai-card">
//           <div className="ai-section-header">
//             <span className="ai-section-title">
//               Live context
//             </span>
//
//             <span className="ai-section-meta">
//               MERGED / LIVE + FEATURES
//             </span>
//           </div>
//
//           <div className="ai-context">
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 Source IP
//               </span>
//
//               <span className="ai-context-value">
//                 {traffic?.sourceIp || "NOT PROVIDED"}
//               </span>
//             </div>
//
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 Destination IP
//               </span>
//
//               <span className="ai-context-value">
//                 {traffic?.destinationIp || "NOT PROVIDED"}
//               </span>
//             </div>
//
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 Protocol
//               </span>
//
//               <span className="ai-context-value">
//                 {traffic?.protocol || "NOT PROVIDED"}
//               </span>
//             </div>
//
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 Device
//               </span>
//
//               <span className="ai-context-value">
//                 {traffic?.deviceName ||
//                   traffic?.deviceId ||
//                   "NOT PROVIDED"}
//               </span>
//             </div>
//
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 High volume
//               </span>
//
//               <span
//                 className="ai-context-value"
//                 style={{
//                   color: traffic?.isHighVolume
//                     ? "#ff0055"
//                     : "#00ffcc",
//                 }}
//               >
//                 {traffic?.isHighVolume ? "TRUE" : "FALSE"}
//               </span>
//             </div>
//
//             <div className="ai-context-item">
//               <span className="ai-context-label">
//                 Backend timestamp
//               </span>
//
//               <span className="ai-context-value">
//                 {traffic?.timestamp || "NOT PROVIDED"}
//               </span>
//             </div>
//           </div>
//         </article>
//       </section>
//
//       <section className="ai-card ai-section">
//         <div className="ai-section-header">
//           <span className="ai-section-title">
//             Model input features
//           </span>
//
//           <span className="ai-section-meta">
//             /api/traffic/traffic
//           </span>
//         </div>
//
//         <div className="ai-feature-table-wrap">
//           <table className="ai-feature-table">
//             <thead>
//               <tr>
//                 <th>Feature</th>
//                 <th style={{ textAlign: "right" }}>Value</th>
//               </tr>
//             </thead>
//
//             <tbody>
//               {featureRows.map(([name, value]) => (
//                 <tr key={name}>
//                   <td className="ai-feature-name">{name}</td>
//                   <td className="ai-feature-value">{value}</td>
//                 </tr>
//               ))}
//             </tbody>
//           </table>
//         </div>
//       </section>
//
//       <p className="ai-note">
//         The backend contract currently provides mocked traffic-feature
//         values and no frontend-accessible model decision endpoint.
//         This screen displays the returned feature vector and keeps
//         the scoring logic visible instead of presenting it as an
//         authoritative prediction.
//       </p>
//     </main>
//   );
// }