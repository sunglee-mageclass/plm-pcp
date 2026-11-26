// Visão Geral (Exportar dados editável) — Salvar do SHOOTING POR COR (foto Sim/Não + data), canal próprio.
//   A fonte é `controle_qualidade.shooting_variantes {ordem:{foto,data}}`; a escrita é a RPC `shooting_definir(_modelo_id, _por_variante)`
//   (merge por cor no SERVIDOR: cor/campo não tocado é preservado — por isso NÃO se lê estado antes nem se grava `fotografado_variantes`).
//   ⚠️ Não existe mais data de shooting ESCALAR do produto (coluna dropada): a data é por cor e passa por este canal.
//   DECISÃO DE CHAVE (opção A): UMA chave por cor `shooting__<cq_id>__<variante_ordem>` cujo VALOR é um objeto `{foto?, data?}` — o toggle
//   de status seta `.foto`, o DateField seta `.data`. Casa 1:1 com `shooting_definir({ordem:{foto,data}})` e mantém 1 prefixo só
//   (`separarSujas` manda TODA `shooting__*` para este canal, nunca ao escalar).
//   ehChaveShootingSuja → a chave de `sujas` é de shooting?
//   lerChaveShooting → parse da chave (`{cqId, ordem}`)
//   ehValorShooting (re-exportado de ./shooting-valor, puro) → o valor sujo é um `{foto?, data?}` válido?
//   agruparShootingPorModelo → `_por_variante` por MODELO tocado (puro)
//   salvarShooting → 1 chamada de `shooting_definir` por modelo; erro de um modelo não derruba os outros
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { RespostaItem, ResultadoExport } from "./salvar-produtos";
import { ehValorShooting } from "./shooting-valor";

export { ehValorShooting, type ValorShootingSujo } from "./shooting-valor";

/** Mesmo valor de `PREFIXO_SHOOTING_SUJA` (PreviaTabela) — a chave é montada lá; o teste anti-drift trava a igualdade. */
export const PREFIXO_SHOOTING = "shooting__";

/** Uma cor no `_por_variante` enviado à RPC (só os campos tocados; `data: null` limpa). */
export type CorShooting = { foto?: boolean; data?: string | null };

/** A chave de `sujas` é de shooting (`shooting__<cq_id>__<variante_ordem>`)? */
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

/** Shooting de UM modelo tocado: `ordem → {foto?, data?}` (só o que foi tocado). O estado base NÃO mora aqui — o merge é do servidor. */
export type ShootingModelo = {
  modelo_id: string;
  por_variante: Record<string, CorShooting>;
};

/**
 * Agrupa as chaves `shooting__*` de `sujas` por MODELO (a RPC é por modelo). PURO. Por cor entram só os campos tocados; a data vazia
 * vira `null` (limpa). Chave malformada e valor inválido (inclusive boolean puro) são ignorados. Modelo sem nada válido não aparece.
 */
export function agruparShootingPorModelo(sujas: Map<string, Record<string, unknown>>): ShootingModelo[] {
  const out: ShootingModelo[] = [];
  for (const [modeloId, campos] of sujas) {
    const por_variante: Record<string, CorShooting> = {};
    for (const [k, v] of Object.entries(campos)) {
      const c = lerChaveShooting(k);
      if (!c || !ehValorShooting(v)) continue;
      const ordem = String(Number(c.ordem));
      const cor: CorShooting = { ...(por_variante[ordem] ?? {}) };
      if (typeof v.foto === "boolean") cor.foto = v.foto;
      if (v.data !== undefined) cor.data = v.data === "" ? null : v.data;
      por_variante[ordem] = cor;
    }
    if (Object.keys(por_variante).length > 0) out.push({ modelo_id: modeloId, por_variante });
  }
  return out;
}

/** Texto PT do motivo ASCII devolvido por `shooting_definir` (motivo desconhecido = texto genérico). */
export function mensagemMotivoShooting(motivo: unknown): string {
  switch (motivo) {
    case "sem_cq":
      return "Sem Controle de Qualidade para este modelo.";
    case "nao_encontrado_nesta_loja":
      return "Modelo não encontrado nesta loja.";
    case "data_invalida":
      return "Data de shooting inválida.";
    default:
      return "Não foi possível salvar o shooting.";
  }
}

/** Resultado do canal: o relato por produto (`porLinha`, para `somarResultados`) + quais modelos gravaram (para limpar só as chaves salvas). */
export type ResultadoShooting = ResultadoExport & { modelosSalvos: Set<string> };

const PESO: Record<string, number> = { salvo: 0, conflito: 1, erro: 2 };

/**
 * Salva o shooting por modelo: 1 chamada de `shooting_definir(_modelo_id, _por_variante)` por modelo tocado. O servidor faz o merge por cor
 * (preserva cor e campo não enviados), trava o CQ e valida a data — o cliente NÃO lê estado antes. Retorno `{status:'ok'}` = salvo;
 * `{status:'erro', motivo}` ou exceção = erro SÓ daquele modelo (os outros seguem). Lista vazia não chama o banco.
 */
export async function salvarShooting(tocados: ShootingModelo[]): Promise<ResultadoShooting> {
  const porLinha = new Map<string, RespostaItem>();
  const modelosSalvos = new Set<string>();
  const registrar = (modeloId: string, r: RespostaItem) => {
    const ant = porLinha.get(modeloId);
    if (!ant || (PESO[String(r.status)] ?? 2) > (PESO[String(ant.status)] ?? 2)) porLinha.set(modeloId, r);
  };

  for (const it of tocados) {
    let r: RespostaItem;
    try {
      const { data, error } = await supabase.rpc("shooting_definir" as any, { _modelo_id: it.modelo_id, _por_variante: it.por_variante } as any);
      if (error) throw error;
      const res = data as { status?: string; motivo?: string } | null;
      if (res?.status === "ok") {
        modelosSalvos.add(it.modelo_id);
        r = { status: "salvo" };
      } else {
        r = { status: "erro", motivo: mensagemMotivoShooting(res?.motivo) };
      }
    } catch (e) {
      r = { status: "erro", motivo: mensagemErro(e, "Não foi possível salvar.") };
    }
    registrar(it.modelo_id, r);
  }

  let salvos = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else erro++;
  }
  return { salvos, conflito: 0, erro, porLinha, modelosSalvos };
}
