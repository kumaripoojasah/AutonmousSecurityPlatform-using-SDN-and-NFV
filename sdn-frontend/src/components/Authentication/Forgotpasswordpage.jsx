import { useState } from "react";
import "./Loginpage.css";

const API_BASE_URL = "http://localhost:9090";

export default function ForgotPasswordPage({
  onNavigateToLogin,
}) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();

    setError("");
    setSuccess("");

    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setError("EMAIL ADDRESS IS REQUIRED");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/auth/forgot-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: cleanEmail,
          }),
        },
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.message || "PASSWORD RESET REQUEST FAILED",
        );
      }

      /*
       * The backend intentionally returns the same message whether
       * or not the email belongs to an existing account.
       */
      setSuccess(
        data?.message ||
          "If an account exists for that email, a reset link has been sent.",
      );
    } catch (requestError) {
      setError(
        requestError?.message ||
          "COULD NOT REACH THE AUTHENTICATION SERVER",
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
          <span className="auth-eyebrow">Account recovery</span>

          <h1 className="auth-title">Reset password</h1>
        </div>

        {!success ? (
          <form onSubmit={handleSubmit}>
            <label className="auth-field">
              <span className="auth-label">Email address</span>

              <input
                type="email"
                name="email"
                value={email}
                placeholder="jane.doe@example.com"
                autoComplete="email"
                autoFocus
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <p className="auth-hint">
              Enter the email address associated with your account.
            </p>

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
              {loading ? "SENDING..." : "SEND RESET LINK"}
            </button>
          </form>
        ) : (
          <div className="auth-success" role="status">
            {success}

            <p className="auth-hint">
              Check your inbox to continue.
            </p>
          </div>
        )}

        <div className="auth-links">
          <button
            type="button"
            className="auth-link"
            onClick={onNavigateToLogin}
          >
            Back to login
          </button>
        </div>
      </section>
    </main>
  );
}