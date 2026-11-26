// Visão Geral (Exportar dados editável) — Salvar do STATUS do shooting (Sim/Não por cor), canal próprio.
//   A DATA do shooting (`data_shooting`) é escalar do produto e vai pelo canal escalar (`exportar_salvar_produtos`); só o STATUS passa aqui.
//   ehChaveShootingSuja → a chave de `sujas` é de shooting? (`shooting__<cq_id>__<variante_ordem>`, valor boolean)
//   montarUpdatesShooting → 1 update por CQ tocado, com o `fotografado_variantes` FINAL (estado completo daquele CQ)
//   salvarShooting → UPDATE direto em `controle_qualidade.fotografado_variantes` (mesmo caminho da tela de Lançamentos; sem rev)
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { RespostaItem, ResultadoExport } from "./salvar-produtos";

/** Mesmo valor de `PREFIXO_SHOOTING_SUJA` (PreviaTabela) — a chave é montada lá; o teste anti-drift trava a igualdade. */
export const PREFIXO_SHOOTING = "shooting__";

/** A chave de `sujas` é de status de shooting (`shooting__<cq_id>__<variante_ordem>`)? */
export function ehChaveShootingSuja(k: string): boolean {
  return k.startsWith(PREFIXO_SHOOTING);
}

/** Parse `shooting__<cq_id>__<ordem>` → `{cqId, ordem}`; malformada → null (nunca manda lixo). A ordem é a parte depois do ÚLTIMO `__`. */
export function lerChaveShooting(k: string): { cqId: string; ordem: string } | null {
  if (!ehChaveShootingSuja(k)) return null;
  const resto = k.slice(PREFIXO_SHOOTING.length);
  const i = resto.lastIndexOf("__");
  if (i <= 0) return null;
  const cqId = resto.slice(0, i);
  const ordem = resto.slice(i + 2);
  if (!/^\d+$/.test(ordem)) return null;
  return { cqId, ordem };
}

export type UpdateShooting = {
  cq_id: string;
  /** Só para o relato por produto (o CQ pertence a 1 produto); o UPDATE usa só `cq_id`. */
  modelo_id: string;
  /** Estado FINAL daquele CQ: `{ordem: true}` só das variantes fotografadas (a tela de Lançamentos também só guarda as `true`). */
  fotografado_variantes: Record<string, true>;
};

function ehSim(v: unknown): boolean {
  return v === true || v === "Sim";
}

/**
 * Um update por CQ tocado. ⚠️ O UPDATE substitui o jsonb inteiro do CQ, então o front nunca manda só o toggle: parte do estado ATUAL de
 * TODAS as variantes daquele CQ (as linhas de cor de `linhasCor` com o mesmo `_cq_id`; `shooting_status` "Sim" → true) e aplica por cima os
 * toggles de `sujas` (true liga a ordem, false desliga). Variante "Não" nunca entra no jsonb.
 * Fail-safe: CQ sem linhas de cor em `linhasCor`, ou com variante tocada que não está nelas, NÃO gera update (mandar parcial apagaria o resto);
 * a edição fica em `sujas`. Valor não-booleano e chave malformada são ignorados.
 */
export function montarUpdatesShooting(
  sujas: Map<string, Record<string, unknown>>,
  linhasCor: Record<string, unknown>[],
): UpdateShooting[] {
  const tocados = new Map<string, { modelo_id: string; toggles: Map<string, boolean> }>();
  for (const [modeloId, campos] of sujas) {
    for (const [k, v] of Object.entries(campos)) {
      const c = lerChaveShooting(k);
      if (!c || typeof v !== "boolean") continue;
      const t = tocados.get(c.cqId) ?? { modelo_id: modeloId, toggles: new Map<string, boolean>() };
      t.toggles.set(String(Number(c.ordem)), v);
      tocados.set(c.cqId, t);
    }
  }

  const out: UpdateShooting[] = [];
  for (const [cqId, { modelo_id, toggles }] of tocados) {
    const estado = new Map<string, boolean>(); // ordem → fotografada (estado atual de cada variante do CQ)
    for (const l of linhasCor) {
      if (l._cq_id == null || String(l._cq_id) !== cqId || l._variante_ordem == null) continue;
      estado.set(String(Number(l._variante_ordem)), ehSim(l.shooting_status));
    }
    if (estado.size === 0 || [...toggles.keys()].some((o) => !estado.has(o))) continue; // sem o estado completo: não manda parcial
    for (const [o, v] of toggles) estado.set(o, v);
    const fotografado_variantes: Record<string, true> = {};
    for (const o of [...estado.keys()].sort((a, b) => Number(a) - Number(b))) if (estado.get(o)) fotografado_variantes[o] = true;
    out.push({ cq_id: cqId, modelo_id, fotografado_variantes });
  }
  return out;
}

/** Resultado do canal: o relato por produto (`porLinha`, para `somarResultados`) + quais CQs gravaram (para limpar só as chaves salvas). */
export type ResultadoShooting = ResultadoExport & { cqSalvos: Set<string> };

const PESO: Record<string, number> = { salvo: 0, conflito: 1, erro: 2 };

/** UPDATE direto por CQ (sem rev — é o mesmo modelo da tela de Lançamentos). Lista vazia não chama o banco. Erro de um CQ não derruba os outros. */
export async function salvarShooting(updates: UpdateShooting[]): Promise<ResultadoShooting> {
  const porLinha = new Map<string, RespostaItem>();
  const cqSalvos = new Set<string>();
  for (const it of updates) {
    let r: RespostaItem;
    try {
      const { error } = await supabase
        .from("controle_qualidade")
        .update({ fotografado_variantes: it.fotografado_variantes } as never)
        .eq("id", it.cq_id);
      if (error) throw error;
      cqSalvos.add(it.cq_id);
      r = { status: "salvo" };
    } catch (e) {
      r = { status: "erro", motivo: mensagemErro(e, "Não foi possível salvar.") };
    }
    const ant = porLinha.get(it.modelo_id);
    if (!ant || (PESO[String(r.status)] ?? 2) > (PESO[String(ant.status)] ?? 2)) porLinha.set(it.modelo_id, r);
  }
  let salvos = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else erro++;
  }
  return { salvos, conflito: 0, erro, porLinha, cqSalvos };
}
