import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const tela = readFileSync(ROOT + "src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx", "utf8");
const conta = (s: string) => tela.split(s).length - 1;

describe("Direcionamento — linha 'Distribuir por loja (planejado)' por cor (rework T4)", () => {
  it("a fonte é a RPC (planoResp.plano) via totalPlanoVariante, nunca o plano do motor", () => {
    expect(tela).toContain("const planejadoRpc = planoResp?.plano ?? null;");
    expect(tela).toContain("totalPlanoVariante(planejadoRpc, v.variante_numero, lojasVisiveis.map((l) => l.id))");
    const ini = tela.indexOf("const planejadoRpc");
    const fimBloco = tela.indexOf("const realTotal = diffs", ini); // marcador estável: fim do cálculo do planejado
    expect(fimBloco).toBeGreaterThan(ini);
    const bloco = tela.slice(ini, fimBloco);
    expect(bloco).not.toContain("planoDoMotor");
    expect(bloco).not.toContain("fontePlano");
    expect(bloco).not.toContain("lojasEditaveisDe"); // soma as lojas VISÍVEIS, as mesmas linhas da tabela
  });
  it("só aparece quando a cor tem planejado (variante em plano.variantes e total > 0)", () => {
    expect(tela).toContain("(planejadoRpc.variantes ?? []).some((x) => x.variante_numero === v.variante_numero)");
    expect(tela).toContain("const planejadoOk = !!planejadoVar && planejadoTotal > 0;"); // total das COLUNAS exibidas
    expect(tela).toContain("{planejadoOk && (");
  });
  it("desktop E mobile têm a linha com o rótulo; não depende do travado (referência só-leitura)", () => {
    expect(conta("Distribuir por loja (planejado)")).toBeGreaterThanOrEqual(2);
    expect(tela).toContain('data-testid="dir-planejado-linha"');
    expect(tela).toContain('data-testid="dir-planejado-linha-mobile"');
    const ini = tela.indexOf("const planejadoRpc");
    expect(tela.slice(ini, ini + 900)).not.toContain("travadoPelaConfirmacao");
  });
  it("sem o 'plano N' enganoso no cabeçalho/célula da Grade Real", () => {
    expect(tela).not.toContain("<span> · plano {");
    expect(tela).not.toContain("plano {pt}");
  });
  it("invariante #10: Salvar/Confirmar não leem o planejado", () => {
    const ini = tela.indexOf("const buildRows");
    const fim = tela.indexOf("const desmarcarMut"); // cobre buildRows + saveMut + confirmMut inteiros
    expect(ini).toBeGreaterThan(-1);
    expect(tela.indexOf("const confirmMut")).toBeGreaterThan(ini);
    expect(fim).toBeGreaterThan(tela.indexOf("const confirmMut"));
    const salvar = tela.slice(ini, fim);
    expect(salvar).not.toContain("planejado");
    expect(salvar).not.toContain("planoResp");
    expect(salvar).not.toContain("totalPlanoVariante");
  });
  it("textos: com regras o callout/pendência não chamam de 'plano' o número do motor; legendas neutras p/ comprado; import órfão fora", () => {
    expect(tela).toContain('const dasRegras = fontePlano === "regras"');
    expect(tela).toContain('{dasRegras ? "pelas regras" : "pelo plano"}');
    expect(tela).toContain('textoPendencia(rotuloTam(p.tamanho), p, fontePlano === "regras")');
    expect(tela).not.toContain("tamanhosDoPlano");
    expect(tela).not.toContain("do Plan. Tecido › Distribuir por loja");
  });
  it("mobile: a linha planejado tem o InfoHover com TEXTO_PLANEJADO (como a Grade Real)", () => {
    expect(conta("{TEXTO_PLANEJADO}</InfoHover>")).toBe(2);
  });
});
