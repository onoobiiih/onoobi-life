import { DebtsPage } from "./pages/Debts.tsx";
import { ReportsPage } from "./pages/Reports.tsx";
import { ReceiptsPage } from "./pages/Receipts.tsx";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { AppProvider, useApp } from "./store.tsx";
import { useLocation, navigate } from "./router.tsx";
import { Shell } from "./components/Shell.tsx";
import { PageLoading, Toasts } from "./components/ui.tsx";
import { LoginPage, RegisterPage, ForgotPasswordPage, ResetPasswordPage } from "./pages/Auth.tsx";
import { OnboardingPage } from "./pages/Onboarding.tsx";
import { DashboardPage } from "./pages/Dashboard.tsx";
import { MyLifePage, NotificationsPage } from "./pages/Hub.tsx";
import { FinanceOverviewPage, AccountsPage, TransactionsPage, BudgetsPage, BillsPage, GoalsPage } from "./pages/Finance.tsx";
import { SettingsPage } from "./pages/Settings.tsx";
import { AdminPage } from "./pages/Admin.tsx";
import { RoadmapPage } from "./pages/Roadmap.tsx";
import { ModulePage } from "./pages/Module.tsx";

const PUBLIC = ["/login", "/register", "/forgot-password", "/reset-password"];

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return <PageLoading />;
}

function Routes() {
  const { me, loading } = useApp();
  const { path } = useLocation();
  if (loading) return <PageLoading />;

  if (!me) {
    if (path === "/register") return <RegisterPage />;
    if (path === "/forgot-password") return <ForgotPasswordPage />;
    if (path === "/reset-password") return <ResetPasswordPage />;
    if (path === "/login") return <LoginPage />;
    return <Redirect to="/login" />;
  }
  if (PUBLIC.includes(path) && path !== "/reset-password") return <Redirect to="/" />;
  if (path === "/reset-password") return <ResetPasswordPage />;
  // Onboarding inicial: exibido uma vez; depois só pelo botão "Retomar configuração".
  if (!me.profile.onboardingCompletedAt && path === "/") return <Redirect to="/welcome" />;
  if (path === "/welcome") return <OnboardingPage />;

  let page;
  if (path === "/") page = <DashboardPage />;
  else if (path === "/finance") page = <FinanceOverviewPage />;
  else if (path === "/finance/accounts") page = <AccountsPage />;
  else if (path === "/finance/transactions") page = <TransactionsPage />;
  else if (path === "/finance/budgets") page = <BudgetsPage />;
  else if (path === "/finance/bills") page = <BillsPage />;
  else if (path === "/finance/goals") page = <GoalsPage />;
  else if (path === "/finance/debts") page = <DebtsPage />;
  else if (path === "/finance/reports") page = <ReportsPage />;
  else if (path === "/finance/receipts") page = <ReceiptsPage />;
  else if (path === "/life") page = <MyLifePage />;
  else if (path === "/notifications") page = <NotificationsPage />;
  else if (path === "/profile" || path.startsWith("/profile/")) page = <SettingsPage />;
  else if (path === "/admin") page = <AdminPage />;
  else if (path === "/roadmap") page = <RoadmapPage />;
  else if (path.startsWith("/m/")) page = <ModulePage />;
  else return <Redirect to="/" />;
  return <Shell>{page}</Shell>;
}

function App() {
  return (
    <AppProvider>
      <Routes />
      <Toasts />
    </AppProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => undefined));
} else if ("serviceWorker" in navigator && location.hostname === "localhost") {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}
