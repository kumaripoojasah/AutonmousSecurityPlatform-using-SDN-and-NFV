import { useEffect, useState } from "react";
import { login } from "../../api/client";
import "./Loginpage.css";

const BOOT_LINES = [
  "CYBER_SDN//OS v2.4.1",
  "INITIALIZING OPENDAYLIGHT CONTROLLER...",
  "LOADING SECURITY MODULES [OK]",
  "ESTABLISHING OPENFLOW CHANNEL...",
  "MININET TOPOLOGY DETECTED [6 NODES]",
  "VNF ORCHESTRATION ENGINE READY",
  "ACCESS TERMINAL READY.",
];

const LINE_DELAY_MS = 380;

export default function LoginPage({
  onLoginSuccess,
  onNavigateToSignup,
  onNavigateToForgotPassword,
}) {
  const [visibleLines, setVisibleLines] = useState(0);
  const [showForm, setShowForm] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (visibleLines < BOOT_LINES.length) {
      const timer = window.setTimeout(() => {
        setVisibleLines((current) => current + 1);
      }, LINE_DELAY_MS);

      return () => window.clearTimeout(timer);
    }

    const formTimer = window.setTimeout(() => {
      setShowForm(true);
    }, 600);

    return () => window.clearTimeout(formTimer);
  }, [visibleLines]);

  async function handleAuthenticate(event) {
    event.preventDefault();

    const cleanUsername = username.trim();

    if (!cleanUsername || !password) {
      setError("CREDENTIALS REQUIRED");
      return;
    }

    setError("");
    setLoading(true);

    try {
      // POST /api/auth/login
      const data = await login(cleanUsername, password);

      if (!data?.token) {
        throw new Error("Authentication token was not returned.");
      }

      /*
       * These values match the current App.jsx implementation.
       * Later, we can move the session to React state or a secure cookie.
       */
      localStorage.setItem("sdn_token", data.token);
      localStorage.setItem("sdn_role", data.role || "");
      localStorage.setItem("sdn_username", data.username || cleanUsername);
      localStorage.setItem(
        "sdn_user",
        JSON.stringify({
          userId: data.userId,
          username: data.username || cleanUsername,
          role: data.role,
        }),
      );

      onLoginSuccess?.({
        ...data,
        username: data.username || cleanUsername,
      });
    } catch (requestError) {
      setError(
        requestError?.message || "AUTHENTICATION FAILED",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-grid" aria-hidden="true" />

      <section className="login-terminal">
        <div className="boot-log" aria-live="polite">
          {BOOT_LINES.slice(0, visibleLines).map((line, index) => (
            <div className="boot-line" key={line}>
              <span className="boot-arrow">&gt;</span>
              <span className={index === visibleLines - 1 ? "boot-current" : ""}>
                {line}
              </span>

              {index === visibleLines - 1 && !showForm ? (
                <span className="boot-cursor">█</span>
              ) : null}
            </div>
          ))}
        </div>

        {showForm ? (
          <form className="auth-card" onSubmit={handleAuthenticate}>
            <div className="auth-header">
              <span className="auth-eyebrow">
                Authentication required
              </span>

              <h1 className="auth-title">System access</h1>
            </div>

            <label className="auth-field">
              <span className="auth-label">Username</span>

              <input
                type="text"
                name="username"
                value={username}
                placeholder="admin"
                autoComplete="username"
                autoFocus
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>

            <label className="auth-field">
              <span className="auth-label">Password</span>

              <input
                type="password"
                name="password"
                value={password}
                placeholder="••••••••"
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {error ? (
              <div className="auth-error" role="alert">
                <span aria-hidden="true">⚠ </span>
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              className="auth-submit"
              disabled={loading}
            >
              {loading ? "AUTHENTICATING..." : "AUTHENTICATE"}
            </button>

            <div className="auth-links">
              <button
                type="button"
                className="auth-link"
                onClick={onNavigateToForgotPassword}
              >
                Forgot password?
              </button>

              <button
                type="button"
                className="auth-link"
                onClick={onNavigateToSignup}
              >
                New user? Sign up
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </main>
  );
}