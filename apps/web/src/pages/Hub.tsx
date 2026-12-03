import { useEffect, useState } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { Link, navigate } from "../router.tsx";
import { get, post } from "../api.ts";
import { StageBadge, EmptyState } from "../components/ui.tsx";
import { relativeTime } from "../options.ts";
import { MODULES, NOTIFICATION_CATEGORIES, isModuleReady } from "@onoobi/shared";
import { moduleHref } from "./Module.tsx";
import type { ModuleArea, NotificationDto, TranslationKey } from "@onoobi/shared";

function ModuleGrid({ areas }: { areas: ModuleArea[] }) {
  const { t } = useApp();
  return (
    <>
      {areas.map((area) => (
        <section key={area}>
          <h3 className="section-title">{t(`area.${area}` as TranslationKey)}</h3>
          <div className="module-grid">
            {MODULES.filter((m) => m.area === area).map((m) => (
              <button
                key={m.id}
                className={`module-card ${isModuleReady(m) ? "ready" : ""}`}
                onClick={() => navigate(moduleHref(m))}
              >
                <div className="row between">
                  <span className="card-icon">
                    <Icon name={m.icon} size={18} />
                  </span>
                  <StageBadge stage={m.stage} />
                </div>
                <span className="name">{t(`module.${m.id}` as TranslationKey)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function FinancePage() {
  const { t } = useApp();
  return (
    <div className="rise">
      <div className="page-head">
        <div>
          <h1>{t("finance.title")}</h1>
          <p>{t("finance.subtitle")}</p>
        </div>
      </div>
      <div className="notice">
        <Icon name="info" />
        <span className="grow">{t("roadmap.note")}</span>
        <Link to="/roadmap" className="btn small dark" title={t("roadmap.view")}>{t("roadmap.view")}</Link>
      </div>
      <ModuleGrid areas={["finance"]} />
    </div>
  );
}

export function MyLifePage() {
  const { t } = useApp();
  return (
    <div className="rise">
      <div className="page-head">
        <div>
          <h1>{t("myLife.title")}</h1>
          <p>{t("myLife.subtitle")}</p>
        </div>
      </div>
      <div className="notice">
        <Icon name="info" />
        <span className="grow">{t("roadmap.note")}</span>
        <Link to="/roadmap" className="btn small dark" title={t("roadmap.view")}>{t("roadmap.view")}</Link>
      </div>
      <ModuleGrid areas={["life", "savings", "work", "ecosystem"]} />
    </div>
  );
}

export function NotificationsPage() {
  const { t, tk, language, refresh, toast, errorText } = useApp();
  const [items, setItems] = useState<NotificationDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("");

  async function load(before?: string) {
    const qs = new URLSearchParams({ limit: "20" });
    if (before) qs.set("before", before);
    if (category) qs.set("category", category);
    const r = await get<{ items: NotificationDto[]; nextBefore: string | null }>(`/api/notifications?${qs}`);
    setItems((cur) => (before && cur ? [...cur, ...r.items] : r.items));
    setNext(r.nextBefore);
  }
  useEffect(() => {
    setItems(null);
    load().catch((e) => toast(errorText(e), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  async function markRead(id: string) {
    try {
      await post(`/api/notifications/${id}/read`);
      setItems((cur) => cur?.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)) ?? null);
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  async function markAll() {
    try {
      await post("/api/notifications/read-all");
      setItems((cur) => cur?.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) ?? null);
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <div className="rise">
      <div className="page-head">
        <h1>{t("notifications.title")}</h1>
        <button className="btn outline small" onClick={markAll}>
          <Icon name="check" size={16} /> {t("notifications.markAllRead")}
        </button>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={category === ""} onClick={() => setCategory("")}>
          {t("notifications.filterAll")}
        </button>
        {NOTIFICATION_CATEGORIES.map((c) => (
          <button key={c} role="tab" aria-selected={category === c} onClick={() => setCategory(c)}>
            {t(`notifCat.${c}` as TranslationKey)}
          </button>
        ))}
      </div>
      <div className="card">
        {!items ? (
          <p className="muted">{t("common.loading")}</p>
        ) : items.length === 0 ? (
          <EmptyState icon="bell" title={t("notifications.empty")} />
        ) : (
          <div className="list">
            {items.map((n) => (
              <div key={n.id} className="list-item" style={{ alignItems: "flex-start", opacity: n.readAt ? 0.7 : 1 }}>
                <span className="card-icon">
                  <Icon name={n.category === "security" ? "shield" : "bell"} size={18} />
                </span>
                <div className="grow stack tight">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <strong>{tk(n.titleKey, n.params)}</strong>
                    {!n.readAt && <span className="badge accent">●</span>}
                    {n.priority === "high" && <span className="badge danger">!</span>}
                  </div>
                  <p className="small muted">{tk(n.bodyKey, n.params)}</p>
                  <span className="tiny faint">
                    {t(`notifCat.${n.category}` as TranslationKey)} · {relativeTime(n.createdAt, language)}
                  </span>
                </div>
                {!n.readAt && (
                  <button className="btn small ghost" onClick={() => markRead(n.id)}>
                    {t("notifications.markRead")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {next && (
          <button className="btn outline block" style={{ marginTop: 12 }} onClick={() => load(next)}>
            {t("common.next")}
          </button>
        )}
      </div>
    </div>
  );
}
