// loss-geral T15 — textos PT dos 3 erros que o servidor da Explosão devolve pela conferência do "a separar/a enviar" (migrations 420000/430000, ASCII, P0001):
//   `explosao_sem_conferencia: aviamentos=N insumos=M`   — Enviar com linha vazia (DETAIL = os ids das linhas)
//   `explosao_esvaziar_enviado: aviamentos=N insumos=M`  — Salvar de card JÁ enviado que trocou um número conferido por vazio (DETAIL idem)
//   `explosao_versao_antiga: recarregue a pagina ...`    — aba velha (sem `fmt`) mandando número para linha vazia
// Eles têm de ser traduzidos ANTES do ramo "P0001 = já vem em PT" (senão a pessoa lê o prefixo técnico).
import { describe, it, expect } from "vitest";
import {
  PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO,
  PREFIXO_EXPLOSAO_SEM_CONFERENCIA,
  TEXTO_EXPLOSAO_VERSAO_ANTIGA,
  contagensExplosao,
  detalheExplosao,
  mensagemErro,
  mensagemExplosao,
  textoExplosaoEsvaziarEnviado,
  textoExplosaoSemConferencia,
} from "@/lib/erro-mensagem";

const erro = (message: string, details?: string) => ({ code: "P0001", message, details });

describe("explosao_sem_conferencia — 'Faltam conferir …'", () => {
  it("o texto do pedido: 2 aviamentos e 1 insumo", () => {
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=2 insumos=1"))).toBe(
      "Faltam conferir 2 aviamentos e 1 insumo. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.",
    );
  });
  it("singular e plural, e só um dos dois tipos", () => {
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=1 insumos=0"))).toBe(
      "Falta conferir 1 aviamento. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.",
    );
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=0 insumos=3"))).toBe(
      "Faltam conferir 3 insumos. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.",
    );
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=1 insumos=1"))).toBe(
      "Faltam conferir 1 aviamento e 1 insumo. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.",
    );
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=4 insumos=0"))).toContain("Faltam conferir 4 aviamentos.");
  });
  it("contagem ilegível: ainda assim vira texto PT (nunca o prefixo técnico)", () => {
    const t = mensagemErro(erro("explosao_sem_conferencia: ???"));
    expect(t).not.toContain("explosao_sem_conferencia");
    expect(t).toContain("0 = não vai");
  });
  it("a função pura e o prefixo exportado", () => {
    expect(PREFIXO_EXPLOSAO_SEM_CONFERENCIA).toBe("explosao_sem_conferencia:");
    expect(textoExplosaoSemConferencia(2, 1)).toBe(mensagemErro(erro("explosao_sem_conferencia: aviamentos=2 insumos=1")));
  });
  it("só vale com P0001 (outro código com o mesmo texto não é traduzido por aqui)", () => {
    expect(mensagemExplosao("42501", "explosao_sem_conferencia: aviamentos=2 insumos=1")).toBeNull();
  });
});

describe("explosao_versao_antiga — tela desatualizada", () => {
  it("texto do pedido", () => {
    const t = "Esta tela está desatualizada. Recarregue a página para conferir as quantidades.";
    expect(TEXTO_EXPLOSAO_VERSAO_ANTIGA).toBe(t);
    expect(mensagemErro(erro("explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao"))).toBe(t);
  });
});

describe("explosao_esvaziar_enviado — card já enviado não volta a ficar em branco", () => {
  const det = JSON.stringify({ aviamentos: [{ aviamento_id: "a1", variante_aviamento_id: null }], insumos: ["e1", "e2"] });
  it("sem nomes: conta (a tradução genérica só vê o código e a mensagem)", () => {
    const t = mensagemErro(erro("explosao_esvaziar_enviado: aviamentos=1 insumos=2", det));
    expect(t).toBe(
      "Esta Explosão já foi enviada: uma quantidade conferida não pode voltar a ficar em branco (1 aviamento e 2 insumos). Digite a quantidade (0 = não vai) e salve de novo.",
    );
    expect(t).not.toContain("explosao_esvaziar_enviado");
  });
  it("com os nomes das linhas (a tela resolve os ids do DETAIL e passa)", () => {
    expect(textoExplosaoEsvaziarEnviado(1, 2, ["Botão · Preto", "Marca", "Lavagem"])).toBe(
      "Esta Explosão já foi enviada: uma quantidade conferida não pode voltar a ficar em branco (Botão · Preto; Marca; Lavagem). Digite a quantidade (0 = não vai) e salve de novo.",
    );
  });
  it("acima de 8 nomes: 'e mais N'", () => {
    const nomes = Array.from({ length: 11 }, (_, i) => `L${i + 1}`);
    expect(textoExplosaoEsvaziarEnviado(11, 0, nomes)).toContain("(L1; L2; L3; L4; L5; L6; L7; L8; e mais 3)");
  });
  it("lista de nomes vazia = volta à contagem", () => {
    expect(textoExplosaoEsvaziarEnviado(1, 0, [])).toContain("(1 aviamento)");
  });
  it("o prefixo exportado", () => {
    expect(PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO).toBe("explosao_esvaziar_enviado:");
  });
});

describe("contagensExplosao e detalheExplosao — leitura tolerante", () => {
  it("lê as contagens da mensagem", () => {
    expect(contagensExplosao("explosao_sem_conferencia: aviamentos=2 insumos=1")).toEqual({ aviamentos: 2, insumos: 1 });
    expect(contagensExplosao("explosao_esvaziar_enviado: aviamentos=0 insumos=7")).toEqual({ aviamentos: 0, insumos: 7 });
    expect(contagensExplosao("outra coisa")).toBeNull();
    expect(contagensExplosao("")).toBeNull();
  });
  it("DETAIL válido", () => {
    const d = detalheExplosao(JSON.stringify({ aviamentos: [{ aviamento_id: "a1", variante_aviamento_id: "v1" }, { aviamento_id: "a2", variante_aviamento_id: null }], insumos: ["e1"] }));
    expect(d.aviamentos).toEqual([{ aviamento_id: "a1", variante_aviamento_id: "v1" }, { aviamento_id: "a2", variante_aviamento_id: null }]);
    expect(d.insumos).toEqual(["e1"]);
  });
  it("ausente, vazio, texto que não é JSON, JSON de outro formato: nunca lança, devolve listas vazias", () => {
    const vazio = { aviamentos: [], insumos: [] };
    for (const x of [undefined, null, "", "não é json", "[1,2]", "42", '{"aviamentos":"x","insumos":5}', 7, {}]) {
      expect(detalheExplosao(x as any)).toEqual(vazio);
    }
  });
  it("itens malformados são descartados, os bons ficam", () => {
    const d = detalheExplosao(JSON.stringify({ aviamentos: [{ aviamento_id: "a1" }, { x: 1 }, null], insumos: ["e1", 3, null, ""] }));
    expect(d.aviamentos).toEqual([{ aviamento_id: "a1", variante_aviamento_id: null }]);
    expect(d.insumos).toEqual(["e1"]);
  });
});

describe("o que já existia continua igual", () => {
  it("explosao_requisito_faltando segue traduzindo as condições", () => {
    expect(mensagemErro(erro("explosao_requisito_faltando: cad_preenchido"))).toMatch(/^Para enviar à Explosão, falta: /);
  });
  it("P0001 qualquer em PT segue passando direto", () => {
    expect(mensagemErro(erro("Crie o card no Planejamento antes de receber."))).toBe("Crie o card no Planejamento antes de receber.");
  });
});
