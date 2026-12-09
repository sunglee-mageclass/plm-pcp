import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const tela = readFileSync(ROOT + "src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx", "utf8");
const conta = (s: string) => tela.split(s).length - 1;

describe("Direcionamento — planejado em fonte pequena à esquerda de cada célula loja × tamanho (rework T4)", () => {
  it("a fonte é a RPC (planoResp.plano) via celulaPlano, nunca o plano do motor", () => {
    expect(tela).toContain("const planejadoRpc = planoResp?.plano ?? null;");
    expect(tela).toContain("celulaPlano(planejadoRpc, lojaId, v.variante_numero, t)");
    const ini = tela.indexOf("const planejadoRpc");
    const fimBloco = tela.indexOf("const realTotal = diffs", ini); // marcador estável: fim do cálculo do planejado
    expect(fimBloco).toBeGreaterThan(ini);
    const bloco = tela.slice(ini, fimBloco);
    expect(bloco).not.toContain("planoDoMotor");
    expect(bloco).not.toContain("fontePlano");
    expect(bloco).not.toContain("lojasEditaveisDe");
  });
  it("o planejado SEMPRE aparece (dono, 09/dez): sem distribuição / cor fora do plano / loja sem a cor = 0; oculto só enquanto a consulta não respondeu", () => {
    expect(tela).toContain("planoResp ? (celulaPlano(planejadoRpc, lojaId, v.variante_numero, t) ?? 0) : null");
    expect(tela).toContain("if (n === null) return null;");
    // a decisão por "cor tem planejado" (que escondia o número) saiu
    expect(tela).not.toContain("corTemPlanejado");
  });
  it("a linha agregada 'Distribuir por loja (planejado)' (desktop e mobile) saiu", () => {
    expect(tela).not.toContain("Distribuir por loja (planejado)");
    expect(tela).not.toContain("dir-planejado-linha");
    expect(tela).not.toContain("TEXTO_SEM_PLANEJADO");
  });
  it("a célula: span pequeno (text-[10px] muted) ANTES do NumberInput, no desktop e no mobile; sem NumberInput novo", () => {
    expect(conta("<PlanejadoCelula n={planejadoCel(l.id, t)} />")).toBe(2);
    expect(conta("<NumberInput")).toBe(2);
    const comp = tela.slice(tela.indexOf("function PlanejadoCelula"), tela.indexOf("function PlanejadoCelula") + 600);
    expect(comp).toContain("text-[10px]");
    expect(comp).toContain("text-muted-foreground");
    expect(comp).toContain("min-w-[1.25rem]");
    // centralizado (dono, 09/dez): horizontal (justify-center/text-center) e vertical (items-center/self-center) na própria caixa
    expect(comp).toContain("justify-center");
    expect(comp).toContain("items-center");
    expect(comp).toContain("self-center");
    expect(comp).toContain("text-center");
    expect(comp).not.toContain("text-right");
    // o span vem antes do input em cada célula
    for (const trecho of ["<PlanejadoCelula n={planejadoCel(l.id, t)} />\n                              <NumberInput", "<PlanejadoCelula n={planejadoCel(l.id, t)} />\n                          <NumberInput"]) {
      expect(tela).toContain(trecho);
    }
  });
  it("explicação em UM lugar: legenda na barra, sempre que o planejado carregou", () => {
    expect(tela).toContain("Número pequeno à esquerda de cada célula = planejado em Distribuir por loja (só referência; não entra no Salvar)");
    expect(tela).toContain("{planoResp && <p");
    expect(conta("{TEXTO_PLANEJADO_CEL}")).toBe(1);
  });
  it("continua aparecendo travado (referência só-leitura)", () => {
    const ini = tela.indexOf("const planejadoRpc");
    expect(tela.slice(ini, tela.indexOf("const realTotal = diffs", ini))).not.toContain("travadoPelaConfirmacao");
    const comp = tela.slice(tela.indexOf("function PlanejadoCelula"), tela.indexOf("function PlanejadoCelula") + 600);
    expect(comp).not.toContain("travado");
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
    expect(salvar).not.toContain("celulaPlano");
  });
  it("textos: com regras o callout/pendência não chamam de 'plano' o número do motor; legendas neutras p/ comprado; import órfão fora", () => {
    expect(tela).toContain('const dasRegras = fontePlano === "regras"');
    expect(tela).toContain('{dasRegras ? "pelas regras" : "pelo plano"}');
    expect(tela).toContain('textoPendencia(rotuloTam(p.tamanho), p, fontePlano === "regras")');
    expect(tela).not.toContain("tamanhosDoPlano");
    expect(tela).not.toContain("do Plan. Tecido › Distribuir por loja");
  });
  it("Imprimir Romaneio: 1º botão do actionButtons (fora do cabeçalho), só no computador; Romaneio segue montado", () => {
    const ini = tela.indexOf("const actionButtons = (");
    const fim = tela.indexOf("{!confirmado ? (", ini);
    const barra = tela.slice(ini, fim);
    expect(barra).toContain("onClick={() => printWithImages()}");
    expect(barra).toContain("disabled={variantes.length === 0}");
    expect(barra).toContain("hidden md:inline-flex");
    expect(barra).toContain("Imprimir Romaneio");
    expect(conta("onClick={() => printWithImages()}")).toBe(1);
    expect(conta("<RomaneioDirecionamento")).toBe(1);
  });
  it("Recalcular pelas regras: sempre renderizado, disabled condicional com o motivo no title (não some)", () => {
    expect(tela).toContain("{hydrated && regrasOk && (() => {");
    expect(tela).not.toContain("(usaMotor || !!planoResp) && !travadoPelaConfirmacao");
    expect(tela).toContain("disabled={motivoDesabilitado !== null}");
    expect(tela).toContain("Direcionamento confirmado — desmarque para recalcular");
    expect(tela).toContain('fontePlano === "regras" || usaMotor ? "Recalcular pelas regras" : "Preencher com o plano"');
  });
});

describe("Direcionamento — sem distribuição o planejado é 0, sem aviso (dono, 09/dez)", () => {
  const tela = readFileSync(ROOT + "src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx", "utf8");
  it("não há mais aviso/diagnóstico de planejado ausente: o número 0 é a resposta", () => {
    expect(tela).not.toContain("TEXTO_PLANEJADO_AUSENTE");
    expect(tela).not.toContain("dir-planejado-ausente");
    expect(tela).not.toContain("diagPlanejado");
    expect(tela).not.toContain("algumPlanejado");
  });
});
