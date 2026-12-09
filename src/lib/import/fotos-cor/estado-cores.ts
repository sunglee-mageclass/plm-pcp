/* eslint-disable @typescript-eslint/no-explicit-any -- `modelo_variante_fotos_listar` fora do types.ts (regen pendente): `as any` no rpc, padrão do FotoPorCorSecao */
// Estado das cores do Importar fotos por cor: para cada produto que casou com alguma foto, lê do servidor as cores do
// produto, o ponteiro de cada variante e a foto que ela já tem (`modelo_variante_fotos_listar`, a fonte única da
// sub-lista "Foto por cor" do card). É o que o plano usa para saber para qual variante a foto vai e quem já tem foto.
//
// Regra P-57 ("carregar sem enganar"): uma leitura que falhou NUNCA vira "a cor está sem foto". Qualquer RPC com erro
// (ou com resposta fora do formato) faz a promessa REJEITAR, e a tela mostra "Tentar de novo" em vez de uma prévia
// montada com dado pela metade. Também por isso não há `data ?? []` aqui.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VarianteServidor } from "./tipos";

const RPC_LISTAR = "modelo_variante_fotos_listar";

/** Chamadas em voo ao mesmo tempo, quando a tela não escolhe. */
const CONCORRENCIA_PADRAO = 6;

const textoOuNulo = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Uma linha do jsonb da RPC → `VarianteServidor` (chave ausente vira null). Linha que não é objeto = resposta inválida. */
function lerVariante(linha: unknown): VarianteServidor {
  if (typeof linha !== "object" || linha === null || Array.isArray(linha)) {
    throw new Error(`Resposta inesperada de ${RPC_LISTAR}: linha que não é um objeto.`);
  }
  const r = linha as Record<string, unknown>;
  return {
    variante_tecido_id: textoOuNulo(r.variante_tecido_id),
    produto_variante_id: textoOuNulo(r.produto_variante_id),
    cor_id: textoOuNulo(r.cor_id),
    cor_apelido_id: textoOuNulo(r.cor_apelido_id),
    cor_nome: textoOuNulo(r.cor_nome),
    cor_apelido_nome: textoOuNulo(r.cor_apelido_nome),
    ordem: typeof r.ordem === "number" ? r.ordem : null,
    foto_path: textoOuNulo(r.foto_path),
  };
}

/**
 * Lê as cores (e a foto atual de cada uma) de cada produto, uma chamada por produto distinto, com no máximo
 * `concorrencia` chamadas em voo (padrão 6; NaN, 0 e negativo viram 1; `Infinity` = todas de uma vez). `onProgresso(feito,
 * total)` roda a cada produto lido, com `total` = produtos distintos. Devolve um mapa `modeloId → cores`; produto sem cores
 * fica com lista vazia.
 *
 * Rejeita no primeiro erro (RPC com `error`, RPC que lança ou resposta que não é uma lista de objetos). Depois do
 * erro nenhum produto novo é iniciado, as chamadas que já estavam em voo não reportam mais progresso, e a promessa só
 * rejeita quando elas terminam: nada continua rodando em segundo plano depois que a tela recebeu o erro.
 */
export async function carregarEstadoCores(
  sb: SupabaseClient,
  modeloIds: string[],
  o: { concorrencia?: number; onProgresso?: (feito: number, total: number) => void } = {},
): Promise<Map<string, VarianteServidor[]>> {
  const ids = [...new Set(modeloIds)];
  const total = ids.length;
  const resultado = new Map<string, VarianteServidor[]>();
  if (total === 0) return resultado;

  // Chamadas em voo: entre 1 e `total`. NaN, 0 e negativos viram 1; Infinity vale "tudo de uma vez" (= `total`).
  const pedido = o.concorrencia ?? CONCORRENCIA_PADRAO;
  const concorrencia = Math.max(1, Math.min(total, Number.isNaN(pedido) ? 1 : Math.floor(pedido)));

  let proximo = 0;
  let feito = 0;
  let falhou = false;
  let primeiroErro: unknown;

  async function lerUm(modeloId: string): Promise<VarianteServidor[]> {
    const { data, error } = await sb.rpc(RPC_LISTAR as any, { _modelo_id: modeloId });
    if (error) throw error;
    if (!Array.isArray(data))
      throw new Error(`Resposta inesperada de ${RPC_LISTAR}: não veio uma lista.`);
    return data.map(lerVariante);
  }

  async function trabalhador(): Promise<void> {
    while (!falhou && proximo < total) {
      const modeloId = ids[proximo++];
      try {
        const cores = await lerUm(modeloId);
        // Outra leitura já falhou e a promessa vai rejeitar: esta, que só terminou depois, não reporta progresso.
        if (falhou) return;
        resultado.set(modeloId, cores);
        feito++;
        o.onProgresso?.(feito, total);
      } catch (e) {
        // Também vale para um `onProgresso` que lança: o erro vai para a tela, nunca se perde nem deixa o pool pela metade.
        if (!falhou) {
          falhou = true;
          primeiroErro = e;
        }
        return;
      }
    }
  }

  const trabalhadores = Array.from({ length: concorrencia }, () => trabalhador());
  await Promise.all(trabalhadores); // `trabalhador` não rejeita: o erro fica em `primeiroErro`
  if (falhou) throw primeiroErro;
  return resultado;
}
