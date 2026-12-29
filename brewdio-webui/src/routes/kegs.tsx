import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KegQrDialog } from "@/components/keg-qr-dialog";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { isAuthenticated } from "@/lib/auth";
import { PublicKegView } from "@/components/public-keg-view";
import { nextKegNumber } from "@/lib/keg-number";
import { getBackend } from "@/lib/db/app-db";
import type { Keg, KegStatus } from "@/lib/db/backend";

export const Route = createFileRoute("/kegs")({
  validateSearch: (search: Record<string, unknown>) => ({ keg: typeof search.keg === "string" ? search.keg : undefined }),
  component: KegsPage,
});
const statuses: KegStatus[] = ["unknown", "clean", "filled", "dirty", "infected", "maintenance"];
const colors = { unknown: "text-muted-foreground", clean: "text-green-500", filled: "text-blue-500", dirty: "text-orange-500", infected: "text-red-500", maintenance: "text-yellow-500" };
const blank: Keg = { id: "", name: "", owner: "", kegType: "", capacityLiters: 19, status: "unknown", beerName: "", remainingLiters: null, lastCleaned: null, notes: "" };

function KegsPage() {
  const { keg } = Route.useSearch();
  if (keg && !isAuthenticated()) return <PublicKegView id={keg} />;
  return <KegInventory />;
}

function KegInventory() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { keg: selectedId } = Route.useSearch();
  const [qrKegs, setQrKegs] = useState<Keg[] | null>(null);
  const { data: kegs = [], isPending, isError } = useQuery({ queryKey: ["kegs"], queryFn: () => getBackend().listKegs() });
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [capacity, setCapacity] = useState("");
  const [search, setSearch] = useState("");
  const [cleaning, setCleaning] = useState<Keg | null>(null);
  const [cleanError, setCleanError] = useState(false);
  const [emptying, setEmptying] = useState<Keg | null>(null);
  const [emptyError, setEmptyError] = useState(false);
  const [editing, setEditing] = useState<Keg | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owners = [...new Set(kegs.map(k => k.owner))].sort();
  const capacities = [...new Set(kegs.map(k => k.capacityLiters))].sort((a,b) => a-b);
  const filtered = kegs.filter(k => (!capacity || k.capacityLiters === Number(capacity)) && (!owner || k.owner === owner) && (!status || k.status === status) && [k.name, k.beerName, k.kegType, k.owner].some(v => v.toLocaleLowerCase().includes(search.toLocaleLowerCase())));
  const visible = selectedId ? kegs.filter(k => k.id === selectedId) : filtered;
  function open(keg: Keg) { setError(null); setEditing({ ...keg }); }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || saving) return;
    const name = editing.name.trim();
    if (kegs.some(k => k.id !== editing.id && k.name.trim().toLowerCase() === name.toLowerCase())) {
      setError("kegs.duplicateNumber");
      return;
    }
    setSaving(true); setError(null);
    try {
      if (editing.id) await getBackend().updateKeg(editing.id, { ...editing, name });
      else await getBackend().createKeg({ ...editing, name });
      await queryClient.invalidateQueries({ queryKey: ["kegs"] });
      setEditing(null);
    } catch (err) { setError(String(err).includes("KEG_NUMBER_DUPLICATE") ? "kegs.duplicateNumber" : "kegs.saveError"); } finally { setSaving(false); }
  }
  async function confirmClean() {
    if (!cleaning || saving) return;
    setSaving(true);
    setCleanError(false);
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    try {
      await getBackend().cleanKeg(cleaning.id, date, cleaning.status === "infected");
      await queryClient.invalidateQueries({ queryKey: ["kegs"] });
      setCleaning(null);
    } catch {
      setCleanError(true);
    } finally {
      setSaving(false);
    }
  }
  async function confirmEmpty() {
    if (!emptying || saving) return;
    setSaving(true);
    setEmptyError(false);
    try {
      await getBackend().emptyKeg(emptying.id, new Date().toISOString());
      await queryClient.invalidateQueries({ queryKey: ["kegs"] });
      setEmptying(null);
    } catch {
      setEmptyError(true);
    } finally {
      setSaving(false);
    }
  }
  if (selectedId && !isPending && !isError && visible.length === 0) return <PublicKegView id={selectedId} />;
  const selectClass = "border border-input bg-background rounded-md px-3 py-2 text-sm";
  return <div className="space-y-6 p-4 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">{t("kegs.title")}</h1><p className="text-muted-foreground">{t("kegs.description")}</p></div><div className="flex flex-wrap gap-2">{!selectedId && <Button variant="outline" disabled={!kegs.length} onClick={() => setQrKegs(kegs)}>{t("kegs.printAll")}</Button>}<Button disabled={isPending || isError} onClick={() => open({ ...blank, name: nextKegNumber(kegs.map(keg => keg.name)) })}>{t("kegs.add")}</Button></div></div>
    {selectedId && <Button asChild variant="outline"><Link to="/kegs" search={{ keg: undefined }}>{t("kegs.backToOverview")}</Link></Button>}
    {!selectedId && <><div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">{statuses.map(s => <button key={s} onClick={() => setStatus(status === s ? "" : s)} className={`rounded-lg border p-3 text-left ${status === s ? "border-primary" : ""}`}><span className={colors[s]}>{t(`kegs.status.${s}`)}</span><div className="text-2xl font-semibold">{kegs.filter(k => k.status === s).length}</div></button>)}</div>
    <div className="flex flex-wrap gap-2"><Input className="max-w-xs" placeholder={t("kegs.search")} value={search} onChange={e => setSearch(e.target.value)} /><select aria-label={t("kegs.owner")} className={selectClass} value={owner} onChange={e => setOwner(e.target.value)}><option value="">{t("kegs.allOwners")}</option>{owners.map(o => <option key={o}>{o}</option>)}</select><select aria-label={t("kegs.state")} className={selectClass} value={status} onChange={e => setStatus(e.target.value)}><option value="">{t("kegs.allStatuses")}</option>{statuses.map(s => <option key={s} value={s}>{t(`kegs.status.${s}`)}</option>)}</select><select aria-label={t("kegs.capacity")} className={selectClass} value={capacity} onChange={e => setCapacity(e.target.value)}><option value="">{t("kegs.allCapacities")}</option>{capacities.map(c => <option key={c} value={c}>{c.toLocaleString()} L</option>)}</select></div></>}
    {isPending ? <p>{t("kegs.loading")}</p> : isError ? <p role="alert">{t("kegs.loadError")}</p> : visible.length === 0 ? <p className="text-muted-foreground">{t(selectedId ? "kegs.kegNotFound" : "kegs.empty")}</p> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{visible.map(k => <Card key={k.id}><CardHeader><CardTitle>{k.name}</CardTitle><span className={colors[k.status]}>{t(`kegs.status.${k.status}`)}</span></CardHeader><CardContent className="space-y-2"><p>{k.owner} · {k.capacityLiters.toLocaleString()} L {k.kegType}</p>{k.beerName && <p>{k.beerName}</p>}{k.remainingLiters != null && <p>{t("kegs.remaining")}: {k.remainingLiters.toLocaleString()} L</p>}{k.lastCleaned && <p>{t("kegs.lastCleaned")}: {new Date(k.lastCleaned + "T00:00:00").toLocaleDateString()}</p>}{k.lastEmptied && <p>{t("kegs.emptiedAt")}: {new Date(k.lastEmptied).toLocaleDateString()}</p>}{k.notes && <p className="whitespace-pre-wrap">{k.notes}</p>}{k.status === "filled" && k.fills?.length ? <p>{t("kegs.filledAt")} {new Date(k.fills[k.fills.length - 1].filledAt).toLocaleDateString()}</p> : null}{k.fills?.length ? <details className="text-sm"><summary>{t("kegs.fillHistory")}</summary>{k.fills.map(fill => <p key={fill.id}>{fill.batchName} · {fill.liters} L · {new Date(fill.filledAt).toLocaleDateString()}{fill.emptiedAt && <> · {t("kegs.emptiedAt")}: {new Date(fill.emptiedAt).toLocaleDateString()}</>}</p>)}</details> : null}<div className="flex flex-wrap gap-2">{(k.status === "dirty" || k.status === "infected") && <Button variant="outline" onClick={() => { setCleanError(false); setCleaning(k); }}>{t(k.status === "infected" ? "kegs.deepClean" : "kegs.markClean")}</Button>}{k.status === "filled" && <Button variant="outline" onClick={() => { setEmptyError(false); setEmptying(k); }}>{t("kegs.emptyKeg")}</Button>}<Button variant="outline" onClick={() => open(k)}>{t("kegs.edit")}</Button><Button variant="outline" onClick={() => setQrKegs([k])}>{t("kegs.qrCode")}</Button>{!selectedId && <Button asChild variant="outline"><Link to="/kegs" search={{ keg: k.id }}>{t("kegs.details")}</Link></Button>}</div></CardContent></Card>)}</div>}
    <Dialog open={cleaning !== null} onOpenChange={open => { if (!open && !saving) setCleaning(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(cleaning?.status === "infected" ? "kegs.deepClean" : "kegs.markClean")} {cleaning?.name}</DialogTitle>
          <DialogDescription>{t(cleaning?.status === "infected" ? "kegs.deepCleanDescription" : "kegs.cleanDescription")}</DialogDescription>
        </DialogHeader>
        {cleanError && <p role="alert" className="text-destructive">{t("kegs.cleanError")}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => setCleaning(null)}>{t("kegs.close")}</Button>
          <Button disabled={saving} onClick={confirmClean}>{t(cleaning?.status === "infected" ? "kegs.deepClean" : "kegs.confirmClean")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={emptying !== null} onOpenChange={open => { if (!open && !saving) setEmptying(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("kegs.emptyKeg")} {emptying?.name}</DialogTitle>
          <DialogDescription>{t("kegs.emptyDescription")}</DialogDescription>
        </DialogHeader>
        {emptyError && <p role="alert" className="text-destructive">{t("kegs.emptyError")}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => setEmptying(null)}>{t("kegs.close")}</Button>
          <Button disabled={saving} onClick={confirmEmpty}>{t("kegs.confirmEmpty")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {qrKegs && <KegQrDialog kegs={qrKegs} onClose={() => setQrKegs(null)} />}
    <Dialog open={editing !== null} onOpenChange={v => { if (!v && !saving) setEditing(null); }}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{editing?.id ? t("kegs.edit") : t("kegs.add")}</DialogTitle><DialogDescription>{t("kegs.description")}</DialogDescription></DialogHeader>{editing && <form onSubmit={save} className="space-y-3">
      {(["name", "owner", "kegType", "beerName"] as const).map(field => <div key={field}><Label htmlFor={field}>{t(`kegs.${field}`)}</Label><Input id={field} required={field === "name" || field === "owner"} value={editing[field]} onChange={e => setEditing({...editing, [field]: e.target.value})} /></div>)}
      <div><Label htmlFor="capacity">{t("kegs.capacity")} (L)</Label><Input id="capacity" type="number" step="any" min="0.01" required value={editing.capacityLiters || ""} onChange={e => setEditing({...editing, capacityLiters: Number(e.target.value)})} /></div>
      <div><Label htmlFor="state">{t("kegs.state")}</Label><select id="state" className={`${selectClass} w-full`} value={editing.status} onChange={e => setEditing({...editing, status: e.target.value as KegStatus})}>{statuses.map(s => <option key={s} value={s}>{t(`kegs.status.${s}`)}</option>)}</select></div>
      <div><Label htmlFor="remaining">{t("kegs.remaining")} (L)</Label><Input id="remaining" type="number" step="any" min="0" max={editing.capacityLiters} value={editing.remainingLiters ?? ""} onChange={e => setEditing({...editing, remainingLiters: e.target.value === "" ? null : Number(e.target.value)})} /></div>
      <div><Label htmlFor="cleaned">{t("kegs.lastCleaned")}</Label><Input id="cleaned" type="date" value={editing.lastCleaned ?? ""} onChange={e => setEditing({...editing, lastCleaned: e.target.value || null})} /></div>
      <div><Label htmlFor="notes">{t("kegs.notes")}</Label><Textarea id="notes" value={editing.notes} onChange={e => setEditing({...editing, notes: e.target.value})} /></div>
      {error && <p role="alert" className="text-destructive">{t(error)}</p>}<DialogFooter><Button disabled={saving} type="submit">{t("kegs.save")}</Button></DialogFooter></form>}</DialogContent></Dialog>
  </div>;
}
