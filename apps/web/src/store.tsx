import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { DICTIONARIES, translate, negotiateLanguage, isLanguage } from "@onoobi/shared";
import type { Language, MeResponse, TranslationKey, TParams } from "@onoobi/shared";
import { get, onUnauthorized, ApiError } from "./api.ts";
import { applyAppearance } from "./theme.ts";

type Toast = { id: number; text: string; kind: "info" | "error" };

interface AppState {
  me: MeResponse | null;
  loading: boolean;
  language: Language;
  setLanguage(l: Language): void;
  setMe(me: MeResponse | null): void;
  refresh(): Promise<void>;
  t(key: TranslationKey, params?: TParams): string;
  /** Traduz uma chave vinda do servidor (ex.: notificações). */
  tk(key: string, params?: TParams): string;
  toast(text: string, kind?: Toast["kind"]): void;
  errorText(err: unknown): string;
  toasts: Toast[];
  online: boolean;
  maintenance: string | null;
}

const Ctx = createContext<AppState | null>(null);
const LANG_KEY = "onoobi.lang";

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    /* armazenamento indisponível */
  }
  return negotiateLanguage(navigator.languages ?? [navigator.language]);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [anonLanguage, setAnonLanguage] = useState<Language>(initialLanguage);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [maintenance, setMaintenance] = useState<string | null>(null);

  const language = me?.preferences.language ?? anonLanguage;

  const setMe = useCallback((m: MeResponse | null) => {
    setMeState(m);
    if (m) {
      try {
        localStorage.setItem(LANG_KEY, m.preferences.language);
      } catch {
        /* ignore */
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await get<{ me: MeResponse | null; notice: { maintenance: string } | null }>("/api/auth/session", { silent401: true });
      setMe(r.me);
      setMaintenance(r.notice ? r.notice.maintenance : null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else throw e;
    } finally {
      setLoading(false);
    }
  }, [setMe]);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
    const off = onUnauthorized(() => setMeState(null));
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      off();
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, [refresh]);

  useEffect(() => {
    document.documentElement.lang = language;
    applyAppearance(me?.preferences ?? null);
  }, [language, me?.preferences]);

  const t = useCallback((key: TranslationKey, params?: TParams) => translate(language, key, params), [language]);
  const tk = useCallback(
    (key: string, params?: TParams) => (key in DICTIONARIES["en-US"] ? translate(language, key as TranslationKey, params) : key),
    [language],
  );

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts, { id, text, kind }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 3800);
  }, []);

  const errorText = useCallback(
    (err: unknown) => {
      const code = err instanceof ApiError ? err.code : "INTERNAL";
      return tk(`error.${code}`) === `error.${code}` ? t("error.INTERNAL") : tk(`error.${code}`);
    },
    [t, tk],
  );

  const setLanguage = useCallback(
    (l: Language) => {
      setAnonLanguage(l);
      try {
        localStorage.setItem(LANG_KEY, l);
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const value = useMemo<AppState>(
    () => ({ me, loading, language, setLanguage, setMe, refresh, t, tk, toast, errorText, toasts, online, maintenance }),
    [me, loading, language, setLanguage, setMe, refresh, t, tk, toast, errorText, toasts, online, maintenance],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
}

/** Atualiza parcialmente o "me" em memória após uma alteração confirmada pelo servidor. */
export function useMePatch() {
  const { me, setMe } = useApp();
  return useCallback(
    (fn: (m: MeResponse) => MeResponse) => {
      if (me) setMe(fn(me));
    },
    [me, setMe],
  );
}
