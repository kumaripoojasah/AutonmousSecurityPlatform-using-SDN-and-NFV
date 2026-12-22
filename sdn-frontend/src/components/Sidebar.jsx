import { useEffect, useState } from "react";

const NAV_ITEMS = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: "▦",
  },
  {
    key: "topology",
    label: "Topology",
    icon: "◇",
  },
  {
    key: "ai-engine",
    label: "AI Engine",
    icon: "◈",
  },
  {
    key: "firewall",
    label: "Firewall",
    icon: "◆",
  },
  {
    key: "vnf-manager",
    label: "VNF Manager",
    icon: "□",
  },
  {
    key: "traffic",
    label: "Traffic",
    icon: "≋",
  },
  {
    key: "attack-log",
    label: "Attack Log",
    icon: "⚠",
  },
  {
    key: "reports",
    label: "Reports",
    icon: "▤",
  },
];

function getInitials(username) {
  if (!username) {
    return "U";
  }

  return username
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

function formatRole(role) {
  return role ? role.toUpperCase() : "VIEWER";
}

export default function Sidebar({
  activeView,
  username,
  role,
  onNavigate,
  onLogout,
}) {
  const [uptime, setUptime] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUptime((current) => current + 1);
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  function formatUptime(seconds) {
    const hours = Math.floor(seconds / 3600)
      .toString()
      .padStart(2, "0");

    const minutes = Math.floor((seconds % 3600) / 60)
      .toString()
      .padStart(2, "0");

    const remainingSeconds = (seconds % 60)
      .toString()
      .padStart(2, "0");

    return `${hours}:${minutes}:${remainingSeconds}`;
  }

  const displayUsername = username || "Unknown operator";
  const displayRole = formatRole(role);
  const initials = getInitials(username);

  return (
    <aside className="sdn-sidebar">
      <style>{`
        .sdn-sidebar {
          position: fixed;
          inset: 0 auto 0 0;
          z-index: 100;
          display: flex;
          width: 232px;
          flex-direction: column;
          background: rgba(0,8,16,0.94);
          border-right: 1px solid rgba(0,255,204,0.2);
          backdrop-filter: blur(20px);
        }

        .sdn-brand {
          padding: 24px 20px 20px;
          border-bottom: 1px solid rgba(0,255,204,0.15);
        }

        .sdn-brand-name {
          color: #00ffcc;
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.2em;
        }

        .sdn-brand-version {
          margin-top: 4px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
          letter-spacing: 0.1em;
        }

        .sdn-profile {
          position: relative;
          margin: 16px 14px 8px;
          padding: 12px;
          background: rgba(0,255,204,0.045);
          border: 1px solid rgba(0,255,204,0.24);
        }

        .sdn-profile::before,
        .sdn-profile::after {
          position: absolute;
          width: 9px;
          height: 9px;
          border-color: #00ffcc;
          border-style: solid;
          content: "";
        }

        .sdn-profile::before {
          top: -2px;
          left: -2px;
          border-width: 2px 0 0 2px;
        }

        .sdn-profile::after {
          right: -2px;
          bottom: -2px;
          border-width: 0 2px 2px 0;
        }

        .sdn-profile-main {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .sdn-profile-avatar {
          display: grid;
          width: 36px;
          height: 36px;
          flex: 0 0 auto;
          place-items: center;
          color: #001117;
          background: #00ffcc;
          box-shadow: 0 0 12px rgba(0,255,204,0.45);
          font-size: 12px;
          font-weight: 800;
          clip-path: polygon(
            20% 0,
            80% 0,
            100% 20%,
            100% 80%,
            80% 100%,
            20% 100%,
            0 80%,
            0 20%
          );
        }

        .sdn-profile-details {
          min-width: 0;
        }

        .sdn-profile-label {
          margin-bottom: 4px;
          color: #657b78;
          font-family: monospace;
          font-size: 9px;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .sdn-profile-username {
          overflow: hidden;
          color: #d6e4f3;
          font-family: monospace;
          font-size: 12px;
          font-weight: 700;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .sdn-profile-role {
          display: flex;
          align-items: center;
          gap: 5px;
          margin-top: 5px;
          color: #00ffcc;
          font-family: monospace;
          font-size: 9px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .sdn-profile-online-dot {
          width: 5px;
          height: 5px;
          background: #00ffcc;
          box-shadow: 0 0 7px #00ffcc;
        }

        .sdn-navigation {
          flex: 1;
          padding: 12px 0;
          overflow-y: auto;
        }

        .sdn-navigation-button {
          display: flex;
          width: 100%;
          align-items: center;
          gap: 12px;
          border: 0;
          border-left: 2px solid transparent;
          padding: 12px 20px;
          color: #b9cbc2;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-align: left;
          text-transform: uppercase;
          transition: 0.2s ease;
        }

        .sdn-navigation-button:hover {
          color: #00ffcc;
          background: rgba(0,255,204,0.05);
        }

        .sdn-navigation-button.active {
          color: #00ffcc;
          background: rgba(0,255,204,0.08);
          border-left-color: #00ffcc;
          box-shadow: inset 0 0 18px rgba(0,255,204,0.04);
        }

        .sdn-navigation-icon {
          display: inline-flex;
          width: 18px;
          justify-content: center;
          color: currentColor;
          font-size: 16px;
        }

        .sdn-sidebar-footer {
          padding: 16px 20px;
          border-top: 1px solid rgba(0,255,204,0.15);
        }

        .sdn-controller-status {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 7px;
          color: #00ffcc;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.1em;
        }

        .sdn-status-dot {
          width: 7px;
          height: 7px;
          background: #00ffcc;
          box-shadow: 0 0 7px #00ffcc;
          animation: sdnSidebarPulse 2s infinite;
        }

        .sdn-sidebar-uptime,
        .sdn-sidebar-role {
          margin-bottom: 7px;
          color: #83958d;
          font-family: monospace;
          font-size: 10px;
          letter-spacing: 0.06em;
        }

        .sdn-sidebar-role {
          margin-bottom: 14px;
          color: #b9cbc2;
        }

        .sdn-logout-button {
          width: 100%;
          border: 1px solid rgba(255,0,85,0.75);
          padding: 8px 12px;
          color: #ff0055;
          background: transparent;
          cursor: pointer;
          font: inherit;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .sdn-logout-button:hover {
          background: rgba(255,0,85,0.12);
          box-shadow: 0 0 10px rgba(255,0,85,0.25);
        }

        @keyframes sdnSidebarPulse {
          0%, 100% {
            opacity: 1;
          }

          50% {
            opacity: 0.4;
          }
        }

        @media (max-width: 720px) {
          .sdn-sidebar {
            position: relative;
            width: 100%;
            min-height: auto;
            border-right: 0;
            border-bottom: 1px solid rgba(0,255,204,0.2);
          }

          .sdn-brand {
            padding: 16px 18px;
          }

          .sdn-profile {
            margin: 10px 14px;
          }

          .sdn-navigation {
            display: flex;
            gap: 4px;
            padding: 8px;
            overflow-x: auto;
          }

          .sdn-navigation-button {
            width: auto;
            flex: 0 0 auto;
            border-left: 0;
            border-bottom: 2px solid transparent;
            padding: 10px 12px;
            white-space: nowrap;
          }

          .sdn-navigation-button.active {
            border-bottom-color: #00ffcc;
          }

          .sdn-sidebar-footer {
            display: none;
          }
        }
      `}</style>

      <div className="sdn-brand">
        <div className="sdn-brand-name">CYBER_SDN</div>
        <div className="sdn-brand-version">//OS v2.4.1</div>
      </div>

      <section
        className="sdn-profile"
        aria-label="Currently logged-in user"
      >
        <div className="sdn-profile-main">
          <div className="sdn-profile-avatar">
            {initials}
          </div>

          <div className="sdn-profile-details">
            <div className="sdn-profile-label">
              Logged-in operator
            </div>

            <div
              className="sdn-profile-username"
              title={displayUsername}
            >
              {displayUsername}
            </div>

            <div className="sdn-profile-role">
              <span className="sdn-profile-online-dot" />
              {displayRole}
            </div>
          </div>
        </div>
      </section>

      <nav
        className="sdn-navigation"
        aria-label="Main navigation"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.key;

          return (
            <button
              key={item.key}
              type="button"
              className={`sdn-navigation-button ${
                isActive ? "active" : ""
              }`}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onNavigate(item.key)}
            >
              <span className="sdn-navigation-icon">
                {item.icon}
              </span>

              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sdn-sidebar-footer">
        <div className="sdn-controller-status">
          <span className="sdn-status-dot" />
          CONTROLLER ONLINE
        </div>

        <div className="sdn-sidebar-uptime">
          UP {formatUptime(uptime)}
        </div>

        <div className="sdn-sidebar-role">
          ROLE: {displayRole}
        </div>

        <button
          type="button"
          className="sdn-logout-button"
          onClick={onLogout}
        >
          Logout
        </button>
      </div>
    </aside>
  );
}