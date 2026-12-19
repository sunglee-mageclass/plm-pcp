import { useAuth } from "@/hooks/useAuth";
import { podeVerAuditoria } from "@/lib/auditoria/permissao";

/**
 * Quem pode abrir a Auditoria, igual ao servidor (`_auditoria_pode()`): super admin, admin da loja (role `tenant_admin`) ou a permissão `auditoria` com VER.
 * O `canView` do `useAuth` NÃO serve aqui: ele também libera o papel antigo `admin` (bypass `isAdmin`), que o servidor recusa — a tela abriria e a RPC daria 42501.
 * Por isso a permissão é lida da lista efetiva (`permissions`), exatamente como o banco a resolve. `carregando` = as permissões ainda não chegaram (não decidir nada).
 */
export function useAcessoAuditoria(): {
  carregando: boolean;
  pode: boolean;
  isSuperAdmin: boolean;
  /** pode voltar ao painel Admin (a rota `/admin` só abre para admin) */
  podeVoltarAoAdmin: boolean;
} {
  const { loading, isSuperAdmin, isTenantAdmin, isAdmin, permissions } = useAuth();
  const canViewExato = (pagina: string) => permissions.some((p) => p.pagina === pagina && p.pode_ver);
  return {
    carregando: loading,
    pode: podeVerAuditoria({ isSuperAdmin, isTenantAdmin, canView: canViewExato }),
    isSuperAdmin,
    podeVoltarAoAdmin: isAdmin || isSuperAdmin || isTenantAdmin,
  };
}
