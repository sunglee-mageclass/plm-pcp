// @vitest-environment node
// Deploy E (b) segurança, Tarefa 7 — as recusas ASCII de `criar_produto_no_card` e dos gatilhos "card Interno x produto comprado" (migration 20261231999804) viram texto em português só na tela.
// O RAISE é ASCII (regra do projeto); aqui se prova o texto de cada código, que um código não engole o outro (`vinculo_origem` x `vinculo_origem_interno`), o módulo desligado e o conflito de travas (40P01)
// do "Fazer pedido" e do Salvar da OC. Os textos GERAIS (40P01 e `nao_encontrado: modelo`) seguem como eram: outras telas dependem deles.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mensagemErro, textoErroPedidoDeCompra, TEXTO_PEDIDO_AO_MESMO_TEMPO } from "@/lib/erro-mensagem";

const P0001 = (message: string) => ({ code: "P0001", message });

describe("criar_produto_no_card e os gatilhos do card Interno — texto em português", () => {
  it("vinculo_origem → origem do card não combina com o tipo de produto", () => {
    expect(mensagemErro(P0001("vinculo_origem"))).toBe("A origem do card não combina com este tipo de produto. Recarregue o card.");
  });
  it("vinculo_origem_interno → produto em pedido de compra não liga a card Interno (um código NÃO engole o outro)", () => {
    expect(mensagemErro(P0001("vinculo_origem_interno"))).toBe("Produto que está em pedido de compra não pode ser ligado a um card de origem Interno.");
    expect(mensagemErro(P0001("vinculo_origem_interno"))).not.toBe(mensagemErro(P0001("vinculo_origem")));
  });
  it("oc_card_interno → produto de card Interno não entra em pedido de compra, com o caminho (mudar a origem)", () => {
    expect(mensagemErro(P0001("oc_card_interno"))).toBe(
      "Este produto está ligado a um card de origem Interno e não entra em pedido de compra. Mude a origem do card para Revenda ou Importado e tente de novo.",
    );
  });
  it("criar_produto_familia: use pa ou pi → tipo de produto não reconhecido", () => {
    expect(mensagemErro(P0001("criar_produto_familia: use pa ou pi"))).toBe("Tipo de produto não reconhecido. Recarregue a tela e tente de novo.");
  });
  it("card_ja_tem_produto segue com o texto de sempre", () => {
    expect(mensagemErro(P0001("card_ja_tem_produto"))).toBe("Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.");
  });
  it("o erro aninhado (`{ error: { code, message } }`, como o PostgREST às vezes devolve) traduz igual", () => {
    expect(mensagemErro({ error: { code: "P0001", message: "oc_card_interno" } })).toMatch(/^Este produto está ligado a um card de origem Interno/);
    expect(mensagemErro({ error: { code: "P0001", message: "vinculo_origem" } })).toMatch(/^A origem do card não combina/);
  });
  it("nenhum dos códigos chega à tela crua e os textos são em português com acento", () => {
    for (const msg of ["vinculo_origem", "vinculo_origem_interno", "oc_card_interno", "criar_produto_familia: use pa ou pi"]) {
      const t = mensagemErro(P0001(msg));
      expect(t).not.toMatch(/vinculo_origem|oc_card_interno|criar_produto_familia/);
      expect(t).toMatch(/[ãáéíóúç]/);
    }
  });
});

describe("módulo desligado em criar_produto_no_card (42501, M-1) — o texto do módulo, não o genérico de permissão", () => {
  it.each([
    ["produto_acabado", "Modulo produto_acabado nao habilitado para esta loja"],
    ["produto_importado", "Modulo produto_importado nao habilitado para esta loja"],
  ])("%s", (_chave, message) => {
    const t = mensagemErro({ code: "42501", message });
    expect(t).not.toBe("Você não tem permissão para esta ação.");
    expect(t).not.toContain("Modulo");
    expect(t).toMatch(/módulo/i);
    expect(t).toMatch(/Produto (Acabado|Importado)/);
  });
});

describe("40P01 do 'Fazer pedido' e do Salvar da OC: conflito de travas", () => {
  const deadlock = { code: "40P01", message: "deadlock detected" };
  it("a tela de pedido mostra 'Outra pessoa salvou ao mesmo tempo. Tente de novo.' (`textoErroPedidoDeCompra`)", () => {
    expect(textoErroPedidoDeCompra(deadlock)).toBe("Outra pessoa salvou ao mesmo tempo. Tente de novo.");
    expect(TEXTO_PEDIDO_AO_MESMO_TEMPO).toBe("Outra pessoa salvou ao mesmo tempo. Tente de novo.");
  });
  it("só o 40P01 pede esse texto; qualquer outro erro → null (cai no `mensagemErro`)", () => {
    expect(textoErroPedidoDeCompra(P0001("oc_card_interno"))).toBeNull();
    expect(textoErroPedidoDeCompra({ code: "57014", message: "canceling statement" })).toBeNull();
    expect(textoErroPedidoDeCompra(null)).toBeNull();
  });
  it("o texto GERAL do 40P01 (outras telas) NÃO muda", () => {
    expect(mensagemErro(deadlock)).toBe("Outra pessoa salvou ou excluiu este produto ao mesmo tempo. Nada foi gravado — tente de novo.");
  });
  it("conferido no código: o 'Fazer pedido' e o Salvar da OC mostram o erro por `mensagemErro`, com o 40P01 da tela de pedido na frente", () => {
    const wizard = readFileSync("src/components/shared/PedidoOcLoteWizard.tsx", "utf8");
    expect(wizard).toContain('toast.error(textoErroPedidoDeCompra(e) ?? mensagemErro(e, "Não foi possível criar os pedidos."));');
    for (const arq of ["src/components/oc-p-acabado/OcPaDialog.tsx", "src/components/oc-p-importado/OcImpDialog.tsx"]) {
      const s = readFileSync(arq, "utf8");
      expect(s).toContain("toast.error(recusaTirar ?? textoErroPedidoDeCompra(e) ?? mensagemErro(e,");
    }
    // o item de pedido que o banco recusa (`oc_card_interno`) passa pelo mesmo `mensagemErro` do assistente (sem texto cru)
    expect(wizard).toContain('mensagemErro(e, "Não foi possível criar os pedidos.")');
  });
});

describe("item_recebido_produto (Deploy E b, 999808) — item de OC já recebido não se desliga do produto", () => {
  const FRASE = "Este item da OC já foi recebido e não pode ser desligado do produto.";
  it("P0001 item_recebido_produto → a frase em português, sem o código cru", () => {
    expect(mensagemErro(P0001("item_recebido_produto"))).toBe(FRASE);
    expect(mensagemErro({ error: { code: "P0001", message: "item_recebido_produto" } })).toBe(FRASE);
    expect(mensagemErro(P0001("item_recebido_produto"))).not.toMatch(/item_recebido_produto/);
  });
  it("a tabela inesperada do gatilho não vira essa frase (código diferente)", () => {
    expect(mensagemErro(P0001("item_recebido_produto_tabela: gatilho em tabela inesperada (x)"))).not.toBe(FRASE);
  });
  it("a recusa velha do Salvar da OC (item_recebido_nao_sai) continua com o texto dela", () => {
    expect(mensagemErro(P0001("item_recebido_nao_sai: ha produto recebido que nao pode ser tirado"))).toMatch(/não pode ser tirado/);
  });
});
