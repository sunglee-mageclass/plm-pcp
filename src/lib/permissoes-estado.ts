// Transformações PURAS do estado do editor de permissões [modularidade F2, F10]. Extraídas do `PermissoesModal` para serem
// testáveis: a regra que importa é que a página de módulo DESLIGADO na loja editada nunca muda por "marcar todos" nem por
// "Voltar ao papel" (o `set_user_permissions` grava o delta: perder a linha apagaria o acesso ao religar o módulo).
import type { ModuleDef, PageDef, PageKey, SectionDef } from "@/lib/permissions-catalog";
import { ehChaveSoVer } from "@/lib/auditoria/permissao";

export type PermLinha = { pode_ver: boolean; pode_editar: boolean };
export type PermState = Record<string, PermLinha>;
export const PERM_VAZIA: PermLinha = { pode_ver: false, pode_editar: false };

/** A página-mãe e a seção `key`, se `key` for seção de alguma página do catálogo. */
function acharSecao(catalogo: readonly ModuleDef[], key: string): { pagina: PageDef; secao: SectionDef } | undefined {
  for (const m of catalogo) {
    for (const pagina of m.pages) {
      const secao = pagina.sections?.find((s) => s.key === key);
      if (secao) return { pagina, secao };
    }
  }
  return undefined;
}

/**
 * Um clique numa caixa do editor de permissões (usuário e papel usam esta mesma função). A regra de sempre: "Editar" liga o "Ver" da PRÓPRIA chave e
 * tirar o "Ver" desliga o "Editar" dela (a Auditoria só tem "Ver"). Mais duas, do Mural próprio (dez/2026):
 *  - seção `soEdicao` (as 6 opções do Mural) é um liga/desliga só, qualquer que seja a coluna clicada: ligar grava {ver,editar} nela e liga o "Ver" da
 *    página-mãe (opção sem o Ver não faz nada no servidor); desligar grava {false,false} só nela;
 *  - tirar o "Ver" de uma página desliga TODAS as seções `soEdicao` dela. Ligar o "Editar" da página NÃO liga nenhuma (o Editar do Mural é só o Duplicar).
 * Pura: devolve um estado novo (ou o mesmo, se a chave não aceita a mudança) e nunca muta o de entrada.
 */
export function alternarPermissao(
  state: PermState,
  key: string,
  field: "pode_ver" | "pode_editar",
  v: boolean,
  catalogo: readonly ModuleDef[],
): PermState {
  if (field === "pode_editar" && ehChaveSoVer(key)) return state; // M-6: a Auditoria só tem "ver"
  const achada = acharSecao(catalogo, key);
  if (achada?.secao.soEdicao) {
    const next: PermState = { ...state, [key]: { pode_ver: v, pode_editar: v } };
    if (v) next[achada.pagina.key] = { ...(state[achada.pagina.key] ?? PERM_VAZIA), pode_ver: true };
    return next;
  }
  const linha: PermLinha = { ...(state[key] ?? PERM_VAZIA), [field]: v };
  if (field === "pode_editar" && v) linha.pode_ver = true;
  if (field === "pode_ver" && !v) linha.pode_editar = false;
  const next: PermState = { ...state, [key]: linha };
  if (field === "pode_ver" && !v) {
    for (const m of catalogo) {
      const pagina = m.pages.find((p) => p.key === key);
      for (const s of pagina?.sections ?? []) if (s.soEdicao) next[s.key] = { ...PERM_VAZIA };
    }
  }
  return next;
}

/** "Marcar todos" (Leitor/Editor) de um módulo. Pula a página de módulo desligado; `soEdicao` só reage ao master Editor. */
export function marcarTodosNoModulo(
  state: PermState,
  mod: ModuleDef | undefined,
  field: "pode_ver" | "pode_editar",
  v: boolean,
  desligada: (key: PageKey) => boolean,
): PermState {
  if (!mod) return state;
  const next = { ...state };
  for (const p of mod.pages) {
    if (desligada(p.key)) continue;
    // M-6: a Auditoria só tem "ver" — o master Editor não a marca (nem desmarca; o Leitor sim).
    if (field === "pode_editar" && ehChaveSoVer(p.key)) continue;
    if (p.soEdicao) {
      if (field === "pode_editar") next[p.key] = { ...next[p.key], pode_editar: v };
      continue;
    }
    next[p.key] = { ...next[p.key], [field]: v };
    if (field === "pode_editar" && v) next[p.key].pode_ver = true;
    if (field === "pode_ver" && !v) next[p.key].pode_editar = false;
  }
  return next;
}

/** "Voltar ao papel": zera as exceções, EXCETO as das páginas de módulo desligado (mantém o valor atual do estado). */
export function voltarAoPapelEstado(
  state: PermState,
  papelBase: PermState,
  pageKeys: readonly PageKey[],
  desligada: (key: PageKey) => boolean,
): PermState {
  const next: PermState = {};
  for (const key of pageKeys) next[key] = desligada(key) ? { ...(state[key] ?? PERM_VAZIA) } : { ...(papelBase[key] ?? PERM_VAZIA) };
  return next;
}

/** Linhas enviadas ao Salvar (usuário comum): TODA página com ver/editar marcado, esmaecida ou não. */
export function montarPermsPayload(pageKeys: readonly PageKey[], state: PermState): { pagina: string; pode_ver: boolean; pode_editar: boolean }[] {
  // M-6: página só-ver (Auditoria) nunca leva `pode_editar` — mesmo que o estado traga true (linha antiga).
  return pageKeys
    .map((k) => ({ pagina: k, ...state[k] }))
    .map((p) => (ehChaveSoVer(p.pagina) ? { ...p, pode_editar: false } : p))
    .filter((p) => p.pode_ver || p.pode_editar);
}
