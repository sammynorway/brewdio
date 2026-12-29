import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Keg } from "@/lib/db/backend";

type PublicKeg = Omit<Keg, "id" | "notes" | "fills"> & { filledAt?: string | null };

export function PublicKegView({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const result = useQuery({
    queryKey: ["public-keg", id],
    queryFn: async (): Promise<PublicKeg | null> => {
      const response = await fetch("/api/v1/public/kegs/" + encodeURIComponent(id), { cache: "no-store" });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Could not load keg");
      return response.json();
    },
    retry: false,
    refetchInterval: 30000,
  });

  const keg = result.data;
  return <section className="mx-auto w-full max-w-lg space-y-4">
    <header className="space-y-1"><p className="font-semibold">brewdio.</p><p className="text-muted-foreground">{t("kegs.publicView")}</p></header>
    {result.isPending ? <p>{t("kegs.loading")}</p> : result.isError ? <p role="alert">{t("kegs.loadError")}</p> : !keg ? <p>{t("kegs.publicNotFound")}</p> :
      <Card>
        <CardHeader><CardTitle className="text-2xl">{keg.name}</CardTitle><p className="font-semibold">{t("kegs.status." + keg.status)}</p></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3">
            <dt>{t("kegs.owner")}</dt><dd>{keg.owner}</dd>
            <dt>{t("kegs.capacity")}</dt><dd>{keg.capacityLiters.toLocaleString(i18n.language)} L</dd>
            {keg.kegType && <><dt>{t("kegs.kegType")}</dt><dd>{keg.kegType}</dd></>}
            {keg.beerName && <><dt>{t("kegs.beerName")}</dt><dd>{keg.beerName}</dd></>}
            {keg.remainingLiters != null && <><dt>{t("kegs.remaining")}</dt><dd>{keg.remainingLiters.toLocaleString(i18n.language)} L</dd></>}
            {keg.filledAt && <><dt>{t("kegs.filledAt")}</dt><dd>{new Date(keg.filledAt).toLocaleDateString(i18n.language)}</dd></>}
            {keg.lastCleaned && <><dt>{t("kegs.lastCleaned")}</dt><dd>{new Date(keg.lastCleaned + "T00:00:00").toLocaleDateString(i18n.language)}</dd></>}
          </dl>
        </CardContent>
      </Card>}
  </section>;
}
