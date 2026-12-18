import { createContext, useContext, useEffect, useState, useMemo, useCallback, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { clearTenantPrefixCache } from "@/lib/storage-tenant";

export type UserPermission = { pagina: string; pode_ver: boolean; pode_editar: boolean };

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isTenantAdmin: boolean;
  permissions: UserPermission[];
  canView: (pagina: string) => boolean;
  canEdit: (pagina: string) => boolean;
  loading: boolean;
  signOut: () => Promise<void>;
}

// Páginas que NUNCA usam o bypass de admin (só super admin direto; os demais precisam da permissão explícita).
const ehPaginaSemBypassAdmin = (pagina: string) =>
  pagina === "integracao" || pagina.startsWith("integracao:") || pagina === "exportar_dados"
  || pagina === "criacao_planejamento:preco_venda" || pagina === "criacao_planejamento:preco_atacado"
  || pagina === "criacao_planejamento:fechar_custo" || pagina === "criacao_planejamento:fechar_preco"
  || pagina === "criacao_planejamento:fechar_lacrado"; // Lacrado (dez/2026): a 5ª chave sem bypass de admin

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isTenantAdmin, setIsTenantAdmin] = useState(false);
  const [permissions, setPermissions] = useState<UserPermission[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadProfile = (uid: string) => {
      setTimeout(async () => {
        try {
          // Permissões EFETIVAS: a RPC resolve papel (users.papel_id) + exceções
          // (user_permissions) ao vivo e devolve a lista JÁ achatada {pagina,pode_ver,
          // pode_editar} — canView/canEdit abaixo não mudam. Usuário sem papel → a RPC
          // devolve exatamente as user_permissions dele (retrocompatível). Ver #4d.
          const [{ data: rolesData }, { data: permsData }] = await Promise.all([
            supabase.from("user_roles").select("role").eq("user_id", uid),
            supabase.rpc("minhas_permissoes_efetivas"),
          ]);
          const roles = (rolesData ?? []).map((r) => r.role);
          setIsSuperAdmin(roles.includes("super_admin"));
          setIsTenantAdmin(roles.includes("tenant_admin"));
          setIsAdmin(
            roles.includes("admin") ||
              roles.includes("super_admin") ||
              roles.includes("tenant_admin"),
          );
          setPermissions((permsData ?? []) as UserPermission[]);
        } finally {
          // Só liberamos o gate DEPOIS que roles/permissões chegaram. Setar
          // loading=false antes (como era) deixava um tick com permissions=[] →
          // telas gateadas (Financeiro, abas do Dashboard) piscavam "Acesso negado".
          setLoading(false);
        }
      }, 0);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      // Qualquer mudança de sessão (login/logout/refresh) pode significar outro
      // usuário/loja: invalida o cache módulo-level de tenantPrefix() p/ não vazar
      // o tenant anterior nos uploads.
      clearTenantPrefixCache();
      setSession(newSession);
      setUser(newSession?.user ?? null);
      if (newSession?.user) {
        loadProfile(newSession.user.id);
      } else {
        setIsAdmin(false);
        setIsSuperAdmin(false);
        setIsTenantAdmin(false);
        setPermissions([]);
        setLoading(false);
      }
    });

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setUser(s?.user ?? null);
      // loading só vira false dentro do loadProfile (após perms) ou aqui quando
      // não há usuário — senão pisca "Acesso negado" antes das permissões.
      if (s?.user) loadProfile(s.user.id);
      else setLoading(false);
    });

    // Quando a aba volta ao foco, re-checa role/permissões: se um admin rebaixou
    // ESTE usuário noutra sessão, a sidebar/gates se ajustam sozinhos (sem precisar F5).
    // Não mexe em `loading` → atualização silenciosa, sem flash de "Acesso negado".
    const recheck = () => {
      if (document.visibilityState === "hidden") return;
      supabase.auth.getSession().then(({ data: { session: s } }) => {
        if (s?.user) loadProfile(s.user.id);
      });
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);

  // Admin/super_admin/tenant_admin always bypass page restrictions — EXCEPT the Integração
  // page and the "Exportar dados" page (P-107 A, set/2026; Exportar dados, nov/2026): the owner's rule is that even a tenant_admin must NOT see/use
  // it unless the SUPER ADMIN grants the `integracao` permission to that specific user. Papéis
  // never carry it. So `integracao`/`integracao:*` skip the admin bypass entirely and always
  // fall through to the explicit `permissions` check — only isSuperAdmin passes directly.
  // `exportar_dados` segue a mesma regra (o banco também a recusa sem permissão explícita).
  // O PREÇO de venda (varejo) e o de atacado (`criacao_planejamento:preco_venda` / `:preco_atacado`) também (decisão do dono, nov/2026):
  // admin/tenant_admin NÃO furam — só o super admin concede (Leitor = ver, Editor = editar); super_admin continua passando direto.
  // O banco espelha em `_pode_editar_preco` (sem furo de admin; super_admin fura).
  // Memoizados p/ não recriar o value do contexto a cada render (evita re-render de
  // toda a árvore autenticada que consome useAuth).
  const canView = useCallback((pagina: string) => {
    const isIntegracao = ehPaginaSemBypassAdmin(pagina);
    if (isSuperAdmin) return true;
    if (!isIntegracao && (isAdmin || isTenantAdmin)) return true;
    return permissions.some((p) => p.pagina === pagina && p.pode_ver);
  }, [isSuperAdmin, isAdmin, isTenantAdmin, permissions]);
  const canEdit = useCallback((pagina: string) => {
    const isIntegracao = ehPaginaSemBypassAdmin(pagina);
    if (isSuperAdmin) return true;
    if (!isIntegracao && (isAdmin || isTenantAdmin)) return true;
    return permissions.some((p) => p.pagina === pagina && p.pode_editar);
  }, [isSuperAdmin, isAdmin, isTenantAdmin, permissions]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const value = useMemo(() => ({
    user, session,
    isAdmin, isSuperAdmin, isTenantAdmin,
    permissions, canView, canEdit,
    loading, signOut,
  }), [user, session, isAdmin, isSuperAdmin, isTenantAdmin, permissions, canView, canEdit, loading, signOut]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
