/** Etapa 2 (parte 2): Scanner de recibos — foto, revisão antes de salvar, biblioteca e duplicados. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { get, post, patch, del, ApiError } from "../api.ts";
import { Sheet, TextField, SelectField, Toggle, Spinner, EmptyState } from "../components/ui.tsx";
import { parseMoney } from "@onoobi/shared";
import { PageHead, MoneyField, confirmDelete, inputFromMinor, useMoney, useAccounts, useCategories } from "./Finance.tsx";

interface Receipt {
  id: string;
  merchant: string | null;
  amountMinor: number | null;
  currency: string;
  date: string;
  category: string | null;
  transactionId: string | null;
  notes: string | null;
  thumb: string | null;
  image?: string;
}

/** Reduz a foto no aparelho: lado maior até `max` px, JPEG. Remove dados de localização (EXIF) por redesenhar. */
async function shrink(file: File, max: number, quality: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ReviewSheet({ photo, onClose, onSaved }: { photo: { image: string; thumb: string }; onClose(): void; onSaved(): void }) {
  const { t, me, toast, errorText } = useApp();
  const money = useMoney();
  const cats = useCategories();
  const { accounts } = useAccounts();
  const active = (accounts ?? []).filter((a) => !a.archived);
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState("");
  const [asExpense, setAsExpense] = useState(true);
  const [accountId, setAccountId] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!accountId && active.length) setAccountId(active[0].id);
  }, [active, accountId]);
  const currency = active.find((a) => a.id === accountId)?.currency ?? me!.preferences.currency;
  const minor = amount.trim() ? parseMoney(amount, currency) : null;
  const canExpense = asExpense && active.length > 0;

  async function save(force = false) {
    setBusy(true);
    try {
      await post("/api/finance/receipts", {
        image: photo.image,
        thumb: photo.thumb,
        merchant: merchant || null,
        amountMinor: minor,
        date,
        category: category || null,
        currency,
        accountId: canExpense ? accountId : null,
        force,
      });
      toast(t("common.saved"));
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === "DUPLICATE") setDup(err.fields?.duplicate === "image" ? t("rcp.dupImage") : t("rcp.dupSimilar"));
      else toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={t("rcp.review")} wide>
      <form
        className="stack"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
      >
        <img src={photo.image} alt={t("rcp.title")} className="receipt-preview" />
        <p className="tiny faint">{t("rcp.ocrNote")}</p>
        <TextField label={t("rcp.merchant")} value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} placeholder="Walmart, Target…" />
        <MoneyField label={t("rcp.amount")} value={amount} onChange={setAmount} currency={currency} required={canExpense} />
        <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <SelectField label={t("tx.category")} value={category} onChange={(e) => setCategory(e.target.value)} options={cats.options("expense")} placeholder={t("common.optional")} />
        {active.length > 0 && <Toggle label={t("rcp.addExpense")} checked={asExpense} onChange={setAsExpense} />}
        {canExpense && (
          <SelectField label={t("rcp.account")} value={accountId} onChange={(e) => setAccountId(e.target.value)} options={active.map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balanceMinor, a.currency)}` }))} />
        )}
        {dup && (
          <div className="notice warning">
            <Icon name="alert" />
            <div className="stack tight">
              <span>{dup}</span>
              <button type="button" className="btn small outline" onClick={() => save(true)} disabled={busy}>
                {t("rcp.saveAnyway")}
              </button>
            </div>
          </div>
        )}
        <button className="btn primary" disabled={busy || (minor === null && amount.trim() !== "") || (canExpense && (minor === null || minor <= 0))}>
          <Icon name="check" size={16} /> {t("common.save")}
        </button>
      </form>
    </Sheet>
  );
}

function DetailSheet({ id, onClose, onChanged }: { id: string; onClose(): void; onChanged(): void }) {
  const { t, toast } = useApp();
  const cats = useCategories();
  const [r, setR] = useState<Receipt | null>(null);
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("");
  const [alsoExpense, setAlsoExpense] = useState(false);
  useEffect(() => {
    get<{ receipt: Receipt }>(`/api/finance/receipts/${id}`).then(({ receipt }) => {
      setR(receipt);
      setMerchant(receipt.merchant ?? "");
      setAmount(receipt.amountMinor === null ? "" : inputFromMinor(receipt.amountMinor));
      setDate(receipt.date);
      setCategory(receipt.category ?? "");
    });
  }, [id]);
  const minor = r && amount.trim() ? parseMoney(amount, r.currency) : null;
  async function save() {
    await patch(`/api/finance/receipts/${id}`, { merchant: merchant || null, amountMinor: minor, date, category: category || null });
    toast(t("common.saved"));
    onChanged();
    onClose();
  }
  async function remove() {
    if (!confirmDelete(t)) return;
    await del(`/api/finance/receipts/${id}${alsoExpense ? "?withExpense=1" : ""}`);
    onChanged();
    onClose();
  }
  return (
    <Sheet open onClose={onClose} title={r?.merchant || t("rcp.title")} wide>
      {!r ? (
        <Spinner />
      ) : (
        <form
          className="stack"
          style={{ marginTop: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <img src={r.image} alt={t("rcp.title")} className="receipt-preview" />
          <span className={`badge ${r.transactionId ? "accent" : ""}`} style={{ alignSelf: "flex-start" }}>{r.transactionId ? t("rcp.linked") : t("rcp.notLinked")}</span>
          <TextField label={t("rcp.merchant")} value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} />
          <MoneyField label={t("rcp.amount")} value={amount} onChange={setAmount} currency={r.currency} required={false} />
          <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          <SelectField label={t("tx.category")} value={category} onChange={(e) => setCategory(e.target.value)} options={cats.options("expense")} placeholder={t("common.optional")} />
          {r.transactionId && <Toggle label={t("rcp.deleteAlsoExpense")} checked={alsoExpense} onChange={setAlsoExpense} />}
          <div className="row between">
            <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} onClick={remove}>
              <Icon name="trash" size={16} /> {t("common.delete")}
            </button>
            <button className="btn primary" disabled={amount.trim() !== "" && (minor === null || minor <= 0)}>{t("common.save")}</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

export function ReceiptsPage() {
  const { t, language, toast } = useApp();
  const money = useMoney();
  const cats = useCategories();
  const [list, setList] = useState<Receipt[] | null>(null);
  const [photo, setPhoto] = useState<{ image: string; thumb: string } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => get<{ receipts: Receipt[] }>("/api/finance/receipts").then((r) => setList(r.receipts)), []);
  useEffect(() => {
    load().catch(() => setList([]));
  }, [load]);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProcessing(true);
    try {
      // Reduz até caber no limite do servidor.
      let image = await shrink(file, 1600, 0.75);
      if (image.length > 3_000_000) image = await shrink(file, 1200, 0.65);
      const thumb = await shrink(file, 240, 0.6);
      setPhoto({ image, thumb });
    } catch {
      toast(t("rcp.badImage"), "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="rise">
      <PageHead
        title={t("module.receipts")}
        hint={t("simple.hint.receipts")}
        action={
          <>
            <button className="btn primary" onClick={() => cameraRef.current?.click()} disabled={processing}>
              <Icon name="camera" size={16} /> {processing ? t("rcp.processing") : t("rcp.take")}
            </button>
            <button className="btn outline" onClick={() => galleryRef.current?.click()} disabled={processing}>
              <Icon name="plus" size={16} /> {t("rcp.pick")}
            </button>
          </>
        }
      />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onFile} data-testid="receipt-camera" />
      <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={onFile} data-testid="receipt-gallery" />
      {!list ? (
        <Spinner />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState icon="scan" title={t("rcp.empty")} />
        </div>
      ) : (
        <div className="receipt-grid">
          {list.map((r) => (
            <button key={r.id} className="receipt-card" onClick={() => setOpenId(r.id)}>
              {r.thumb ? <img src={r.thumb} alt="" /> : <span className="receipt-noimg"><Icon name="scan" size={28} /></span>}
              <span className="receipt-meta">
                <strong>{r.merchant || cats.label(r.category)}</strong>
                <span className="small">{r.amountMinor !== null ? money(r.amountMinor, r.currency) : "—"}</span>
                <span className="tiny faint">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(r.date + "T12:00:00Z"))}</span>
                {r.transactionId && (
                  <span className="tiny" style={{ color: "var(--accent)" }}>
                    <Icon name="check" size={12} /> {t("rcp.linked")}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      {photo && <ReviewSheet photo={photo} onClose={() => setPhoto(null)} onSaved={load} />}
      {openId && (
        <DetailSheet
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}
