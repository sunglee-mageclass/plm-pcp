// Visão Geral (Exportar dados editável) — Salvar do STATUS do shooting (Sim/Não por cor), canal próprio.
//   A DATA do shooting (`data_shooting`) é escalar do produto e vai pelo canal escalar (`exportar_salvar_produtos`); só o STATUS passa aqui.
//   ehChaveShootingSuja → a chave de `sujas` é de shooting? (`shooting__<cq_id>__<variante_ordem>`, valor boolean)
//   agruparTogglesShooting → toggles por CQ tocado (puro; NÃO monta estado)
//   aplicarTogglesShooting → toggles POR CIMA do estado real do servidor (puro)
//   salvarShooting → lê o `fotografado_variantes` ATUAL do servidor (SELECT em lote), aplica os toggles e faz UPDATE direto em
//   `controle_qualidade` (mesmo caminho da tela de Lançamentos; sem rev). A prévia nunca é a fonte do estado.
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

/** Toggles de UM CQ tocado: `ordem → fotografada` (true liga, false desliga). O estado base NÃO mora aqui — vem do servidor em `salvarShooting`. */
export type TogglesShooting = {
  cq_id: string;
  /** Só para o relato por produto (o CQ pertence a 1 produto); o UPDATE usa só `cq_id`. */
  modelo_id: string;
  toggles: Map<string, boolean>;
};

/**
 * Agrupa os toggles de `sujas` por CQ (1 item por CQ tocado). PURO: não monta estado nenhum — o `fotografado_variantes` final é
 * calculado em `salvarShooting` sobre o estado REAL do servidor (a prévia não é fonte: variante de grade zerada não aparece no nível 2
 * mas pode estar marcada no CQ). Valor não-booleano e chave malformada são ignorados.
 */
export function agruparTogglesShooting(sujas: Map<string, Record<string, unknown>>): TogglesShooting[] {
  const tocados = new Map<string, TogglesShooting>();
  for (const [modeloId, campos] of sujas) {
    for (const [k, v] of Object.entries(campos)) {
      const c = lerChaveShooting(k);
      if (!c || typeof v !== "boolean") continue;
      const t = tocados.get(c.cqId) ?? { cq_id: c.cqId, modelo_id: modeloId, toggles: new Map<string, boolean>() };
      t.toggles.set(String(Number(c.ordem)), v);
      tocados.set(c.cqId, t);
    }
  }
  return [...tocados.values()];
}

/** Normaliza o jsonb lido do servidor → `{ordem: true}` só das fotografadas (a tela de Lançamentos também só guarda as `true`). */
function normalizarEstadoServidor(v: unknown): Record<string, true> {
  const out: Record<string, true> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [o, val] of Object.entries(v as Record<string, unknown>)) if (val === true) out[o] = true;
  }
  return out;
}

/**
 * Aplica os toggles POR CIMA do estado ATUAL do servidor (true liga a ordem, false remove). PURO.
 * Variante não tocada — inclusive a que não aparece na prévia (grade zerada) — é preservada. Resultado ordenado, só `true`.
 */
export function aplicarTogglesShooting(
  atualServidor: Record<string, true>,
  toggles: Map<string, boolean>,
): Record<string, true> {
  const estado = new Map<string, boolean>();
  for (const o of Object.keys(atualServidor)) estado.set(String(Number(o)), true);
  for (const [o, v] of toggles) estado.set(String(Number(o)), v);
  const out: Record<string, true> = {};
  for (const o of [...estado.keys()].sort((a, b) => Number(a) - Number(b))) if (estado.get(o)) out[o] = true;
  return out;
}

/** Resultado do canal: o relato por produto (`porLinha`, para `somarResultados`) + quais CQs gravaram (para limpar só as chaves salvas). */
export type ResultadoShooting = ResultadoExport & { cqSalvos: Set<string> };

const PESO: Record<string, number> = { salvo: 0, conflito: 1, erro: 2 };

/**
 * Salva o status de shooting por CQ. ⚠️ O UPDATE substitui o jsonb inteiro, então o estado base vem do SERVIDOR (1 SELECT em lote por
 * `id`), nunca da prévia: os toggles são aplicados por cima de `fotografado_variantes` real (`aplicarTogglesShooting`).
 * Fail-safe: se a leitura falhar (ou o CQ não vier), esse CQ NÃO é gravado e conta como erro — melhor não salvar do que apagar marca.
 * UPDATE direto sem rev (mesmo modelo da tela de Lançamentos). Lista vazia não chama o banco. Erro de um CQ não derruba os outros.
 */
export async function salvarShooting(tocados: TogglesShooting[]): Promise<ResultadoShooting> {
  const porLinha = new Map<string, RespostaItem>();
  const cqSalvos = new Set<string>();
  const registrar = (modeloId: string, r: RespostaItem) => {
    const ant = porLinha.get(modeloId);
    if (!ant || (PESO[String(r.status)] ?? 2) > (PESO[String(ant.status)] ?? 2)) porLinha.set(modeloId, r);
  };

  if (tocados.length > 0) {
    // (a) estado REAL do servidor, 1 query em lote
    const atual = new Map<string, Record<string, true>>();
    let erroLeitura: unknown = null;
    try {
      const { data, error } = await supabase
        .from("controle_qualidade")
        .select("id, fotografado_variantes")
        .in("id", tocados.map((t) => t.cq_id));
      if (error) throw error;
      for (const row of (data ?? []) as { id: string; fotografado_variantes: unknown }[]) {
        atual.set(String(row.id), normalizarEstadoServidor(row.fotografado_variantes));
      }
    } catch (e) {
      erroLeitura = e;
    }

    for (const it of tocados) {
      let r: RespostaItem;
      try {
        const base = atual.get(it.cq_id);
        if (!base) {
          // sem o estado real não grava (apagaria marca que a tela não enxerga)
          throw erroLeitura ?? new Error("Não foi possível ler o estado atual do shooting.");
        }
        // (b) toggles por cima do estado do servidor; (c) UPDATE com o jsonb completo
        const fotografado_variantes = aplicarTogglesShooting(base, it.toggles);
        const { error } = await supabase
          .from("controle_qualidade")
          .update({ fotografado_variantes } as never)
          .eq("id", it.cq_id);
        if (error) throw error;
        cqSalvos.add(it.cq_id);
        r = { status: "salvo" };
      } catch (e) {
        r = { status: "erro", motivo: mensagemErro(e, "Não foi possível salvar.") };
      }
      registrar(it.modelo_id, r);
    }
  }

  let salvos = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else erro++;
  }
  return { salvos, conflito: 0, erro, porLinha, cqSalvos };
}
