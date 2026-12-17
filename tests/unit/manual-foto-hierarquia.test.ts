// Manual × hierarquia de foto (17/dez/2026, Deploy A; frente `foto/hierarquia`, Task 6). O texto do Manual descreve o que as telas FAZEM de verdade:
//  · a foto que representa o produto = foto do modelo > croqui > desenho técnico > referência (a referência é o último recurso), nas telas e impressões internas;
//  · croqui/desenho em PDF = a imagem gerada do PDF (sem ela, o ícone de sem foto; nunca cai para a próxima foto);
//  · Produto Acabado/Importado e as OCs: a foto própria do produto vence; sem ela, a do card espelho pela mesma ordem;
//  · decisão A do dono (17/dez): a API da Integração e o Gerar JSON levam SÓ a foto do modelo (o Exportar não tem coluna de foto);
//  · Markup avançado não usa a referência; duas listas pequenas (SQL) seguem a ordem antiga (desenho 3.2, residual aceito).
// Desenho: docs/superpowers/specs/2026-12-17-foto-hierarquia-design.md (§3.2, §5). Padrão de `manual-status-lacrado-molde.test.ts`.
// Os testes olham a SEÇÃO certa (não a página inteira): a frase da ordem já existia no verbete da sobra (Planejamento › bom › grade_sobra) e não pode "pagar" por esta frente.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
/** O texto (intro + verbetes) de UMA seção — nunca da página inteira. */
const textoSecao = (pageKey: string, id: string) => {
  const s = secao(pageKey, id);
  expect(s, `${pageKey} › ${id}`).toBeTruthy();
  return JSON.stringify(s);
};
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};

const ORDEM = /foto do modelo.*croqui.*desenho técnico.*referência/s;

// Os verbetes que esta frente escreve (a guarda de jargão vale para TODOS).
const VERBETES: Array<[string, string, string]> = [
  ["criacao_planejamento", "anexos", "foto_do_produto"],
  ["criacao_plan_tecido", "como-usar", "foto_card"],
  ["criacao_armario", "montagem", "foto_cor"],
  ["criacao_produto_acabado", "identidade", "foto"],
  ["criacao_produto_importado", "identidade", "foto"],
  ["entrada_oc_p_acabado", "produtos", "foto"],
  ["entrada_oc_p_importado", "produtos", "foto"],
  ["integracao", "campos", "foto"],
];

describe("Manual — Planejamento › Anexos: a ordem da foto do produto", () => {
  const t = () => textoSecao("criacao_planejamento", "anexos");
  const v = () => ajuda("criacao_planejamento", "anexos", "foto_do_produto");

  it("diz a ordem: foto do modelo, croqui, desenho técnico, referência — e que a referência é o último recurso", () => {
    expect(t()).toMatch(ORDEM);
    expect(v()).toMatch(ORDEM);
    expect(v()).toMatch(/referência é o último recurso/);
  });

  it("diz onde a ordem vale (cards do Planejamento e do Desenvolvimento, topo do card, Plan. Tecido, Ficha Técnica…) e que a Ficha imprime todas as fotos do modelo", () => {
    const a = v();
    for (const lugar of ["cards do Planejamento e do Desenvolvimento", "topo do card", "Plan. Tecido", "Direcionamento", "Explosão", "Oficina", "Ficha Técnica", "Lançamentos", "Produto relacionado"]) {
      expect(a, lugar).toContain(lugar);
    }
    expect(a).toMatch(/imprime todas/);
  });

  it("PDF: a tela mostra a imagem gerada do PDF; sem ela, o ícone de sem foto (não passa para a próxima foto)", () => {
    const a = v();
    expect(a).toMatch(/PDF/);
    expect(a).toMatch(/imagem gerada/);
    expect(a).toMatch(/ícone de sem foto/);
    expect(a).toMatch(/não passa para a próxima foto/);
  });

  it("Integração/API e Gerar JSON levam só a foto do modelo (decisão A do dono)", () => {
    expect(v()).toMatch(/só a foto do modelo/);
    expect(v()).toMatch(/API/);
    expect(v()).toMatch(/Gerar JSON/);
  });

  it("Markup avançado não usa a referência (limitação conhecida)", () => {
    expect(v()).toMatch(/Markup avançado não usa a foto de referência/);
  });

  it("as 2 listas que seguem a ordem antiga estão ditas (OC vinculada e variantes sugeridas do Armário) — sem a referência", () => {
    const a = v();
    expect(a).toMatch(/ordem antiga/);
    expect(a).toContain("OC vinculada");
    expect(a).toContain("Variantes disponíveis");
  });

  it("a foto por cor: a cor sem foto própria mostra a capa do produto", () => {
    expect(v()).toMatch(/Foto por cor/);
    expect(v()).toMatch(/capa do produto/);
  });
});

describe("Manual — Plan. Tecido, Armário, Produto Acabado/Importado e as OCs", () => {
  it("Plan. Tecido: a foto do card segue a mesma ordem; a vaga sem card mostra a referência da vaga", () => {
    const a = ajuda("criacao_plan_tecido", "como-usar", "foto_card");
    expect(a).toMatch(ORDEM);
    expect(a).toMatch(/mesma ordem/);
    expect(a).toMatch(/vaga que ainda não virou card/);
    expect(a).toMatch(/referência/);
  });

  it("Armário: cor sem foto própria mostra a capa do produto (sem prometer a ordem: o painel de variantes ainda usa a antiga)", () => {
    const a = ajuda("criacao_armario", "montagem", "foto_cor");
    expect(a).toMatch(/Cor sem foto própria mostra a capa do produto/);
    expect(a).not.toMatch(/croqui/);
    expect(a).not.toMatch(ORDEM);
  });

  for (const pageKey of ["criacao_produto_acabado", "criacao_produto_importado"]) {
    it(`${pageKey}: a foto do produto vence; sem ela, a do card espelho pela mesma ordem`, () => {
      const a = ajuda(pageKey, "identidade", "foto");
      expect(a).toMatch(/foto do próprio produto/);
      expect(a).toMatch(/vence/);
      expect(a).toMatch(/card espelho/);
      expect(a).toMatch(ORDEM);
    });
  }

  for (const pageKey of ["entrada_oc_p_acabado", "entrada_oc_p_importado"]) {
    it(`${pageKey}: a OC mostra a MESMA foto do card do produto (a própria; sem ela, a do card espelho)`, () => {
      const a = ajuda(pageKey, "produtos", "foto");
      expect(a).toMatch(/mesma foto do card/);
      expect(a).toMatch(/foto própria/);
      expect(a).toMatch(/card espelho/);
      expect(a).toMatch(ORDEM);
    });
  }
});

describe("Manual — Integração: só a foto do modelo", () => {
  it("a aba Campos da API diz que a foto entregue é SÓ a do modelo e que croqui, desenho técnico e referência não saem", () => {
    const a = ajuda("integracao", "campos", "foto");
    expect(a).toMatch(/só a foto do modelo/);
    expect(a).toMatch(/croqui/);
    expect(a).toMatch(/desenho técnico/);
    expect(a).toMatch(/referência/);
    expect(a).toMatch(/não saem/);
  });

  it("o Exportar não ganha coluna de foto no Manual (a tela não tem): o texto antigo 'Foto … não são colunas deste arquivo' continua valendo", () => {
    expect(textoSecao("exportar_dados", "previa-baixar")).toMatch(/Foto, Aviamentos e Tamanho \(não são colunas deste arquivo\)/);
  });
});

describe("Manual — linguagem simples (sem nome de função, arquivo ou coluna)", () => {
  const JARGAO = [
    "fotoPrincipal", "useFotoUrl", "foto-principal", "fontesDe", "fonteDe", "FontesFoto",
    "fotos_modelo", "croqui_url", "desenho_tecnico_url", "fotos_referencia", "referencia_paths", "thumb_path",
    ".tsx", ".ts ", "bucket", "irmã", "migration", "RPC", "SQL",
  ];
  for (const [pageKey, secaoId, campo] of VERBETES) {
    it(`${pageKey} › ${secaoId} › ${campo}: sem jargão e com frases curtas`, () => {
      const v = verbete(pageKey, secaoId, campo);
      expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
      const blocos = v!.ajuda.filter((b) => b.tipo === "p") as Array<{ tipo: "p"; texto: string }>;
      expect(blocos.length).toBeGreaterThan(0);
      const texto = blocos.map((b) => b.texto).join(" ");
      for (const j of JARGAO) expect(texto, `jargão "${j}"`).not.toContain(j);
      // frase curta: nenhum parágrafo passa de 420 caracteres (o Manual é lido pela equipe, não por programadores)
      for (const b of blocos) expect(b.texto.length, b.texto.slice(0, 60)).toBeLessThanOrEqual(420);
    });
  }
});
