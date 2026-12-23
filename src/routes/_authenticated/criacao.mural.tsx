import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RequirePermission } from "@/components/RequirePermission";
import { MuralPage, type AbaMural } from "@/components/mural/MuralPage";
import { CHAVES_OPCOES_MURAL } from "@/lib/mural/permissoes";

// Mural (Estilo & Engenharia): a aba vive na URL (?aba=). O padrão é "quadro" e a URL limpa (`/criacao/mural`) abre nele.
// Permissão PRÓPRIA (`criacao_mural`): abrir a tela exige o "Ver" do Mural, e só ele (quem vê o Planejamento de Produto não ganha o Mural). O selo "somente leitura" da página some para quem tem
// o "Editar" do Mural OU qualquer uma das 6 opções (`editarCom`): cada área do Mural decide pela própria bandeira (`useMuralPermissoes`), não pela trava da página.
type MuralSearch = { aba?: AbaMural };

export const Route = createFileRoute("/_authenticated/criacao/mural")({
  validateSearch: (s: Record<string, unknown>): MuralSearch => ({
    aba: s.aba === "aprovacoes" ? "aprovacoes" : undefined,
  }),
  component: () => (
    <RequirePermission page="criacao_mural" editarCom={[...CHAVES_OPCOES_MURAL]}>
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
