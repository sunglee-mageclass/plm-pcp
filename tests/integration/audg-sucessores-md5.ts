// ESCRITO A MAO - NAO e gerado (o `audg-leitura-md5.ts` vem do 650-gera.py e e regerado por ele; este arquivo fica de fora para a regeracao nao o apagar).
// SUCESSORES: funcoes que uma frente POSTERIOR a 650000 redefine, com o md5 do texto da 650000 (antes) e o do texto novo (depois).
// A `_auditoria_area` e redefinida pela 20261231950000_mural_adesivos_referencias (Mural: toda tabela `mural_*` cai na area Planejamento; o `_down` dela devolve o texto da 650000). MD5_650 continua o da 650000
// (o teste do arquivo dela o confere contra o texto do SQL); quem confere o banco usa `md5AudgSucessor` (audg-helpers), que aceita o DEPOIS daqui. LIFO: o `_down` da 950000 vem ANTES de reaplicar ou desfazer a 650000
// A `_auditoria_numjson_ok` e redefinida pela 20261231991000_mural_auditoria (Mural: a lista permitida ganha `mural_adesivos.{x,y,largura,altura}` e as 5 chaves do registro das fotos de referencia; o `_down` dela devolve o
// texto da 650000). LIFO: o `_down` da 991000 vem ANTES do da 950000 e de reaplicar ou desfazer a 650000 (`desfazMuralAreaSePreciso`, audg-helpers).
// REVISAO FINAL (A-M1): a 991000 ganhou a condicao da `Versao` do card (so em `modelos`) e o md5 DEPOIS passou de `d5137cad461ac8190618dfecb29cc8c9` (texto SUPERADO: so a copia local o teve; a producao nunca) para o de baixo.
// A ida e o `_down` da 991000 ainda ACEITAM o superado como ponto de partida (MD5_991_SUPERADO), para a copia poder ser atualizada sem desfazer nada.
import { MD5_650 } from "./audg-leitura-md5";

export const MD5_650_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_area(text)": { antes: MD5_650["public._auditoria_area(text)"], depois: "4d0254b7752424a01a8c9d5292fc5e11" },
  "public._auditoria_numjson_ok(text,text)": { antes: MD5_650["public._auditoria_numjson_ok(text,text)"], depois: "af1eb24268cb6096a3fa01631495b4fc" },
};

/** O texto ANTERIOR da 991000 (sem a condicao da `Versao` do card): a copia local o teve antes da revisao final; a ida e o `_down` o aceitam como estado de partida. Nunca existiu em producao. */
export const MD5_991_SUPERADO = "d5137cad461ac8190618dfecb29cc8c9";

/**
 * A `_auditoria_numjson_ok` e redefinida de novo pela 20261231998800_obrig_auditoria_valores (campos obrigatorios, Task 8B): o texto da 991000 + as 2 chaves `tenant_config.obrig_colunas` e
 * `tenant_config_obrig_permitidos.campos` no fim da lista; o `_down` dela devolve o texto da 991000. SEGUNDO SALTO da cadeia 650000 -> 991000 -> 998800: o ANTES daqui e o DEPOIS da 991000 (`MD5_650_SUCESSORES`).
 * LIFO: o `_down` da 998800 vem ANTES do da 991000 e de reaplicar ou desfazer a 650000 (`voltaObrigAuditoriaSePreciso`, mural-helpers; chamado por `desfazMuralAreaSePreciso` e por `voltaMuralSePreciso`).
 */
export const MD5_998800_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_numjson_ok(text,text)": { antes: "af1eb24268cb6096a3fa01631495b4fc", depois: "9f2df31547925d63339f9a6c07c6f309" },
};

/**
 * A `_auditoria_dados_mascarados` (da 650000) e redefinida pela 20261231999600_obrig_campos_integracao (campos obrigatorios, Task 16): a isencao ESTREITA das 4 chaves de dinheiro do catalogo no mapa `tenant_config.obrig_colunas`; o `_down` dela
 * devolve o texto da 650000. TERCEIRO SALTO da cadeia (este tem 1 so: a 650000 -> 999600). LIFO: com a 999600 viva o `_down` da 650000 RECUSA; o `_down` da 999600 vem ANTES (`voltaObrigAuditoriaSePreciso`, mural-helpers).
 */
export const MD5_999600_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_dados_mascarados(text,jsonb,integer)": { antes: MD5_650["public._auditoria_dados_mascarados(text,jsonb,integer)"], depois: "52a47dcb819d00760aeb7edc207ca3ac" },
};

/**
 * A `_auditoria_numjson_ok` e redefinida MAIS UMA vez pela 20261231999910_cq_pcp_auditoria_valores (CQ do PCP, Deploy F): o texto da 998800 + as chaves `producao_cq_pcp.linhas` e `producao_cq_pcp.rev`, para a Auditoria
 * mostrar as medidas (cm) a quem nao ve custo; o `_down` dela devolve o texto da 998800. TERCEIRO SALTO da cadeia 650000 -> 991000 -> 998800 -> 999910: o ANTES daqui e o DEPOIS da 998800 (`MD5_998800_SUCESSORES`).
 * LIFO: o `_down` da 999910 vem ANTES do da 998800 e de reaplicar ou desfazer a 650000 (`voltaCqPcpAuditoriaSePreciso`, mural-helpers: e a PRIMEIRA coisa que `voltaObrigAuditoriaSePreciso` faz, entao `desfazMuralAreaSePreciso` e
 * `voltaMuralSePreciso` a herdam).
 */
export const MD5_999910_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_numjson_ok(text,text)": { antes: "9f2df31547925d63339f9a6c07c6f309", depois: "0562e18ff1e07b580e26f0fa6b83721f" },
};
