import { createFileRoute } from "@tanstack/react-router";
import { RequirePermission } from "@/components/RequirePermission";
import { MarkupMatrizPage } from "@/components/cadastro/markup/MarkupMatrizPage";
import { useMarkupModo } from "@/components/cadastro/markup/markup-data";

function MarkupRota() {
  const { modo } = useMarkupModo();
  return (
    <div className="container mx-auto max-w-none px-4 py-5">
      <MarkupMatrizPage modoAvancado={modo === "avancado"} />
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/cadastro/markup")({
  component: () => (
    <RequirePermission page="cadastro_markup">
      <MarkupRota />
    </RequirePermission>
  ),
});
