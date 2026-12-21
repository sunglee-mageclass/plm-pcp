import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RequirePermission } from "@/components/RequirePermission";
import { MuralPage, type AbaMural } from "@/components/mural/MuralPage";

// Mural (Estilo & Engenharia): a aba vive na URL (?aba=). O padrão é "quadro" e a URL limpa (`/criacao/mural`) abre nele.
// Sem permissão própria: quem pode ver o Planejamento de Produto vê o Mural.
type MuralSearch = { aba?: AbaMural };

export const Route = createFileRoute("/_authenticated/criacao/mural")({
  validateSearch: (s: Record<string, unknown>): MuralSearch => ({
    aba: s.aba === "aprovacoes" ? "aprovacoes" : undefined,
  }),
  component: () => (
    <RequirePermission page="criacao_planejamento">
      <MuralRoute />
    </RequirePermission>
  ),
});

function MuralRoute() {
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  return (
    <MuralPage
      aba={search.aba ?? "quadro"}
      onAba={(aba) => navigate({ search: { aba: aba === "quadro" ? undefined : aba }, replace: true, resetScroll: false })}
    />
  );
}
