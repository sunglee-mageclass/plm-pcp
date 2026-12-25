// Deploy E, Task 10A (tela) — as recusas de `salvar_produto_acabado_com_preco` (preço do PRODUTO ACABADO na mesma transação do Salvar) viram texto PT PRÓPRIO do Produto Acabado, e o texto do card COMPRADO
// (`salvar_card_comprado_com_preco`, Task 9B) NÃO muda. Os textos do banco são ASCII (migration 20261231999000); cada caso usa o texto EXATO que a função levanta.
import { describe, it, expect } from "vitest";
import {
  mensagemErro, mensagemSalvarProdutoAcabadoComPreco, textoErroSalvarCard,
  TEXTO_PA_PRECO_FORMATO_INVALIDO, TEXTO_PA_PRECO_PRODUTO_NOVO, TEXTO_PA_PRECO_FECHADO, TEXTO_PA_PRODUTO_NAO_ENCONTRADO, TEXTO_PA_SALVO_POR_OUTRA_PESSOA, TEXTO_PA_SALVO_AO_MESMO_TEMPO,
  TEXTO_PRECO_FORMATO_INVALIDO, TEXTO_CARD_SEM_PRODUTO_COMPRADO, TEXTO_PRECO_MARKUP_NO_IMPORTADO, TEXTO_CARD_SALVO_AO_MESMO_TEMPO, TEXTO_TROQUE_A_LOJA_PARA_O_PRECO, TEXTO_SALVOU_AO_MESMO_TEMPO,
} from "@/lib/erro-mensagem";
import { lerArquivo } from "../integration/audg-helpers";

const erro = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ code, message, ...extra });
const tudoPT = (t: string) => !/[a-z]+_[a-z_]+:|nao |Nao |Modulo /.test(t);
/** O que o Sheet mostra: o texto do Produto Acabado quando existe, senão o `mensagemErro` de sempre. */
const textoDoPA = (e: unknown) => mensagemSalvarProdutoAcabadoComPreco(e) ?? mensagemErro(e);

describe("recusas da função do preço do Produto Acabado → texto PT próprio, que diz que NADA foi salvo", () => {
  it("preco_invalido: as 4 formas de formato + as 4 do lote × preço dizem a mesma frase; 'produto novo' tem a sua", () => {
    for (const m of [
      "preco_invalido: esperado um objeto", "preco_invalido: chave desconhecida (markup_x)", "preco_invalido: tocar_varejo deve ser verdadeiro ou falso", "preco_invalido: preco_varejo_fixo deve ser numero ou nulo",
      "preco_invalido: preco_atacado_fixo e obrigatorio quando tocar_atacado e verdadeiro",
      "preco_invalido: markup_atacado do lote apagaria o preco fixo atacado (mande markup_atacado nulo)", "preco_invalido: markup_varejo do lote difere do markup_varejo do preco",
    ]) expect(mensagemSalvarProdutoAcabadoComPreco(erro("P0001", m)), m).toBe(TEXTO_PA_PRECO_FORMATO_INVALIDO);
    expect(mensagemSalvarProdutoAcabadoComPreco(erro("P0001", "preco_invalido: produto novo nao recebe preco nesta chamada"))).toBe(TEXTO_PA_PRECO_PRODUTO_NOVO);
  });
  it("preco_fechado (42501), nao_encontrado: produto (P0002), P0409 do produto e deadlock (40P01)", () => {
    expect(mensagemSalvarProdutoAcabadoComPreco(erro("42501", "preco_fechado"))).toBe(TEXTO_PA_PRECO_FECHADO);
    expect(mensagemSalvarProdutoAcabadoComPreco(erro("P0002", "nao_encontrado: produto"))).toBe(TEXTO_PA_PRODUTO_NAO_ENCONTRADO);
    expect(mensagemSalvarProdutoAcabadoComPreco(erro("P0409", "conflito_versao: o registro foi salvo por outra pessoa"))).toBe(TEXTO_PA_SALVO_POR_OUTRA_PESSOA);
    expect(mensagemSalvarProdutoAcabadoComPreco(erro("40P01", "deadlock detected"))).toBe(TEXTO_PA_SALVO_AO_MESMO_TEMPO);
  });
  it("todos os textos do PA são PT, sem sobra técnica, e dizem que NADA foi salvo", () => {
    for (const t of [TEXTO_PA_PRECO_FORMATO_INVALIDO, TEXTO_PA_PRECO_PRODUTO_NOVO, TEXTO_PA_PRECO_FECHADO, TEXTO_PA_PRODUTO_NAO_ENCONTRADO, TEXTO_PA_SALVO_POR_OUTRA_PESSOA, TEXTO_PA_SALVO_AO_MESMO_TEMPO]) {
      expect(tudoPT(t), t).toBe(true);
      expect(t, t).toMatch(/Nada foi salvo\.$/);
    }
  });
  it("o que a função não conhece segue para o `mensagemErro` (null): login, módulo, permissão, trava, campos obrigatórios, lacrado, outro código", () => {
    for (const [c, m] of [
      ["P0001", "Nao autenticado"], ["42501", "Modulo Produto Acabado nao habilitado para esta loja"], ["42501", "sem_permissao_pagina: criacao_planejamento:preco_venda|criacao_planejamento:preco_atacado"],
      ["42501", "integracao_travado: preco_venda"], ["P0001", "obrig_faltam: x"], ["P0001", "O preço precisa ser maior que zero."], ["P0409", "integracao_mudou: x"], ["42501", "preco_invalido: x"], ["P0001", "preco_fechado"],
    ] as const) expect(mensagemSalvarProdutoAcabadoComPreco(erro(c, m)), `${c} ${m}`).toBeNull();
  });
});

describe("os dois lados: o Produto Acabado usa o texto dele; o card COMPRADO não muda", () => {
  const recusaDoLote = erro("P0001", "preco_invalido: markup_atacado do lote apagaria o preco fixo atacado (mande markup_atacado nulo)");
  it("o MESMO erro dá o texto do PA pela função do PA e o texto GENÉRICO (do card comprado) pelo `mensagemErro`: a ordem do Sheet decide, e o genérico não foi tocado", () => {
    expect(textoDoPA(recusaDoLote)).toBe(TEXTO_PA_PRECO_FORMATO_INVALIDO);
    expect(mensagemErro(recusaDoLote)).toBe(TEXTO_PRECO_FORMATO_INVALIDO);
    expect(TEXTO_PA_PRECO_FORMATO_INVALIDO).not.toBe(TEXTO_PRECO_FORMATO_INVALIDO);
  });
  it("as recusas do card comprado seguem com os textos de sempre (e a função do PA não as engole)", () => {
    for (const m of ["card_sem_produto_comprado: o card nao tem produto comprado ligado", "card_sem_produto_comprado: o card nao e de produto comprado"]) {
      expect(mensagemSalvarProdutoAcabadoComPreco(erro("P0001", m))).toBeNull();
      expect(mensagemErro(erro("P0001", m))).toBe(TEXTO_CARD_SEM_PRODUTO_COMPRADO);
    }
    expect(mensagemErro(erro("P0001", "preco_invalido: markup nao se aplica ao produto importado"))).toBe(TEXTO_PRECO_MARKUP_NO_IMPORTADO);
    expect(mensagemErro(erro("P0001", "preco_invalido: esperado um objeto"))).toBe(TEXTO_PRECO_FORMATO_INVALIDO);
    // as marcas do card comprado (`viaPrecoComprado`) mandam como antes
    expect(textoErroSalvarCard(erro("40P01", "deadlock detected", { viaPrecoComprado: true }), () => null)).toBe(TEXTO_CARD_SALVO_AO_MESMO_TEMPO);
    expect(textoErroSalvarCard(erro("40P01", "deadlock detected"), () => null)).toBe(TEXTO_SALVOU_AO_MESMO_TEMPO);
    expect(textoErroSalvarCard(erro("P0001", "Produto não encontrado", { viaPrecoComprado: true }), () => null)).toBe(TEXTO_TROQUE_A_LOJA_PARA_O_PRECO);
  });
});

describe("anti-drift: cada RAISE da 999000 que chega à tela está traduzido (a migration não ganha mensagem nova sem texto aqui)", () => {
  it("o texto final do Produto Acabado é PT, diferente do ASCII do banco", () => {
    const sql = lerArquivo("supabase/migrations/20261231999000_obrig_preco_produto_acabado.sql");
    const raises = [...sql.matchAll(/RAISE EXCEPTION '([^'%]*?)(?:%[^']*)?'(?:[^;]*?ERRCODE = '([0-9A-Z]+)')?/g)].map((m) => ({ msg: m[1].trim(), code: m[2] ?? "P0001" }));
    const doBanco = raises.filter((r) => !r.msg.startsWith("obrig9990")); // as `obrig9990` são da guarda da própria migration (nunca chegam à tela)
    expect(doBanco.length).toBeGreaterThan(10);
    for (const r of doBanco) {
      const exemplo = r.msg.replace(/\(\)$/, "").replace(/ \($/, "").replace(/^(preco_invalido: )$/, "$1esperado um objeto");
      const t = textoDoPA(erro(r.code, exemplo));
      expect(t !== exemplo && tudoPT(t), `${r.code} ${exemplo} -> ${t}`).toBe(true);
    }
  });
});
