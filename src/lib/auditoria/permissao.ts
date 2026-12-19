// Permissão "Ver Auditoria" (chave `auditoria`). Regra (migration 600000 + `_auditoria_pode`): SÓ o super admin concede a chave, o papel NUNCA a carrega, mas o admin da loja
// (e o super admin) VÊ a tela pelo cargo, sem linha de permissão. Por isso ela é "só super" na hora de CONCEDER (editor de usuário/papel) e NÃO entra nas páginas
// "sem bypass de admin" (a Integração e o Exportar dados, onde o admin da loja não passa sozinho). Puro: sem React, sem Supabase.

/** A chave da página no catálogo de permissões. */
export const CHAVE_AUDITORIA = "auditoria";

/** `auditoria` e as futuras sub-chaves (`auditoria:…`). */
export function ehChaveDaAuditoria(key: string): boolean {
  return key === CHAVE_AUDITORIA || key.startsWith(`${CHAVE_AUDITORIA}:`);
}

/**
 * A Auditoria só tem "ver": não existe nada para editar nela (a tela só lê e exporta). O editor de permissões esconde a coluna "Editor" dessa linha e nunca
 * grava `pode_editar` nela (M-6) — uma marca de "Editor" ali prometeria um acesso que não existe.
 */
export function ehChaveSoVer(key: string): boolean {
  return ehChaveDaAuditoria(key);
}

/** Texto do traço no lugar da caixa "Editor" das linhas só-ver. */
export const TEXTO_SO_VER = "Esta permissão só tem Leitor (ver) — não há nada para editar.";

/** Módulos cujas chaves só o SUPER ADMIN concede: somem do editor de papel e só aparecem no editor de usuário quando quem edita é o super admin. */
export const MODULOS_SO_SUPER = ["integracao", "exportar_dados", "auditoria"] as const;

export function ehChaveSoSuper(key: string): boolean {
  return key === "integracao" || key.startsWith("integracao:") || key === "exportar_dados" || ehChaveDaAuditoria(key);
}

/** Módulos em que um admin ALVO não tem acesso pelo cargo (precisa da permissão dada): a Auditoria NÃO está aqui — o admin da loja a vê sozinho. */
export const MODULOS_SEM_BYPASS_DO_ALVO = ["integracao", "exportar_dados"] as const;

export function ehChaveSemBypassDeAdmin(key: string): boolean {
  return key === "integracao" || key.startsWith("integracao:") || key === "exportar_dados";
}

/** Quem pode abrir a Auditoria: espelho de `_auditoria_pode()` (super admin, admin da loja, ou a permissão `auditoria` com VER). */
export function podeVerAuditoria(a: { isSuperAdmin: boolean; isTenantAdmin: boolean; canView: (pagina: string) => boolean }): boolean {
  return a.isSuperAdmin || a.isTenantAdmin || a.canView(CHAVE_AUDITORIA);
}

/**
 * A aba "Auditoria" NÃO se renomeia (Config da Loja › Nomenclaturas): o nome é o que o super admin e o suporte procuram, e a tela é de conferência — um nome
 * diferente por loja atrapalharia achar quem fez o quê. O editor de nomenclaturas só lista módulos para os quais isto devolve `true`.
 */
export function moduloRenomeavel(modulo: string): boolean {
  return modulo !== CHAVE_AUDITORIA;
}
