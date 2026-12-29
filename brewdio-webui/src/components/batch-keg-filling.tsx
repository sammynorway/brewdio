import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { getBackend } from "@/lib/db/app-db";

export function BatchKegFilling({ batchId }: { batchId: string }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const { data: kegs = [], isPending, isError } = useQuery({ queryKey: ["kegs"], queryFn: () => getBackend().listKegs() });
  const [open, setOpen] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const available = kegs.filter(keg => keg.status === "clean");
  const recorded = kegs.flatMap(keg => (keg.fills ?? []).filter(fill => fill.batchId === batchId).map(fill => ({ keg, fill })));
  const chosen = available.filter(keg => Object.hasOwn(amounts, keg.id));
  const total = chosen.reduce((sum, keg) => sum + (Number(amounts[keg.id]) || 0), 0);
  const valid = chosen.length > 0 && chosen.every(keg => Number(amounts[keg.id]) > 0 && Number(amounts[keg.id]) <= keg.capacityLiters);
  function begin() { setAmounts({}); setError(""); setOpen(true); }
  async function save() {
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    try {
      await getBackend().fillKegs(batchId, chosen.map(keg => ({ kegId: keg.id, liters: Number(amounts[keg.id]) })), new Date().toISOString());
      await client.invalidateQueries({ queryKey: ["kegs"] });
      setOpen(false);
    } catch (err) {
      setError(String(err).includes("KEG_NOT_AVAILABLE") ? "kegs.fillUnavailable" : "kegs.fillError");
    } finally { setSaving(false); }
  }
  return <Card>
    <CardHeader><CardTitle>{t("kegs.fillingTitle")}</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      {isPending ? <p>{t("kegs.loading")}</p> : isError ? <p role="alert">{t("kegs.loadError")}</p> : <>
        {recorded.length === 0 ? <p className="text-muted-foreground">{t("kegs.noFills")}</p> : <>
          {recorded.map(({ keg, fill }) => <div key={fill.id} className="flex flex-wrap justify-between gap-2 border rounded-md p-3"><Link className="underline" to="/kegs" search={{ keg: keg.id }}>{keg.name}</Link><span>{fill.liters.toLocaleString(i18n.language)} L · {new Date(fill.filledAt).toLocaleDateString(i18n.language)}</span></div>)}
          <p className="font-medium">{t("kegs.totalFilled")} {recorded.reduce((sum, { fill }) => sum + fill.liters, 0).toLocaleString(i18n.language)} L</p>
        </>}
        <Button onClick={begin}>{t("kegs.fillAction")}</Button>
      </>}
      <Dialog open={open} onOpenChange={value => { if (!saving) setOpen(value); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("kegs.fillAction")}</DialogTitle><DialogDescription>{t("kegs.fillDescription")}</DialogDescription></DialogHeader>
          {!available.length && <p>{t("kegs.noCleanKegs")}</p>}
          {available.map(keg => <div key={keg.id} className="space-y-2 border rounded p-3">
            <label className="flex gap-2 items-center"><input type="checkbox" checked={Object.hasOwn(amounts, keg.id)} onChange={event => setAmounts(previous => { const next = { ...previous }; if (event.target.checked) next[keg.id] = String(keg.capacityLiters); else delete next[keg.id]; return next; })} /><span>{keg.name} · {keg.owner} · {keg.capacityLiters} L</span></label>
            {Object.hasOwn(amounts, keg.id) && <><Label htmlFor={"fill-" + keg.id}>{t("kegs.fillAmount")} (L)</Label><Input id={"fill-" + keg.id} type="number" min="0.01" max={keg.capacityLiters} step="any" value={amounts[keg.id]} onChange={event => setAmounts(previous => ({ ...previous, [keg.id]: event.target.value }))} /></>}
          </div>)}
          <p className="font-medium">{t("kegs.totalFilled")} {total.toLocaleString(i18n.language)} L</p>
          {error && <p role="alert" className="text-destructive">{t(error)}</p>}
          <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>{t("kegs.close")}</Button><Button disabled={!valid || saving} onClick={save}>{t("kegs.confirmFill")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </CardContent>
  </Card>;
}
