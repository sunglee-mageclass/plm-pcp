// Tipos compartilhados do "Importar fotos por cor" (nome do arquivo → SKU até a cor → cor do produto).
// Esta tarefa só traz o que o matcher puro precisa; as tarefas seguintes acrescentam os tipos do
// estado das cores, do plano e do resultado da gravação.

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
