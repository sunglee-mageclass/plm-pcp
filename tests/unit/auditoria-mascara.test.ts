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
  ROTULOS_NUMERICOS_SEGUROS as ROTULOS_SITE,
  SUFIXOS_SEGUROS_DINHEIRO,
  TABELAS_DINHEIRO,
  TABELAS_SEM_VALOR_DE_CUSTO,
  TABELA_POR_ENTIDADE,
  campoSensivel,
  numeroOuJsonPermitido,
  podeVerValoresDeCusto,
  tabelaDaEntidade,
  textoComDinheiro,
  valorEscondidoNaFicha,
  valorSensivelNaFicha,
} from "@/lib/auditoria/mascara";
import {
  CASOS_CAMPO,
  COLUNAS_DINHEIRO,
  EXCECOES_DINHEIRO,
  NUMJSON_DINHEIRO,
  NUMJSON_SEGURAS,
  OCS_SEGURAS,
  OCS_SENSIVEIS,
  PREFIXO_DINHEIRO,
  ROTULOS_NUMERICOS_SEGUROS as ROTULOS_FIXTURE,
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
/** Corpo da função `_auditoria_numjson_ok` na 650000 (a lista permitida de número/JSON). */
function corpoFuncaoNumjson(): string {
  const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_numjson_ok");
  return SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
}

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
    expect([...achados.keys()].sort()).toEqual(
      ["Explosão", "Faltas do corte", "Integração", "Itens da OC de Aviamento", "Itens da OC de Insumo", "Itens da OC de Tecido", "Loja", "Mão de obra", "Papel", "Permissões de Usuário", "Plan. Tecido"],
    );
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

describe("2º crivo: número e JSON só passam se a chave está na lista permitida (espelho de _auditoria_numjson_ok)", () => {
  it("anti-drift: a lista de `tabela.coluna` do site é a da função SQL, a da fixture e não cruza com a lista de dinheiro", () => {
    const corpo = corpoFuncaoNumjson();
    const linha = corpo.split("\n").find((l) => l.includes("RETURN (_tabela || '.' || v_k) = ANY (ARRAY["))!;
    expect(linha).toBeTruthy();
    const sql = literais(linha.slice(linha.indexOf("ARRAY[")));
    expect(sql.length).toBeGreaterThan(100);
    expect([...NUMJSON_PERMITIDAS]).toEqual(sql);
    expect([...NUMJSON_PERMITIDAS].sort()).toEqual([...NUMJSON_SEGURAS].sort());
    expect(new Set(NUMJSON_PERMITIDAS).size).toBe(NUMJSON_PERMITIDAS.length);
    for (const d of NUMJSON_DINHEIRO) expect((NUMJSON_PERMITIDAS as readonly string[]).includes(d), d).toBe(false);
  });

  it("anti-drift: os finais de rótulo, a expressão da versão da grade e a do SKU são os da função SQL", () => {
    const corpo = corpoFuncaoNumjson();
    const iRet = corpo.indexOf("RETURN v_suf = ANY (ARRAY[");
    expect(iRet).toBeGreaterThan(-1);
    const [lista] = corpo.slice(iRet).split("]");
    expect(literais(lista)).toEqual([...ROTULOS_SITE]);
    expect([...ROTULOS_SITE]).toEqual([...ROTULOS_FIXTURE]);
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

describe("3º crivo: texto com dinheiro (textoComDinheiro)", () => {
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
});

describe("valorEscondidoNaFicha: os 3 crivos juntos na linha do registro (2ª barreira para banco velho)", () => {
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

  it("crivo 3 (texto com dinheiro) esconde o campo INTEIRO, em qualquer lado e nível", () => {
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par("custo 12,50", "outro"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par("ok", "R$ 30"))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", par(null, ["ok", { x: "preço 3" }]))).toBe(true);
    expect(valorEscondidoNaFicha("Modelo", "observacoes", "frete 12")).toBe(true);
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
});
