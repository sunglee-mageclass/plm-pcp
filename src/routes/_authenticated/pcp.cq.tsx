import { createFileRoute, Outlet } from "@tanstack/react-router";
import { RequirePermission } from "@/components/RequirePermission";

// CQ do PCP (Deploy F): medidas da peça depois do recebimento na Expedição. Página com permissão PRÓPRIA (`producao_cq_pcp`; NÃO é a `producao_cq` da Expedição, em `/expedicao/cq`).
// Aqui só o portão + `<Outlet />` (molde: `pcp.oficina.tsx`); a lista e a ficha entram como filhas (`pcp.cq.index.tsx`, `pcp.cq.$modeloId.tsx`).
export const Route = createFileRoute("/_authenticated/pcp/cq")({
  component: () => (
    <RequirePermission page="producao_cq_pcp">
      <Outlet />
    </RequirePermission>
  ),
});
