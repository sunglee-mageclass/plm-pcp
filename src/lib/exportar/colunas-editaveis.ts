// Catálogo PURO (sem React, sem Supabase) de EDIÇÃO da prévia do Exportar dados > Produto.
// Diz, por coluna do `CAMPOS_EXPORT`, o escopo (onde o valor mora), se é editável e qual o tipo de entrada.
// Molde: `src/lib/tecido-grade/colunas.ts`. O servidor revalida tudo; aqui é só a regra de UI.

import { textoGradeLacrada } from "@/lib/lacrado";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";

export type EscopoExport = "produto" | "variante" | "servico" | "derivado";
export type EntradaExport = "texto" | "money" | "dropdown" | "data" | "simnao";
export type EditavelExport = { key: string; escopo: EscopoExport; editavel: boolean; entrada: EntradaExport };

/**
 * Chave de LEITURA (coluna da prévia / `CAMPOS_EXPORT`) → chave de ESCRITA (coluna de `modelos` aceita pela lista fechada de
 * `exportar_salvar_produtos`), SÓ para os campos cujo nome muda. Chave fora do mapa = identidade (nome, preco_*, ncm, subcolecao e os
 * `*_id` da taxonomia, que o dropdown já grava com a chave de escrita). Único ponto de tradução: `montarItens` (salvar-produtos.ts).
 */
export const CHAVE_ESCRITA_EXPORT: Readonly<Record<string, string>> = {
  peso: "peso_kg",
  comprimento: "comprimento_cm",
  largura: "largura_cm",
  altura: "altura_cm",
  titulo: "titulo_pagina",
  descricao: "descricao_produto",
};

export const chaveEscritaExport = (chave: string): string =>
  Object.prototype.hasOwnProperty.call(CHAVE_ESCRITA_EXPORT, chave) ? CHAVE_ESCRITA_EXPORT[chave] : chave;

const ed = (key: string, entrada: EntradaExport): EditavelExport => ({ key, escopo: "produto", editavel: true, entrada });
const ro = (key: string, escopo: Exclude<EscopoExport, "produto">): EditavelExport => ({
  key,
  escopo,
  editavel: false,
  entrada: "texto",
});

const ENTRADAS: readonly EditavelExport[] = [
  // Produto (nível 1) — editáveis
  ed("nome", "texto"),
  ed("preco_venda", "money"),
  ed("preco_atacado", "money"),
  ed("preco_anterior", "money"),
  ed("peso", "texto"),
  ed("comprimento", "texto"),
  ed("largura", "texto"),
  ed("altura", "texto"),
  ed("ncm", "texto"),
  ed("titulo", "texto"),
  ed("descricao", "texto"),
  // Keywords por produto (frente keywords-por-produto): edita o PRÓPRIO do produto (nível 1); vazio = volta a herdar o padrão da loja.
  ed("keywords", "texto"),
  ed("subcolecao", "texto"),
  // Taxonomia — editável por dropdown (grupo é derivado da categoria; categoria_tecido é derivado)
  ed("categoria", "dropdown"),
  ed("subcategoria1", "dropdown"),
  ed("subcategoria2", "dropdown"),
  ed("colecao", "dropdown"),
  ed("linha", "dropdown"),
  // Shooting POR COR (variante, editável; só na linha de cor com `_cq_id`): status Sim/Não (foto) e data. Gravam pelo canal de shooting
  // (`shooting_definir`), nunca pelo escalar.
  { key: "shooting_status", escopo: "variante", editavel: true, entrada: "simnao" },
  { key: "shooting_data", escopo: "variante", editavel: true, entrada: "data" },

  // Variante (uma linha por cor/tamanho) — só leitura nesta tela
  ro("cor_base", "variante"),
  ro("cor_apelido", "variante"),
  ro("tonalidade", "variante"),
  ro("tamanho", "variante"),

  // Serviço (1 linha por serviço + resumos) — só leitura
  ro("servico_nome", "servico"),
  ro("servico_fornecedor", "servico"),
  ro("servico_valor", "servico"),
  ro("servico_status", "servico"),
  ro("servicos", "servico"),
  ro("servicos_fornecedores", "servico"),
  ro("servicos_status", "servico"),
  ro("servico_status_geral", "servico"),
  ro("servicos_total", "servico"),

  // Derivados (calculados/fluxo) — só leitura
  ro("ref_sku", "derivado"),
  ro("origem", "derivado"),
  ro("versao", "derivado"),
  ro("preco_custo", "derivado"),
  ro("preco_conjunto", "derivado"),
  ro("grupo", "derivado"),
  ro("categoria_tecido", "derivado"),
  ro("tecido", "derivado"),
  ro("metatag", "derivado"),
  ro("status_planejamento", "derivado"),
  ro("lacrado", "derivado"),
  ro("molde", "derivado"),
  ro("status_kanban", "derivado"),
  ro("lancado", "derivado"),
  ro("status_cq", "derivado"),
  ro("direcionamento", "derivado"),
  ro("data_desenho_tecnico", "derivado"),
  ro("data_piloto", "derivado"),
  ro("data_aprovacao", "derivado"),
  ro("data_lancamento", "derivado"),
  ro("data_lancamento_real", "derivado"),
  ro("custo_previsto", "derivado"),
  ro("custo_real", "derivado"),
  ro("mao_obra_total", "derivado"),
  // Movimentações do kanban (resumo SKU + 1 linha por passagem no nível 4) — só leitura
  ro("tempo_total_etapas_dias", "derivado"),
  ro("qtd_movimentacoes", "derivado"),
  ro("mov_etapa", "derivado"),
  ro("mov_entrou_em", "derivado"),
  ro("mov_saiu_em", "derivado"),
  ro("mov_dias", "derivado"),
  ro("mov_quem_moveu", "derivado"),
  ro("mov_tipo", "derivado"),
  ro("mov_em_aberto", "derivado"),
];

export const EDITAVEL_BY_KEY: Map<string, EditavelExport> = new Map(ENTRADAS.map((e) => [e.key, e]));

// Chave nova no CAMPOS_EXPORT sem classificação nasce como derivada/só-leitura (seguro por padrão).
for (const c of CAMPOS_EXPORT) {
  if (!EDITAVEL_BY_KEY.has(c.key)) EDITAVEL_BY_KEY.set(c.key, ro(c.key, "derivado"));
}

const ORIGENS_COMPRADAS = new Set(["revenda", "importado"]);
const ESTADOS_TRAVADOS = new Set(["integravel", "integrado"]);

// Colunas DINÂMICAS de grade (a prévia as recebe do servidor quando os mestres estão marcados): `gplan__<tam>` = quantidade
// planejada, `greal__<tam>` = quantidade real (o <tam> é a chave crua da grade, ex. "40|M"). Não estão em `EDITAVEL_BY_KEY`.
export const ehColunaGradePlan = (key: string): boolean => key.startsWith("gplan__");
export const ehColunaGradeReal = (key: string): boolean => key.startsWith("greal__");

/**
 * Por que a planejada de grade está travada neste produto (null = não está, ou a coluna não é `gplan__*`). Ordem: Integração, só revenda, lacrado.
 * `lacrado` (dez/2026): produto fechado — a grade não muda (o banco recusa com `lacrado_grade_travada`); a linha sempre sabe disso pela marca `_lacrado` (`lacradoDaLinha`).
 */
export function motivoGradeTravada(key: string, origem: string, integracaoEstado: string, lacrado = false): string | null {
  if (!ehColunaGradePlan(key)) return null;
  if (ESTADOS_TRAVADOS.has(integracaoEstado)) return "Produto na Integração (bloqueado)";
  if (origem !== "revenda") return "Edição de grade só para revenda";
  if (lacrado) return textoGradeLacrada({ porNome: null });
  return null;
}

/** A linha do Exportar é de produto lacrado? Pela marca `_lacrado`, que o servidor manda em todo produto fechado (SQL 500000), ou pela coluna `lacrado` ("Sim"/"Não"; só vem se a pessoa a marcou). */
export function lacradoDaLinha(l: Record<string, unknown>): boolean {
  return l._lacrado === true || String(l.lacrado ?? "").trim().toLowerCase() === "sim";
}

/**
 * A célula desta coluna é editável para este produto/usuário?
 * - coluna só-leitura (variante/serviço/derivado) → não;
 * - produto integrável/integrado → trava tudo na grade (o servidor refina por campo);
 * - produto lacrado → a grade planejada não muda (só ela; o resto da linha segue editável);
 * - preço de venda de produto comprado (revenda/importado) é derivado → não;
 * - preço de venda/anterior exigem permissão de varejo; atacado exige permissão de atacado.
 */
export function ehEditavel(
  key: string,
  origem: string,
  integracaoEstado: string,
  podeEditarPrecoVarejo: boolean,
  podeEditarPrecoAtacado: boolean,
  lacrado = false,
): boolean {
  // Grade ANTES do map/fallback (as chaves dinâmicas não estão no map): real nunca; planejada só revenda, não travada e não lacrada.
  if (ehColunaGradeReal(key)) return false;
  if (ehColunaGradePlan(key)) return origem === "revenda" && !ESTADOS_TRAVADOS.has(integracaoEstado) && !lacrado;
  if (!(EDITAVEL_BY_KEY.get(key)?.editavel ?? false)) return false;
  if (ESTADOS_TRAVADOS.has(integracaoEstado)) return false;
  if (key === "preco_venda" && ORIGENS_COMPRADAS.has(origem)) return false;
  if ((key === "preco_venda" || key === "preco_anterior") && !podeEditarPrecoVarejo) return false;
  if (key === "preco_atacado" && !podeEditarPrecoAtacado) return false;
  return true;
}
