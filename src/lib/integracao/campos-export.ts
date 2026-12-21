// Catálogo de campos da tela "Exportar dados" (CSV). Shape PRÓPRIO — não depende de `campos.ts` da Integração.
// 69 campos = 27 (os 20 da Integração, sem 'foto': caminho de storage é inútil no CSV, + 7 extras) + 'tonalidade' + 'versao' + 'preco_conjunto' + 16 de fluxo
// (serviços, kanban, CQ, datas, custos) + 'data_lancamento_real' + 'lancamento' (número da semana de lançamento) + 3 do card (status_planejamento = "Status" com o nome da
// tela, lacrado Sim/Não, molde) + 4 de serviço-linha (nome, fornecedor, valor, status: 1 linha por serviço quando marcados) + 2 mestres de grade +
// tecido/shooting_status/shooting_data + 9 de movimentações do kanban (2 de resumo no nível 1 SKU + 7 por passagem no nível 4 Movimentações).
// Contra o banco: o `v_catalogo` do `_exportar_produtos_core` tem esses mesmos campos MENOS os de `recurso` desligado (hoje 'preco_conjunto')
// MAIS 'foto' (anti-drift em tests/unit/campos-export.test.ts).
// A ORDEM do array é a ordem das colunas no arquivo: identidade, preços, cor/tamanho, taxonomia, resto.
// `soVariante` = o valor só existe na linha da variante×tamanho (cor base, cor apelido, tamanho).
// `grupo` (opcional) = seção nomeada na tela "3. Colunas"; é só apresentação (não muda ordem nem chaves). Sem `grupo`
// (aviamento/insumo e o "tamanho", que nunca aparece; o tecido tem os grupos Cadastro/OC/Estoque/CQ/Compras em campos-por-tipo.ts) o campo cai no grupo único "Colunas". Cor base/Cor apelido têm o grupo "Cor"
// (a tela não tem mais o bloco à parte "Campos de variante"); o grupo aparece na posição do catálogo (depois de Preço), porque a ordem do array
// é a ordem das colunas no arquivo.
// `niveis` (opcional) = os níveis do arquivo em que a coluna TEM valor ("1" = SKU/pai, "2" = cor/variante, "3" = tamanho — a tela só oferece 1 e 2);
// ausente = vale em todos. Coluna que não vale para o nível escolhido fica OCULTA (nunca apagada da preferência) — regras em @/lib/exportar/visibilidade.
// `recurso` (opcional) = coluna que depende de um recurso ainda desligado (@/lib/exportar/recursos): oculta enquanto ele estiver desligado.

import type { RecursoExport } from "@/lib/exportar/recursos";

export type CampoExport = {
  key: string;
  rotulo: string;
  soVariante: boolean;
  grupo?: string;
  niveis?: string[];
  recurso?: RecursoExport;
  /**
   * Coluna que o SERVIDOR ainda aceita (a chave fica no catálogo, no anti-drift SQL≡TS e em preferências antigas) mas que a TELA nunca oferece: some do
   * seletor e do que vai ao servidor/arquivo (`camposVisiveis` a filtra). Diferente de `recurso` (que volta ao ligar o recurso) e de `niveis` (que
   * depende do nível): oculta é oculta sempre. Hoje: `oc_pedido_m` do tecido (decisão do dono 10/dez).
   */
  oculto?: true;
};

export const CAMPOS_EXPORT: readonly CampoExport[] = [
  // identidade
  { key: "nome", rotulo: "Nome", soVariante: false, grupo: "Identidade" },
  { key: "ref_sku", rotulo: "REF / SKU", soVariante: false, grupo: "Identidade" },
  { key: "versao", rotulo: "Versão", soVariante: false, grupo: "Identidade" },
  { key: "origem", rotulo: "Origem", soVariante: false, grupo: "Identidade" },
  // preços
  { key: "preco_venda", rotulo: "Preço de venda", soVariante: false, grupo: "Preço" },
  { key: "preco_atacado", rotulo: "Preço de atacado", soVariante: false, grupo: "Preço" },
  { key: "preco_anterior", rotulo: "Preço anterior", soVariante: false, grupo: "Preço" },
  { key: "preco_custo", rotulo: "Preço de custo", soVariante: false, grupo: "Preço" },
  // Produto Relacionado: preço EFETIVO do conjunto (soma viva ou valor fixo), repetido em cada membro; vazio nos avulsos. Opcional (default desmarcada), só leitura.
  // O Export NÃO mascara preço de venda (gap D1 A aceito: o preço já é legível pela API); esta coluna segue a mesma regra.
  // `recurso: "conjunto"` = a frente do conjunto está ARQUIVADA (o banco de produção não conhece esta chave): oculta até ligar o recurso.
  { key: "preco_conjunto", rotulo: "Preço do conjunto", soVariante: false, grupo: "Preço", recurso: "conjunto" },
  // cor / tamanho (grupo "Cor" na tela; "tamanho" não tem grupo porque nunca aparece)
  // cor base/apelido/tonalidade só se preenchem na linha de cor (nível 2); 'tamanho' é do nível 3, que a tela não oferece ⇒ nunca visível.
  { key: "cor_base", rotulo: "Cor base", soVariante: true, grupo: "Cor", niveis: ["2"] },
  { key: "cor_apelido", rotulo: "Cor apelido", soVariante: true, grupo: "Cor", niveis: ["2"] },
  { key: "tonalidade", rotulo: "Tonalidade", soVariante: true, grupo: "Cor", niveis: ["2"] },
  { key: "tamanho", rotulo: "Tamanho", soVariante: true, niveis: ["3"] },
  // taxonomia
  { key: "grupo", rotulo: "Grupo", soVariante: false, grupo: "Taxonomia" },
  { key: "categoria", rotulo: "Categoria", soVariante: false, grupo: "Taxonomia" },
  { key: "subcategoria1", rotulo: "Subcategoria 1", soVariante: false, grupo: "Taxonomia" },
  { key: "subcategoria2", rotulo: "Subcategoria 2", soVariante: false, grupo: "Taxonomia" },
  { key: "categoria_tecido", rotulo: "Categoria do Tecido Principal", soVariante: false, grupo: "Taxonomia" },
  { key: "tecido", rotulo: "Tecido", soVariante: false, grupo: "Taxonomia" },
  { key: "colecao", rotulo: "Coleção", soVariante: false, grupo: "Taxonomia" },
  { key: "subcolecao", rotulo: "Subcoleção", soVariante: false, grupo: "Taxonomia" },
  { key: "linha", rotulo: "Linha", soVariante: false, grupo: "Taxonomia" },
  // o resto
  { key: "ncm", rotulo: "NCM", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "peso", rotulo: "Peso", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "comprimento", rotulo: "Comprimento", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "largura", rotulo: "Largura", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "altura", rotulo: "Altura", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "titulo", rotulo: "Título para a página", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "descricao", rotulo: "Descrição", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "keywords", rotulo: "Keywords", soVariante: false, grupo: "Dimensões e SEO" },
  { key: "metatag", rotulo: "Metatag Description", soVariante: false, grupo: "Dimensões e SEO" },
  // fluxo — serviços (resumo: 1 linha por produto)
  { key: "servicos", rotulo: "Serviços", soVariante: false, grupo: "Serviços (resumo)" },
  { key: "servicos_fornecedores", rotulo: "Serviços e fornecedores", soVariante: false, grupo: "Serviços (resumo)" },
  { key: "servicos_status", rotulo: "Status por serviço", soVariante: false, grupo: "Serviços (resumo)" },
  { key: "servico_status_geral", rotulo: "Status geral dos serviços", soVariante: false, grupo: "Serviços (resumo)" },
  { key: "servicos_total", rotulo: "Total serviços (R$)", soVariante: false, grupo: "Serviços (resumo)" },
  // serviço — detalhe (1 linha por serviço quando marcado)
  // serviço é do produto: só preenche no nível 1 (SKU)
  { key: "servico_nome", rotulo: "Serviço", soVariante: false, grupo: "Serviços (1 linha por serviço)", niveis: ["1"] },
  { key: "servico_fornecedor", rotulo: "Serviço — fornecedor", soVariante: false, grupo: "Serviços (1 linha por serviço)", niveis: ["1"] },
  { key: "servico_valor", rotulo: "Serviço — valor (R$)", soVariante: false, grupo: "Serviços (1 linha por serviço)", niveis: ["1"] },
  { key: "servico_status", rotulo: "Serviço — status", soVariante: false, grupo: "Serviços (1 linha por serviço)", niveis: ["1"] },
  // fluxo — Status do card (nome da tela: Em planejamento / Em desenvolvimento / Aprovado / Lacrado / Reprovado; vazio = Em planejamento; "Lacrado" = produto
  // fechado e não reprovado, o Reprovado vence) e Lacrado (Sim/Não): escalares do produto, nível 1 repetido no nível 2; só leitura (a edição é no Sheet).
  // Servidor: `_exportar_produtos_core` (20261230110000, com o Status "Lacrado" na 20261231500000).
  { key: "status_planejamento", rotulo: "Status", soVariante: false, grupo: "Fluxo" },
  { key: "lacrado", rotulo: "Lacrado", soVariante: false, grupo: "Fluxo" },
  // fluxo — kanban
  { key: "status_kanban", rotulo: "Etapa (kanban)", soVariante: false, grupo: "Fluxo" },
  { key: "lancado", rotulo: "Lançado", soVariante: false, grupo: "Fluxo" },
  // lançamento (`modelos.semana` = NÚMERO gravado; vazio = nulo): escalar do produto, repetido nas linhas de cor (níveis 1 e 2). O servidor devolve o número; o
  // driver do produto (`drivers/produto.tsx`) troca pelo NOME configurado em Cadastro › Atributos › Lançamentos antes da prévia e do arquivo.
  { key: "lancamento", rotulo: "Lançamento", soVariante: false, grupo: "Fluxo" },
  { key: "status_cq", rotulo: "Status CQ", soVariante: false, grupo: "Fluxo" },
  { key: "direcionamento", rotulo: "Direcionamento", soVariante: false, grupo: "Fluxo" },
  // molde (`modelos.molde`, texto livre aparado; vazio = nulo): escalar do produto, repetido nas linhas de cor (níveis 1 e 2); só leitura
  { key: "molde", rotulo: "Molde", soVariante: false, grupo: "Fluxo" },
  // fluxo — datas
  { key: "data_desenho_tecnico", rotulo: "Data do desenho técnico", soVariante: false, grupo: "Fluxo" },
  { key: "data_piloto", rotulo: "Data do piloto", soVariante: false, grupo: "Fluxo" },
  { key: "data_aprovacao", rotulo: "Data de aprovação", soVariante: false, grupo: "Fluxo" },
  { key: "data_lancamento", rotulo: "Data de lançamento (planejada)", soVariante: false, grupo: "Fluxo" },
  { key: "data_lancamento_real", rotulo: "Data de lançamento real", soVariante: false, grupo: "Fluxo" },
  // fluxo — custo (mascarados no servidor)
  { key: "custo_previsto", rotulo: "Custo previsto (peça)", soVariante: false, grupo: "Custo" },
  { key: "custo_real", rotulo: "Custo real (peça)", soVariante: false, grupo: "Custo" },
  { key: "mao_obra_total", rotulo: "Mão de obra total", soVariante: false, grupo: "Custo" },
  // grade por tamanho — campos-MESTRE: não viram coluna; o servidor expande em `gplan__<tam>`/`greal__<tam>` (só produto)
  // Shooting POR COR (foto + data): `shooting_status` e `shooting_data` só PREENCHEM na linha de cor (o _core cuida disso; níveis 1/3 = null;
  // fonte = `controle_qualidade.shooting_variantes`), mas no SELETOR ficam no grupo "Shooting" (soVariante=false = aparece no grupo, não no
  // bloco de variante). Não existe mais data de shooting escalar do produto. Por isso `niveis: ["2"]` (nível 1 = null).
  { key: "shooting_status", rotulo: "Shooting", soVariante: false, grupo: "Shooting", niveis: ["2"] },
  { key: "shooting_data", rotulo: "Data de shooting", soVariante: false, grupo: "Shooting", niveis: ["2"] },

  { key: "grade_qtd_planejada", rotulo: "Quantidade planejada (por tamanho)", soVariante: false, grupo: "Grade", niveis: ["1", "2"] },
  { key: "grade_qtd_real", rotulo: "Quantidade real (por tamanho)", soVariante: false, grupo: "Grade", niveis: ["1", "2"] },

  // movimentações do kanban: resumo no nível 1 (SKU) + 1 linha plana por passagem do card pela etapa no nível 4 ("Movimentações")
  { key: "tempo_total_etapas_dias", rotulo: "Tempo total nas etapas (dias)", soVariante: false, grupo: "Movimentações", niveis: ["1"] },
  { key: "qtd_movimentacoes", rotulo: "Nº de movimentações", soVariante: false, grupo: "Movimentações", niveis: ["1"] },
  { key: "mov_etapa", rotulo: "Etapa", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_entrou_em", rotulo: "Entrou em", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_saiu_em", rotulo: "Saiu em", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_dias", rotulo: "Dias na etapa", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_quem_moveu", rotulo: "Quem moveu", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_tipo", rotulo: "Tipo", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
  { key: "mov_em_aberto", rotulo: "Etapa atual", soVariante: false, grupo: "Movimentações", niveis: ["4"] },
];

export const CAMPO_EXPORT_BY_KEY: Map<string, CampoExport> = new Map(CAMPOS_EXPORT.map((c) => [c.key, c]));

export const KEYS_VALIDAS: Set<string> = new Set(CAMPOS_EXPORT.map((c) => c.key));

const POSICAO: Map<string, number> = new Map(CAMPOS_EXPORT.map((c, i) => [c.key, i]));

/** Filtra pelas chaves válidas e ordena pela posição no catálogo. */
export function ordenarCamposExport(keys: string[]): string[] {
  return keys
    .filter((k) => KEYS_VALIDAS.has(k))
    .sort((a, b) => (POSICAO.get(a) as number) - (POSICAO.get(b) as number));
}
