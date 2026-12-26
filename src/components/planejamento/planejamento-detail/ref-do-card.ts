// REF do card para o produto que nasce do card (Produto Acabado / Produto Importado) — invariante 13 (espelho 1:1).
// Com a opção "card nasce no Desenvolvimento" ligada, o card comprado já NASCE com REF (a mesma que o produto teria). O produto criado
// depois (botão "Criar produto acabado" ou a criação automática do Salvar) TEM de nascer com essa REF, senão gasta outro número e o
// card e o produto ficam com REFs diferentes. Regra do projeto: "nunca decidir vazio a partir de data ?? []" — se a leitura falhar
// (ou o card não vier), PARA e avisa; só a REF realmente vazia (card sem REF ainda) segue sem `ref` e o produto gera a dele.
import { supabase } from "@/integrations/supabase/client";

export const MSG_LEITURA_REF_CARD =
  "Não foi possível conferir a REF deste card, então o produto não foi criado agora (ele nasceria com outro número). Tente de novo em instantes.";

/** Erro de leitura da REF do card. `code: "P0001"` faz o `mensagemErro` mostrar o texto em PT como está. */
export class ErroLeituraRefCard extends Error {
  code = "P0001";
  constructor(public causa?: unknown) {
    super(MSG_LEITURA_REF_CARD);
    this.name = "ErroLeituraRefCard";
  }
}

/**
 * A REF gravada no card (aparada), ou `undefined` se o card ainda não tem REF.
 * Lança `ErroLeituraRefCard` se a leitura falhar ou o card não vier (nunca devolve "vazio" no lugar de um erro).
 */
export async function lerRefDoCard(modeloId: string): Promise<string | undefined> {
  const { data, error } = await supabase.from("modelos").select("ref").eq("id", modeloId).maybeSingle();
  if (error || !data) throw new ErroLeituraRefCard(error);
  const ref = (data as { ref?: unknown }).ref;
  return typeof ref === "string" && ref.trim() ? ref.trim() : undefined;
}
