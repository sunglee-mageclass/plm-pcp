import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { ExportarDados } from "./ExportarDados";

export function VisaoGeralPage() {
  return (
    <div className="space-y-4 p-4 pb-24 md:p-6">
      <Breadcrumb items={[{ label: "Sistema" }, { label: "Visão Geral" }]} />
      <h1 className="font-display text-2xl font-semibold">Visão Geral</h1>
      <ExportarDados modo="visao-geral" />
    </div>
  );
}
