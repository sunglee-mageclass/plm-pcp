import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHAVES_VER_CUSTOS,
  COLUNAS_SEGURAS_DINHEIRO,
  EXCECOES_FECHAMENTO,
  PREFIXO_TABELA_DINHEIRO,
  SUFIXOS_SEGUROS_DINHEIRO,
  TABELAS_DINHEIRO,
  TABELA_POR_ENTIDADE,
  campoSensivel,
  podeVerValoresDeCusto,
  tabelaDaEntidade,
  valorSensivelNaFicha,
} from "@/lib/auditoria/mascara";
import {
  CASOS_CAMPO,
  COLUNAS_DINHEIRO,
  EXCECOES_DINHEIRO,
  OCS_SEGURAS,
  OCS_SENSIVEIS,
  PREFIXO_DINHEIRO,
  SUFIXOS_SEGUROS,
  TABELAS_DINHEIRO as TABELAS_FIXTURE,
} from "../fixtures/audit-campos-sensiveis";

const SQL_LEITURA = readFileSync("supabase/migrations/20261231650000_auditoria_leitura.sql", "utf8");
const SQL_GRAVADORES = readFileSync("supabase/migrations/20261231620000_auditoria_gravadores.sql", "utf8");

/** Corpo da função `_auditoria_campo_sensivel` na 650000. */
function corpoFuncaoSensivel(): string {
  const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_campo_sensivel");
  return SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
}
const literais = (texto: string) => [...texto.matchAll(/'([^']*)'/g)].map((m) => m[1]);

describe("espelho TS de _auditoria_campo_sensivel (D4, fail closed)", () => {
  it("bate com TODOS os casos da fixture do banco", () => {
    expect(CASOS_CAMPO.length).toBeGreaterThan(80);
    for (const c of CASOS_CAMPO) expect(campoSensivel(c.tabela, c.campo), `${c.tabela}.${JSON.stringify(c.campo)}`).toBe(c.sensivel);
  });

  it("tabela ou campo ausentes = sensível (fail closed)", () => {
    expect(campoSensivel(null, "nome")).toBe(true);
    expect(campoSensivel(undefined, "nome")).toBe(true);
    expect(campoSensivel("modelos", null)).toBe(true);
    expect(campoSensivel("modelos", undefined)).toBe(true);
    expect(campoSensivel("modelos", "")).toBe(true);
  });

  it("colunas das tabelas de dinheiro, uma a uma: seguras aparecem, sensíveis somem", () => {
    for (const [tabela, { seguras, sensiveis }] of Object.entries(COLUNAS_DINHEIRO)) {
      for (const c of seguras) expect(campoSensivel(tabela, c), `${tabela}.${c} deveria ser seguro`).toBe(false);
      for (const c of sensiveis) expect(campoSensivel(tabela, c), `${tabela}.${c} deveria ser sensível`).toBe(true);
    }
    for (const t of ["ocs_tecido", "ocs_aviamento_itens", "ocs_importado", "ocs_p_acabado_itens", "ocs_etiqueta"]) {
      for (const c of OCS_SEGURAS) expect(campoSensivel(t, c), `${t}.${c}`).toBe(false);
      for (const c of OCS_SENSIVEIS) expect(campoSensivel(t, c), `${t}.${c}`).toBe(true);
    }
  });

  it("maiúscula, acento e espaços nas pontas não enganam a regra", () => {
    expect(campoSensivel("modelos", "  PREÇO de venda ")).toBe(true);
    expect(campoSensivel("modelos", "Mão de Obra")).toBe(true);
    expect(campoSensivel("modelos", "Orçamento")).toBe(true);
    expect(campoSensivel("modelos", "Comissão")).toBe(true);
    expect(campoSensivel("modelos", "Cotação")).toBe(true);
    expect(campoSensivel("modelos", "Nome")).toBe(false);
    // rótulo: decide o final depois de · , — ou ": " (em tabela de dinheiro, só os finais seguros)
    expect(campoSensivel("modelo_servico_mo", "Costura · Aprovado")).toBe(false);
    expect(campoSensivel("modelo_servico_mo", "Costura — valor")).toBe(true);
    expect(campoSensivel("parcelas", "Algo: status")).toBe(false);
    expect(campoSensivel("parcelas", "Algo: valor")).toBe(true);
  });

  it("anti-drift: a lista fechada de tabelas de dinheiro é a da fixture e a da função SQL", () => {
    expect([...TABELAS_DINHEIRO]).toEqual([...TABELAS_FIXTURE]);
    expect(PREFIXO_TABELA_DINHEIRO).toBe(PREFIXO_DINHEIRO);
    const corpo = corpoFuncaoSensivel();
    const linha = corpo.split("\n").find((l) => l.includes("_tabela IN ("))!;
    expect(linha).toBeTruthy();
    expect(literais(linha.slice(linha.indexOf("IN (")))).toEqual(expect.arrayContaining([...TABELAS_DINHEIRO]));
    expect(corpo).toContain("starts_with(_tabela, 'ocs_')");
  });

  it("anti-drift: as listas de colunas seguras, finais seguros e exceções são as da função SQL", () => {
    const corpo = corpoFuncaoSensivel();
    const retornoTight = corpo.split("\n").find((l) => l.includes("RETURN NOT (v_c = ANY (ARRAY["))!;
    const [antes, depois] = retornoTight.split("OR v_suf = ANY");
    expect(literais(antes)).toEqual([...COLUNAS_SEGURAS_DINHEIRO]);
    expect(literais(depois)).toEqual([...SUFIXOS_SEGUROS_DINHEIRO]);
    expect([...SUFIXOS_SEGUROS_DINHEIRO]).toEqual([...SUFIXOS_SEGUROS]);
    const excecoes = corpo.split("\n").find((l) => l.includes("IF v_c = ANY (ARRAY["))!;
    expect(literais(excecoes)).toEqual([...EXCECOES_FECHAMENTO]);
    expect([...EXCECOES_FECHAMENTO]).toEqual([...EXCECOES_DINHEIRO]);
  });

  it("anti-drift: as palavras de dinheiro são as da regex da função SQL", () => {
    const corpo = corpoFuncaoSensivel();
    const re = /RETURN v_n ~ '\(([^']*)\)'/.exec(corpo)!;
    expect(re).not.toBeNull();
    const palavrasSql = re[1].split("|");
    // a regra do site tem de ser a mesma: cada palavra da função SQL torna sensível uma coluna comum
    for (const p of palavrasSql) expect(campoSensivel("modelos", `x_${p}_y`), p).toBe(true);
    expect(campoSensivel("modelos", "nome_do_produto")).toBe(false);
  });
});

describe("quem vê valores de custo (espelho de _pode_ver_custos)", () => {
  it("são as 5 chaves de página do banco", () => {
    expect([...CHAVES_VER_CUSTOS].sort()).toEqual(
      ["criacao_desenvolvimento:custos", "criacao_planejamento:custos", "dashboard_comercial", "dashboard_custos", "producao_terceirizados:precos"],
    );
  });

  it("basta UMA das 5 para ver; nenhuma = não vê", () => {
    for (const k of CHAVES_VER_CUSTOS) expect(podeVerValoresDeCusto((x) => x === k), k).toBe(true);
    expect(podeVerValoresDeCusto(() => false)).toBe(false);
    expect(podeVerValoresDeCusto((x) => x === "auditoria")).toBe(false);
    expect(podeVerValoresDeCusto((x) => x === "criacao_planejamento")).toBe(false);
  });
});

describe("ficha do excluído no Histórico do produto: entidade → tabela", () => {
  it("anti-drift: cada 'WHEN tabela THEN entidade' do gravador (620000) está no mapa", () => {
    const pares = [...SQL_GRAVADORES.matchAll(/WHEN '([a-z_0-9]+)' THEN '([^']+)'/g)].map((m) => [m[1], m[2]] as const);
    expect(pares.length).toBeGreaterThanOrEqual(55);
    // o nome da tela é único por tabela: se 2 tabelas dividissem o mesmo nome, a ficha não saberia qual regra usar
    expect(new Set(pares.map((p) => p[1])).size).toBe(pares.length);
    for (const [tabela, entidade] of pares) expect(TABELA_POR_ENTIDADE[entidade], entidade).toBe(tabela);
  });

  it("anti-drift: os registros de seção (_audit_evento_secao) também estão no mapa", () => {
    const pasta = "supabase/migrations";
    const achados = new Map<string, string>();
    for (const f of readdirSync(pasta)) {
      if (!f.endsWith(".sql") || f.includes("_down") || f < "20261121") continue;
      const t = readFileSync(`${pasta}/${f}`, "utf8");
      if (!t.includes("_audit_evento_secao")) continue;
      for (const m of t.matchAll(/_audit_evento_secao\([^,]+,\s*[^,]+,\s*'([^']+)',\s*'([a-z_]+)'/g)) achados.set(m[1], m[2]);
    }
    expect(achados.size).toBeGreaterThanOrEqual(8);
    for (const [entidade, tabela] of achados) expect(TABELA_POR_ENTIDADE[entidade], entidade).toBe(tabela);
  });

  it("entidades de dinheiro apontam para as tabelas de dinheiro", () => {
    expect(tabelaDaEntidade("Mão de obra")).toBe("modelo_servico_mo");
    expect(tabelaDaEntidade("OC de Tecido")).toBe("ocs_tecido");
    expect(tabelaDaEntidade("Produção de Serviços")).toBe("producao_terceirizados");
    expect(tabelaDaEntidade("Parcela (a pagar)")).toBe("parcelas");
    expect(tabelaDaEntidade("Modelo")).toBe("modelos");
  });

  it("entidade desconhecida ou vazia: sem tabela (e o valor fica escondido)", () => {
    expect(tabelaDaEntidade("Coisa Nova")).toBeNull();
    expect(tabelaDaEntidade("")).toBeNull();
    expect(tabelaDaEntidade(null)).toBeNull();
    expect(tabelaDaEntidade("constructor")).toBeNull();
  });

  it("valorSensivelNaFicha: usa a tabela da entidade; entidade desconhecida trata como tabela de dinheiro (fail closed)", () => {
    expect(valorSensivelNaFicha("Modelo", "preco_venda")).toBe(true);
    expect(valorSensivelNaFicha("Modelo", "nome")).toBe(false);
    expect(valorSensivelNaFicha("Mão de obra", "valor")).toBe(true);
    expect(valorSensivelNaFicha("Mão de obra", "Costura · adicionado")).toBe(true);
    expect(valorSensivelNaFicha("Mão de obra", "aprovado")).toBe(false);
    expect(valorSensivelNaFicha("OC de Tecido", "valor_real_total")).toBe(true);
    expect(valorSensivelNaFicha("OC de Tecido", "status")).toBe(false);
    expect(valorSensivelNaFicha("Coisa Nova", "nome")).toBe(true);
    expect(valorSensivelNaFicha("Coisa Nova", "status")).toBe(false); // 'status' é seguro até em tabela de dinheiro
    expect(valorSensivelNaFicha(null, "nome")).toBe(true);
  });
});
