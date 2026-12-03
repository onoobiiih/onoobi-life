import { useEffect } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { useLocation } from "../router.tsx";
import { MODULES, STAGES, CURRENT_STAGE } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";

const NEEDS: Record<number, TranslationKey> = { 5: "roadmap.stage5.needs", 6: "roadmap.stage6.needs", 7: "roadmap.stage7.needs" };

/** Explica as etapas do produto. `admin` acrescenta o passo a passo para avançar. */
export function RoadmapContent({ admin = false }: { admin?: boolean }) {
  const { t } = useApp();
  const { query } = useLocation();
  const focus = Number(query.get("stage") ?? 0);
  useEffect(() => {
    if (focus) document.getElementById(`stage-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus]);
  const next = CURRENT_STAGE + 1;

  return (
    <div className="stack">
      <div className="card stack tight">
        <h3 className="row" style={{ gap: 10 }}>
          <span className="card-icon"><Icon name="info" size={18} /></span>
          {t("roadmap.howTitle")}
        </h3>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, color: "var(--muted)" }}>
          <li>{t("roadmap.how1")}</li>
          <li>{t("roadmap.how2")}</li>
          <li>{t("roadmap.how3")}</li>
        </ul>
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
          const status = s <= CURRENT_STAGE ? "done" : s === next ? "next" : "planned";
          const mods = MODULES.filter((m) => m.stage === s);
          return (
            <section key={s} id={`stage-${s}`} className={`roadmap-item ${status} ${focus === s ? "focused" : ""}`}>
              <div className="roadmap-marker">{status === "done" ? <Icon name="check" size={16} /> : s}</div>
              <div className="card stack tight">
                <div className="row between wrap">
                  <h3>
                    {t("common.stage", { stage: s })} — {t(`stage.${s}` as TranslationKey)}
                  </h3>
                  <span className={`badge ${status === "done" ? "accent" : status === "next" ? "warning" : ""}`}>{t(`roadmap.status.${status}` as TranslationKey)}</span>
                </div>
                <p className="small muted">{t(`roadmap.stage${s}.desc` as TranslationKey)}</p>
                {mods.length > 0 && (
                  <div className="chips" aria-label={t("roadmap.modules")}>
                    {mods.map((m) => (
                      <span key={m.id} className="chip" style={{ cursor: "default", display: "inline-flex", gap: 6, alignItems: "center" }}>
                        <Icon name={m.icon} size={14} /> {t(`module.${m.id}` as TranslationKey)}
                      </span>
                    ))}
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
