import { useState } from "react";
import type { ReactNode } from "react";
import { Icon, Logo } from "../icons.tsx";
import { Link, useLocation, navigate } from "../router.tsx";
import { useApp } from "../store.tsx";
import { Avatar, Sheet } from "./ui.tsx";
import { post } from "../api.ts";
import { QUICK_ACTIONS, CURRENT_STAGE } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";

export function QuickAddSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useApp();
  return (
    <Sheet open={open} onClose={onClose} title={t("quick.title")}>
      <div className="quick-grid">
        {QUICK_ACTIONS.map((a) => {
          const available = a.stage <= CURRENT_STAGE;
          return (
            <button
              key={a.id}
              className="quick-item"
              aria-disabled={!available}
              onClick={() => {
                // Nenhuma ação pendente é simulada: o usuário é informado de quando ela chega.
                if (!available) {
                  onClose();
                  navigate(`/roadmap?stage=${a.stage}`);
                }
              }}
            >
              <span className="card-icon">
                <Icon name={a.icon} />
              </span>
              {t(`quick.${a.id}` as TranslationKey)}
              {!available && <span className="badge">{t("common.stage", { stage: a.stage })}</span>}
            </button>
          );
        })}
      </div>
      <Link to="/roadmap" className="btn ghost block" onClick={onClose} title={t("roadmap.view")}>
        <Icon name="info" size={16} /> {t("roadmap.view")}
      </Link>
    </Sheet>
  );
}

const NAV = [
  { to: "/", icon: "home", key: "nav.home" },
  { to: "/finance", icon: "wallet", key: "nav.finance" },
  { to: "/life", icon: "grid", key: "nav.myLife" },
  { to: "/profile", icon: "user", key: "nav.profile" },
] as const;

function isActive(path: string, to: string) {
  return to === "/" ? path === "/" : path === to || path.startsWith(to + "/");
}

export function Shell({ children, title }: { children: ReactNode; title?: string }) {
  const { me, t, online, refresh, toast, errorText, maintenance } = useApp();
  const { path } = useLocation();
  const [quick, setQuick] = useState(false);
  if (!me) return null;
  const unread = me.unreadNotifications;

  async function logout() {
    await post("/api/auth/logout").catch(() => undefined);
    await refresh();
    navigate("/login", { replace: true });
  }

  async function exitPreview() {
    try {
      await post("/api/admin/preview", { plan: null });
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <>
      {me.plan.simulated && (
        <div className="banner preview" role="status">
          {t("admin.preview.banner", { plan: me.plan.effectiveCode })}
          <button className="btn small dark" onClick={exitPreview}>
            {t("admin.preview.exit")}
          </button>
        </div>
      )}
      {!online && <div className="banner offline">{t("common.offline")}</div>}
      {maintenance !== null && (
        <div className="banner maintenance" role="status">
          <Icon name="alert" size={16} /> {t("maintenance.banner", { message: maintenance })}
        </div>
      )}
      <div className="app">
        <aside className="sidebar" aria-label="Main">
          <div className="brand">
            <Logo size={34} />
            <span>ONOOBI LIFE</span>
          </div>
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className="side-link" ariaCurrent={isActive(path, n.to)}>
              <Icon name={n.icon} /> {t(n.key)}
            </Link>
          ))}
          <Link to="/notifications" className="side-link" ariaCurrent={isActive(path, "/notifications")}>
            <Icon name="bell" /> {t("nav.notifications")}
            {unread > 0 && <span className="badge accent" style={{ marginLeft: "auto" }}>{unread}</span>}
          </Link>
          <Link to="/roadmap" className="side-link" ariaCurrent={isActive(path, "/roadmap")}>
            <Icon name="layout" /> {t("admin.tab.roadmap")}
          </Link>
          {me.user.role === "admin" && (
            <Link to="/admin" className="side-link" ariaCurrent={isActive(path, "/admin")}>
              <Icon name="shieldCheck" /> {t("nav.admin")}
            </Link>
          )}
          <button className="btn primary block" style={{ marginTop: 16 }} onClick={() => setQuick(true)}>
            <Icon name="plus" /> {t("quick.title")}
          </button>
          <div className="spacer" />
          <div className="row" style={{ padding: "12px 8px" }}>
            <Avatar name={me.profile.displayName ?? me.user.email} src={me.profile.avatarDataUrl} />
            <div className="grow">
              <div className="small" style={{ fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis" }}>{me.profile.displayName ?? me.user.email}</div>
              <div className="tiny muted">{me.plan.effectiveCode}</div>
            </div>
            <button className="btn icon small ghost" onClick={logout} aria-label={t("auth.logout")} title={t("auth.logout")}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="brand">
              <Logo size={30} />
              <span>
                ONOOBI <small>LIFE</small>
              </span>
            </div>
            <div className="grow">{title && <span className="sr-only">{title}</span>}</div>
            {me.user.role === "admin" && (
              <Link to="/admin" className="icon-btn" title={t("nav.admin")}>
                <Icon name="shieldCheck" />
                <span className="sr-only">{t("nav.admin")}</span>
              </Link>
            )}
            <Link to="/notifications" className="icon-btn" title={t("nav.notifications")}>
              <Icon name="bell" />
              <span className="sr-only">{t("nav.notifications")}</span>
              {unread > 0 && <span className="dot-badge">{unread > 9 ? "9+" : unread}</span>}
            </Link>
            <Link to="/profile" className="icon-btn" title={t("nav.profile")}>
              <Avatar name={me.profile.displayName ?? me.user.email} src={me.profile.avatarDataUrl} />
            </Link>
          </header>
          <main className="content">{children}</main>
        </div>
      </div>

      <nav className="bottom-nav" aria-label="Main">
        {NAV.slice(0, 2).map((n) => (
          <Link key={n.to} to={n.to} className="nav-item" ariaCurrent={isActive(path, n.to)}>
            <Icon name={n.icon} size={22} />
            {t(n.key)}
          </Link>
        ))}
        <div>
          <button className="fab" onClick={() => setQuick(true)} aria-label={t("nav.add")}>
            <Icon name="plus" size={26} />
          </button>
        </div>
        {NAV.slice(2).map((n) => (
          <Link key={n.to} to={n.to} className="nav-item" ariaCurrent={isActive(path, n.to)}>
            <Icon name={n.icon} size={22} />
            {t(n.key)}
          </Link>
        ))}
      </nav>
      <QuickAddSheet open={quick} onClose={() => setQuick(false)} />
    </>
  );
}
