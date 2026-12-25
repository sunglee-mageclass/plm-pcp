// Campos obrigatórios em 2 níveis (Deploy E, Task 9, turno 4, item B2) — o aviso do DUPLICAR (Sheet) e da REPETIÇÃO do Mural quando a PORTA de criação recusa por obrigatório
// (a janela de 10 minutos do marcador venceu): a cópia JÁ nasceu, o BOM não foi gravado e o aviso LISTA os campos que faltam (em vez do texto fixo dos tecidos).
//   • `textoBomNaoGravadoNaCopia(campos, podeEditarDev)`: o texto (puro);
//   • `camposDaRecusaDaPorta(erro)` já lê a recusa do banco (`P0001 obrigatorios_faltando:` tipo salvar);
//   • âncoras de fonte: `PlanejamentoDetail.tsx` (onError do Duplicar) e o Mural (`useMuralAcoes.ts` + `CriarCardDaVagaDialog.tsx`) usam o helper; o texto antigo dos tecidos continua para os outros erros.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { camposDaRecusaDaPorta, textoBomNaoGravadoNaCopia } from "@/lib/criacao-card-passos";

const lerFonte = (p: string) => readFileSync(p, "utf8");
const recusa = (msg: string) => Object.assign(new Error(msg), { code: "P0001" });

describe("textoBomNaoGravadoNaCopia", () => {
  it("quem edita o Desenvolvimento: lista os campos e manda abrir a nova versão e salvar pelo Sheet", () => {
    expect(textoBomNaoGravadoNaCopia(["NCM", "Categoria"], true)).toBe(
      "A nova versão foi criada, mas o BOM NÃO foi gravado — para gravar, preencha: NCM, Categoria. Abra a nova versão e salve pelo Sheet.",
    );
  });
  it("quem NÃO edita o Desenvolvimento: lista os campos e manda pedir a quem edita (o Salvar dele não leva o BOM)", () => {
    const t = textoBomNaoGravadoNaCopia(["NCM"], false);
    expect(t).toContain("para gravar, preencha: NCM");
    expect(t).toContain("Peça a quem edita o Desenvolvimento");
    expect(t).not.toContain("salve pelo Sheet");
  });
});

describe("camposDaRecusaDaPorta alimenta o texto do Duplicar", () => {
  it("recusa por obrigatório do banco → os rótulos dos campos; outro erro → null (vale o texto de sempre)", () => {
    expect(camposDaRecusaDaPorta(recusa("obrigatorios_faltando: card-1=ncm_preenchido,categoria_definida"))).toEqual(["NCM", "Categoria"]);
    expect(camposDaRecusaDaPorta(recusa("card_inicial_exige_bom: x"))).toBeNull();
    expect(camposDaRecusaDaPorta(new Error("rede caiu"))).toBeNull();
    // o envio/mover não são recusa de PORTA de criação
    expect(camposDaRecusaDaPorta(recusa("obrigatorios_faltando_envio: card-1=ncm_preenchido"))).toBeNull();
  });
});

describe("âncoras de fonte (B2)", () => {
  it("o onError do Duplicar do Sheet usa os campos da recusa e mantém o texto fixo dos tecidos para os outros erros", () => {
    const f = lerFonte("src/components/planejamento/PlanejamentoDetail.tsx");
    const i = f.indexOf('if (e?.etapaFalha === "tecidos") {');
    expect(i).toBeGreaterThan(0);
    const bloco = f.slice(i, i + 3000);
    expect(bloco).toContain("camposDaRecusaDaPorta(e)");
    expect(bloco).toContain("textoBomNaoGravadoNaCopia(");
    expect(bloco).toContain("os tecidos NÃO foram para a Ficha (BOM)");
  });
  it("o Mural: o hook devolve os campos da recusa (`bomCampos`) no resultado e no erro de `mural_vaga_concluir`, e o Dialog usa o texto com os campos", () => {
    const h = lerFonte("src/hooks/useMuralAcoes.ts");
    expect(h).toContain("camposDaRecusaDaPorta(e)");
    expect(h).toMatch(/bomCampos/);
    const d = lerFonte("src/components/mural/CriarCardDaVagaDialog.tsx");
    expect(d).toContain("textoBomNaoGravadoNaCopia(");
    expect(d).toMatch(/bomCampos/);
  });
});
