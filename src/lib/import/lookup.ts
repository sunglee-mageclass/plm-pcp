// Carrega as tabelas de apoio (lookup) e monta Map<nomeNorm, id>.
//
// Todas são tenant-scoped por RLS — o SELECT já vem filtrado pela loja do usuário.
// `normalizeCat` (sem acento/minúsculo/trim) casa "Azul"/"azul "/"AZUL".
// Casos especiais:
//  - cores_apelido: chave composta `${cor_base_id}::${nomeNorm}` (o apelido pertence a uma cor base).
//  - empresas (fornecedor): SEM unique(tenant,nome) → Map<nomeNorm, id[]> (homônimo = aviso).

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCat } from "@/lib/fornecedor-categoria";
import {
  LANCAMENTOS_PADRAO,
  ehErroTabelaAusente,
  normalizarLancamentoOpcoes,
  type LancamentoOpcao,
} from "@/lib/lancamentos-opcoes";
import type { LookupSpec, LookupMaps } from "./types";

/** Lançamentos da loja (RLS = a loja ativa). Banco SEM a tabela = o padrão 1..5; outro erro de leitura SOBE (nunca "lista vazia" por falha). */
async function lerLancamentos(sb: SupabaseClient): Promise<LancamentoOpcao[]> {
  const { data, error } = await sb.from("lancamento_opcoes").select("id, numero, nome").order("numero");
  if (error) {
    if (ehErroTabelaAusente(error)) return [...LANCAMENTOS_PADRAO];
    throw new Error(`Falha ao carregar lançamentos: ${error.message}`);
  }
  return normalizarLancamentoOpcoes(data);
}

/** Carrega UM lookup e devolve o Map (simples ou de arrays quando semUnique). */
async function carregarUm(
  sb: SupabaseClient,
  spec: LookupSpec,
): Promise<Map<string, string> | Map<string, string[]>> {
  // Coluna de tenant_config (ex.: keywords padrão da loja): Map com 1 entrada `valor` (vazio → Map vazio).
  if (spec.tenantConfigCol) {
    const { data } = await sb.from("tenant_config").select(spec.tenantConfigCol).maybeSingle();
    const v = String((data as Record<string, unknown> | null)?.[spec.tenantConfigCol] ?? "").trim();
    const m = new Map<string, string>();
    if (v) m.set("valor", v);
    return m;
  }

  // LANÇAMENTO: chave = NÚMERO e NOME normalizado → número (texto). Os nomes entram DEPOIS: se o nome de um é o número de outro, vale o que a pessoa vê.
  // 2 nomes que normalizam igual ("Verão" e "Verao" convivem no banco): o de MENOR número vence (mesma regra de `resolverLancamento`, colar na grade).
  if (spec.lancamentos) {
    const lista = [...(await lerLancamentos(sb))].sort((a, b) => a.numero - b.numero);
    const m = new Map<string, string>();
    for (const o of lista) m.set(String(o.numero), String(o.numero));
    const nomesVistos = new Set<string>();
    for (const o of lista) {
      const nome = normalizeCat(o.nome);
      if (!nome || nomesVistos.has(nome)) continue;
      nomesVistos.add(nome);
      m.set(nome, String(o.numero));
    }
    return m;
  }

  // GRADE de tamanhos (não é tabela): lê tenant_config.tamanhos_grade e casa TOLERANTE — o
  // número ("34") E a letra ("PPP") apontam p/ a chave completa ("34|PPP"). O "id" é a própria chave.
  if (spec.gradeTamanhos) {
    const { data } = await sb.from("tenant_config").select("tamanhos_grade").maybeSingle();
    const arr = ((data as { tamanhos_grade?: string[] } | null)?.tamanhos_grade ?? []) as string[];
    const grade = arr.length ? arr : ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
    const m = new Map<string, string>();
    for (const chave of grade) {
      m.set(normalizeCat(chave), chave); // "34|ppp" → "34|PPP" (a chave completa também casa)
      const [num, sigla] = chave.split("|");
      if (num) m.set(normalizeCat(num), chave);      // "34" → "34|PPP"
      if (sigla) m.set(normalizeCat(sigla), chave);  // "ppp" → "34|PPP"
    }
    return m;
  }

  const nameCol = spec.nameCol ?? "nome";
  const cols = ["id", nameCol, ...(spec.extraCols ?? [])].join(", ");
  const { data, error } = await sb.from(spec.table).select(cols);
  if (error) throw new Error(`Falha ao carregar ${spec.table}: ${error.message}`);
  const rows = (data ?? []) as unknown as Record<string, unknown>[];

  if (spec.apelidoDeCorBase) {
    const m = new Map<string, string>();
    for (const r of rows) {
      const base = r["cor_base_id"] as string | null;
      const nome = normalizeCat(r[nameCol] as string);
      if (base && nome) m.set(`${base}::${nome}`, r["id"] as string);
    }
    return m;
  }

  if (spec.semUnique) {
    const m = new Map<string, string[]>();
    for (const r of rows) {
      const nome = normalizeCat(r[nameCol] as string);
      if (!nome) continue;
      const arr = m.get(nome) ?? [];
      arr.push(r["id"] as string);
      m.set(nome, arr);
    }
    return m;
  }

  const m = new Map<string, string>();
  for (const r of rows) {
    const nome = normalizeCat(r[nameCol] as string);
    if (nome) m.set(nome, r["id"] as string);
  }
  return m;
}

/** Carrega todos os lookups de um descritor em paralelo → LookupMaps (por spec.id). */
export async function carregarLookups(
  sb: SupabaseClient,
  specs: LookupSpec[],
): Promise<LookupMaps> {
  const entradas = await Promise.all(
    specs.map(async (s) => [s.id, await carregarUm(sb, s)] as const),
  );
  return Object.fromEntries(entradas);
}

// Opção de dropdown (id + nome exibível). Para apelidos, `corBaseId` permite filtrar pela cor base.
export type OpcaoLookup = { id: string; nome: string; corBaseId?: string };
export type OpcoesLookup = Record<string, OpcaoLookup[]>;

/** Carrega as LISTAS (id+nome) de cada lookup, p/ preencher os dropdowns da tabela editável. */
export async function carregarOpcoes(sb: SupabaseClient, specs: LookupSpec[]): Promise<OpcoesLookup> {
  const entradas = await Promise.all(
    specs.map(async (s) => {
      if (s.tenantConfigCol) return [s.id, []] as const; // valor de config, não lista de dropdown
      if (s.lancamentos) {
        // lista de dropdown (como as demais abaixo): falha de leitura = vazia (o `carregarLookups` é quem LANÇA o erro na análise)
        const lista = await lerLancamentos(sb).catch(() => [] as LancamentoOpcao[]);
        return [s.id, lista.map((o) => ({ id: String(o.numero), nome: o.nome }))] as const;
      }
      if (s.gradeTamanhos) {
        const { data } = await sb.from("tenant_config").select("tamanhos_grade").maybeSingle();
        const arr = ((data as { tamanhos_grade?: string[] } | null)?.tamanhos_grade ?? []) as string[];
        const grade = arr.length ? arr : ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
        return [s.id, grade.map((k) => ({ id: k, nome: k.replace("|", " · ") }))] as const;
      }
      const nameCol = s.nameCol ?? "nome";
      const cols = ["id", nameCol, ...(s.extraCols ?? [])].join(", ");
      const { data, error } = await sb.from(s.table).select(cols).order(nameCol);
      if (error) return [s.id, []] as const;
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      const opts: OpcaoLookup[] = rows.map((r) => ({
        id: r["id"] as string,
        nome: String(r[nameCol] ?? ""),
        corBaseId: s.apelidoDeCorBase ? (r["cor_base_id"] as string | undefined) : undefined,
      }));
      return [s.id, opts] as const;
    }),
  );
  return Object.fromEntries(entradas);
}
