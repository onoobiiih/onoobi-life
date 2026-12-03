import { useEffect } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { Link, useLocation } from "../router.tsx";
import { MODULES, STAGES, CURRENT_STAGE, FOUNDATION_FEATURES, isModuleReady } from "@onoobi/shared";
import { moduleHref } from "./Module.tsx";
import type { TranslationKey } from "@onoobi/shared";

const NEEDS: Record<number, TranslationKey> = { 5: "roadmap.stage5.needs", 6: "roadmap.stage6.needs", 7: "roadmap.stage7.needs" };

/** Explica as etapas do produto. `admin` acrescenta o passo a passo para avançar. */
export function RoadmapContent({ admin = false }: { admin?: boolean }) {
  const { t, me } = useApp();
  const { query } = useLocation();
  const focus = Number(query.get("stage") ?? 0);
  useEffect(() => {
    if (focus) document.getElementById(`stage-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus]);
  const next = CURRENT_STAGE + 1;

  // Próximo módulo a ser liberado: o primeiro ainda não pronto, na ordem das etapas.
  const nextModule = [...MODULES].sort((a, b) => a.stage - b.stage).find((m) => !isModuleReady(m));

  return (
    <div className="stack">
      <div className="card stack tight">
        <h3 className="row" style={{ gap: 10 }}>
          <span className="card-icon"><Icon name="info" size={18} /></span>
          {t("roadmap.howTitle")}
        </h3>
        <div className="notice success small">
          <Icon name="info" />
          <span>{t("roadmap.notTasks")}</span>
        </div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, color: "var(--muted)" }}>
          <li>{t("roadmap.how1")}</li>
          <li>{t("roadmap.how2")}</li>
          <li>{t("roadmap.how3")}</li>
        </ul>
        <div className="row wrap" style={{ gap: 8, marginTop: 4 }}>
          <span className="chip ready" style={{ cursor: "default" }}><Icon name="check" size={14} /> {t("module.page.available")}</span>
          <span className="tiny faint">{t("module.page.legend")}</span>
        </div>
      </div>

      {admin && (
        <div className="card stack tight" style={{ borderColor: "var(--accent)" }}>
          <h3 className="row" style={{ gap: 10 }}>
            <span className="card-icon"><Icon name="shieldCheck" size={18} /></span>
            {t("roadmap.adminTitle")}
          </h3>
          <ol className="small" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
            <li>{t("roadmap.admin1", { stage: next })}</li>
            <li>{t("roadmap.admin2")}</li>
            <li>{t("roadmap.admin3")}</li>
            <li>{t("roadmap.admin4")}</li>
          </ol>
        </div>
      )}

      <div className="roadmap">
        {STAGES.map((s) => {
          // Ordem de liberação: prontos primeiro, depois os que faltam na ordem em que serão liberados.
          const mods = MODULES.filter((m) => m.stage === s).sort((a, b) => Number(isModuleReady(b)) - Number(isModuleReady(a)));
          const anyReady = mods.some((m) => isModuleReady(m));
          const status = s <= CURRENT_STAGE ? "done" : anyReady ? "inProgress" : s === next ? "next" : "planned";
          return (
            <section key={s} id={`stage-${s}`} className={`roadmap-item ${status} ${focus === s ? "focused" : ""}`}>
              <div className="roadmap-marker">{status === "done" ? <Icon name="check" size={16} /> : s}</div>
              <div className="card stack tight">
                <div className="row between wrap">
                  <h3>
                    {t("common.stage", { stage: s })} — {t(`stage.${s}` as TranslationKey)}
                  </h3>
                  <span className={`badge ${status === "done" ? "accent" : status === "inProgress" ? "info" : status === "next" ? "warning" : ""}`}>{t(`roadmap.status.${status}` as TranslationKey)}</span>
                </div>
                <p className="small muted">{t(`roadmap.stage${s}.desc` as TranslationKey)}</p>
                {s === 1 && (
                  <div className="chips" aria-label={t("roadmap.modules")}>
                    {FOUNDATION_FEATURES.filter((f) => !f.adminOnly || me?.user.role === "admin").map((f) => (
                      <Link key={f.id} to={f.route} className="chip ready" title={t(`feature.${f.id}` as TranslationKey)}>
                        <Icon name="check" size={14} /> {t(`feature.${f.id}` as TranslationKey)} <Icon name="chevronRight" size={12} className="chev" />
                      </Link>
                    ))}
                  </div>
                )}
                {mods.length > 0 && (
                  <div className="chips" aria-label={t("roadmap.modules")}>
                    {mods.map((m) => {
                      const ready = isModuleReady(m);
                      return (
                        <Link key={m.id} to={moduleHref(m)} className={`chip ${ready ? "ready" : "pending"}`} title={t(`module.${m.id}` as TranslationKey)}>
                          <Icon name={ready ? "check" : m.icon} size={14} /> {t(`module.${m.id}` as TranslationKey)}
                          {m.id === nextModule?.id && <span className="badge warning" style={{ marginLeft: 4 }}>{t("roadmap.nextUp")}</span>}
                          <Icon name="chevronRight" size={12} className="chev" />
                        </Link>
                      );
                    })}
                  </div>
                )}
                {NEEDS[s] && status !== "done" && (
                  <p className="tiny faint">
                    <strong>{t("roadmap.needs")}:</strong> {t(NEEDS[s])}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function RoadmapPage() {
  const { t } = useApp();
  return (
    <div className="rise">
      <div className="page-head">
        <div>
          <h1>{t("roadmap.title")}</h1>
          <p>{t("roadmap.subtitle")}</p>
        </div>
        <span className="badge accent">{t("roadmap.current", { stage: CURRENT_STAGE, stageName: t(`stage.${CURRENT_STAGE}` as TranslationKey) })}</span>
      </div>
      <RoadmapContent />
    </div>
  );
}
