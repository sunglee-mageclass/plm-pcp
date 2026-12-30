// Catalogos de colunas da tela "Exportar dados" POR TIPO (tecido/aviamento/insumo). Shape igual ao do produto.
// A ORDEM do array = a ordem das colunas no arquivo. `soVariante` = valor so na linha da variante (nivel 2): a regra de visibilidade
// por nivel (@/lib/exportar/visibilidade) le `niveis`, entao todo campo `soVariante` ganha `niveis: ["2"]` aqui, na definicao (`comNiveis`);
// os de cabecalho nao declaram `niveis` (valem nos 2 niveis).
// O produto fica em @/lib/integracao/campos-export (é lá que ele ganhou `niveis`, `recurso` e a coluna "Lançamento"); aqui ficam os 3 tipos novos
// + um resolvedor por tipo.
// As chaves TEM de ser as do `v_catalogo` do `_core` de cada tipo (migration 20261212100000; o do TECIDO foi ampliado na 20261226110000, 12 colunas
// de OC/estoque/CQ/compras, na 20261231110000, a chave `tipo`, na 20261231111000, a chave `oc_numero_pedido` e na 20261231260000, as 5 colunas da Entrada da OC; 35 chaves,
// `oc_pedido_m` oculta na tela); anti-drift em
// tests/unit/exportar-campos-por-tipo.test.ts, que le a migration MAIS NOVA de cada `_core`
// (chave fora do catalogo SQL = RPC rejeita com exportar_campo_invalido).
import {
  CAMPOS_EXPORT, type CampoExport,
} from "@/lib/integracao/campos-export";
import { CAMPOS_SLA_ETAPA } from "@/lib/exportar/sla-etapas";

export type { CampoExport };
export type TipoExport = "produto" | "tecido" | "aviamento" | "insumo";

/** Deriva `niveis` do `soVariante`: campo de variante vale só nos níveis informados (padrão `["2"]`); os demais ficam como estão (sem `niveis` = todos os níveis). */
const comNiveis = (campos: readonly CampoExport[], niveisVariante: readonly string[] = ["2"]): readonly CampoExport[] =>
  campos.map((c) => (c.soVariante ? { ...c, niveis: c.niveis ?? [...niveisVariante] } : c));

// TECIDO ('categorias'/'subcategoria_tecido' = agregadas por ' | ' no SQL). As 16 primeiras são de CADASTRO (grupo "Cadastro"; as 3 de cor/código
// são só de variante). As 12 últimas são de OC/estoque/CQ/compras, em METROS (migration 20261226110000): valem nos DOIS níveis — nível 1 = total do
// ARTIGO; nível 2 = da VARIANTE, e a linha-pai do nível 2 também é o total do artigo — por isso NENHUMA é `soVariante` (e nenhuma leva `niveis`).
// Valor devolvido pelo servidor: metros = número com até 2 casas (0 é valor REAL, não vazio; `est_previsto_m` pode ser NEGATIVO: reserva > físico),
// `oc_qtd` inteiro, `oc_ultima_entrega` "DD/MM/AAAA" ou null. Os grupos aparecem como seções no seletor ("3. Colunas").
export const CAMPOS_TECIDO: readonly CampoExport[] = comNiveis([
  { key: "nome", rotulo: "Nome", soVariante: false, grupo: "Cadastro" },
  { key: "unidade", rotulo: "Unidade", soVariante: false, grupo: "Cadastro" },
  { key: "composicao", rotulo: "Composição", soVariante: false, grupo: "Cadastro" },
  { key: "rendimento", rotulo: "Rendimento", soVariante: false, grupo: "Cadastro" },
  { key: "ncm", rotulo: "NCM", soVariante: false, grupo: "Cadastro" },
  { key: "preco", rotulo: "Preço", soVariante: false, grupo: "Cadastro" },
  { key: "preco_por_metro", rotulo: "Preço por metro", soVariante: false, grupo: "Cadastro" },
  { key: "largura", rotulo: "Largura estimada", soVariante: false, grupo: "Cadastro" },
  { key: "fornecedor", rotulo: "Fornecedor", soVariante: false, grupo: "Cadastro" },
  { key: "mes", rotulo: "Mês", soVariante: false, grupo: "Cadastro" },
  { key: "ano", rotulo: "Ano", soVariante: false, grupo: "Cadastro" },
  { key: "categorias", rotulo: "Categoria(s)", soVariante: false, grupo: "Cadastro" },
  { key: "subcategoria_tecido", rotulo: "Subcategoria de tecido", soVariante: false, grupo: "Cadastro" },
  // Tipo (migration 20261231110000): Tecido / Forro / Entretela = o papel MAIS USADO do artigo nas fichas ("Sem uso nas fichas" se nenhuma). Vale nos 2 níveis.
  { key: "tipo", rotulo: "Tipo", soVariante: false, grupo: "Cadastro" },
  { key: "cor_base", rotulo: "Cor base", soVariante: true, grupo: "Cadastro" },
  { key: "cor_apelido", rotulo: "Cor apelido", soVariante: true, grupo: "Cadastro" },
  { key: "tonalidade", rotulo: "Tonalidade", soVariante: true, grupo: "Cadastro" },
  { key: "codigo_variante", rotulo: "Código da variante", soVariante: true, grupo: "Cadastro" },
  // OC (metros). Rolo DERIVADO de separação (transferência interna) fica de fora do Pedido; rolo AVULSO conta como compra (ver Compras)
  // decisão do dono 10/dez: Pedido sai do tecido (nas linhas de mês "pedido e a receber são a mesma coisa"); o servidor ainda aceita a chave (preferência salva, testes
  // antigos) — `oculto` a esconde do seletor e do que vai ao servidor/arquivo sem tirá-la do catálogo (o anti-drift SQL≡TS compara TODAS as chaves, inclusive esta).
  { key: "oc_pedido_m", rotulo: "Pedido (m)", soVariante: false, grupo: "OC", oculto: true },
  { key: "oc_recebido_m", rotulo: "Recebido (m)", soVariante: false, grupo: "OC" },
  { key: "oc_a_receber_m", rotulo: "A receber (m)", soVariante: false, grupo: "OC" },
  // Estoque (metros; do _estoque_tecido_core) — só níveis 1 e 2; fora da Base plana ("3") porque estoque físico/previsto/reservado é por variante e duplicaria ao somar por pedido.
  { key: "est_fisico_m", rotulo: "Estoque físico (m)", soVariante: false, grupo: "Estoque", niveis: ["1", "2"] },
  { key: "est_previsto_m", rotulo: "Estoque previsto (m)", soVariante: false, grupo: "Estoque", niveis: ["1", "2"] },
  { key: "est_reservado_m", rotulo: "Reservado (m)", soVariante: false, grupo: "Estoque", niveis: ["1", "2"] },
  // CQ (metros; os 3 buckets do _estoque_tecido_core)
  { key: "cq_ok_m", rotulo: "CQ OK (m)", soVariante: false, grupo: "CQ" },
  { key: "cq_pendente_m", rotulo: "CQ pendente (m)", soVariante: false, grupo: "CQ" },
  { key: "cq_alerta_m", rotulo: "CQ alerta (m)", soVariante: false, grupo: "CQ" },
  // Compras: só o rolo DERIVADO de separação (o que o core de estoque desconta da origem) fica de fora de Nº de OCs, Cancelado e Última entrega
  // (e do Pedido, acima) — é transferência interna, não compra. O rolo AVULSO (estoque inicial lançado direto, sem baixa de separação) conta como compra,
  // coerente com o Recebido (migration 20261226110000, ruling R3).
  { key: "oc_qtd", rotulo: "Nº de OCs", soVariante: false, grupo: "Compras" },
  { key: "oc_cancelado_m", rotulo: "Cancelado (m)", soVariante: false, grupo: "Compras" },
  { key: "oc_ultima_entrega", rotulo: "Última entrega", soVariante: false, grupo: "Compras" },
  // Nº do pedido (migration 20261231111000, opção A do dono 14/dez): só ganha valor nas LINHAS DE PEDIDO (uma por OC), que o servidor devolve quando há nível 2 +
  // esta coluna + Recebido e/ou A receber (dentro de cada mês, ou sob a cor sem Mês/Ano); nas linhas de artigo, variante e mês sai vazia. OC sem número = "(sem nº)".
  { key: "oc_numero_pedido", rotulo: "Nº do pedido", soVariante: false, grupo: "Compras" },
  // Entrada da OC (migration 20261231260000; frente "Entrada da OC Tecido", resposta B do dono: SÓ as 5 colunas, sem filtro por Entrada no Exportar): mesmo lugar do Nº do pedido — só ganham
  // valor nas LINHAS DE PEDIDO (a Entrada DAQUELA OC; "(sem nº)" também), no modo por pedido (nível 2 + Nº do pedido + Recebido e/ou A receber); nas linhas de artigo, variante, mês e "Ajuste
  // de rolo" saem vazias. Coleção = o nome do OTB (renomeou = nome novo; apagada = o texto guardado); Mês = o nome que a loja usa ("Novembro" ou "11"). Vão no FIM do catálogo, nesta ordem.
  { key: "oc_entrada", rotulo: "Entrada", soVariante: false, grupo: "Compras" },
  { key: "oc_entrada_colecao", rotulo: "Entrada · Coleção", soVariante: false, grupo: "Compras" },
  { key: "oc_entrada_subcolecao", rotulo: "Entrada · Subcoleção", soVariante: false, grupo: "Compras" },
  { key: "oc_entrada_mes", rotulo: "Entrada · Mês", soVariante: false, grupo: "Compras" },
  { key: "oc_entrada_ano", rotulo: "Entrada · Ano", soVariante: false, grupo: "Compras" },
], ["2", "3"]);

// AVIAMENTO ('nome' vem de aviamentos.codigo_nome no SQL; cor_base_cab/cor_apelido_cab = cabeçalho).
export const CAMPOS_AVIAMENTO: readonly CampoExport[] = comNiveis([
  { key: "nome", rotulo: "Nome", soVariante: false },
  { key: "codigo", rotulo: "Código", soVariante: false },
  { key: "ncm", rotulo: "NCM", soVariante: false },
  { key: "composicao", rotulo: "Composição", soVariante: false },
  { key: "preco", rotulo: "Preço", soVariante: false },
  { key: "categoria", rotulo: "Categoria", soVariante: false },
  { key: "subcategoria", rotulo: "Subcategoria", soVariante: false },
  { key: "material", rotulo: "Material", soVariante: false },
  { key: "fornecedor", rotulo: "Fornecedor", soVariante: false },
  { key: "cor_base_cab", rotulo: "Cor base (cabeçalho)", soVariante: false },
  { key: "cor_apelido_cab", rotulo: "Cor apelido (cabeçalho)", soVariante: false },
  { key: "cor_base", rotulo: "Cor base", soVariante: true },
  { key: "cor_apelido", rotulo: "Cor apelido", soVariante: true },
  { key: "tonalidade", rotulo: "Tonalidade", soVariante: true },
  { key: "codigo_variante", rotulo: "Código da variante", soVariante: true },
  { key: "preco_variante", rotulo: "Preço da variante", soVariante: true },
]);

// INSUMO (variante = cor × tamanho, SEM apelido).
export const CAMPOS_INSUMO: readonly CampoExport[] = comNiveis([
  { key: "nome", rotulo: "Nome", soVariante: false },
  { key: "unidade", rotulo: "Unidade", soVariante: false },
  { key: "tipo_insumo", rotulo: "Tipo de insumo", soVariante: false },
  { key: "formato_tamanho", rotulo: "Formato de tamanho", soVariante: false },
  { key: "preco", rotulo: "Preço", soVariante: false },
  { key: "fornecedor", rotulo: "Fornecedor", soVariante: false },
  { key: "observacoes", rotulo: "Observações", soVariante: false },
  { key: "cor", rotulo: "Cor", soVariante: true },
  { key: "tamanho", rotulo: "Tamanho", soVariante: true },
  { key: "preco_variante", rotulo: "Preço da variante", soVariante: true },
]);

const POR_TIPO: Record<Exclude<TipoExport, "produto">, readonly CampoExport[]> = {
  tecido: CAMPOS_TECIDO, aviamento: CAMPOS_AVIAMENTO, insumo: CAMPOS_INSUMO,
};

/**
 * Catálogo do PRODUTO na tela = os campos que o servidor conhece (`CAMPOS_EXPORT`, que NÃO muda: o anti-drift com o `v_catalogo` do banco segue valendo) + o grupo
 * "SLA por etapa" (nível 5, pos-f), que NÃO vai ao servidor: o front o monta (`@/lib/exportar/sla-etapas`) e `exportar_produtos` nunca recebe essas chaves
 * (`argsProdutoComSla`). Um objeto só (módulo), porque o driver do Produto usa este catálogo por identidade.
 */
const CAMPOS_PRODUTO_NA_TELA: readonly CampoExport[] = [...CAMPOS_EXPORT, ...CAMPOS_SLA_ETAPA];

export function catalogoDoTipo(tipo: TipoExport): readonly CampoExport[] {
  return tipo === "produto" ? CAMPOS_PRODUTO_NA_TELA : POR_TIPO[tipo];
}
export function byKeyDoTipo(tipo: TipoExport): Map<string, CampoExport> {
  return new Map(catalogoDoTipo(tipo).map((c) => [c.key, c]));
}
export function keysValidasDoTipo(tipo: TipoExport): Set<string> {
  return new Set(catalogoDoTipo(tipo).map((c) => c.key));
}
export function rotulosDoTipo(tipo: TipoExport): Map<string, string> {
  return new Map(catalogoDoTipo(tipo).map((c) => [c.key, c.rotulo]));
}
/** Tipos na ORDEM em que `rotuloEmQualquerCatalogo` procura (fixa, para o resultado ser determinístico quando a mesma chave existe em mais de um tipo). */
const ORDEM_DE_BUSCA: readonly TipoExport[] = ["produto", "tecido", "aviamento", "insumo"];

/**
 * Rótulo de uma chave de coluna em QUALQUER catálogo (produto, tecido, aviamento, insumo — nessa ordem; o 1º que tiver a chave vence), ou `null` se
 * nenhum a conhece. Serve à mensagem de erro do servidor (`exportar_campo_invalido: <chave>`), que não sabe de que tipo veio. Procura também as
 * colunas de recurso desligado (ex. `preco_conjunto`): o catálogo as guarda, só a tela as esconde.
 */
export function rotuloEmQualquerCatalogo(key: string): string | null {
  for (const tipo of ORDEM_DE_BUSCA) {
    const campo = catalogoDoTipo(tipo).find((c) => c.key === key);
    if (campo) return campo.rotulo;
  }
  return null;
}
export function ordenarCamposDoTipo(tipo: TipoExport, keys: string[]): string[] {
  const pos = new Map(catalogoDoTipo(tipo).map((c, i) => [c.key, i]));
  const validas = keysValidasDoTipo(tipo);
  return keys.filter((k) => validas.has(k)).sort((a, b) => (pos.get(a) as number) - (pos.get(b) as number));
}
