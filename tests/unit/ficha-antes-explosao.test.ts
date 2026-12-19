// Ficha Técnica do Sheet ANTES de "Enviar à Explosão" (Parte 2) — regras puras de `src/lib/ficha-antes-explosao.ts`:
//   (1) quem pode clicar/montar: item disponível p/ card SALVO (não só enviado); `PrintFicha` só monta no 1º clique p/ card não enviado
//       (p/ abrir o Sheet não disparar as leituras da ficha) e nunca desmonta depois (o token já foi consumido);
//   (2) alteração NÃO salva (o `dirty` do UnsavedIndicator) => o clique não imprime e avisa — só antes da Explosão (depois dela nada muda);
//   (3) BOM do interno (`modelo_tecidos` + `modelo_tecido_variantes`) no MESMO formato das linhas de `cad_tecidos`, que a ficha já lê;
//   (4) "Qtd a Enviar" é decisão da Explosão: o critério é o ESTADO do card (`enviado_cad`), não a existência da linha em `cad` — card interno
//       ainda não enviado, mesmo com CAD criado pelo Salvar do Sheet, sai com a enviar VAZIO (em branco na ficha; T16 — antes era 0) e a
//       planejada e as colunas de corte seguem as do CAD.
import { describe, it, expect } from "vitest";
import {
  TEXTO_FICHA_USA_O_SALVO,
  acaoDoCliqueFicha,
  deveMontarFichaOculta,
  fichaDisponivel,
  tecidosDoBomComoCad,
  aEnviarDoCadEhZero,
  esvaziarAEnviarAviamentos,
  esvaziarAEnviarEtiquetas,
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

describe("aEnviarDoCadEhZero (nome histórico: a lista do CAD de um card AINDA NÃO enviado à Explosão sai com 'a enviar' VAZIO)", () => {
  const base = { ehComprado: false, semCad: false };
  it("interno COM linha em cad e enviado_cad = false (ou null, legado): esvazia", () => {
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: false })).toBe(true);
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: null })).toBe(true);
  });
  it("enviado_cad = true: NADA muda (lista e 'a enviar' do CAD como gravados; Serviços byte a byte)", () => {
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: true })).toBe(false);
  });
  it("estado do card desconhecido (leitura ainda não chegou / campo ausente): não mexe", () => {
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: undefined })).toBe(false);
  });
  it("comprado (revenda/importado) fica de fora: o CAD dele nasce do recebimento da OC e PCP › Serviços lista revenda sem enviado_cad", () => {
    expect(aEnviarDoCadEhZero({ ehComprado: true, semCad: false, enviadoCad: false })).toBe(false);
  });
  it("card DEVOLVIDO ao Desenvolvimento depois de cortado (enviado_cad = false mas o CAD já saiu: enviado_corte = true): NÃO esvazia — o 'a enviar' baixou o estoque", () => {
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: false, enviadoCorte: true })).toBe(false);
    expect(aEnviarDoCadEhZero({ ...base, enviadoCad: null, enviadoCorte: true })).toBe(false);
  });
  it("CAD que ainda não saiu da Explosão (enviado_corte false/null/ausente): esvazia", () => {
    for (const enviadoCorte of [false, null, undefined]) expect(aEnviarDoCadEhZero({ ...base, enviadoCad: false, enviadoCorte }), String(enviadoCorte)).toBe(true);
  });
  it("sem linha em cad não passa por aqui (as linhas do BOM já saem com a enviar vazio)", () => {
    expect(aEnviarDoCadEhZero({ ehComprado: false, semCad: true, enviadoCad: false })).toBe(false);
  });
});

describe("esvaziarAEnviarAviamentos / esvaziarAEnviarEtiquetas (só a coluna 'a enviar' fica VAZIA; a planejada e o resto da linha do CAD intactos)", () => {
  it("aviamento: quantidade_separar = null (vazio, NÃO 0); quantidade_enviar (a 'Quantidade Planejada') e embeds ficam", () => {
    const linha = { id: "ca1", numero: 1, consumo: 1, quantidade_enviar: 40, quantidade_separar: 38, aviamentos: { codigo_nome: "BOTAO" } };
    const [l] = esvaziarAEnviarAviamentos([linha]);
    expect(l).toEqual({ ...linha, quantidade_separar: null });
    expect(l.quantidade_separar).toBeNull();
  });

  it("insumo: quantidade_enviar = null e enviar_por_tamanho = {} (qualquer mapa gravado SOME); quantidade_planejada e embeds ficam", () => {
    const linha = { id: "ce1", consumo: 3, quantidade_planejada: 9, quantidade_enviar: 9, enviar_por_tamanho: { "40|M": 7, "38|P": 0 }, etiquetas: { nome: "KIT" } };
    const [l] = esvaziarAEnviarEtiquetas([linha]);
    expect(l).toEqual({ ...linha, quantidade_enviar: null, enviar_por_tamanho: {} });
    expect(l.quantidade_enviar).toBeNull();
  });

  it("linha que já era 0 conferido também esvazia (card não enviado: ninguém conferiu na Explosão)", () => {
    const [a] = esvaziarAEnviarAviamentos([{ quantidade_separar: 0 }]);
    const [e] = esvaziarAEnviarEtiquetas([{ quantidade_enviar: 0, enviar_por_tamanho: { "40|M": 0 } }]);
    expect(a.quantidade_separar).toBeNull();
    expect(e).toEqual({ quantidade_enviar: null, enviar_por_tamanho: {} });
  });

  it("não muta a entrada e devolve um objeto de tamanhos por linha", () => {
    const linhas = [{ id: "a", enviar_por_tamanho: { x: 1 } }, { id: "b" }];
    const antes = JSON.stringify(linhas);
    const r = esvaziarAEnviarEtiquetas(linhas);
    expect(JSON.stringify(linhas)).toBe(antes);
    expect(r[0].enviar_por_tamanho).not.toBe(r[1].enviar_por_tamanho);
    expect(esvaziarAEnviarAviamentos([])).toEqual([]);
  });
});
