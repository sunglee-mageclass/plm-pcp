/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 5B: FONTE ÚNICA dos md5 das 3 RPCs que a migration `20261231997500_obrig_importar_integracao.sql` redefine
 * (`pg_get_functiondef`). Sem `vitest` aqui de propósito: os helpers de pino (`e1-helpers`, `importar-alvo-helpers`, `seg-s3d-helpers`) e os testes importam daqui.
 *
 * Quem pina o md5 de uma dessas 3 funções precisa ACEITAR o `depois` como sucessor do `antes` (a 997500 é a ÚLTIMA a mexer nelas) e, quando precisa do texto de antes, aplicar o `_down` da 997500.
 * O `depois` de `importar_produto_linha` e `integracao_salvar` é o da correção 1 (rebase do markup junto do preço fixo). A migration e o `_down` aceitam também o `depois` da versão anterior
 * (`cd5288bf…` e `169cb141…`), só para a cópia local que ainda o tinha viva; ele nunca foi para produção e nenhum teste o pina.
 */
export const OBRIG_5B_DOWN = "supabase/rollback/20261231997500_obrig_importar_integracao_down.sql";
export const OBRIG_5B_MIG = "supabase/migrations/20261231997500_obrig_importar_integracao.sql";

export const OBRIG_5B = {
  importar_modelo_linha: { sig: "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)", antes: "368d278e7baa9601c468095f742cf357", depois: "13d10465df78d1c2c180911f7e677d46" },
  importar_produto_linha: { sig: "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)", antes: "93b5aab53b2761f38d888a66517218f0", depois: "2f9cba23c715142a5dabceec885e49ed" },
  integracao_salvar: { sig: "public.integracao_salvar(jsonb,jsonb)", antes: "0ffc0fa156efe213bf8fdcbb372dc52d", depois: "8a53502c8f8d9c07de32a404940a0dcc" },
} as const;

/** O conferente NÃO muda na 5B (a 995000/995500 são as donas dele). */
export const OBRIG_CONFERENTE_MD5 = { antes: "c26e4ef12d8d56088a11ee5490c6f2a8", depois: "baabe990ac6edee0740b6297526dae42" } as const;

/** `true` quando `md5` é o texto DEPOIS da 997500 de alguma das 3 funções. */
export const ehDepois5B = (md5: string | null | undefined): boolean => Object.values(OBRIG_5B).some((f) => f.depois === md5);
