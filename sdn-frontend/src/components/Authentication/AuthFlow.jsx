import { useState } from "react";
import LoginPage from "./Loginpage";
import SignupPage from "./Signuppage";
import ForgotPasswordPage from "./Forgotpasswordpage";

export default function AuthFlow({ onAuthenticated }) {
  const [view, setView] = useState("login");

  if (view === "signup") {
    return (
      <SignupPage
        onNavigateToLogin={() => setView("login")}
        onSignupSuccess={() => setView("login")}
      />
    );
  }

  if (view === "forgot") {
    return (
      <ForgotPasswordPage
        onNavigateToLogin={() => setView("login")}
      />
    );
  }

  return (
    <LoginPage
      onLoginSuccess={onAuthenticated}
      onNavigateToSignup={() => setView("signup")}
      onNavigateToForgotPassword={() => setView("forgot")}
    />
  );
}