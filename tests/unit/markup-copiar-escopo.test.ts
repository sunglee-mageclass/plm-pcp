import { describe, it, expect } from "vitest";
import {
  chaveCombinacao,
  temConteudo,
  mapearCopia,
  combinacoesASobrescrever,
  mapearMarkupPorLinha,
  combinacoesComMarkup,
  type ComboArquitetura,
} from "@/lib/markup/copiar-escopo";

const dims = (over: Partial<ComboArquitetura> = {}): ComboArquitetura => ({
  linha_id: "L1",
  grupo_id: "G1",
  categoria_id: "C1",
  subcategoria1_id: "S1",
  categoria_tecido_id: "T1",
  subcategoria_tecido_id: null,
  ...over,
});

describe("chaveCombinacao", () => {
  it("usa sentinela nil para dimensões nulas/vazias (espelho do banco)", () => {
    const k = chaveCombinacao(dims({ subcategoria_tecido_id: null, grupo_id: "" }));
    expect(k).toBe("L1|00000000-0000-0000-0000-000000000000|C1|S1|T1|00000000-0000-0000-0000-000000000000");
  });
  it("combinações com as mesmas dimensões têm a mesma chave", () => {
    expect(chaveCombinacao(dims())).toBe(chaveCombinacao(dims({ markup: 4 })));
  });
  it("dimensão diferente muda a chave", () => {
    expect(chaveCombinacao(dims())).not.toBe(chaveCombinacao(dims({ categoria_id: "C2" })));
  });
});

describe("temConteudo", () => {
  it("falso quando todos os campos de arquitetura estão vazios", () => {
    expect(temConteudo({})).toBe(false);
    expect(temConteudo({ markup: null, preco_min: null, ocasiao: "" })).toBe(false);
  });
  it("verdadeiro com qualquer campo preenchido", () => {
    expect(temConteudo({ markup: 4 })).toBe(true);
    expect(temConteudo({ preco_min: 58 })).toBe(true);
    expect(temConteudo({ ocasiao: "Festa" })).toBe(true);
    expect(temConteudo({ modelos_alvo: 0 })).toBe(true); // 0 é um valor numérico válido (não vazio)
  });
});

describe("mapearCopia", () => {
  it("aplica apenas combinações que existem no destino", () => {
    const origem: ComboArquitetura[] = [
      dims({ markup: 4, preco_min: 58, preco_max: 98 }),
      dims({ categoria_id: "C2", markup: 5 }), // não existe no destino
    ];
    const destino: ComboArquitetura[] = [dims()];
    const r = mapearCopia(origem, destino);
    expect(r.afetadas).toBe(1);
    const alvo = r.aplicar.get(chaveCombinacao(dims()));
    expect(alvo).toBeTruthy();
    expect(alvo!.markup).toBe(4);
    expect(alvo!.preco_min).toBe(58);
    expect(alvo!.preco_max).toBe(98);
    // a combinação C2 (fora do destino) não entra
    expect(r.aplicar.has(chaveCombinacao(dims({ categoria_id: "C2" })))).toBe(false);
  });

  it("ignora combinações da origem sem conteúdo (não sobrescreve com nulls)", () => {
    const origem: ComboArquitetura[] = [dims()]; // sem campos
    const destino: ComboArquitetura[] = [dims({ markup: 3 })];
    const r = mapearCopia(origem, destino);
    expect(r.afetadas).toBe(0);
  });

  it("normaliza números vindos como string e ocasião vazia vira null", () => {
    const origem: ComboArquitetura[] = [
      dims({ markup: "4.5" as unknown as number, modelos_alvo: "10" as unknown as number, ocasiao: "  " }),
    ];
    const destino: ComboArquitetura[] = [dims()];
    const r = mapearCopia(origem, destino);
    const alvo = r.aplicar.get(chaveCombinacao(dims()))!;
    expect(alvo.markup).toBe(4.5);
    expect(alvo.modelos_alvo).toBe(10);
    expect(alvo.ocasiao).toBeNull();
  });

  it("cross-nível por chave: origem macro (sub-tecido null) casa só o destino com sub-tecido null", () => {
    const origem: ComboArquitetura[] = [dims({ subcategoria_tecido_id: null, markup: 4 })];
    const destinoMicro: ComboArquitetura[] = [
      dims({ subcategoria_tecido_id: "ST1" }), // micro: chave diferente
      dims({ subcategoria_tecido_id: null }), // bate com a origem macro
    ];
    const r = mapearCopia(origem, destinoMicro);
    expect(r.afetadas).toBe(1);
    expect(r.aplicar.has(chaveCombinacao(dims({ subcategoria_tecido_id: null })))).toBe(true);
    expect(r.aplicar.has(chaveCombinacao(dims({ subcategoria_tecido_id: "ST1" })))).toBe(false);
  });
});

describe("combinacoesASobrescrever", () => {
  it("conta só o destino que já tem conteúdo e recebe cópia", () => {
    const origem: ComboArquitetura[] = [
      dims({ markup: 4 }),
      dims({ categoria_id: "C2", markup: 5 }),
    ];
    const destino: ComboArquitetura[] = [
      dims({ markup: 3 }), // já tem conteúdo e recebe -> conta
      dims({ categoria_id: "C2" }), // recebe mas estava vazio -> não conta
      dims({ categoria_id: "C3", markup: 9 }), // tem conteúdo mas não recebe -> não conta
    ];
    const { aplicar } = mapearCopia(origem, destino);
    expect(combinacoesASobrescrever(destino, aplicar)).toBe(1);
  });

  it("zero quando o destino está todo vazio (uso comum, sem aviso)", () => {
    const origem: ComboArquitetura[] = [dims({ markup: 4 })];
    const destino: ComboArquitetura[] = [dims()];
    const { aplicar } = mapearCopia(origem, destino);
    expect(combinacoesASobrescrever(destino, aplicar)).toBe(0);
  });
});

describe("mapearMarkupPorLinha (Copiar markup das Configurações)", () => {
  it("aplica o markup-base da Linha em TODAS as combinações dessa linha, preservando os demais campos", () => {
    const linhas = [{ id: "L1", markup: 3.2 }, { id: "L2", markup: 5 }];
    const destino: ComboArquitetura[] = [
      dims({ linha_id: "L1", markup: 9, preco_min: 58, preco_max: 98, modelos_alvo: 4, ocasiao: "Festa" }),
      dims({ linha_id: "L2", categoria_id: "C2", markup: null, preco_min: 68 }),
    ];
    const r = mapearMarkupPorLinha(linhas, destino);
    const a = r.get(chaveCombinacao(destino[0]))!;
    expect(a.markup).toBe(3.2); // markup-base da L1 sobrescreve o 9
    expect(a.preco_min).toBe(58); // demais campos preservados
    expect(a.preco_max).toBe(98);
    expect(a.modelos_alvo).toBe(4);
    expect(a.ocasiao).toBe("Festa");
    const b = r.get(chaveCombinacao(destino[1]))!;
    expect(b.markup).toBe(5);
    expect(b.preco_min).toBe(68);
  });

  it("linha sem markup-base (null/ausente) ou combinação sem linha_id → PULA (não apaga markup existente)", () => {
    const linhas = [{ id: "L1", markup: null }];
    const destino: ComboArquitetura[] = [
      dims({ linha_id: "L1", markup: 7 }), // linha sem base → pula (markup 7 fica)
      dims({ linha_id: null, markup: 8 }), // combinação sem linha → pula
      dims({ linha_id: "LX", markup: 9 }), // linha não cadastrada → pula
    ];
    const r = mapearMarkupPorLinha(linhas, destino);
    expect(r.size).toBe(0); // nada a aplicar: nenhum markup existente é tocado
  });

  it("lista de linhas VAZIA → NENHUMA mudança (fail-safe P-57: nunca apaga markup já definido)", () => {
    const destino: ComboArquitetura[] = [
      dims({ linha_id: "L1", markup: 7 }),
      dims({ linha_id: "L2", categoria_id: "C2", markup: 3 }),
    ];
    const r = mapearMarkupPorLinha([], destino);
    expect(r.size).toBe(0);
  });

  it("markup-base <= 0 ou string é normalizado (positivo válido aplica; 0/negativo → pula)", () => {
    const linhas = [
      { id: "L1", markup: "4.5" as unknown as number },
      { id: "L2", markup: 0 },
      { id: "L3", markup: -2 },
    ];
    const destino: ComboArquitetura[] = [
      dims({ linha_id: "L1" }),
      dims({ linha_id: "L2", categoria_id: "C2", markup: 9 }),
      dims({ linha_id: "L3", categoria_id: "C3", markup: 9 }),
    ];
    const r = mapearMarkupPorLinha(linhas, destino);
    expect(r.get(chaveCombinacao(destino[0]))!.markup).toBe(4.5);
    // L2 (base 0) e L3 (base -2) são puladas → seu markup 9 não é tocado
    expect(r.has(chaveCombinacao(destino[1]))).toBe(false);
    expect(r.has(chaveCombinacao(destino[2]))).toBe(false);
  });
});

describe("combinacoesComMarkup", () => {
  it("conta só as combinações que RECEBERÃO cópia e já têm markup definido", () => {
    const linhas = [{ id: "L1", markup: 3.2 }];
    const destino: ComboArquitetura[] = [
      dims({ linha_id: "L1", markup: 3 }), // recebe e já tem markup → conta
      dims({ linha_id: "L1", categoria_id: "C2" }), // recebe mas estava vazia → não conta
      dims({ linha_id: "L2", categoria_id: "C3", markup: 9 }), // não recebe (L2 sem base) → não conta
    ];
    const aplicar = mapearMarkupPorLinha(linhas, destino);
    expect(combinacoesComMarkup(destino, aplicar)).toBe(1);
  });
});
