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
  it("a linha existe SEMPRE por cor; sem planejado mostra '—' e o texto 'sem planejamento gravado' (não some)", () => {
    expect(tela).toContain("(planejadoRpc.variantes ?? []).some((x) => x.variante_numero === v.variante_numero)");
    expect(tela).toContain("const planejadoOk = !!planejadoVar && planejadoTotal > 0;"); // total das COLUNAS exibidas
    expect(tela).not.toContain("{planejadoOk && (");
    expect(tela).toContain('TEXTO_SEM_PLANEJADO = "Sem planejamento gravado para esta cor."');
    expect(tela).toContain('{planejadoOk ? planejadoPorTam(t) : "—"}');
    expect(conta('{planejadoOk ? TEXTO_PLANEJADO : TEXTO_SEM_PLANEJADO}</InfoHover>')).toBe(2); // desktop + mobile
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
    expect(conta("{planejadoOk ? TEXTO_PLANEJADO : TEXTO_SEM_PLANEJADO}</InfoHover>")).toBe(2);
  });
  it("Imprimir Romaneio: 1º botão do actionButtons (fora do cabeçalho), só no computador; Romaneio segue montado", () => {
    const ini = tela.indexOf("const actionButtons = (");
    const fim = tela.indexOf("{!confirmado ? (", ini);
    const barra = tela.slice(ini, fim);
    expect(barra).toContain("onClick={() => printWithImages()}");
    expect(barra).toContain("disabled={variantes.length === 0}");
    expect(barra).toContain("hidden md:inline-flex");
    expect(barra).toContain("Imprimir Romaneio");
    expect(conta("onClick={() => printWithImages()}")).toBe(1); // não sobrou botão no cabeçalho
    expect(conta("<RomaneioDirecionamento")).toBe(1);
  });
  it("Recalcular pelas regras: sempre renderizado, disabled condicional com o motivo no title (não some)", () => {
    expect(tela).toContain("{hydrated && regrasOk && (() => {");
    expect(tela).not.toContain("(usaMotor || !!planoResp) && !travadoPelaConfirmacao");
    expect(tela).toContain("disabled={motivoDesabilitado !== null}");
    expect(tela).toContain("Direcionamento confirmado — desmarque para recalcular");
    expect(tela).toContain('fontePlano === "regras" || usaMotor ? "Recalcular pelas regras" : "Preencher com o plano"');
    expect(tela).toContain("`Sem plano — ${TEXTO_MOTIVO_SEM_PLANO[planoMotivo ?? \"sem_distribuicao\"]}`".replace(/\\"/g, '"'));
  });
});
