import { createFileRoute } from "@tanstack/react-router";
import { RequirePermission } from "@/components/RequirePermission";
import { VisaoGeralPage } from "@/components/exportar/VisaoGeralPage";

export const Route = createFileRoute("/_authenticated/visao-geral")({
  component: () => (
    <RequirePermission page="visao_geral">
      <VisaoGeralPage />
    </RequirePermission>
  ),
});
