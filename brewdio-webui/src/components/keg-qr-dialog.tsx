import { useState } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Keg } from "@/lib/db/backend";

function kegUrl(base: string, id: string) {
  const url = new URL(base);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid URL");
  url.pathname = "/kegs";
  url.search = "";
  url.hash = "";
  url.searchParams.set("keg", id);
  return url.toString();
}

export function KegQrDialog({ kegs, onClose }: { kegs: Keg[]; onClose: () => void }) {
  const { t } = useTranslation();
  const [base, setBase] = useState(() => localStorage.getItem("brewdio_keg_label_base") || window.location.origin);
  let labels: Array<{ keg: Keg; url: string }> = [];
  try {
    labels = kegs.map(keg => ({ keg, url: kegUrl(base.trim(), keg.id) }));
  } catch {
    // Invalid addresses cannot produce printable labels.
  }
  const valid = labels.length === kegs.length;
  const renderLabels = () => labels.map(({ keg, url }) => (
    <div key={keg.id} className="keg-qr-label">
      <strong>{keg.name}</strong>
      <QRCodeSVG value={url} size={160} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000" />
      <span>brewdio</span>
    </div>
  ));
  function printLabels() {
    if (!valid) return;
    localStorage.setItem("brewdio_keg_label_base", base.trim());
    window.print();
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("kegs.qrCode")} ({kegs.length})</DialogTitle>
          <DialogDescription>{t("kegs.qrDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="keg-label-url">{t("kegs.labelAddress")}</Label>
          <Input id="keg-label-url" type="url" value={base} onChange={event => setBase(event.target.value)} />
          {!valid && <p role="alert" className="text-destructive">{t("kegs.invalidAddress")}</p>}
        </div>
        <div className="keg-qr-preview">{renderLabels()}</div>
        {labels.length === 1 && <a href={labels[0].url} className="text-sm break-all underline" target="_blank" rel="noreferrer">{labels[0].url}</a>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("kegs.close")}</Button>
          <Button disabled={!valid} onClick={printLabels}>{t("kegs.printLabels")}</Button>
        </DialogFooter>
      </DialogContent>
      {createPortal(<div id="keg-print-sheet" aria-hidden="true">{renderLabels()}</div>, document.body)}
    </Dialog>
  );
}
