import { useState } from "react";

import AuthFlow from "./components/Authentication/AuthFlow";
import Sidebar from "./components/Sidebar";

import AIEngine from "./views/AIEngine";
import AttackLog from "./views/AttackLog";
import DashboardView from "./views/DashboardView";
import Firewall from "./views/Firewall";
import Reports from "./views/Reports";
import Topology from "./views/Topology";
import Traffic from "./views/Traffic";
import VNFManager from "./views/VNFManager";

function readSavedSession() {
  const token = localStorage.getItem("sdn_token");

  if (!token) {
    return null;
  }

  let savedUser = {};

  try {
    savedUser = JSON.parse(
      localStorage.getItem("sdn_user") || "{}",
    );
  } catch {
    savedUser = {};
  }

  return {
    token,
    username:
      localStorage.getItem("sdn_username") ||
      savedUser.username ||
      "",
    role:
      localStorage.getItem("sdn_role") ||
      savedUser.role ||
      "VIEWER",
  };
}

function AuthenticatedApp({ session, onLogout }) {
  const [activeView, setActiveView] = useState("dashboard");

  function renderActiveView() {
    switch (activeView) {
      case "dashboard":
        return (
          <DashboardView
            role={session.role}
            onLogout={onLogout}
          />
        );

      case "topology":
        return <Topology />;

      case "ai-engine":
        return <AIEngine role={session.role} />;

      case "firewall":
        return <Firewall role={session.role} />;

      case "vnf-manager":
        return <VNFManager role={session.role} />;

      case "traffic":
        return <Traffic role={session.role} />;

      case "attack-log":
        return <AttackLog role={session.role} />;

      case "reports":
        return <Reports />;

      default:
        return (
          <DashboardView
            role={session.role}
            onLogout={onLogout}
          />
        );
    }
  }

  return (
    <div className="authenticated-layout">
      <style>{`
        .authenticated-layout {
          min-height: 100vh;
          background: #07151f;
        }

        .authenticated-main {
          min-height: 100vh;
          margin-left: 232px;
        }

        @media (max-width: 720px) {
          .authenticated-main {
            margin-left: 0;
          }
        }
      `}</style>

      <Sidebar
        activeView={activeView}
        username={session.username}
        role={session.role}
        onNavigate={setActiveView}
        onLogout={onLogout}
      />

      <main className="authenticated-main">
        {renderActiveView()}
      </main>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(readSavedSession);

  function handleAuthenticated(data) {
    const nextSession = {
      token: data.token,
      username: data.username || "",
      role: data.role || "VIEWER",
    };

    localStorage.setItem("sdn_token", nextSession.token);
    localStorage.setItem(
      "sdn_username",
      nextSession.username,
    );
    localStorage.setItem("sdn_role", nextSession.role);
    localStorage.setItem(
      "sdn_user",
      JSON.stringify(nextSession),
    );

    setSession(nextSession);
  }

  function handleLogout() {
    localStorage.removeItem("sdn_token");
    localStorage.removeItem("sdn_username");
    localStorage.removeItem("sdn_role");
    localStorage.removeItem("sdn_user");

    setSession(null);
  }

  if (!session) {
    return (
      <AuthFlow
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <AuthenticatedApp
      session={session}
      onLogout={handleLogout}
    />
  );
}