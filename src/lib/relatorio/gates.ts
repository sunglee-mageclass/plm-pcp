// Regras de TELA do construtor do Relatório personalizável (puras, testáveis). O servidor é a verdade: ele mascara a medida
// (null + aviso) se o usuário não tem a permissão; aqui só espelhamos a regra para DESABILITAR a opção e explicar o motivo.
// Espelho de `_relatorio_executar_core` (migration 20261125100000_relatorio_personalizavel.sql, bloco "4. medidas: gate"):
//   custo → `_pode_ver_custos()` · preco_varejo → ver preço de venda · preco_atacado → ver preço de atacado ·
//   preco_ambos (Preço ÷ custo) → custo E preço de venda (varejo) — a spec §4.2 diz "ambos" = preço/custo, NÃO varejo+atacado.
import { MEDIDA_BY_KEY, type Medida, type MedidaKey } from "@/lib/relatorio/catalogo";
import { EIXOS_TEMPO, type ConfigRelatorio } from "@/lib/relatorio/config";
import { podeVerCustosServidor } from "@/lib/mao-obra";
import { podeVerPrecoAtacado, podeVerPrecoVarejo } from "@/lib/preco-permissao";

/** Motivo pelo qual a medida está indisponível para o usuário (ou null se pode usar). */
export function motivoMedidaBloqueada(
  m: Medida,
  canView: (k: string) => boolean,
  incluirReprovados: boolean,
): string | null {
  const semCusto = !podeVerCustosServidor(canView);
  const semVarejo = !podeVerPrecoVarejo(canView);
  const semAtacado = !podeVerPrecoAtacado(canView);
  switch (m.gate) {
    case "custo":
      if (semCusto) return "Sem permissão para ver custo";
      break;
    case "preco_varejo":
      if (semVarejo) return "Sem permissão para ver preço de venda";
      break;
    case "preco_atacado":
      if (semAtacado) return "Sem permissão para ver preço de atacado";
      break;
    case "preco_ambos":
      if (semCusto && semVarejo) return "Sem permissão para ver custo e preço de venda";
      if (semCusto) return "Sem permissão para ver custo";
      if (semVarejo) return "Sem permissão para ver preço de venda";
      break;
    default:
      break;
  }
  // O motor devolve null para % reprovados quando os reprovados ficam de fora.
  if (m.key === "pct_reprovados" && !incluirReprovados) return "Marque “Incluir reprovados” para ver esta medida";
  return null;
}

/** O gráfico de linha usa `eixos[0]` como X: só vale quando o 1º eixo é de tempo (mesma regra do `validarConfig`). */
export const temEixoTempo = (eixos: readonly string[]) => eixos.length > 0 && (EIXOS_TEMPO as string[]).includes(eixos[0]);

/**
 * Mantém a config coerente a cada edição (a validação final é `validarConfig`):
 *  - gráfico "linha" sem o 1º eixo de tempo volta para "barras";
 *  - medida do gráfico / ordenação que saiu das medidas é descartada;
 *  - 2+ eixos → `subtotais` sempre true (o gráfico lê o 1º nível dos subtotais).
 * Devolve nova config (não muta a entrada).
 */
export function normalizarConfig(c: ConfigRelatorio): ConfigRelatorio {
  const grafico = { ...c.grafico };
  const opcoes = { ...c.opcoes };
  if (grafico.tipo === "linha" && !temEixoTempo(c.eixos)) grafico.tipo = "barras";
  if (grafico.medida && !c.medidas.includes(grafico.medida)) delete grafico.medida;
  if (opcoes.ordenar_por && !c.medidas.includes(opcoes.ordenar_por)) delete opcoes.ordenar_por;
  if (c.eixos.length >= 2) opcoes.subtotais = true;
  return { ...c, grafico, opcoes };
}

export const rotuloMedida = (k: MedidaKey) => MEDIDA_BY_KEY[k]?.rotulo ?? k;
