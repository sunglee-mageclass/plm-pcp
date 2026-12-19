import { roundTo } from "@/lib/num";
import type { Conferido } from "@/lib/explosao-conferencia";

export type TipoTec = "tecido" | "forro" | "entretela";

export type VarianteRow = {
  id?: string;
  variante_tecido_id: string | null;
  variante_nome?: string | null;
  variante_cor?: string | null;
  variante_apelido?: string | null;
  multiplicador?: number | null;
  ordem: number;
  quantidade_folhas: number;
  metragem_planejada: number;
  metragem_enviada: number;
  // Variante(s) do Tecido 1 com que esta variante (bloco complementar, ex.: forro) foi
  // "casada" — ver casar-variantes-fatia2. Copiado do BOM (modelo_tecido_variantes) ao
  // enviar ao CAD; usado só p/ exibição ("casada com …") na Ficha Técnica/Corte.
  complementa_variante_ids?: string[] | null;
};

export type TecidoRow = {
  id?: string;
  numero: number;
  tipo: TipoTec;
  artigo_id: string | null;
  consumo_cad: number;
  loss_percent_cad: number;
  custo_cad: number;
  tamanho_folha: number;
  preco: number;
  largura?: number | null;
  artigo_nome?: string | null;
  /** "Categoria › Subcategoria, …" do artigo (SÓ leitura, Ficha Técnica impressa; "" = sem categoria). */
  categorias_label?: string;
  etiqueta_lavagem_urls?: string[];
  variantes: VarianteRow[];
};

export type GradeRow = {
  id?: string;
  variante_numero: number;
  // Grade única, compartilhada com o Desenvolvimento (modelo_grades). O que se
  // edita no CAD é a grade final do modelo.
  grades: Record<string, number>;
  // E1 (delta da sobra, §13.4): no CAD/fichas de corte e produção o total da cor é a SOMA DOS TAMANHOS
  // (74 digitado com sobra 2 = 72) — o total digitado do card é de custo/pedido/tecido, não daqui.
  grade_total: number;
};

export type AviamentoRow = {
  id?: string;
  numero: number;
  aviamento_id: string | null;
  aviamento_nome?: string | null;
  // Rótulo da variante (cor - apelido) p/ a Explosão de Aviamentos impressa; null = sem variante.
  variante_label?: string | null;
  consumo: number;
  grade_total: number;
  quantidade_enviar: number;
  // Qtd a enviar CONFERIDA na Explosão (`cad_aviamentos.quantidade_separar`): null = vazio (ninguém conferiu) — as fichas impressas deixam em BRANCO
  // (`fmtOuVazio`); 0 = conferido ("0,00"). Nunca passa por `num()`/`?? 0`.
  quantidade_separar: Conferido;
  preco: number;
  // Custo do aviamento por peça = consumo * preço (sem perda).
  custo_cad: number;
};

export type EtiquetaRow = {
  id?: string;
  etiqueta_id: string;
  etiqueta_nome: string;
  // Cor escolhida (do BOM/CAD). O tamanho NÃO é fixo por linha: explode pela grade
  // (uma qtd por tamanho), usando a variante (tamanho, cor). `tamanho` legado (mantido).
  cor_id: string | null;
  cor_nome?: string | null;
  tamanho: string | null;
  consumo: number;
  quantidade_planejada: number;
  // Qtd a enviar CONFERIDA na Explosão (`cad_etiquetas.quantidade_enviar`): null = vazio (ninguém conferiu) — em BRANCO nas fichas impressas; 0 = conferido.
  quantidade_enviar: Conferido;
  // Qtd a enviar POR tamanho {tamanho: qtd}; vazio p/ etiqueta sem tamanho (usa o escalar). Nunca cai na planejada. Sem NENHUMA chave e com o total
  // conferido, a ficha REPARTE o total pelos tamanhos (`enviarInsumoPorTamanhoFicha`, `@/lib/loss-qtd`); fica em BRANCO só com o total NULL (ninguém
  // conferiu) ou com chaves PARCIAIS (o tamanho sem chave não recebe número ao lado de um digitado).
  enviarPorTamanho: Record<string, Conferido>;
  // Insumo sem tamanho (formato Nenhum ou sem variante com tamanho) — usado na impressão
  // p/ decidir "Geral" vs explosão pela grade, mesmo sem enviar_por_tamanho gravado.
  semTamanho?: boolean;
  // urg R1: tamanho EFETIVO a que o insumo está vinculado (ex. "40|M"; só p/ insumo sem tamanho próprio). Vinculado
  // imprime UMA linha só desse tamanho. null/undefined = sem vínculo (ou o mapa ainda não carregou: a ficha espera —
  // `isReady` de useFichaData).
  tamanhoVinculado?: string | null;
  // Fator da perda do par (insumo + cor) no BOM do card (loss-geral T4): a "Qtd Planejada" impressa = consumo × peças × fator.
  // Ausente = 1 (peça teste e quem não lê o BOM ficam como sempre: sem perda). O "a enviar" nunca passa por ele.
  fatorLoss?: number;
};

export function calcCusto(consumo: number, loss: number, preco: number) {
  return roundTo(consumo * (1 + loss / 100) * preco, 2);
}

// Células das tabelas dos printáveis — compactas p/ caber na margem padrão do print.
export const cellH: React.CSSProperties = {
  border: "1px solid #999",
  padding: "2px 5px",
  textAlign: "left",
  fontWeight: 600,
  fontSize: 10,
  wordBreak: "break-word",
};
export const cell: React.CSSProperties = { border: "1px solid #999", padding: "2px 5px", fontSize: 10, wordBreak: "break-word" };
