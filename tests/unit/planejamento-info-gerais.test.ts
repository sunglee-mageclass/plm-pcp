import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// F3.6 (Parte B — spec 2026-09-25 §5.1): seção 1 = L1 Status|Estilista|Origem · L2 Nome 50%|Versão 25%|NCM 25% · L3 Grupo…
// Sub2 · L4 Título para a página · L5 Descrição · L6 Peso|Comprimento|Largura|Altura. Gate de FONTE (sem testing-library).
const fonte = (rel: string) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");
const IG = "src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx";

describe("InfoGeraisSecao (fonte)", () => {
  const s = fonte(IG);
  it("L1 sem o Nome; L2 = Nome | Versão | NCM em 2fr/1fr/1fr", () => {
    const iL2 = s.indexOf("sm:grid-cols-[2fr_1fr_1fr]");
    expect(iL2).toBeGreaterThan(s.indexOf("<Label>Origem</Label>"));
    const l2 = s.slice(iL2, s.indexOf('label="Grupo"'));
    expect(l2.indexOf('label="Nome do Modelo"')).toBeGreaterThan(0);
    expect(l2.indexOf("<Label>Versão</Label>")).toBeGreaterThan(l2.indexOf('label="Nome do Modelo"'));
    expect(l2.indexOf("NCM do Produto")).toBeGreaterThan(l2.indexOf("<Label>Versão</Label>"));
    expect(s.slice(0, iL2)).not.toContain('label="Nome do Modelo"');
  });
  it("L1 = Status · Lacrado · Estilista · Origem; Lacrado Não/Sim na trava do Status", () => {
    const iSecao = s.indexOf('<Secao id="info"');
    const iStatus = s.indexOf("<Label>Status</Label>");
    const iLacrado = s.indexOf("<Label>Lacrado</Label>");
    const iEstilista = s.indexOf('label={fl("estilista")}');
    const iOrigem = s.indexOf("<Label>Origem</Label>");
    // a grade da L1 tem 4 células (mobile 1 coluna, sm 2, lg 4); a antiga de 3 colunas saiu
    const iGrade = s.indexOf("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4", iSecao);
    expect(iGrade).toBeGreaterThan(iSecao);
    expect(iGrade).toBeLessThan(iStatus);
    expect(s.slice(iSecao, iStatus)).not.toContain("sm:grid-cols-3");
    // ordem: Status · Lacrado · Estilista · Origem
    expect(iLacrado).toBeGreaterThan(iStatus);
    expect(iEstilista).toBeGreaterThan(iLacrado);
    expect(iOrigem).toBeGreaterThan(iEstilista);
    // o Lacrado mora DENTRO do <fieldset disabled={planBloqueado}> do Status (o do Estilista é outro fieldset)
    const iFs = s.lastIndexOf('<fieldset disabled={planBloqueado} className="contents">', iStatus);
    const iFsFim = s.indexOf("</fieldset>", iStatus);
    expect(iFs).toBeGreaterThan(iGrade);
    expect(iLacrado).toBeGreaterThan(iFs);
    expect(iLacrado).toBeLessThan(iFsFim);
    const bloco = s.slice(iLacrado, iFsFim);
    // o fieldset NÃO propaga para o Radix Select: o próprio Select recebe `disabled={planBloqueado}`
    expect(bloco).toContain("<Select disabled={planBloqueado}");
    // presença por campo: `data-colab-path` num div em volta (o seletor de presença ignora o button do Radix — convenção do DevEquipeSection)
    expect(bloco).toContain('<div data-colab-path="lacrado">');
    expect(bloco.indexOf('<div data-colab-path="lacrado">')).toBeLessThan(bloco.indexOf("<Select"));
    expect(bloco).not.toMatch(/<SelectTrigger[^>]*data-colab-path/);
    // Não/Sim ↔ boolean do rascunho
    expect(bloco).toContain('value={draft.lacrado ? "sim" : "nao"}');
    expect(bloco).toContain('lacrado: v === "sim"');
    expect(bloco).toContain('<SelectItem value="nao">Não</SelectItem>');
    expect(bloco).toContain('<SelectItem value="sim">Sim</SelectItem>');
  });
  it("NCM: só números (8), placeholder novo, teclado numérico, filtro SÓ no onChange e data-colab-path", () => {
    expect(s).toContain("placeholder={PLACEHOLDER_NCM}");
    expect(s).toContain('inputMode="numeric"');
    expect(s).toContain("filtrarNcm(e.target.value)");
    expect(s).toContain('data-colab-path="ncm"');
    // o valor EXIBIDO é o do rascunho como veio (NCM antigo "6104.4300" travado não é reescrito ao exibir)
    expect(s).toContain('value={draft.ncm ?? ""}');
  });
  it("NCM: aviso de 8 números só quando a pessoa MUDOU o NCM (compara com o do servidor)", () => {
    expect(s).toContain("ncmMudouInvalido(draft.ncm, ncmServidor)");
    expect(s).toContain("{MSG_NCM_INVALIDO}");
  });
  // P8 (fix1) — SEM `maxLength` no <Input> do NCM: ele cortava o texto COLADO antes de `filtrarNcm` rodar
  // (ex.: "NCM: 6204.43.00" virava "NCM: 620" — o prefixo já consumia os caracteres). `filtrarNcm` já limita a 8 números.
  it("NCM: o <Input> NÃO tem maxLength (cortava o texto colado antes do filtro)", () => {
    const iNcm = s.indexOf('id="ncm-produto"');
    const iFimTag = s.indexOf("/>", iNcm);
    const tagNcm = s.slice(iNcm, iFimTag);
    expect(tagNcm).not.toContain("maxLength");
  });
  it("L4 Título entre as subcategorias e a Descrição, com badge automático, ↺ e o hint do mockup", () => {
    const iSub2 = s.indexOf('label="Subcategoria 2"');
    const iTit = s.indexOf('<Label htmlFor="titulo-pagina">Título para a página</Label>');
    const iDesc = s.indexOf("<Label>Descrição do produto</Label>");
    expect(iTit).toBeGreaterThan(iSub2);
    expect(iDesc).toBeGreaterThan(iTit);
    expect(s).toContain('data-colab-path="titulo_pagina"');
    // P-155 B + R4: o automático vem de `tituloAutomatico` (v2+ = o HERDADO da versão anterior; v1 = o calculado do
    // Nome do rascunho + a loja) — é com ele que o "digitou igual ao automático" compara.
    expect(s).toContain("const autoTitulo = tituloAutomaticoDe(versaoAnterior, draft.nome, nomeLoja);");
    expect(s).toContain("const tituloCalculado = autoTitulo.valor;");
    expect(s).toContain("Na v2+, segue o Título da versão anterior enquanto ninguém editar; na v1, o Nome do Modelo + o nome da loja. Editado à mão, fica fixo até clicar em ↺.");
    // Dono 26/set: a explicação é hover (InfoHover ao lado do rótulo), nunca texto fixo embaixo do campo.
    expect(s).toMatch(/<InfoHover ariaLabel="Como funciona o Título para a página\?">\s*<p>Na v2\+, segue o Título/);
    expect(s).not.toContain('<p className="text-xs text-muted-foreground">Acompanha o Nome do Modelo');
    // selo "herdado da vN" (v2+) / "automático" (v1) e o campo travado enquanto a versão anterior carrega
    expect(s).toContain("{seloTitulo(autoTitulo)}");
    // I1 (revisão front): bloqueia carregando OU com falha sem dado (a falha mostra "Tentar de novo" ao lado do rótulo)
    expect(s).toContain("const semVersaoAnterior = versaoAnteriorCarregando || versaoAnteriorErro;");
    expect(s).toContain('disabled={planBloqueado || trava.has("titulo_pagina") || semVersaoAnterior}');
    expect(s).toContain("<FalhaVersaoAnterior onTentar={onTentarVersaoAnterior} />");
    expect(s).toContain('aria-label="Título: voltar ao automático"');
  });
  it("Data de shooting escalar SAIU da seção 1 (shooting por cor mora em Lançamentos/Exportar, não no Sheet)", () => {
    expect(s).not.toContain("data_shooting");
    expect(s).not.toContain('id="data-shooting"');
  });
  it("L6 Peso/medidas DEPOIS da Descrição: MoneyInput com casas 3/2, placeholder e data-colab-path por campo (NULL = vazio)", () => {
    const iDesc = s.indexOf("<Label>Descrição do produto</Label>");
    expect(s.indexOf("MEDIDAS.map(")).toBeGreaterThan(iDesc);
    for (const t of ['"Peso (kg)"', '"Comprimento (cm)"', '"Largura (cm)"', '"Altura (cm)"']) expect(s).toContain(t);
    expect(s).toContain("decimals={m.casas}");
    expect(s).toContain("placeholder={m.placeholder}");
    expect(s).toContain("data-colab-path={m.key}");
    expect(s).toContain("numeroDoInput(e.target.value)");
  });
  it("R28 — o 'i' com hover da Origem (adb57add) FICA: MotivosOrigemInfo + InfoHover; o <p> antigo do motivo não volta", () => {
    expect(s).toContain("<MotivosOrigemInfo opcoes={origemOpcoes} />");
    expect(s).toContain('import { InfoHover } from "@/components/shared/InfoHover";');
    expect(s).toContain("function MotivosOrigemInfo(");
    expect(s).not.toMatch(/origemOpcoes\.find\(\(o\) => o\.disabled && o\.motivo\)\?\.motivo/);
  });
  it("o orquestrador passa o nome da loja (tenants.nome)", () => {
    expect(fonte("src/components/planejamento/PlanejamentoDetail.tsx")).toMatch(/<InfoGeraisSecao[\s\S]*?nomeLoja=\{nomeLoja\}/);
  });
});
