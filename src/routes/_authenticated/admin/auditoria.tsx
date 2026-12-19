import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AuditoriaTela } from "@/components/auditoria/AuditoriaTela";
import { LojaErroAviso } from "@/components/shared/LojaErroAviso";
import { useAcessoAuditoria } from "@/hooks/useAcessoAuditoria";
import { useTenantModules } from "@/hooks/useTenantModules";

export const Route = createFileRoute("/_authenticated/admin/auditoria")({
  component: AuditoriaPage,
});

/**
 * Rota da Auditoria global. Só a GUARDA mora aqui; a tela está em `components/auditoria/`.
 * Quem entra segue o servidor (`_auditoria_pode`): super admin, admin da loja ou a permissão "Ver Auditoria" — decidido por `useAcessoAuditoria`, nunca por `canView("auditoria")`
 * solto (que também liberaria o papel antigo `admin`, recusado pelo banco). Enquanto as permissões ou a loja carregam, nada é decidido nem consultado; se a loja/os módulos
 * não carregaram, o aviso com "Tentar de novo" (padrão do sistema) aparece no lugar de um redirecionamento por engano.
 */
function AuditoriaPage() {
  const acesso = useAcessoAuditoria();
  const { erro, tentando, tentarDeNovo, isLoading } = useTenantModules();
  if (erro) return <LojaErroAviso onTentarDeNovo={tentarDeNovo} tentando={tentando} />;
  if (acesso.carregando || isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="text-sm text-muted-foreground">Carregando…</div>
      </div>
    );
  }
  if (!acesso.pode) return <Navigate to="/" replace />;
  return <AuditoriaTela isSuperAdmin={acesso.isSuperAdmin} podeVoltarAoAdmin={acesso.podeVoltarAoAdmin} />;
}
