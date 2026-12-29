import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHAVES_VER_CUSTOS,
  COLUNAS_SEGURAS_DINHEIRO,
  EXCECOES_FECHAMENTO,
  NUMJSON_PERMITIDAS,
  PREFIXO_TABELA_DINHEIRO,
  RE_ROTULO_VERSAO_GRADE,
  RE_SKU_COM_HASH,
  ENTIDADE_DA_VERSAO_DO_CARD,
  ROTULO_VERSAO_DO_CARD,
  ROTULOS_NUMERICOS_SEGUROS as ROTULOS_SITE,
  SUFIXOS_SEGUROS_DINHEIRO,
  TABELAS_DINHEIRO,
  TABELAS_SEM_VALOR_DE_CUSTO,
  TABELA_POR_ENTIDADE,
  campoSensivel,
  numeroOuJsonPermitido,
  podeVerValoresDeCusto,
  tabelaDaEntidade,
  semValorNoTexto,
  textoComDinheiro,
  textoDaFichaSemValor,
  valorEscondidoNaFicha,
  valorSensivelNaFicha,
} from "@/lib/auditoria/mascara";
import {
  CASOS_CAMPO,
  COLUNAS_DINHEIRO,
  EXCECOES_DINHEIRO,
  NUMJSON_DINHEIRO,
  NUMJSON_ROTULOS_POR_TABELA,
  NUMJSON_SEGURAS,
  NUMJSON_SEGURAS_ACAO,
  OCS_SEGURAS,
  OCS_SENSIVEIS,
  PREFIXO_DINHEIRO,
  ROTULOS_NUMERICOS_SEGUROS as ROTULOS_FIXTURE,
  SUFIXOS_SEGUROS,
  TABELAS_DINHEIRO as TABELAS_FIXTURE,
  JSON_CHAVEADAS_PELA_LOJA,
  JSON_CHAVES_INTERNAS,
  PALAVRAS_DINHEIRO,
} from "../fixtures/audit-campos-sensiveis";
import { OBRIG_CAMPOS } from "@/lib/obrigatorios/catalogo";
import { OBRIG_CHAVES_DINHEIRO_ISENTAS, OBRIG_MAPA_NA_CONFIG } from "@/lib/auditoria/mascara";

const SQL_LEITURA = readFileSync("supabase/migrations/20261231650000_auditoria_leitura.sql", "utf8");
const SQL_GRAVADORES = readFileSync("supabase/migrations/20261231620000_auditoria_gravadores.sql", "utf8");
/** A 991000 (Mural: a Auditoria mostra posição, tamanho e listas de fotos e a Versão do card): redefine `_auditoria_numjson_ok` com o texto da 650000 + 9 itens no fim da lista + a condição da Versão no fim do RETURN. */
const SQL_MURAL_AUDITORIA = readFileSync("supabase/migrations/20261231991000_mural_auditoria.sql", "utf8");
/** A 998800 (campos obrigatórios, Task 8B): redefine `_auditoria_numjson_ok` com o texto da 991000 + 2 itens no fim da lista (`tenant_config.obrig_colunas`, `tenant_config_obrig_permitidos.campos`). Desde a 999910 é o ANTES dela. */
const SQL_OBRIG_AUDITORIA = readFileSync("supabase/migrations/20261231998800_obrig_auditoria_valores.sql", "utf8");
/** A 999910 (CQ do PCP, Deploy F, Task 12): redefine `_auditoria_numjson_ok` com o texto da 998800 + 2 itens no fim da lista (`producao_cq_pcp.linhas`, `producao_cq_pcp.rev`). É a função VIGENTE. */
const SQL_CQ_AUDITORIA = readFileSync("supabase/migrations/20261231999910_cq_pcp_auditoria_valores.sql", "utf8");
/** A 999600 (Task 16): redefine `_auditoria_dados_mascarados` com a isencao estreita das 4 chaves de dinheiro do catalogo dentro do mapa `tenant_config.obrig_colunas`. */
const SQL_OBRIG_CAMPOS_INTEGRACAO = readFileSync("supabase/migrations/20261231999600_obrig_campos_integracao.sql", "utf8");

/** Corpo da função `_auditoria_campo_sensivel` na 650000. */
function corpoFuncaoSensivel(): string {
  const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_campo_sensivel");
  return SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
}
const literais = (texto: string) => [...texto.matchAll(/'([^']*)'/g)].map((m) => m[1]);
/** Corpo da função `_auditoria_numjson_ok` na 650000 (a lista permitida de número/JSON, ANTES do Mural). */
function corpoFuncaoNumjson650(): string {
  const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_numjson_ok");
  return SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
}
/** Corpo da função `_auditoria_numjson_ok` na 991000 (a 650000 + as 9 chaves do Mural + a Versão do card): o ANTES da 998800. */
function corpoFuncaoNumjson991(): string {
  const i = SQL_MURAL_AUDITORIA.indexOf("FUNCTION public._auditoria_numjson_ok");
  return SQL_MURAL_AUDITORIA.slice(i, SQL_MURAL_AUDITORIA.indexOf("$function$;", i));
}
/** Corpo da função `_auditoria_numjson_ok` na 998800 (a 991000 + as 2 chaves dos campos obrigatórios): o ANTES da 999910. */
function corpoFuncaoNumjson998(): string {
  const i = SQL_OBRIG_AUDITORIA.indexOf("FUNCTION public._auditoria_numjson_ok");
  return SQL_OBRIG_AUDITORIA.slice(i, SQL_OBRIG_AUDITORIA.indexOf("$function$;", i));
}
/** Corpo VIGENTE da função `_auditoria_numjson_ok`: o da 999910 (a 998800 + as 2 chaves do CQ do PCP). É a que o espelho do site copia. */
function corpoFuncaoNumjson(): string {
  const i = SQL_CQ_AUDITORIA.indexOf("FUNCTION public._auditoria_numjson_ok");
  return SQL_CQ_AUDITORIA.slice(i, SQL_CQ_AUDITORIA.indexOf("$function$;", i));
}
/** O corpo sem a UMA condição da Versão do card (revisão final A-M1): o que sobra é o texto anterior da 991000 (md5 `d5137cad…`, superado) com as 9 chaves. */
const CONDICAO_VERSAO = "\n      OR (_tabela = 'modelos' AND v_k = U&'Vers\\00E3o')";
const semCondicaoDaVersao = (corpo: string): string => corpo.replace(CONDICAO_VERSAO, "");
const listaColunas = (corpo: string): string[] => {
  const linha = corpo.split("\n").find((l) => l.includes("RETURN (_tabela || '.' || v_k) = ANY (ARRAY["))!;
  return literais(linha.slice(linha.indexOf("ARRAY[")));
};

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

  it("anti-drift: a lista fechada de tabelas de dinheiro é a da fixture e a da função SQL (e as 3 tabelas sem valor de custo, a da saída antecipada)", () => {
    expect([...TABELAS_DINHEIRO]).toEqual([...TABELAS_FIXTURE]);
    expect(PREFIXO_TABELA_DINHEIRO).toBe(PREFIXO_DINHEIRO);
    const corpo = corpoFuncaoSensivel();
    const linhasIn = corpo.split("\n").filter((l) => l.includes("_tabela IN ("));
    // 650000 revisada: 2 listas — a saída antecipada (nome da página, nunca valor de custo) e a das tabelas de dinheiro
    expect(linhasIn).toHaveLength(2);
    const semValor = linhasIn.find((l) => l.includes("'user_permissions'"))!;
    const dinheiro = linhasIn.find((l) => l.includes("'parcelas'"))!;
    expect(semValor).toBeTruthy();
    expect(dinheiro).toBeTruthy();
    expect(literais(semValor.slice(semValor.indexOf("IN (")))).toEqual([...TABELAS_SEM_VALOR_DE_CUSTO]);
    expect(literais(dinheiro.slice(dinheiro.indexOf("IN (")))).toEqual(expect.arrayContaining([...TABELAS_DINHEIRO]));
    expect(corpo).toContain("starts_with(_tabela, 'ocs_')");
    // a saída antecipada vem ANTES de qualquer outra regra
    expect(corpo.indexOf(semValor)).toBeLessThan(corpo.indexOf(dinheiro));
  });

  it("tabelas de permissão (user_permissions, papeis, papel_permissoes): nenhum campo é valor de custo", () => {
    for (const t of TABELAS_SEM_VALOR_DE_CUSTO) {
      expect(campoSensivel(t, "preco_venda"), t).toBe(false);
      expect(campoSensivel(t, "dashboard_custos"), t).toBe(false);
      expect(campoSensivel(t, "criacao_planejamento:custos"), t).toBe(false);
    }
    // vazio segue falhando fechado, e outra tabela com a mesma palavra continua sensível
    expect(campoSensivel("user_permissions", "")).toBe(true);
    expect(campoSensivel("modelos", "preco_venda")).toBe(true);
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

describe("linhas do Histórico do produto (qualquer ação do registro): entidade → tabela", () => {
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

  it("anti-drift: as ações com verbo (`_audit_acao`: Itens da OC, Papel, Integração…) e a baixa de estoque (Explosão) também estão no mapa", () => {
    const pasta = "supabase/migrations";
    const achados = new Map<string, string>();
    for (const f of readdirSync(pasta)) {
      if (!f.endsWith(".sql") || f.includes("_down") || f < "20261231600000") continue;
      const t = readFileSync(`${pasta}/${f}`, "utf8");
      // chamada com a entidade e a tabela escritas na hora: `_audit_acao('editou', 'Papel', 'papeis', <id>, …` (o 1º argumento pode ser um CASE)
      for (const c of t.matchAll(/_audit_acao\(([^;]*?)\);/gs)) {
        const m = /'([^']+)',\s*'([a-z][a-z_0-9]*)',\s*(?:_[a-z_]+|NULL|v_[a-z_]+)\b/.exec(c[1]);
        if (m) achados.set(m[1], m[2]);
      }
      // entidade e tabela escolhidas por ramo: `v_ent := 'Itens da OC de Tecido'; v_tab := 'ocs_tecido';`
      for (const m of t.matchAll(/v_ent := '([^']+)';\s*v_tab := '([a-z_0-9]+)'/g)) achados.set(m[1], m[2]);
    }
    expect([...achados.keys()].sort()).toEqual([
      "Auditoria", "CQ do PCP", "Categorias da Empresa", "Categorias do Tecido", "Explosão", "Faltas do corte", "Grade", "Integração",
      "Itens da OC de Aviamento", "Itens da OC de Insumo", "Itens da OC de Tecido", "Itens do Armário",
      "Linhas do Padrão do Mix", "Loja", "Markup", "Mural", "Mão de obra", "Papel", "Permissões de Usuário",
      "Permissões do Papel", "Plan. Tecido", "Poder de Venda", "Semanas do OTB",
    ]);
    for (const [entidade, tabela] of achados) expect(TABELA_POR_ENTIDADE[entidade], entidade).toBe(tabela);
  });

  it("Ajustes na Prova (pós-F, 999940): o `fn_audit` grava o nome cru da tabela; a ficha o conhece e NÃO esconde o texto do comentário de quem não vê custos", () => {
    expect(tabelaDaEntidade("modelo_prova_comentarios")).toBe("modelo_prova_comentarios");
    expect(TABELAS_DINHEIRO as readonly string[]).not.toContain("modelo_prova_comentarios");
    expect(valorEscondidoNaFicha("modelo_prova_comentarios", "texto", { de: null, para: "ajustar a barra" })).toBe(false);
    expect(valorEscondidoNaFicha("modelo_prova_comentarios", "resolvido", { de: false, para: true })).toBe(false);
    // controle: entidade que o site não conhece continua escondendo
    expect(valorEscondidoNaFicha("tabela_desconhecida_xyz", "texto", { de: null, para: "x" })).toBe(true);
  });

  it("Grade (E2, `_audit_acao` da grade do card e da Explosão): o nome é um só no site (tabela do card) e o registro serve às duas tabelas em que é gravado, sem esconder a quantidade de quem não vê custos", () => {
    // O site só tem a ENTIDADE da linha: "Grade" = `modelo_grades` (a grade do card, como "Grade programada"). A mesma entidade também é gravada com a tabela `cad_grades` (grade planejada e
    // real provisória da Explosão: 999720 e o desfazer da 999760); o resultado para a ficha não depende da tabela, porque a chave é SEMPRE o rótulo `Grade v<n> <tamanho>` e nenhuma das duas é tabela de dinheiro.
    expect(tabelaDaEntidade("Grade")).toBe("modelo_grades");
    for (const t of ["modelo_grades", "cad_grades"]) {
      expect(TABELAS_DINHEIRO as readonly string[], t).not.toContain(t);
      expect(t.startsWith(PREFIXO_TABELA_DINHEIRO), t).toBe(false);
      expect(numeroOuJsonPermitido(t, "Grade v1 PP"), t).toBe(true);
      expect(campoSensivel(t, "Grade v1 PP"), t).toBe(false);
    }
    expect(valorEscondidoNaFicha("Grade", "Grade v1 PP", { de: 100, para: 80 })).toBe(false);
    expect(valorEscondidoNaFicha("Grade", "Grade v12 36", { de: 0, para: 5 })).toBe(false);
    // controle: o que NÃO é rótulo de grade continua escondido (número solto e dinheiro no nome)
    expect(valorEscondidoNaFicha("Grade", "quantidade_x", { de: 1, para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Grade", "Preço v1 PP", { de: 1, para: 2 })).toBe(true);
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

describe("2º crivo: número e JSON só passam se a chave está na lista permitida (espelho de _auditoria_numjson_ok)", () => {
  it("anti-drift: a lista de `tabela.coluna` do site é a da função SQL, a da fixture e não cruza com a lista de dinheiro", () => {
    const corpo = corpoFuncaoNumjson();
    const linha = corpo.split("\n").find((l) => l.includes("RETURN (_tabela || '.' || v_k) = ANY (ARRAY["))!;
    expect(linha).toBeTruthy();
    const sql = literais(linha.slice(linha.indexOf("ARRAY[")));
    expect(sql.length).toBeGreaterThan(100);
    expect([...NUMJSON_PERMITIDAS]).toEqual(sql);
    // a fixture tem as COLUNAS (o teste de deriva as exige no catálogo) e, à parte, as 5 chaves do registro das fotos de referência (`_audit_acao`): juntas são a lista da função
    expect([...NUMJSON_PERMITIDAS].sort()).toEqual([...NUMJSON_SEGURAS, ...NUMJSON_SEGURAS_ACAO].sort());
    expect(new Set(NUMJSON_PERMITIDAS).size).toBe(NUMJSON_PERMITIDAS.length);
    for (const d of NUMJSON_DINHEIRO) expect((NUMJSON_PERMITIDAS as readonly string[]).includes(d), d).toBe(false);
  });

  it("Mural (991000): a lista vigente é a da 650000 INTEIRA, na mesma ordem, mais as 9 chaves do Mural no fim (nada saiu, nada entrou fora delas)", () => {
    const antes = listaColunas(corpoFuncaoNumjson650());
    const depois = listaColunas(corpoFuncaoNumjson991());
    const mural = [
      "mural_adesivos.x", "mural_adesivos.y", "mural_adesivos.largura", "mural_adesivos.altura",
      "mural_referencias_arranjo.fotos_na_ordem", "mural_referencias_arranjo.escondeu", "mural_referencias_arranjo.voltou_a_mostrar",
      "mural_referencias_arranjo.adicionou", "mural_referencias_arranjo.removeu",
    ];
    expect(antes.length).toBeGreaterThan(150);
    expect(depois).toEqual([...antes, ...mural]);
    // o resto do corpo da função (finais de rótulo, versão da grade, SKU, guardas) é o MESMO texto da 650000, fora a condição da Versão do card no fim do RETURN (o teste "Versão" abaixo a confere)
    expect(semCondicaoDaVersao(corpoFuncaoNumjson991()).replace(/'producao_terceirizados\.nf_saida', ([^\]]*)\]\)/, "'producao_terceirizados.nf_saida'])")).toBe(corpoFuncaoNumjson650());
    // o espelho do site reconhece cada uma (e só elas) para quem não vê custo
    for (const m of mural) {
      const [t, c] = m.split(".");
      expect(numeroOuJsonPermitido(t, c), m).toBe(true);
    }
    expect(numeroOuJsonPermitido("mural_adesivos", "rev")).toBe(false);
    expect(numeroOuJsonPermitido("mural_referencias_arranjo", "ordem")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "x")).toBe(false); // a lista é por 'tabela.coluna': `x` de outra tabela não passa
    expect(numeroOuJsonPermitido("mural_adesivos", "preco_venda")).toBe(false);
  });

  it("Campos obrigatórios (998800): a lista vigente é a da 991000 INTEIRA, na mesma ordem, mais as 2 chaves dos campos obrigatórios no fim; o resto do texto da função é byte a byte o da 991000", () => {
    const antes = listaColunas(corpoFuncaoNumjson991());
    const depois = listaColunas(corpoFuncaoNumjson998());
    const obrig = ["tenant_config.obrig_colunas", "tenant_config_obrig_permitidos.campos"];
    expect(depois).toEqual([...antes, ...obrig]);
    // o booleano `obrig_exige_envio` NÃO entra (este crivo só julga número, JSON e lista; o valor dele já aparecia)
    expect(depois).not.toContain("tenant_config.obrig_exige_envio");
    // tirando as 2 chaves do fim da lista, o texto inteiro (finais de rótulo, versão da grade, SKU, Versão do card, guardas) é IDÊNTICO ao da 991000
    const semObrig = corpoFuncaoNumjson998().replace(", 'tenant_config.obrig_colunas', 'tenant_config_obrig_permitidos.campos']", "]");
    expect(semObrig).toBe(corpoFuncaoNumjson991());
    // o espelho do site reconhece cada uma (e só elas) para quem não vê custo
    for (const m of obrig) {
      const [t, c] = m.split(".");
      expect(numeroOuJsonPermitido(t, c), m).toBe(true);
    }
    // par EXATO tabela + coluna: a mesma coluna em outra tabela, outras colunas das mesmas tabelas e o dinheiro continuam escondidos
    expect(numeroOuJsonPermitido("tenant_config", "campos")).toBe(false);
    expect(numeroOuJsonPermitido("integracao_config", "campos")).toBe(false);
    expect(numeroOuJsonPermitido("integracao_produtos", "campos")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "obrig_colunas")).toBe(false);
    expect(numeroOuJsonPermitido("tenant_config_obrig_permitidos", "obrig_colunas")).toBe(false);
    expect(numeroOuJsonPermitido("tenant_config", "obrig_colunas_novas")).toBe(false);
    expect(numeroOuJsonPermitido("tenant_config", "preco_markup")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "preco_venda")).toBe(false);
    expect(numeroOuJsonPermitido("tenant_config", "kanban_transicoes")).toBe(true); // o que já passava segue passando
  });

  it("CQ do PCP (999910): a lista vigente é a da 998800 INTEIRA, na mesma ordem, mais as 2 chaves do CQ do PCP no fim; o resto do texto da função é byte a byte o da 998800", () => {
    const antes = listaColunas(corpoFuncaoNumjson998());
    const depois = listaColunas(corpoFuncaoNumjson());
    const cq = ["producao_cq_pcp.linhas", "producao_cq_pcp.rev"];
    expect(depois).toEqual([...antes, ...cq]);
    expect(depois.slice(-4)).toEqual(["tenant_config.obrig_colunas", "tenant_config_obrig_permitidos.campos", ...cq]);
    // tirando as 2 chaves do fim da lista, o texto inteiro (finais de rótulo, versão da grade, SKU, Versão do card, guardas) é IDÊNTICO ao da 998800
    expect(corpoFuncaoNumjson().replace(", 'producao_cq_pcp.linhas', 'producao_cq_pcp.rev']", "]")).toBe(corpoFuncaoNumjson998());
    // as 2 estão no espelho do site (e nenhuma outra coluna da tabela: `status`, datas e nomes são texto, que este crivo não julga)
    expect([...NUMJSON_PERMITIDAS].slice(-2)).toEqual(cq);
    for (const m of cq) {
      const [t, c] = m.split(".");
      expect(numeroOuJsonPermitido(t, c), m).toBe(true);
    }
    // par EXATO tabela + coluna: a mesma coluna em outra tabela, e o que não é número nem JSON da tabela, seguem como eram
    expect(numeroOuJsonPermitido("modelos", "linhas")).toBe(false);
    expect(numeroOuJsonPermitido("tenant_config", "linhas")).toBe(false);
    expect(numeroOuJsonPermitido("producao_cq_pcp", "linhas_novas")).toBe(false);
    expect(numeroOuJsonPermitido("producao_cq_pcp", "preco_venda")).toBe(false);
  });

  it("mascara: as 2 chaves do CQ do PCP ficam visíveis para quem não vê custo — as medidas em cm e a revisão não são custo (o Histórico do produto também)", () => {
    expect(tabelaDaEntidade("CQ do PCP")).toBe("producao_cq_pcp");
    const linhas = { de: [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38", cm: 92 }] }], para: [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38", cm: 92.5 }] }] };
    expect(valorEscondidoNaFicha("CQ do PCP", "linhas", linhas)).toBe(false);
    expect(valorEscondidoNaFicha("CQ do PCP", "linhas", { de: null, para: linhas.para })).toBe(false);
    expect(valorEscondidoNaFicha("CQ do PCP", "rev", { de: 1, para: 2 })).toBe(false);
    expect(valorEscondidoNaFicha("CQ do PCP", "status", { de: "pendente", para: "confirmado" })).toBe(false);
    expect(valorSensivelNaFicha("CQ do PCP", "linhas")).toBe(false);
    // controle: dinheiro numa linha do CQ do PCP segue escondido pelo NOME da chave, e o resto do que já era escondido continua
    expect(valorEscondidoNaFicha("CQ do PCP", "preco_venda", { de: 1, para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("CQ do PCP", "linhas", { de: null, para: [{ chave: "x", rotulo: "X", manual: true, medidas: [], custo: 5 }] })).toBe(true);
    expect(valorEscondidoNaFicha("Produto Acabado", "linhas", linhas)).toBe(true);
    expect(valorEscondidoNaFicha("Entidade que o site nao conhece", "linhas", linhas)).toBe(true);
  });

  it("Campos obrigatórios (998800): as chaves de dentro de `tenant_config.obrig_colunas` na fixture de deriva são `proprio`, `comprado`, `inicio` (999500) e as chaves EXATAS do catálogo; só as 4 com palavra de dinheiro no nome (preco_*) a máscara esconde PELO NOME (dentro do mapa a 999600 as isenta: teste abaixo)", () => {
    const interna = JSON_CHAVES_INTERNAS["tenant_config.obrig_colunas"];
    expect(interna, "coluna classificada na fixture").toBeDefined();
    expect([...interna].sort()).toEqual(["comprado", "inicio", "proprio", ...OBRIG_CAMPOS.map((c) => c.key)].sort());
    const mascara = new RegExp(`(${PALAVRAS_DINHEIRO.join("|").replace(/ /g, "[ _]")})`, "i");
    expect(interna.filter((k) => mascara.test(k)).sort()).toEqual(["preco_anterior_preenchido", "preco_atacado_preenchido", "preco_custo_calculado", "preco_venda_preenchido"]);
    // a coluna é vigiada (está na lista permitida) e não é de chave escolhida pela loja
    expect(NUMJSON_SEGURAS).toContain("tenant_config.obrig_colunas");
    expect(JSON_CHAVEADAS_PELA_LOJA).not.toContain("tenant_config.obrig_colunas");
  });

  it("Campos obrigatórios (999600, Task 16): a isenção é ESTREITA e igual no SQL e no site — as 4 chaves (e só elas) × só `tenant_config.obrig_colunas` × só abaixo do 1º nível; custo de verdade no mesmo mapa e a mesma chave em outra coluna seguem escondidos", () => {
    // as 4 do SQL = as 4 do site = as chaves do catálogo com palavra de dinheiro no nome
    const m = /v_k = ANY \(ARRAY\[([^\]]+)\]\)/.exec(SQL_OBRIG_CAMPOS_INTEGRACAO);
    expect(m, "a lista isenta está na função da 999600").not.toBeNull();
    const doSql = [...m![1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
    expect(doSql).toEqual([...OBRIG_CHAVES_DINHEIRO_ISENTAS].sort());
    const mascara = new RegExp(`(${PALAVRAS_DINHEIRO.join("|").replace(/ /g, "[ _]")})`, "i");
    expect(OBRIG_CAMPOS.map((c) => c.key).filter((k) => mascara.test(k)).sort()).toEqual(doSql);
    // o par EXATO tabela + coluna do SQL = o do site
    expect(SQL_OBRIG_CAMPOS_INTEGRACAO).toContain(`_nivel = 0 AND _tabela = '${OBRIG_MAPA_NA_CONFIG.tabela}' AND v_k = '${OBRIG_MAPA_NA_CONFIG.coluna}'`);
    expect(SQL_OBRIG_CAMPOS_INTEGRACAO).toContain("AND NOT (_tabela = '_obrig_json' AND _nivel > 0 AND v_k = ANY (");
    // comportamento do site (a ficha do Histórico): o mapa com as 4 + `inicio` aparece inteiro; 1 chave de custo de verdade no mesmo mapa esconde
    const mapa = { proprio: { inicio: "aprovado", preco_custo_calculado: "aprovado", preco_venda_preenchido: "em_ajuste", preco_atacado_preenchido: "aprovado", preco_anterior_preenchido: "aprovado" }, comprado: { ncm_preenchido: "aprovado" } };
    expect(valorEscondidoNaFicha("Configuração da Loja", "obrig_colunas", { de: { proprio: {}, comprado: {} }, para: mapa })).toBe(false);
    expect(valorEscondidoNaFicha("Configuração da Loja", "obrig_colunas", { de: { proprio: {}, comprado: {} }, para: { ...mapa, proprio: { ...mapa.proprio, custo_x: "aprovado" } } })).toBe(true);
    expect(valorEscondidoNaFicha("Configuração da Loja", "obrig_colunas", { de: { proprio: {}, comprado: {} }, para: { proprio: { valor_x: "aprovado" }, comprado: {} } })).toBe(true);
    // a mesma coisa em OUTRA coluna da config, ou em outra tabela, segue escondida
    expect(valorEscondidoNaFicha("Configuração da Loja", "kanban_requisitos", { de: {}, para: { proprio: { preco_custo_calculado: "aprovado" } } })).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "obrig_colunas", { de: {}, para: mapa })).toBe(true);
    // a chave de dinheiro no 1º nível do registro (o campo em si) segue pelo crivo de sempre
    expect(campoSensivel("tenant_config", "preco_custo_calculado")).toBe(true);
    expect(campoSensivel("_obrig_json", "custo_x")).toBe(true);
  });

  it("Versão do card (991000, revisão final): a função SQL tem UMA condição `modelos` + `Versão` exata, o espelho do site a repete e nada mais cruza (dinheiro, outra tabela, outro rótulo)", () => {
    const corpo = corpoFuncaoNumjson();
    // a condição está no fim do RETURN, depois da do SKU, e é a ÚNICA diferença para o texto anterior da 991000
    expect(corpo).toContain(`      OR (_tabela = 'modelo_skus' AND v_k ~ '${RE_SKU_COM_HASH.source}')${CONDICAO_VERSAO};`);
    expect(corpo.split(CONDICAO_VERSAO)).toHaveLength(2);
    expect(ROTULO_VERSAO_DO_CARD).toEqual({ tabela: "modelos", chave: "Versão" });
    expect(NUMJSON_ROTULOS_POR_TABELA).toEqual([{ ...ROTULO_VERSAO_DO_CARD }]);
    for (const { tabela, chave } of NUMJSON_ROTULOS_POR_TABELA) {
      expect(numeroOuJsonPermitido(tabela, chave), `${tabela}.${chave}`).toBe(true);
      expect(numeroOuJsonPermitido(tabela, `  ${chave} `), "btrim").toBe(true);
      // outra tabela, outra grafia (minúscula/sem acento caem na regra de COLUNA ou de final de rótulo, que não os conhece) e outro rótulo: tudo escondido
      expect(numeroOuJsonPermitido("mural_adesivos", chave)).toBe(false);
      expect(numeroOuJsonPermitido("produtos_acabados", chave)).toBe(false);
      expect(numeroOuJsonPermitido(tabela, "Versao")).toBe(false);
      expect(numeroOuJsonPermitido(tabela, "VERSÃO")).toBe(false);
      expect(numeroOuJsonPermitido(tabela, `${chave} do preço`)).toBe(false);
      expect(numeroOuJsonPermitido(tabela, `Tecido 1 · ${chave}`)).toBe(false);
    }
    // o CAMINHO DA TELA (Histórico do produto): a ficha só tem a ENTIDADE da linha (`Mural`, mapeada para a tabela dos pedidos de troca); a 2ª barreira do site não pode esconder o número que o banco liberou
    expect(ENTIDADE_DA_VERSAO_DO_CARD).toBe("Mural");
    expect(tabelaDaEntidade("Mural")).toBe("mural_pedidos_troca");
    expect(valorEscondidoNaFicha("Mural", "Versão", { para: 2 })).toBe(false);
    expect(valorEscondidoNaFicha("Mural", "Versão", { de: null, para: 3 })).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "Versão", { para: 2 })).toBe(false);
    // e só essa chave: dinheiro e outros números da entidade `Mural`, e a mesma chave em outra entidade, seguem escondidos
    expect(valorEscondidoNaFicha("Mural", "Preço", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Mural", "Custo", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Mural", "Total", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Mural", "Versao", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Mural", "Versão do preço", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Produto Acabado", "Versão", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Mão de obra", "Versão", { para: 2 })).toBe(true);
    expect(valorEscondidoNaFicha("Entidade que o site nao conhece", "Versão", { para: 2 })).toBe(true);
    // dinheiro de `modelos` e a coluna que já passava seguem como antes
    expect(numeroOuJsonPermitido("modelos", "Preço")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "Custo")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "preco_venda")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "versao")).toBe(true);
  });

  it("anti-drift: os finais de rótulo, a expressão da versão da grade e a do SKU são os da função SQL (com os 2 rótulos da exportação do §12)", () => {
    const corpo = corpoFuncaoNumjson();
    const iRet = corpo.indexOf("RETURN v_suf = ANY (ARRAY[");
    expect(iRet).toBeGreaterThan(-1);
    const [lista] = corpo.slice(iRet).split("]");
    const sql = literais(lista);
    const EXTRAS_EXPORTACAO = new Set(["linhas exportadas", "filtros usados"]);
    for (const r of sql) expect((ROTULOS_SITE as readonly string[]).includes(r), `SQL tem "${r}" e TS não`).toBe(true);
    for (const r of ROTULOS_FIXTURE) expect((ROTULOS_SITE as readonly string[]).includes(r), `fixture tem "${r}" e TS não`).toBe(true);
    for (const r of ROTULOS_SITE) {
      if (!sql.includes(r)) expect(EXTRAS_EXPORTACAO.has(r), `só no TS: ${r}`).toBe(true);
    }
    expect(ROTULOS_SITE).toContain("linhas exportadas");
    expect(ROTULOS_SITE).toContain("filtros usados");
    expect(corpo).toContain(`v_n ~ '${RE_ROTULO_VERSAO_GRADE.source}'`);
    expect(corpo).toContain(`v_k ~ '${RE_SKU_COM_HASH.source}'`);
    expect(corpo).toContain("v_k ~ '^[a-z_][a-z0-9_]*$'");
  });

  it("chave de coluna: só `tabela.coluna` da lista passa (insumos_total é dinheiro sem palavra de dinheiro no nome)", () => {
    expect(numeroOuJsonPermitido("modelos", "peso_kg")).toBe(true);
    expect(numeroOuJsonPermitido("modelos", "rev")).toBe(true);
    expect(numeroOuJsonPermitido("cad", "deficit_corte")).toBe(true);
    expect(numeroOuJsonPermitido("produtos_acabados", "insumos_total")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "preco_venda")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "coluna_nova_qualquer")).toBe(false);
    expect(numeroOuJsonPermitido("tabela_nova", "rev")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "  peso_kg ")).toBe(true); // btrim
  });

  it("chave de rótulo: pelo FINAL (depois de ·, — ou dois-pontos), pela versão da grade e pelo SKU só em modelo_skus", () => {
    expect(numeroOuJsonPermitido("modelo_tecidos", "Tecido 1 · perda (%)")).toBe(true);
    expect(numeroOuJsonPermitido("modelo_tecidos", "Tecido 1 · Consumo")).toBe(true);
    expect(numeroOuJsonPermitido("modelo_etiquetas", "Etiqueta — a enviar")).toBe(true);
    expect(numeroOuJsonPermitido("cad", "Explosão: Qtd Folhas")).toBe(true);
    expect(numeroOuJsonPermitido("modelo_tecidos", "Tecido 1 · preço")).toBe(false);
    expect(numeroOuJsonPermitido("modelo_tecidos", "Tecido 1 · custo")).toBe(false);
    expect(numeroOuJsonPermitido("modelo_grades", "Grade v1 PP")).toBe(true);
    expect(numeroOuJsonPermitido("modelo_grades", "v12 GG")).toBe(true);
    expect(numeroOuJsonPermitido("modelo_grades", "Grade v1 PP extra")).toBe(false);
    expect(numeroOuJsonPermitido("modelo_skus", "Camisa Azul P #1a2b3c4d")).toBe(true);
    expect(numeroOuJsonPermitido("modelos", "Camisa Azul P #1a2b3c4d")).toBe(false);
    expect(numeroOuJsonPermitido("modelo_skus", "Camisa Azul P #1A2B3C4D")).toBe(false);
  });

  it("tabela ou chave ausentes ou vazias = não passa (fail closed)", () => {
    expect(numeroOuJsonPermitido(null, "rev")).toBe(false);
    expect(numeroOuJsonPermitido(undefined, "rev")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", null)).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "")).toBe(false);
    expect(numeroOuJsonPermitido("modelos", "   ")).toBe(false);
  });
});

describe("3º crivo: dinheiro dentro de texto (semValorNoTexto / textoComDinheiro): troca só o trecho", () => {
  it("detecta símbolo de moeda + número, palavra de dinheiro seguida de número e número + palavra de moeda", () => {
    for (const t of ["R$ 12,50", "r$12", "US$ 3", "$ 40", "€ 9", "custo 12,50", "Preço: 30", "valor de venda 99", "markup 2,5", "12 reais", "30 USD", "5 euros", "frete grátis até 100", "margem de 40%"]) {
      expect(textoComDinheiro(t), t).toBe(true);
    }
  });

  it("não pega texto comum nem número sem relação com dinheiro", () => {
    for (const t of ["Camisa azul", "tamanho 42", "Lote 15", "aprovado", "preço", "sem valor", "custo alto", "10 peças", "Cor: azul marinho", ""]) {
      expect(textoComDinheiro(t), t).toBe(false);
    }
  });

  it("anti-drift: as palavras de dinheiro e de moeda são as da `_auditoria_sem_valor` vigente (o espelho nunca é mais estreito que o banco)", () => {
    const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_sem_valor");
    const corpo = SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
    // 2ª expressão: `\m(pre[c' || chr(231) || chr(199) || ']o|custo|valor|…)s?\M`
    const dinheiro = /\\m\((pre\[c' \|\| chr\(231\) \|\| chr\(199\) \|\| '\]o(?:\|[a-z]+)+)\)s\?\\M/.exec(corpo);
    expect(dinheiro, "lista de palavras de dinheiro não achada na função SQL").not.toBeNull();
    const palavras = dinheiro![1].replace("pre[c' || chr(231) || chr(199) || ']o", "preco").split("|");
    expect(palavras.length).toBeGreaterThanOrEqual(9);
    for (const w of palavras) {
      expect(textoComDinheiro(`${w} 12`), w).toBe(true);
      expect(textoComDinheiro(`${w}s: 12,50`), `${w}s`).toBe(true);
      expect(textoComDinheiro(`${w.toUpperCase()} 12`), w.toUpperCase()).toBe(true);
    }
    expect(textoComDinheiro("preço 12")).toBe(true);
    // 3ª expressão: número + palavra de moeda
    const moeda = /-\?\\d\[0-9\.,\]\*\\s\*\(([a-z|]+)\)\\M/.exec(corpo);
    expect(moeda, "lista de palavras de moeda não achada na função SQL").not.toBeNull();
    for (const w of moeda![1].split("|")) expect(textoComDinheiro(`12 ${w}`), w).toBe(true);
    // 1ª expressão: símbolo de moeda + número
    for (const simbolo of ["R$", "US$", "U$", "\u20ac", "$"]) expect(textoComDinheiro(`${simbolo} 12`), simbolo).toBe(true);
  });

  it("acento não engana (preço, cotação, câmbio…)", () => {
    expect(textoComDinheiro("Preço 30")).toBe(true);
    expect(textoComDinheiro("PREÇO DE VENDA 30")).toBe(true);
  });

  it("troca SÓ O TRECHO por [valor oculto] (o resto do texto fica), com o número inteiro e a /unidade junto", () => {
    const casos: [string, string][] = [
      ["Camisa linho, custo 12,50 por peça", "Camisa linho, [valor oculto] por peça"],
      ["custo R$ 12", "custo [valor oculto]"],
      ["preço 12/m", "[valor oculto]"],
      ["custo 1.250,00/kg", "[valor oculto]"],
      ["custo unitario 12,50", "[valor oculto]"],
      ["valor total 1200", "[valor oculto]"],
      ["Preço: 30", "[valor oculto]"],
      ["30 USD de frete", "[valor oculto] de frete"],
      ["R$ 12,50 e US$3", "[valor oculto] e [valor oculto]"],
      ["margem 40", "[valor oculto]"],
      ["margem 40%", "[valor oculto]%"],
      ["custo 12 m", "[valor oculto] m"],
      ["custo: 10/100", "[valor oculto]"], // na dúvida, esconde
      ["margem 40, costura 1,5 cm", "[valor oculto] costura 1,5 cm"], // o número leva a vírgula/ponto junto, como no banco
      ["valor 12 cm, preço 40, frete 1 mm", "valor 12 cm, [valor oculto] frete 1 mm"],
    ];
    for (const [entra, sai] of casos) expect(semValorNoTexto(entra), entra).toBe(sai);
  });

  it("MEDIDA não é dinheiro: número seguido de cm ou mm fica, em qualquer palavra da lista", () => {
    for (const t of ["margem 1 cm", "margem de costura 1,5cm", "valor 12 mm", "Margem 1,5 CM", "preço 12mm", "custo 3.5 cm", "frete 40cm", "valor 12mm x 30"]) {
      expect(semValorNoTexto(t), t).toBe(t);
      expect(textoComDinheiro(t), t).toBe(false);
    }
  });

  it("a guarda da medida não deixa o regex recuar e casar só um pedaço do número (\"1\" de \"12 cm\")", () => {
    expect(semValorNoTexto("margem 12 cm")).toBe("margem 12 cm");
    expect(semValorNoTexto("valor 125cm")).toBe("valor 125cm");
    expect(semValorNoTexto("valor 125cm2")).toBe("[valor oculto]cm2"); // 'cm' colado em outro algarismo não é medida: esconde
    expect(semValorNoTexto("custo 12 mmm")).toBe("[valor oculto] mmm");
    expect(semValorNoTexto("preço 12cm, custo 30")).toBe("preço 12cm, [valor oculto]");
    expect(semValorNoTexto("o valor 3 cm e preço 45")).toBe("o valor 3 cm e [valor oculto]");
  });

  it("data não é dinheiro; o que não tem forma de data some inteiro", () => {
    expect(semValorNoTexto("valor de 12/05/2026")).toBe("valor de 12/05/2026");
    expect(semValorNoTexto("preco de 12/05 a 13/05")).toBe("preco de 12/05 a 13/05");
    expect(semValorNoTexto("custo 12/13")).toBe("[valor oculto]");
    expect(semValorNoTexto("valor 12/05/2026,50")).toBe("[valor oculto]");
  });

  it("idempotente: texto que o banco JÁ mascarou fica igual (nada some duas vezes, nada vira outra coisa)", () => {
    for (const t of ["custo [valor oculto], tamanho 38", "[valor oculto]", "preço [valor oculto]", "Camisa linho, [valor oculto] por peça", "valor [valor oculto] e margem 1 cm"]) {
      expect(semValorNoTexto(t), t).toBe(t);
      expect(semValorNoTexto(semValorNoTexto(t)), t).toBe(t);
    }
    const uma = semValorNoTexto("custo 12,50, R$ 30 e 5 euros");
    expect(semValorNoTexto(uma)).toBe(uma);
  });

  it("número solto em nome, sem palavra de dinheiro, não é tocado", () => {
    for (const t of ["Crinol 1,40m", "00001654/18.08", "tamanho 38 custo", "Lote 15", "10 peças"]) expect(semValorNoTexto(t), t).toBe(t);
  });

  it("textoDaFichaSemValor: troca o trecho em qualquer nível (de/para, lista, objeto); número, booleano e nulo passam como vieram", () => {
    const entra = { de: "custo 12,50 por peça", para: ["ok", { x: "preço 3", y: "margem 1 cm" }], n: 5, b: true, z: null };
    expect(textoDaFichaSemValor(entra)).toEqual({ de: "[valor oculto] por peça", para: ["ok", { x: "[valor oculto]", y: "margem 1 cm" }], n: 5, b: true, z: null });
    expect(textoDaFichaSemValor("frete 12")).toBe("[valor oculto]");
    expect(textoDaFichaSemValor(null)).toBeNull();
    expect(textoDaFichaSemValor(7)).toBe(7);
    // fundo demais para conferir: falha fechado
    let fundo: unknown = "custo 5";
    for (let i = 0; i < 12; i++) fundo = { a: fundo };
    expect(JSON.stringify(textoDaFichaSemValor(fundo))).toContain("[valor oculto]");
    expect(JSON.stringify(textoDaFichaSemValor(fundo))).not.toContain("custo");
  });
});

describe("valorEscondidoNaFicha: crivos 1 e 2 na linha do registro (2ª barreira para banco velho); o texto é tratado à parte", () => {
  const par = (de: unknown, para: unknown = null) => ({ de, para });

  it("crivo 1 (nome): campo com palavra de dinheiro some, qualquer que seja o valor", () => {
    expect(valorEscondidoNaFicha("Modelo", "preco_venda", par("texto"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "preco_venda", par(null, 10))).toBe(true);
    expect(valorEscondidoNaFicha("Mão de obra", "valor", par(null, "x"))).toBe(true);
  });

  it("crivo 2 (número/JSON): número em coluna fora da lista some; na lista aparece", () => {
    expect(valorEscondidoNaFicha("Produto Acabado", "insumos_total", par(null, 12.5))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "peso_kg", par(null, 0.4))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "rev", par(3, 4))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "coluna_nova", par(3, 4))).toBe(true);
    // JSON (lista, ou objeto com filho objeto) fora da lista some, mesmo sem número dentro
    expect(valorEscondidoNaFicha("Modelo", "coluna_nova", par(null, [{ a: "x" }]))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "coluna_nova", par(null, { a: { b: "x" } }))).toBe(true);
    // JSON da lista permitida aparece
    expect(valorEscondidoNaFicha("Configuração da Loja", "tab_labels", par(null, { a: { b: "x" } }))).toBe(false);
    // rótulo de seção: pelo final
    expect(valorEscondidoNaFicha("Tecidos", "Tecido 1 · perda (%)", par(null, 5))).toBe(false);
    expect(valorEscondidoNaFicha("Tecidos", "Tecido 1 · quantidade nova", par(null, 5))).toBe(true);
  });

  it("crivo 2: chave de dinheiro DENTRO do valor (qualquer nível) esconde o campo; o par de/para não conta como chave", () => {
    expect(valorEscondidoNaFicha("Modelo", "proporcoes", par(null, { preco: 1 }))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "proporcoes", par(null, [{ a: [{ custo_total: 1 }] }]))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "proporcoes", par(null, [{ a: [{ qtd: 1 }] }]))).toBe(false);
  });

  it("crivo 3 (texto com dinheiro) NÃO esconde mais o campo: o trecho é trocado (textoDaFichaSemValor); campo de texto livre segue visível aqui", () => {
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par("custo 12,50", "outro"))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par("ok", "R$ 30"))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", "frete 12")).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par("margem 1 cm", null))).toBe(false);
  });

  it("o que NÃO é texto livre continua sumindo inteiro: nome de campo de dinheiro, número/JSON fora da lista", () => {
    expect(valorEscondidoNaFicha("Modelo", "preco_venda", par("custo 12,50", "outro"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par(null, ["ok", { x: "preço 3" }]))).toBe(true); // JSON fora da lista
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par(null, 12.5))).toBe(true); // número fora da lista
  });

  it("N-1: em tabela de dinheiro de lista fechada, as chaves de DENTRO de um JSON permitido não são colunas (o banco usa `_json`): grade_detalhe e variantes aparecem", () => {
    const grade = { "9b4e079e-e204-47ff-9d62-73665da9c5ee": { PP: { cortada: 5, recebida: 3 }, M: { cortada: 2, recebida: 2 } } };
    expect(valorEscondidoNaFicha("Produção de Serviços", "grade_detalhe", par(grade, null))).toBe(false);
    expect(valorEscondidoNaFicha("Produção de Serviços", "grade_detalhe", par(null, grade))).toBe(false);
    expect(valorEscondidoNaFicha("Produção de Serviços", "grade_detalhe", par(grade, grade))).toBe(false);
    expect(valorEscondidoNaFicha("Item da OC de Produto Acabado", "grade_detalhe", par(grade, null))).toBe(false);
    expect(valorEscondidoNaFicha("Item da OC de Produto Acabado", "variantes", par([{ id: "x", PP: 3 }], null))).toBe(false);
    expect(valorEscondidoNaFicha("OC de Produto Acabado", "variantes", par(null, [{ id: "x", PP: 3 }]))).toBe(false);
    expect(valorEscondidoNaFicha("Produção de Serviços", "aviamentos_enviados", par(null, [{ aviamento: "a", enviada: 2 }]))).toBe(false);
  });

  it("N-1: continua escondido o que é dinheiro — campo de dinheiro, número fora da lista e palavra de dinheiro DENTRO do JSON (em tabela de dinheiro ou não)", () => {
    expect(valorEscondidoNaFicha("Modelo", "preco_venda", par(10, null))).toBe(true);
    expect(valorEscondidoNaFicha("Produção de Serviços", "preco_venda", par(10, null))).toBe(true);
    expect(valorEscondidoNaFicha("Produto Acabado", "insumos_total", par(12.5, null))).toBe(true);
    expect(valorEscondidoNaFicha("Produção de Serviços", "insumos_total", par(12.5, null))).toBe(true);
    expect(valorEscondidoNaFicha("Mão de obra", "Costura: valor", par(150.5, null))).toBe(true);
    expect(valorEscondidoNaFicha("Mão de obra", "Costura: valor", par({ valor: 1 }, null))).toBe(true);
    expect(valorEscondidoNaFicha("Produção de Serviços", "grade_detalhe", par({ v1: { PP: 5, preco: 9 } }, null))).toBe(true);
    expect(valorEscondidoNaFicha("Produção de Serviços", "grade_detalhe", par(null, [{ PP: 5, custo_total: 1 }]))).toBe(true);
    expect(valorEscondidoNaFicha("Item da OC de Produto Acabado", "grade_detalhe", par({ v1: { PP: { preco_venda: 3 } } }, null))).toBe(true);
    expect(valorEscondidoNaFicha("Item da OC de Produto Acabado", "variantes", par([{ id: "x", valor: 3 }], null))).toBe(true);
    // tabela comum: a palavra de dinheiro dentro do JSON também esconde (como antes)
    expect(valorEscondidoNaFicha("Modelo", "proporcoes", par(null, [{ a: [{ custo_total: 1 }] }]))).toBe(true);
  });

  it("o que o banco deixa passar passa: booleano, texto sem dinheiro, nulo, data, uuid", () => {
    expect(valorEscondidoNaFicha("Modelo", "lancado", par(false, true))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "nome", par("Camisa Azul", "Camisa Verde"))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "nome", par(null, null))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "data_lancamento", par(null, "2026-12-19"))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "colecao_id", par(null, "9b4e079e-e204-47ff-9d62-73665da9c5ee"))).toBe(false);
    expect(valorEscondidoNaFicha("Modelo", "nome", "texto solto")).toBe(false);
  });

  it("entidade desconhecida ou campo ausente = esconde (fail closed)", () => {
    expect(valorEscondidoNaFicha("Coisa Nova", "nome", par("a", "b"))).toBe(true);
    expect(valorEscondidoNaFicha(null, "nome", par("a", "b"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", null, par("a", "b"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "", par("a", "b"))).toBe(true);
  });

  it("valorSensivelNaFicha (só pelo nome, usado antes) é o 1º crivo do novo: o que o antigo esconde o novo também esconde", () => {
    for (const [ent, campo] of [["Modelo", "preco_venda"], ["Mão de obra", "valor"], ["OC de Tecido", "valor_real_total"], ["Coisa Nova", "nome"]] as const) {
      expect(valorSensivelNaFicha(ent, campo)).toBe(true);
      expect(valorEscondidoNaFicha(ent, campo, { de: null, para: null })).toBe(true);
    }
  });

  it("permissões: a linha de user_permissions/papeis não esconde o nome da página (não é custo)", () => {
    expect(valorEscondidoNaFicha("Permissões de Usuário", "dashboard_custos", par(null, "ver"))).toBe(false);
    expect(valorEscondidoNaFicha("Papel", "nome", par("Gerente", null))).toBe(false);
  });

  it("§12.1 exportação da Auditoria: 'Linhas exportadas' e 'Filtros usados' em entidade 'Auditoria' (audit_log) ficam à vista", () => {
    expect(tabelaDaEntidade("Auditoria")).toBe("audit_log");
    expect(numeroOuJsonPermitido("audit_log", "Linhas exportadas")).toBe(true);
    expect(numeroOuJsonPermitido("audit_log", "Filtros usados")).toBe(true);
    expect(valorEscondidoNaFicha("Auditoria", "Linhas exportadas", par(null, 120))).toBe(false);
    expect(valorEscondidoNaFicha("Auditoria", "Filtros usados", par(null, { busca: "camisa", areas: ["compras"] }))).toBe(false);
  });
});
