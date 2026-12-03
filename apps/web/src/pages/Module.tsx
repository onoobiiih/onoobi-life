import { Icon } from "../icons.tsx";
import { Link, useLocation } from "../router.tsx";
import { useApp } from "../store.tsx";
import { MODULES, isModuleReady } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";

/** Destino de um módulo: a tela real quando pronto; senão, a página informativa. */
export function moduleHref(m: { id: string; stage: number; route?: string }): string {
  return isModuleReady(m) ? m.route! : `/m/${m.id}`;
}

export function ModulePage() {
  const { t } = useApp();
  const { path } = useLocation();
  const id = decodeURIComponent(path.split("/")[2] ?? "");
  const m = MODULES.find((x) => x.id === id);
  if (!m) {
    return (
      <div className="card center">
        <p>{t("error.NOT_FOUND")}</p>
        <Link to="/roadmap" className="btn outline small">{t("roadmap.view")}</Link>
      </div>
    );
  }
  const ready = isModuleReady(m);
  const stageName = t(`stage.${m.stage}` as TranslationKey);
  return (
    <div className="rise stack">
      <Link to={`/roadmap?stage=${m.stage}`} className="btn ghost small" title={t("common.back")}>
        <Icon name="chevronLeft" size={16} /> {t("roadmap.title")}
      </Link>
      <section className={`module-hero ${ready ? "ready" : ""}`}>
        <div className="big-icon">
          <Icon name={m.icon} size={28} />
        </div>
        <div className="stack tight grow">
          <div className="row wrap" style={{ gap: 8 }}>
            <h1 style={{ fontSize: "1.5rem" }}>{t(`module.${m.id}` as TranslationKey)}</h1>
            <span className={`badge ${ready ? "accent" : ""}`}>{ready ? t("module.page.available") : t("common.stage", { stage: m.stage })}</span>
          </div>
          <p className="muted">{t(`moduleInfo.${m.id}` as TranslationKey)}</p>
        </div>
      </section>
      {ready ? (
        <Link to={m.route!} className="btn primary" title={t("module.page.open")}>
          {t("module.page.open")} <Icon name="chevronRight" size={16} />
        </Link>
      ) : (
        <div className="notice">
          <Icon name="clock" />
          <div className="stack tight">
            <span>{t("module.page.coming", { stage: m.stage, stageName })}</span>
            <span className="small">{t("roadmap.notTasksShort")}</span>
            <Link to={`/roadmap?stage=${m.stage}`} className="btn small dark" title={t("module.page.seeStage")}>
              {t("module.page.seeStage")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
