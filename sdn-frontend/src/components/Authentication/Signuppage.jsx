import { useState } from "react";
import { signup } from "../../api/client";
import "./Loginpage.css";

const SIGNUP_ROLES = [
  {
    value: "VIEWER",
    label: "Viewer — read-only dashboards",
  },
  {
    value: "ANALYST",
    label: "Analyst — investigate & respond",
  },
];

export default function SignupPage({
  onSignupSuccess,
  onNavigateToLogin,
}) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState("VIEWER");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSignup(event) {
    event.preventDefault();

    setError("");
    setSuccess("");

    const cleanUsername = username.trim();
    const cleanEmail = email.trim();

    if (!cleanUsername || !cleanEmail || !password || !confirmPassword) {
      setError("ALL FIELDS ARE REQUIRED");
      return;
    }

    if (cleanUsername.length < 3 || cleanUsername.length > 50) {
      setError("USERNAME MUST BE BETWEEN 3 AND 50 CHARACTERS");
      return;
    }

    if (password.length < 8) {
      setError("PASSWORD MUST CONTAIN AT LEAST 8 CHARACTERS");
      return;
    }

    if (password !== confirmPassword) {
      setError("PASSWORDS DO NOT MATCH");
      return;
    }

    setLoading(true);

    try {
      // POST /api/auth/signup
      // ADMIN is intentionally not allowed by the API contract.
      await signup(cleanUsername, cleanEmail, password, role);

      setSuccess("ACCOUNT CREATED. REDIRECTING TO LOGIN...");

      window.setTimeout(() => {
        onSignupSuccess?.();
      }, 900);
    } catch (requestError) {
      setError(
        requestError?.message || "ACCOUNT CREATION FAILED",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-grid" aria-hidden="true" />

      <section className="auth-card">
        <div className="auth-header">
          <span className="auth-eyebrow">New account</span>

          <h1 className="auth-title">Register access</h1>
        </div>

        <form onSubmit={handleSignup}>
          <label className="auth-field">
            <span className="auth-label">Username</span>

            <input
              type="text"
              name="username"
              value={username}
              placeholder="jane.doe"
              autoComplete="username"
              maxLength={50}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>

          <label className="auth-field">
            <span className="auth-label">Email</span>

            <input
              type="email"
              name="email"
              value={email}
              placeholder="jane.doe@example.com"
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>

          <label className="auth-field">
            <span className="auth-label">Password</span>

            <input
              type="password"
              name="password"
              value={password}
              placeholder="••••••••"
              autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>

          <label className="auth-field">
            <span className="auth-label">Confirm password</span>

            <input
              type="password"
              name="confirmPassword"
              value={confirmPassword}
              placeholder="••••••••"
              autoComplete="new-password"
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>

          <label className="auth-field">
            <span className="auth-label">Access role</span>

            <select
              name="role"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              {SIGNUP_ROLES.map((signupRole) => (
                <option
                  key={signupRole.value}
                  value={signupRole.value}
                >
                  {signupRole.label}
                </option>
              ))}
            </select>
          </label>

          <p className="auth-hint">
            Administrator access is granted separately by an existing
            administrator.
          </p>

          {error ? (
            <div className="auth-error" role="alert">
              <span aria-hidden="true">⚠ </span>
              {error}
            </div>
          ) : null}

          {success ? (
            <div className="auth-success" role="status">
              {success}
            </div>
          ) : null}

          <button
            type="submit"
            className="auth-submit"
            disabled={loading || Boolean(success)}
          >
            {loading ? "CREATING ACCOUNT..." : "CREATE ACCOUNT"}
          </button>

          <div className="auth-links">
            <button
              type="button"
              className="auth-link"
              onClick={onNavigateToLogin}
            >
              Already have an account? Log in
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}