/**
 * "Lançamento" configurável (Cadastro › Atributos › Lançamentos) — helpers PUROS. Desenho:
 * `docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md`.
 *
 * Cada item = NÚMERO interno fixo + NOME editável (`lancamento_opcoes`, 1 linha por loja × número). Os REGISTROS continuam guardando o
 * NÚMERO (texto '1','2'… em `modelos.semana`, `produtos_*.semana` e nas colunas do OTB); a TELA mostra o NOME. Trocar o nome muda a
 * exibição em todo lugar sem regravar nenhum card.
 *
 * Não confundir com `@/lib/lancamentos` (ordinais contíguos do OTB: estrutura semana × data, que não muda).
 *
 * Lista vazia ou banco sem a tabela (42P01/PGRST205) = o PADRÃO 1..5 com nomes "1".."5" (a tela nunca quebra por falta de dado).
 */
import { normalizeCat } from "@/lib/fornecedor-categoria";

export type LancamentoOpcao = { id: string; numero: number; nome: string };

/** Opção de select/filtro: `id` = o NÚMERO em texto (é o que se grava e se compara), `nome` = o que a tela mostra. */
export type OpcaoLancamento = { id: string; nome: string };

/** Prefixo do `id` das opções do PADRÃO (não existem no banco: nada se renomeia/remove nelas). */
export const PREFIXO_ID_PADRAO = "padrao-";

/** O padrão: 1..5 com nomes "1".."5" (o mesmo que o seed do banco cria para toda loja). */
export const LANCAMENTOS_PADRAO: readonly LancamentoOpcao[] = Array.from({ length: 5 }, (_, i) => ({
  id: `${PREFIXO_ID_PADRAO}${i + 1}`,
  numero: i + 1,
  nome: String(i + 1),
}));

/** A lista é a do PADRÃO (sem linha no banco)? Quem edita a lista (o card de Atributos) trava as ações nesse caso. */
export const ehListaPadrao = (lista: readonly LancamentoOpcao[]): boolean =>
  lista.length > 0 && lista.every((o) => o.id.startsWith(PREFIXO_ID_PADRAO));

/** O número de um valor guardado (`'3'`, 3, `' 3 '`) em texto; vazio/null → "". */
export const numeroEmTexto = (v: string | number | null | undefined): string => (v == null ? "" : String(v).trim());

/** Resposta crua do PostgREST (`select id, numero, nome`) → lista ordenada por número; linha malformada é descartada. Vazia → o padrão. */
export function normalizarLancamentoOpcoes(data: unknown): LancamentoOpcao[] {
  const rows = Array.isArray(data) ? data : [];
  const out: LancamentoOpcao[] = [];
  for (const r of rows) {
    const o = r as { id?: unknown; numero?: unknown; nome?: unknown };
    const numero = Number(o?.numero);
    if (typeof o?.id !== "string" || !Number.isInteger(numero) || numero <= 0) continue;
    out.push({ id: o.id, numero, nome: String(o.nome ?? "") });
  }
  out.sort((a, b) => a.numero - b.numero);
  return out.length ? out : [...LANCAMENTOS_PADRAO];
}

/** O NOME do lançamento `numero`. Número que não está na lista (legado/órfão) aparece como o próprio número; vazio → "". */
export function nomeLancamento(lista: readonly LancamentoOpcao[], numero: string | number | null | undefined): string {
  const n = numeroEmTexto(numero);
  if (!n) return "";
  const achou = lista.find((o) => String(o.numero) === n);
  return achou && achou.nome.trim() ? achou.nome : n;
}

/**
 * Opções para select/filtro, na ordem do número. `atual` = o valor gravado no registro: se não está na lista (órfão/legado) entra mesmo
 * assim (com o próprio número como nome) — senão o Select do Radix ficaria em branco num card que tem esse valor.
 */
export function opcoesLancamento(lista: readonly LancamentoOpcao[], atual?: string | number | null): OpcaoLancamento[] {
  const opcoes = [...lista].sort((a, b) => a.numero - b.numero).map((o) => ({ id: String(o.numero), nome: o.nome }));
  const a = numeroEmTexto(atual);
  if (a && !opcoes.some((o) => o.id === a)) opcoes.push({ id: a, nome: a });
  return opcoes;
}

/**
 * Texto digitado/colado/importado → o NÚMERO (texto) do lançamento, ou null. Aceita o NOME (sem diferenciar maiúscula/acento) ou o
 * NÚMERO. O nome vale primeiro: é o que a pessoa vê na tela (se o 1 foi renomeado "2" e o 2 foi renomeado "1", "2" é o lançamento 1).
 */
export function resolverLancamento(lista: readonly LancamentoOpcao[], texto: string | number | null | undefined): string | null {
  const t = numeroEmTexto(texto);
  if (!t) return null;
  const chave = normalizeCat(t);
  const porNome = lista.find((o) => normalizeCat(o.nome) === chave);
  if (porNome) return String(porNome.numero);
  if (/^\d+$/.test(t)) {
    const n = String(Number(t));
    if (lista.some((o) => String(o.numero) === n)) return n;
  }
  return null;
}

/** Erro de LEITURA por tabela inexistente (banco sem a migration): 42P01 (Postgres) ou PGRST205 (cache do PostgREST). */
export function ehErroTabelaAusente(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown } | null;
  const code = String(x?.code ?? "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /lancamento_opcoes/.test(String(x?.message ?? "")) && /does not exist|schema cache/i.test(String(x?.message ?? ""));
}

/**
 * Exportar: troca o número pelo NOME na coluna `chave` ("lancamento") de cada linha de cada nível da resposta do servidor. Devolve uma
 * cópia (a resposta original não é tocada); linha sem a coluna ou com valor vazio fica como veio.
 */
export function nomearLancamentoNasLinhas<T extends { niveis: Record<string, Record<string, unknown>[]> }>(
  dados: T,
  lista: readonly LancamentoOpcao[],
  chave = "lancamento",
): T {
  const niveis: Record<string, Record<string, unknown>[]> = {};
  for (const [nivel, linhas] of Object.entries(dados.niveis)) {
    niveis[nivel] = linhas.map((l) => {
      const v = l[chave];
      if (v == null || v === "") return l;
      return { ...l, [chave]: nomeLancamento(lista, v as string | number) };
    });
  }
  return { ...dados, niveis };
}
