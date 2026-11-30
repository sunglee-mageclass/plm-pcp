// Importar — Fase C: o 2º CANAL do motor, o shooting por cor. Roda DEPOIS de o produto ter sido gravado (o engine chama aqui só no
// caminho de sucesso) e é um passo À PARTE: nada daqui muda o `status` do item nem derruba as outras entidades.
//   • O shooting NÃO entra no `_cabecalho` da `importar_produto_linha` — vai por `shooting_definir(_modelo_id, _por_variante)`.
//   • Só as cores/campos que MUDAM vão (`camposShootingParaEnviar(compararShootingDaEntidade(...))`); sem mudança = a RPC nem é chamada.
//   • Item sem CQ (produto novo, card sem CQ) ou cor que o produto não tem = AVISO ("shooting ignorado: …"), nunca erro do item.
//   • `shooting_definir` devolve `{status:'ok'}` ou `{status:'erro', motivo}` (motivo ASCII: sem_cq / nao_encontrado_nesta_loja /
//     data_invalida); exceção de rede também vira aviso daquela entidade.
import type { SupabaseClient } from "@supabase/supabase-js";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  MOTIVO_SHOOTING_COR_NAO_ENCONTRADA,
  MOTIVO_SHOOTING_SEM_CQ,
  camposShootingParaEnviar,
  compararShootingDaEntidade,
  shootingImportDaEntidade,
} from "./comparar";
import type { EntidadeAgregada, ItemCitado } from "./types";

/** Resultado do passo do shooting de UMA entidade (`null` = a planilha não traz shooting / nada a dizer). */
export type ResultadoShootingEnvio = { cores?: number; aviso?: string };

const PREFIXO = "shooting ignorado: ";

/** Texto PT do `motivo` ASCII que `shooting_definir` devolve (motivo desconhecido = texto genérico). */
export function avisoDoMotivoShooting(motivo: unknown): string {
  switch (motivo) {
    case "sem_cq":
      return `${PREFIXO}${MOTIVO_SHOOTING_SEM_CQ}`;
    case "nao_encontrado_nesta_loja":
      return `${PREFIXO}modelo não encontrado nesta loja`;
    case "data_invalida":
      return `${PREFIXO}data de shooting inválida`;
    default:
      return "shooting não gravado: o servidor recusou";
  }
}

/**
 * Passo do shooting de uma entidade já gravada. `alvo` = o item do cadastro que a entidade complementou (`undefined` = item NOVO).
 * Nunca lança: qualquer falha vira `aviso`.
 */
export async function enviarShootingDaEntidade(
  sb: SupabaseClient,
  ent: EntidadeAgregada,
  alvo: ItemCitado | undefined,
): Promise<ResultadoShootingEnvio | null> {
  try {
    const planilha = shootingImportDaEntidade(ent);
    const cores = Object.values(planilha);
    if (cores.length === 0) return null;

    // Item NOVO: o produto acabou de nascer, ainda não tem card/CQ — só avisa se a planilha PREENCHEU alguma coisa (Não/vazio não diz nada).
    if (!alvo) {
      const preencheu = cores.some((c) => c.foto === true || !!c.data);
      return preencheu ? { aviso: `${PREFIXO}${MOTIVO_SHOOTING_SEM_CQ}` } : null;
    }

    const diff = compararShootingDaEntidade(ent, alvo);
    const porVariante = camposShootingParaEnviar(diff);
    const avisos: string[] = [];

    // o que a planilha trouxe e NÃO dá para gravar (sem CQ, cor que o produto não tem, leitura indisponível) — agrupado por motivo
    const porMotivo = new Map<string, Set<string>>();
    for (const d of diff) {
      if (d.alteravel) continue;
      const m = d.motivo ?? "não foi possível gravar";
      (porMotivo.get(m) ?? porMotivo.set(m, new Set()).get(m)!).add(d.cor);
    }
    for (const [m, cs] of porMotivo) {
      avisos.push(m === MOTIVO_SHOOTING_COR_NAO_ENCONTRADA ? `${PREFIXO}${m} (${[...cs].join(", ")})` : `${PREFIXO}${m}`);
    }

    let gravadas: number | undefined;
    if (Object.keys(porVariante).length > 0) {
      if (!alvo.modeloId) {
        avisos.push(`${PREFIXO}produto sem card`);
      } else {
        const { data, error } = await sb.rpc("shooting_definir" as never, {
          _modelo_id: alvo.modeloId,
          _por_variante: porVariante,
        } as never);
        if (error) throw error;
        const r = data as { status?: string; motivo?: string } | null;
        if (r?.status === "ok") gravadas = Object.keys(porVariante).length;
        else avisos.push(avisoDoMotivoShooting(r?.motivo));
      }
    }

    if (gravadas === undefined && avisos.length === 0) return null; // nada mudou: nada a relatar
    return { ...(gravadas !== undefined ? { cores: gravadas } : {}), ...(avisos.length > 0 ? { aviso: avisos.join("; ") } : {}) };
  } catch (err) {
    return { aviso: `shooting não gravado: ${mensagemErro(err, "erro ao gravar")}` };
  }
}
