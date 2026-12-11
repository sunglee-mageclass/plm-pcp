// Ficha Técnica do Sheet ANTES de "Enviar à Explosão" (Parte 2) — regras puras de `src/lib/ficha-antes-explosao.ts`:
//   (1) quem pode clicar/montar: item disponível p/ card SALVO (não só enviado); `PrintFicha` só monta no 1º clique p/ card não enviado
//       (p/ abrir o Sheet não disparar as leituras da ficha) e nunca desmonta depois (o token já foi consumido);
//   (2) alteração NÃO salva (o `dirty` do UnsavedIndicator) => o clique não imprime e avisa — só antes da Explosão (depois dela nada muda);
//   (3) BOM do interno (`modelo_tecidos` + `modelo_tecido_variantes`) no MESMO formato das linhas de `cad_tecidos`, que a ficha já lê.
import { describe, it, expect } from "vitest";
import {
  TEXTO_FICHA_USA_O_SALVO,
  acaoDoCliqueFicha,
  deveMontarFichaOculta,
  fichaDisponivel,
  tecidosDoBomComoCad,
} from "@/lib/ficha-antes-explosao";

describe("fichaDisponivel (o item 'Ficha Técnica' do menu ⋯)", () => {
  it("card SALVO (isEdit + modeloId): disponível, enviado ou não", () => {
    expect(fichaDisponivel({ isEdit: true, modeloId: "m1" })).toBe(true);
  });
  it("card novo (sem id) ou fora do modo de edição: sem o item", () => {
    expect(fichaDisponivel({ isEdit: false, modeloId: null })).toBe(false);
    expect(fichaDisponivel({ isEdit: true, modeloId: null })).toBe(false);
    expect(fichaDisponivel({ isEdit: false, modeloId: "m1" })).toBe(false);
    expect(fichaDisponivel({ isEdit: true, modeloId: "" })).toBe(false);
  });
});

describe("deveMontarFichaOculta (montagem preguiçosa: só no 1º clique, p/ card ainda não enviado)", () => {
  const base = { isEdit: true, modeloId: "m1" };
  it("card enviado: monta sempre (comportamento de antes)", () => {
    expect(deveMontarFichaOculta({ ...base, enviadoCad: true, token: 0 })).toBe(true);
  });
  it("card não enviado e ainda sem clique: NÃO monta (abrir o Sheet não dispara as leituras da ficha)", () => {
    expect(deveMontarFichaOculta({ ...base, enviadoCad: false, token: 0 })).toBe(false);
  });
  it("card não enviado depois do 1º clique: monta — e continua montado nos cliques seguintes", () => {
    expect(deveMontarFichaOculta({ ...base, enviadoCad: false, token: 1 })).toBe(true);
    expect(deveMontarFichaOculta({ ...base, enviadoCad: false, token: 5 })).toBe(true);
  });
  it("o card vira ENVIADO com o Sheet aberto: continua montado (a montagem não oscila => não reimprime)", () => {
    expect(deveMontarFichaOculta({ ...base, enviadoCad: false, token: 1 })).toBe(true);
    expect(deveMontarFichaOculta({ ...base, enviadoCad: true, token: 1 })).toBe(true);
  });
  it("card novo / sem id: nunca monta", () => {
    expect(deveMontarFichaOculta({ isEdit: false, modeloId: null, enviadoCad: true, token: 3 })).toBe(false);
    expect(deveMontarFichaOculta({ isEdit: true, modeloId: null, enviadoCad: false, token: 3 })).toBe(false);
  });
});

describe("acaoDoCliqueFicha (alteração não salva => avisa e NÃO imprime; só antes da Explosão)", () => {
  it("não enviado + alteração não salva: salvar antes (nada imprime)", () => {
    expect(acaoDoCliqueFicha({ enviadoCad: false, dirty: true })).toBe("salvar-antes");
  });
  it("não enviado + tudo salvo: imprime", () => {
    expect(acaoDoCliqueFicha({ enviadoCad: false, dirty: false })).toBe("imprimir");
  });
  it("enviado: NADA muda (lê o CAD, igual a Serviços), com ou sem alteração não salva", () => {
    expect(acaoDoCliqueFicha({ enviadoCad: true, dirty: true })).toBe("imprimir");
    expect(acaoDoCliqueFicha({ enviadoCad: true, dirty: false })).toBe("imprimir");
  });
  it("o aviso é curto, em português e diz que a ficha usa o que está salvo", () => {
    expect(TEXTO_FICHA_USA_O_SALVO).toBe("Salve o card antes de imprimir — a ficha usa o que está salvo.");
  });
});

describe("tecidosDoBomComoCad (modelo_tecidos → o formato das linhas de cad_tecidos que a ficha já lê)", () => {
  const variantesTecido = { nome_variante: "V1", codigo_variante: "c1", cor: { nome: "OFF WHITE" }, apelido: { nome: "NOIR" } };
  const bom = [
    {
      id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: "1.5", loss_percent: 5, custo_previsto: 12,
      artigos: { nome: "VISCOSE", composicao: "100% VISCOSE", etiqueta_lavagem_urls: [], largura_estimada: 1.5, categoria_tecido_id: "c9" },
      modelo_tecido_variantes: [
        { id: "mv1", modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 2, complementa_variante_ids: ["x"], variantes_tecido: variantesTecido },
      ],
    },
  ];

  it("consumo do BOM vira o 'Cons.' (consumo_cad); número/tipo/artigo/embeds seguem iguais", () => {
    const [t] = tecidosDoBomComoCad(bom) as any[];
    expect(t.consumo_cad).toBe(1.5);
    expect(t.loss_percent_cad).toBe(5);
    expect(t.custo_cad).toBe(12);
    expect([t.id, t.numero, t.tipo, t.artigo_id]).toEqual(["mt1", 1, "tecido", "a1"]);
    expect(t.artigos.nome).toBe("VISCOSE");
  });

  it("colunas de corte (folha, qtd de folhas, metragens) ficam em 0: só existem depois da Explosão", () => {
    const [t] = tecidosDoBomComoCad(bom) as any[];
    expect(t.tamanho_folha).toBe(0);
    const [v] = t.cad_tecido_variantes;
    expect([v.quantidade_folhas, v.metragem_planejada, v.metragem_enviada]).toEqual([0, 0, 0]);
  });

  it("variantes: ordem/variante_tecido_id/multiplicador/casamento/rótulos preservados sob o nome que a ficha lê (cad_tecido_variantes)", () => {
    const [t] = tecidosDoBomComoCad(bom) as any[];
    expect(t.modelo_tecido_variantes).toBeUndefined();
    const [v] = t.cad_tecido_variantes;
    expect([v.variante_tecido_id, v.ordem, v.multiplicador]).toEqual(["v1", 1, 2]);
    expect(v.complementa_variante_ids).toEqual(["x"]);
    expect(v.variantes_tecido).toEqual(variantesTecido);
  });

  it("tecido sem variantes / consumo nulo / lista vazia ou indefinida: não quebra", () => {
    expect(tecidosDoBomComoCad(undefined)).toEqual([]);
    expect(tecidosDoBomComoCad(null)).toEqual([]);
    expect(tecidosDoBomComoCad([])).toEqual([]);
    const [t] = tecidosDoBomComoCad([{ id: "mt2", numero: 2, tipo: "forro", artigo_id: null, consumo: null }]) as any[];
    expect(t.consumo_cad).toBe(0);
    expect(t.cad_tecido_variantes).toEqual([]);
  });

  it("não muta a entrada", () => {
    const antes = JSON.stringify(bom);
    tecidosDoBomComoCad(bom);
    expect(JSON.stringify(bom)).toBe(antes);
  });
});
