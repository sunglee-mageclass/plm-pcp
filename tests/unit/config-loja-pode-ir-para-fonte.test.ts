import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Corvo (fase 2), Task 4 — gate de FONTE (sem montar a tela) do "Pode ir para" na Configuração da Loja: cada coluna do kanban (e do Fluxo de Revenda)
// ganha a lista de colunas para onde o corvo sugere levar o card. Como `config-loja-save-fonte.test.ts`: se alguém soltar uma amarração, falha aqui.
const ler = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const s = ler("../../src/routes/_authenticated/admin/configuracoes.tsx");
const etapasPl = ler("../../src/components/admin/EtapasPlConfigCard.tsx");

/** Do começo de `ini` até o começo de `fim` (a 1ª ocorrência depois de `ini`); falha clara se algum não existir. */
function trecho(ini: string, fim: string): string {
  const i = s.indexOf(ini);
  expect(i, `não achei: ${ini}`).toBeGreaterThan(0);
  const f = s.indexOf(fim, i + ini.length);
  expect(f, `não achei (depois de "${ini}"): ${fim}`).toBeGreaterThan(i);
  return s.slice(i, f);
}

const normalizar = trecho("function normalizarConfig(", "\nconst MODULE_LABELS");
const statusKanban = trecho('title="Status do Kanban"', "footer={");
const itemRemovido = trecho("onItemRemoved={(label, index) => {", "footer={");
const fluxoRevenda = s.slice(s.indexOf("function FluxoRevendaCard("));
const mutationFn = trecho("mutationFn: async (): Promise<", "onMutate: () =>");

/** Todas as chamadas `alternarDestino(` do arquivo, cada uma até o `)` que a fecha (os argumentos não têm parênteses desbalanceados). */
function chamadas(nome: string): string[] {
  const out: string[] = [];
  for (let i = s.indexOf(nome + "("); i >= 0; i = s.indexOf(nome + "(", i + 1)) {
    let fundo = 0, j = i + nome.length;
    for (; j < s.length; j++) {
      if (s[j] === "(") fundo++;
      else if (s[j] === ")" && --fundo === 0) break;
    }
    out.push(s.slice(i, j + 1));
  }
  return out;
}

describe("Config da Loja — 'pode ir para' por coluna (Task 4, fonte)", () => {
  it("os trechos foram encontrados", () => {
    expect(normalizar).toContain("loss_padrao:");
    expect(statusKanban).toContain("RequisitosStatusButton");
    expect(fluxoRevenda).toContain("RequisitosStatusButton");
    expect(mutationFn).toContain("montarMudancas({");
  });

  it("estado: as 2 colunas nascem {} em DEFAULTS e são lidas CRU (lerTransicoesCru), sem filtrar pelo board [RF-3]", () => {
    expect(s).toContain("kanban_transicoes: {} as Record<string, string[]>");
    expect(s).toContain("revenda_kanban_transicoes: {} as Record<string, string[]>");
    expect(normalizar).toContain("kanban_transicoes: lerTransicoesCru(r.kanban_transicoes)");
    expect(normalizar).toContain("revenda_kanban_transicoes: lerTransicoesCru(r.revenda_kanban_transicoes)");
    // filtrar na leitura apagaria, no Salvar seguinte, as listas órfãs das OUTRAS colunas: quem filtra é o corvo (`transicoesDoModelo`)
    expect(normalizar).not.toContain("normalizarTransicoes");
    expect(s).toContain('from "@/lib/corvo/transicoes"');
    expect(s).toContain('from "@/lib/corvo/transicoes-tela"');
  });

  it("marcadasDaColuna: filtra pelo fluxo de hoje (normalizarTransicoes) e lê só chave PRÓPRIA (nunca o protótipo)", () => {
    const f = trecho("function marcadasDaColuna(", "\n}\n");
    expect(f).toContain("normalizarTransicoes(mapa, keys)");
    expect(f).toContain("Object.hasOwn(norm, key)");
  });

  it("anel de presença/conflito: BLOCO_DA_COLUNA aponta cada coluna ao bloco que a edita", () => {
    const m = trecho("const BLOCO_DA_COLUNA: Record<string, string> = {", "\n};");
    expect(m).toContain('kanban_transicoes: "cfg:status_kanban"');
    expect(m).toContain('revenda_kanban_transicoes: "cfg:revenda_kanban_colunas"');
    // o foco dentro do diálogo é o dos requisitos (`colabPath`), que já está em BLOCO_DO_FOCO: sem entrada nova
    const foco = trecho("const BLOCO_DO_FOCO: Record<string, string> = {", "\n};");
    expect(foco).not.toContain("transicoes");
  });

  it("exatamente 2 usos de `podeIrPara=` na página: Status do Kanban e Fluxo de Revenda", () => {
    expect(s.match(/podeIrPara=/g)).toHaveLength(2);
    expect(statusKanban.match(/podeIrPara=/g)).toHaveLength(1);
    expect(fluxoRevenda.match(/podeIrPara=/g)).toHaveLength(1);
  });

  it("o editor de requisitos da Explosão e o card das Etapas PL NÃO ganham o bloco", () => {
    const explosao = trecho('label="Enviar à Explosão"', "/>");
    expect(explosao).not.toContain("podeIrPara");
    expect(etapasPl).not.toContain("podeIrPara");
    expect(etapasPl).toContain("RequisitosStatusButton");
  });

  it("Status do Kanban: opções = o board SEM a própria coluna e só com key que o servidor aceita [M3a]; marcadas normalizadas; só setCfg funcional; `original` = a base carregada", () => {
    expect(s).toContain("const boardPip = boardTela.filter((c) => keyAceitaNoPodeIrPara(c.key));");
    expect(s).toContain("const keysPip = boardPip.map((c) => c.key);");
    // coluna com key vazia ou com mais de 80 letras NÃO recebe o bloco (o botão fica o de sempre)
    expect(statusKanban).toContain("podeIrPara={keysPip.includes(key) ? {");
    expect(statusKanban).toMatch(/\} : undefined\}/);
    expect(statusKanban).toMatch(/opcoes:[\s\S]*?boardPip\.filter\(\(c\) => c\.key !== key\)/);
    expect(statusKanban).toContain("marcadasDaColuna(cfg.kanban_transicoes, keysPip, key)");
    expect(statusKanban).toMatch(/onChange: \(destino, ligado\) =>\s*setCfg\(\(c\) => \(\{ \.\.\.c, kanban_transicoes: alternarDestinoSeguro\(/);
    expect(statusKanban).toContain("alternarDestinoSeguro(c.kanban_transicoes, key, destino, ligado, keysPip, cfgBaseRef.current?.kanban_transicoes)");
  });

  it("Fluxo de Revenda: props `transicoes` e `onTransicoesChange`; o pai chama alternarDestinoSeguro com as colunas do fluxo e a base carregada", () => {
    expect(fluxoRevenda).toMatch(/transicoes,\n/);
    expect(fluxoRevenda).toContain("onTransicoesChange");
    expect(fluxoRevenda).toContain("const keysPip = keysDoPodeIrPara(fluxoKeys);");
    expect(fluxoRevenda).toContain("marcadasDaColuna(transicoes, keysPip, key)");
    // opções = colunas do FLUXO da revenda (não o board inteiro), só as que o servidor aceita [M3a], sem a própria e sem repetir key
    expect(fluxoRevenda).toMatch(/opcoes:[\s\S]*?keysPip\.includes\(o\.key\)[\s\S]*?o\.key !== key/);
    expect(fluxoRevenda).toContain("const podeIrPara = keysPip.includes(key)");
    expect(fluxoRevenda).toContain("podeIrPara={podeIrPara}");
    expect(s).toContain("transicoes={cfg.revenda_kanban_transicoes}");
    expect(s).toContain("alternarDestinoSeguro(c.revenda_kanban_transicoes, origem, destino, ligado, fluxoRevendaTela, cfgBaseRef.current?.revenda_kanban_transicoes)");
  });

  it("a 1ª coluna do fluxo SEM requisito próprio não vira caixa (o corvo nunca a sugere): as 2 telas passam as opções por `opcoesDoPodeIrPara`, com o fluxo e os requisitos DA TELA", () => {
    expect(s).toMatch(/import \{[^}]*\bopcoesDoPodeIrPara\b[^}]*\} from "@\/lib\/corvo\/transicoes-tela"/);
    // Status do Kanban: o fluxo é o board da tela (`boardKeysTela`), os requisitos são os do kanban já lidos da tela (não salvos ainda), as marcadas são as da coluna
    expect(statusKanban).toMatch(/opcoes: opcoesDoPodeIrPara\(\s*boardPip\.filter\(\(c\) => c\.key !== key\)\.map\(\(c\) => \(\{ key: c\.key, label: c\.label \}\)\),\s*\{ fluxo: boardKeysTela, reqs: kanbanCfgTela\.kanban_requisitos, marcadas: marcadasPip \}/);
    expect(statusKanban).toContain("const marcadasPip = keysPip.includes(key) ? marcadasDaColuna(cfg.kanban_transicoes, keysPip, key) : [];");
    expect(statusKanban).toContain("marcadas: marcadasPip,");
    // Fluxo de Revenda: o fluxo é o da revenda (`fluxoKeys`) e os requisitos são os dela
    expect(fluxoRevenda).toMatch(/opcoes: opcoesDoPodeIrPara\(\s*statusKanban[\s\S]*?=== i\),\s*\{ fluxo: fluxoKeys, reqs: requisitos, marcadas: marcadasPip \}/);
    expect(fluxoRevenda).toContain("const marcadasPip = marcadasDaColuna(transicoes, keysPip, key);");
    expect(fluxoRevenda).toContain("marcadas: marcadasPip,");
  });

  it("o nome do botão: 'Pode ir para' só quando a coluna não tem lista de requisitos para mostrar (Reprovado com o Kanban automático ligado; Revenda sem coluna marcada)", () => {
    expect(statusKanban).toContain('bloqueadoMotivo={kanbanChaveLigada && key === "reprovado" ? MOTIVO_REPROVADO_MANUAL : undefined}');
    expect(fluxoRevenda).toContain('bloqueadoMotivo={chaveLigada && key === "reprovado" ? MOTIVO_REPROVADO_MANUAL : undefined}');
    expect(fluxoRevenda).toContain('requisitosIndisponiveis={semTrava ? "Para definir requisitos, marque acima por quais colunas a revenda passa." : undefined}');
    expect(statusKanban).not.toContain("requisitosIndisponiveis"); // no Status do Kanban só o Reprovado muda o nome
    const dialogo = ler("../../src/components/admin/RequisitosStatusDialog.tsx");
    expect(dialogo).toContain("const textoSemRequisitos = podeIrPara ? (requisitosIndisponiveis || bloqueadoMotivo) : undefined;");
    expect(dialogo).toContain("const rotuloBotao = textoSemRequisitos\n    ? `Pode ir para${nIrPara ? ` (${nIrPara})` : \"\"}`");
  });

  it("todas as chamadas de alternarDestinoSeguro passam a base carregada (6º parâmetro) e só dentro de setCfg funcional; ninguém chama a lib crua", () => {
    const todas = chamadas("alternarDestinoSeguro");
    expect(todas).toHaveLength(2);
    for (const c of todas) expect(c).toContain("cfgBaseRef.current?.");
    // a conta passa SEMPRE pela versão segura (M3b): nada de `alternarDestino(` cru na página
    expect(chamadas("alternarDestino")).toHaveLength(0);
    const trechosSetCfg = s.split("setCfg(").slice(1);
    for (const t of trechosSetCfg) if (t.slice(0, 400).includes("transicoes")) expect(t.startsWith("(c) =>"), t.slice(0, 80)).toBe(true);
  });

  it("coluna removida do board sai como origem e destino nos 2 mapas (um setCfg funcional a mais no onItemRemoved)", () => {
    expect(itemRemovido).toMatch(/setCfg\(\(c\) => \(\{[\s\S]*?kanban_transicoes: removerColunaDasTransicoes\(c\.kanban_transicoes, removedKey\)/);
    expect(itemRemovido).toContain("revenda_kanban_transicoes: removerColunaDasTransicoes(c.revenda_kanban_transicoes, removedKey)");
  });

  it("[C10a] só limpa os 2 mapas se NENHUMA outra linha do quadro tem a mesma key; a limpeza da Explosão/REF segue como era (fora da guarda)", () => {
    // a lista ainda tem a linha tirada (o `remove` do SortableListCard chama `onItemRemoved` ANTES do `onChange`), por isso o índice dela fica de fora
    expect(itemRemovido).toContain("const outraLinhaComAKey = outroItemTemAKey(cfg.status_kanban, index, removedKey, resolveStatusKey);");
    expect(itemRemovido).toMatch(/if \(!outraLinhaComAKey\) \{\s*setCfg\(\(c\) => \(\{[\s\S]*?kanban_transicoes: removerColunaDasTransicoes[\s\S]*?revenda_kanban_transicoes: removerColunaDasTransicoes/);
    // as 2 chamadas de remoção estão SÓ dentro da guarda
    const guarda = itemRemovido.indexOf("if (!outraLinhaComAKey)");
    expect(guarda).toBeGreaterThan(0);
    expect(itemRemovido.slice(0, guarda)).not.toContain("removerColunaDasTransicoes");
    // a Explosão/REF (mesmo vício, só no relatório) NÃO foram mexidas: continuam antes e fora da guarda
    expect(itemRemovido.indexOf("explosao_envio_status")).toBeGreaterThan(0);
    expect(itemRemovido.indexOf("explosao_envio_status")).toBeLessThan(guarda);
    expect(itemRemovido.indexOf("ref_exibir_status")).toBeLessThan(guarda);
    expect(s).toMatch(/import \{[^}]*\boutroItemTemAKey\b[^}]*\} from "@\/lib\/corvo\/transicoes-tela";/);
  });

  it("[C10b] o banner de conflito descreve as colunas que mudaram nos 2 mapas do 'pode ir para' (as outras colunas seguem como eram)", () => {
    expect(s).toContain("resumir={resumirConflito}");
    expect(s).not.toContain('resumir={(p, v) => (p === "loss_padrao"');
    const f = trecho("const resumirConflito = ", "\n  const ");
    expect(f).toContain('p === "loss_padrao"');
    expect(f).toContain("descricaoLossPadrao(lossPadraoDoServidor(v))");
    expect(f).toMatch(/p === "kanban_transicoes" \|\| p === "revenda_kanban_transicoes"/);
    // o banner chama `resumir` uma vez por lado: o outro lado vem do conflito com o mesmo caminho (por identidade do valor)
    expect(f).toContain("conflitosPendentes.find((x) => x.path === p)");
    expect(f).toContain("v === c.meu ? c.dele : c.meu");
    expect(f).toContain("resumoPodeIrPara(v, outro, rotulosDoQuadro, boardKeysTela)");
    expect(s).toMatch(/const rotulosDoQuadro = new Map\(/);
  });

  it("Fluxo de Revenda: o botão aparece com `on || semTrava`; o texto `requisitosIndisponiveis` só no ramo `semTrava` (decisão 11b)", () => {
    // `semTrava` mostra o botão só se a coluna aceita o "pode ir para" (key válida): sem ele o botão não teria o que abrir (antes da Task 4 não havia botão em `semTrava`)
    expect(fluxoRevenda).toContain("const mostrarBotao = on || (semTrava && !!podeIrPara);");
    const botao = fluxoRevenda.slice(fluxoRevenda.indexOf("{mostrarBotao && ("));
    expect(fluxoRevenda).toContain("{mostrarBotao && (");
    expect(botao).toContain("<RequisitosStatusButton");
    expect(fluxoRevenda.match(/requisitosIndisponiveis=/g)).toHaveLength(1);
    expect(fluxoRevenda).toMatch(/requisitosIndisponiveis=\{semTrava \? "Para definir requisitos, marque acima por quais colunas a revenda passa\." : undefined\}/);
    // o botão de ANTES (`{on && (` em volta do RequisitosStatusButton) não pode ter sobrado
    expect(fluxoRevenda).not.toMatch(/\{on && \(\s*<RequisitosStatusButton/);
    // com a coluna marcada nada muda nos requisitos: continuam os mesmos props
    expect(botao).toContain("condsIndisponiveis={REVENDA_COND_NA}");
    expect(botao).toContain('colabPath="cfg:revenda_kanban_requisitos"');
  });

  it("o mutationFn do Salvar não muda: as 2 colunas seguem o diff genérico (montarMudancas), sem tratamento próprio", () => {
    expect(mutationFn).not.toContain("transicoes");
    expect(mutationFn).toContain("montarMudancas({");
    expect(mutationFn).toContain('supabase.rpc("salvar_config_loja"');
  });

  it("nada novo de `setCfg({ ...cfg` e nada toca a base/prévia do kanban por causa do 'pode ir para'", () => {
    // os que já existiam (campos simples, fora do kanban) seguem; nenhum deles mexe no "pode ir para"
    expect(s.match(/setCfg\(\{ \.\.\.cfg/g)?.length ?? 0).toBeLessThanOrEqual(4);
    for (const t of s.split("setCfg({ ...cfg").slice(1)) expect(t.slice(0, 120)).not.toContain("transicoes");
    for (const l of s.split("\n")) {
      if (l.includes("transicoes")) expect(l, l).not.toMatch(/kanbanBase|setKanbanBase|pickKanban|diffKanban/);
    }
  });
});
