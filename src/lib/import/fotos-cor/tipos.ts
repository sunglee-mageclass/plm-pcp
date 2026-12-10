// Tipos compartilhados do "Importar fotos por cor" (nome do arquivo → SKU até a cor → cor do produto).
// O matcher e o catálogo usam `ItemCatalogo`; o estado das cores e o plano (casadas × de fora) usam o resto.
// O resultado da gravação de cada foto (`ResultadoFoto`) fecha o arquivo.

/** Família do produto, igual a `modelos.origem`. */
export type Origem = "interno" | "revenda" | "importado";

/**
 * Uma cor de um produto com o SKU até a cor (REF + cor base [+ apelido]).
 * É o que o matcher indexa; quem monta a lista é o catálogo (Tarefa 2).
 */
export type ItemCatalogo = {
  /** SKU até a cor, como a loja o monta (ex.: `OPVL1497AZ042`). */
  skuCor: string;
  modeloId: string;
  /** `coalesce(modelo_base_id, id)`: versões do mesmo produto dividem a família. */
  familiaId: string;
  versao: number | null;
  nome: string;
  ref: string;
  origem: Origem;
  corId: string;
  corApelidoId: string | null;
  corNome: string | null;
  apelidoNome: string | null;
  /** Produto reprovado não recebe foto (decisão 4): o matcher o separa dos ativos. */
  reprovado: boolean;
};

/**
 * Uma cor do produto como o servidor a devolve em `modelo_variante_fotos_listar` (as 8 chaves do `jsonb_build_object`
 * da migration 20261206100000). Interno preenche `variante_tecido_id`; revenda/importado, `produto_variante_id`.
 * `foto_path` nulo (ou vazio) = a cor ainda não tem foto.
 */
export type VarianteServidor = {
  variante_tecido_id: string | null;
  produto_variante_id: string | null;
  cor_id: string | null;
  cor_apelido_id: string | null;
  cor_nome: string | null;
  cor_apelido_nome: string | null;
  ordem: number | null;
  foto_path: string | null;
};

/** Um arquivo escolhido pelo usuário, só com o que o plano precisa (o `File` fica na tela). `id` é único no lote. */
export type ArquivoEntrada = { id: string; nome: string; bytes: number; mime: string };

/** Para onde a foto vai: o produto e o ponteiro da variante (o mesmo que `modelo_variante_foto_salvar` recebe). */
export type AlvoCor = {
  modeloId: string;
  varianteTecidoId: string | null;
  produtoVarianteId: string | null;
  corId: string | null;
  corApelidoId: string | null;
};

/** Por que um arquivo NÃO vai ser gravado. O texto de cada código mora em `textos.ts` (`textoMotivo`). */
export type Motivo =
  | { codigo: "nao_imagem" }
  | { codigo: "formato_nao_suportado"; extensao: string }
  | { codigo: "grande_demais"; mb: number }
  | { codigo: "sem_sku" }
  | { codigo: "ambiguo"; candidatos: ItemCatalogo[] }
  | { codigo: "sku_repetido"; itens: ItemCatalogo[] }
  | { codigo: "reprovado"; item: ItemCatalogo }
  | { codigo: "cor_nao_encontrada"; item: ItemCatalogo }
  | { codigo: "cor_repetida_no_produto"; item: ItemCatalogo }
  | { codigo: "ja_tinha_foto"; item: ItemCatalogo }
  | { codigo: "outra_foto_no_lote"; item: ItemCatalogo; vencedor: string }
  | { codigo: "desmarcada"; item: ItemCatalogo };

/** Uma foto que vai ser gravada. `alternativas` = os outros arquivos do lote que casaram com a MESMA cor. */
export type LinhaAGravar = {
  arquivoId: string;
  nome: string;
  item: ItemCatalogo;
  alvo: AlvoCor;
  /** `chaveVariante` do alvo (modelo | variante_tecido | produto_variante | cor | apelido): identifica a cor no lote. */
  chaveAlvo: string;
  alternativas: { arquivoId: string; nome: string }[];
};

export type PlanoFotos = {
  aGravar: LinhaAGravar[];
  deFora: { arquivoId: string; nome: string; motivo: Motivo }[];
};

/** O desfecho da gravação de UMA foto. `mensagem` só existe no `erro` (texto em português para a tela e o relatório). */
export type ResultadoFoto = {
  arquivoId: string;
  nome: string;
  item: ItemCatalogo;
  status: "gravada" | "ja_tinha" | "erro";
  mensagem?: string;
};
