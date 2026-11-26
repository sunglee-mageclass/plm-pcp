/* eslint-disable @typescript-eslint/no-explicit-any -- `exportar_salvar_grades` fora do types.ts (regen pendente): `as any` no rpc */
// Visão Geral (Exportar dados editável) — Salvar da GRADE planejada (canal próprio, separado do escalar).
//   ehChaveGradeSuja → a chave de `sujas` é de grade? (`gplan__<variante_ordem>__<tam>`; `greal__*` NUNCA é escrita)
//   separarSujas → divide `sujas` em escalar × grade, sem mutar (cada canal só recebe as suas chaves)
//   montarItensGrade → payload de `exportar_salvar_grades` ([{modelo_id, rev, grades:[{variante_numero, grades:{tam:qtd}}]}])
//   salvarGrades → RPC (fatia em blocos de 50, como `salvarProdutos`)
//   somarResultados → relato único dos 2 canais (por produto, pior status vence)
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  MAX_ITENS_POR_CHAMADA,
  normalizarNumerico,
  type RespostaItem,
  type ResultadoExport,
} from "./salvar-produtos";

const PREFIXO_GRADE_PLAN = "gplan__";

/** A chave de `sujas` é de grade planejada (`gplan__<variante_ordem>__<tam>`)? `greal__*` e escalares → false. */
export function ehChaveGradeSuja(k: string): boolean {
  return k.startsWith(PREFIXO_GRADE_PLAN);
}

export type ItemGrade = {
  modelo_id: string;
  rev: unknown;
  grades: { variante_numero: number; grades: Record<string, number> }[];
};

/** Divide `sujas` em duas visões (sem mutar): só chaves escalares × só chaves de grade. Registro que fica vazio some da visão. */
export function separarSujas(sujas: Map<string, Record<string, unknown>>): {
  escalar: Map<string, Record<string, unknown>>;
  grade: Map<string, Record<string, unknown>>;
} {
  const escalar = new Map<string, Record<string, unknown>>();
  const grade = new Map<string, Record<string, unknown>>();
  for (const [id, campos] of sujas) {
    const e: Record<string, unknown> = {};
    const g: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(campos)) (ehChaveGradeSuja(k) ? g : e)[k] = v;
    if (Object.keys(e).length > 0) escalar.set(id, e);
    if (Object.keys(g).length > 0) grade.set(id, g);
  }
  return { escalar, grade };
}

/** Valor da célula de grade → quantidade inteira ≥ 0. Vazio/null/inválido → 0 (a RPC zera/remove aquele tamanho). */
function quantidade(v: unknown): number {
  const n = normalizarNumerico(v);
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

/**
 * 1 item por produto com célula de grade tocada. Parse da chave: tira `gplan__`, divide no PRIMEIRO `__`
 * → `<variante_ordem>` (só dígitos) + `<tam>` (o resto; tem `|`, nunca `__`). Chave malformada é PULADA (nunca manda lixo).
 * Célula apagada (vazio) vira 0 = zera aquele tamanho. Ignora chaves não-grade (defensivo).
 */
export function montarItensGrade(
  sujas: Map<string, Record<string, unknown>>,
  revPorId: Map<string, { rev: unknown }>,
): ItemGrade[] {
  const itens: ItemGrade[] = [];
  for (const [modeloId, campos] of sujas) {
    const porVariante = new Map<number, Record<string, number>>();
    for (const [k, v] of Object.entries(campos)) {
      if (!ehChaveGradeSuja(k)) continue;
      const resto = k.slice(PREFIXO_GRADE_PLAN.length);
      const i = resto.indexOf("__");
      if (i <= 0) continue;
      const ordem = resto.slice(0, i);
      const tam = resto.slice(i + 2);
      if (!/^\d+$/.test(ordem) || tam === "") continue;
      const vn = Number(ordem);
      const g = porVariante.get(vn) ?? {};
      g[tam] = quantidade(v);
      porVariante.set(vn, g);
    }
    if (porVariante.size === 0) continue;
    itens.push({
      modelo_id: modeloId,
      rev: revPorId.get(modeloId)?.rev ?? null,
      grades: [...porVariante].map(([variante_numero, grades]) => ({ variante_numero, grades })),
    });
  }
  return itens;
}

function lerResposta(data: unknown): { modelo_id: string; r: RespostaItem }[] {
  if (!Array.isArray(data)) return [];
  const out: { modelo_id: string; r: RespostaItem }[] = [];
  for (const x of data) {
    if (x && typeof x === "object" && typeof (x as any).modelo_id === "string") {
      const { modelo_id, status, rev_novo, motivo } = x as any;
      out.push({ modelo_id, r: { status, rev_novo, motivo } });
    }
  }
  return out;
}

function contar(porLinha: Map<string, RespostaItem>): ResultadoExport {
  let salvos = 0;
  let conflito = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else if (r.status === "conflito") conflito++;
    else erro++;
  }
  return { salvos, conflito, erro, porLinha };
}

/** Grava as grades (blocos de 50) e conta por status. Lista vazia não chama a RPC. Bloco que falha vira `erro` nos seus itens. */
export async function salvarGrades(itens: ItemGrade[]): Promise<ResultadoExport> {
  const porLinha = new Map<string, RespostaItem>();
  for (let i = 0; i < itens.length; i += MAX_ITENS_POR_CHAMADA) {
    const bloco = itens.slice(i, i + MAX_ITENS_POR_CHAMADA);
    try {
      const { data, error } = await supabase.rpc("exportar_salvar_grades" as any, { _itens: bloco } as any);
      if (error) throw error;
      for (const { modelo_id, r } of lerResposta(data)) porLinha.set(modelo_id, r);
      for (const it of bloco) {
        if (!porLinha.has(it.modelo_id)) porLinha.set(it.modelo_id, { status: "erro", motivo: "sem_resposta" });
      }
    } catch (e) {
      const motivo = mensagemErro(e, "Não foi possível salvar.");
      for (const it of bloco) porLinha.set(it.modelo_id, { status: "erro", motivo });
    }
  }
  return contar(porLinha);
}

const PESO: Record<string, number> = { salvo: 0, conflito: 1, erro: 2 };

/**
 * Relato único dos 2 canais. Conta POR PRODUTO (um produto com escalar + grade é 1, não 2): o pior status vence
 * (erro > conflito > salvo). Com canais disjuntos é igual à soma dos contadores.
 */
export function somarResultados(a: ResultadoExport, b: ResultadoExport): ResultadoExport {
  const porLinha = new Map<string, RespostaItem>(a.porLinha);
  for (const [id, rb] of b.porLinha) {
    const ra = porLinha.get(id);
    if (!ra || (PESO[String(rb.status)] ?? 2) > (PESO[String(ra.status)] ?? 2)) porLinha.set(id, rb);
  }
  return contar(porLinha);
}
