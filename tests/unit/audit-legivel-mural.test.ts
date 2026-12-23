// Auditoria × Mural (Task 17): as linhas que o Mural grava (pedido de troca, aparência, fotos de referência) saem legíveis. O "de" e o "para" delas são RETRATOS (um objeto chato),
// não um valor só: a tela mostra um par por chave ("Lançamento: 1 → —") em vez de "De: 3 item(s)". Puro: só `paresDaLinha` e `valLegivel`.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { desdobrarRetratoDoHistorico, paresDaLinha, partesDaDescricao } from "@/lib/auditoria/agrupar";
import { CAMPO_LABEL, DESCRICAO_DO_MURAL, TEXTO_VALOR_OCULTO, campoLabel, campoNaLinha, descricaoLegivel, ehCampoOculto, nomeDaEntidade, textoComNomesDoMural, valLegivel } from "@/lib/audit-legivel";
import { valorEscondidoNaFicha } from "@/lib/auditoria/mascara";
import type { LinhaAuditoria } from "@/lib/auditoria/leitor";
import { camposVisiveis } from "@/lib/historico-filtros";
import type { EventoHistorico } from "@/hooks/useHistoricoModelo";

type Dados = LinhaAuditoria["dados"];
const ctx = { nomes: {} as Record<string, string>, fuso: "America/Sao_Paulo" };
const valor = (v: unknown) => ({ tipo: "valor" as const, valor: v });
const resumo = (dados: Dados) => paresDaLinha({ dados }, ctx).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);

describe("Auditoria × Mural — pedido de troca de lançamento", () => {
  it("o 'de' e o 'para' viram um par por chave, no lugar do primeiro dos dois, e o resto da linha segue", () => {
    const dados: Dados = {
      de: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "3" }),
      para: valor({ Coleção: "SUMMER 27", Subcoleção: "Saias", Lançamento: "5" }),
      motivo: valor("Atraso do tecido"),
    };
    expect(resumo(dados)).toEqual([
      "Coleção: SUMMER 27 → SUMMER 27",
      "Subcoleção: Vestidos → Saias",
      "Lançamento: 3 → 5",
      "Motivo: · → Atraso do tecido",
    ]);
  });

  it("'sem lançamento': o banco tira a chave vazia do retrato, e a chave 'Lançamento' continua aparecendo, com '—' do lado que ficou vazio", () => {
    const dados: Dados = {
      de: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "1" }),
      para: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos" }),
      motivo: valor("Sai desta semana"),
    };
    expect(resumo(dados)).toContain("Lançamento: 1 → —");
    // E ao contrário (peça que ganha lançamento): a chave só existe no "para".
    expect(resumo({ de: valor({ Coleção: "A" }), para: valor({ Coleção: "A", Lançamento: "2" }) })).toContain("Lançamento: — → 2");
  });

  it("decisão: quem pediu, quem decidiu, se foi a mesma pessoa (Sim/Não) e o motivo da decisão", () => {
    const dados: Dados = {
      de: valor({ Coleção: "A", Lançamento: "1" }), para: valor({ Coleção: "A", Lançamento: "2" }),
      pedido_por_nome: valor("Maria"), decidido_por_nome: valor("João"), mesma_pessoa: valor(false), motivo_decisao: valor("ok"),
    };
    const t = resumo(dados);
    expect(t).toContain("Pedido por: · → Maria");
    expect(t).toContain("Decidido por: · → João");
    expect(t).toContain("Quem pediu também decidiu: · → Não");
    expect(t).toContain("Motivo da decisão: · → ok");
    expect(valLegivel("mesma_pessoa", true, {})).toBe("Sim");
  });

  it("chave escondida pelo banco dentro do retrato continua escondida (nunca vira '—')", () => {
    const pares = paresDaLinha({ dados: { de: valor({ Coleção: "A", Lançamento: { oculto: true } }), para: valor({ Coleção: "B" }) } }, ctx);
    const lanc = pares.find((p) => p.rotulo === "Lançamento")!;
    expect(lanc.de).toBe(TEXTO_VALOR_OCULTO);
  });
});

describe("Auditoria × Mural — aparência e fotos de referência", () => {
  it("aparência: rótulos em português e 'de' vazio na primeira vez", () => {
    const dados: Dados = {
      alvo: valor("faixa"), colecao_id: valor("c1"),
      de: valor(null),
      para: valor({ cor_fundo: "#1c2742", cor_titulo: "#ffffff", fonte_titulo: "playfair", tamanho_titulo: "G" }),
    };
    const t = resumo(dados);
    expect(t).toContain("Cor de fundo: — → #1c2742");
    expect(t).toContain("Cor do título: — → #ffffff");
    expect(t).toContain("Fonte do título: — → playfair");
    expect(t).toContain("Tamanho do título: — → G");
    expect(t).toContain("Parte do quadro: · → Faixa da coleção");
    expect(t.join("\n")).not.toMatch(/item\(s\)/);
  });

  it("aparência que muda uma chave só mostra os dois lados de cada chave", () => {
    const de = { cor_fundo: "#ffffff", cor_titulo: "#000000", fonte_titulo: "outfit", tamanho_titulo: "M" };
    const t = resumo({ alvo: valor("painel"), de: valor(de), para: valor({ ...de, cor_fundo: "#eeeeee" }) });
    expect(t).toContain("Cor de fundo: #ffffff → #eeeeee");
    expect(t).toContain("Parte do quadro: · → Painel da subcoleção");
  });

  it("fotos de referência: rótulos de cada chave", () => {
    const t = resumo({ colecao_id: valor("c1"), fotos_na_ordem: valor(4), escondeu: valor(["a"]), voltou_a_mostrar: valor([]), adicionou: valor(["b", "c"]), removeu: valor([]) });
    expect(t).toContain("Fotos na ordem: · → 4");
    expect(t).toContain("Escondeu do Mural: · → 1 item(s)");
    expect(t).toContain("Voltou a mostrar: · → —");
    expect(t).toContain("Adicionou: · → 2 item(s)");
    expect(campoLabel("removeu")).toBe("Removeu");
    expect(campoLabel("colecao_id")).toBe("Coleção");
    expect(campoLabel("subcolecao_id")).toBe("Subcoleção");
  });
});

describe("Auditoria — 'de' e 'para' que NÃO são retrato seguem como antes", () => {
  it("texto, lista ou valor escondido: sem desdobrar", () => {
    expect(resumo({ de: valor("a"), para: valor("b") })).toEqual(["De: · → a", "Para: · → b"]);
    expect(resumo({ de: valor(["x"]), para: valor({ Coleção: "A" }) })).toEqual(["De: · → 1 item(s)", "Para: · → 1 item(s)"]);
    const pares = paresDaLinha({ dados: { de: { tipo: "oculto" }, para: valor({ Coleção: "A" }) } }, ctx);
    expect(pares[0].oculto).toBe(true);
  });

  it("retrato vazio dos dois lados: nada a desdobrar, a linha sai como antes", () => {
    expect(resumo({ de: valor({}), para: valor({}) })).toEqual(["De: · → —", "Para: · → —"]);
  });

  it("campo comum (troca de uma coluna) não muda", () => {
    const pares = paresDaLinha({ dados: { nome: { tipo: "troca", de: "A", para: "B" } } }, ctx);
    expect(pares).toEqual([{ campo: "nome", rotulo: "Nome", de: "A", para: "B", oculto: false }]);
  });
});

describe("Auditoria × Mural — 'Confirmar o resultado' não diz 'Quem pediu também decidiu'", () => {
  // A linha do Confirmar (migration 970000) grava `{ pedido_id, status, mesma_pessoa }` e NÃO tem `decidido_por_nome`; a linha de Decidir (960000/980000) tem os dois.
  const confirmar: Dados = { pedido_id: valor("p1"), status: valor("confirmado"), mesma_pessoa: valor(true) };
  const decidir: Dados = { pedido_id: valor("p1"), status: valor("aprovado"), pedido_por_nome: valor("Maria"), decidido_por_nome: valor("João"), mesma_pessoa: valor(false) };

  it("Confirmar: o rótulo fala de quem CONFIRMOU, com Sim/Não certo (e nunca 'decidiu')", () => {
    const t = resumo(confirmar);
    expect(t).toContain("Quem confirmou é quem pediu: · → Sim");
    expect(t.join("\n")).not.toMatch(/também decidiu/);
    expect(resumo({ ...confirmar, mesma_pessoa: valor(false) })).toContain("Quem confirmou é quem pediu: · → Não");
  });

  it("Decidir: segue 'Quem pediu também decidiu', como antes", () => {
    const t = resumo(decidir);
    expect(t).toContain("Quem pediu também decidiu: · → Não");
    expect(t.join("\n")).not.toMatch(/Quem confirmou/);
  });

  it("o nome vem da LINHA inteira: o mesmo campo sem 'decidido_por_nome' é o do Confirmar; com ele, o do Decidir; outro campo nunca muda", () => {
    expect(campoNaLinha("mesma_pessoa", ["pedido_id", "status", "mesma_pessoa"])).toBe("mesma_pessoa_confirmou");
    expect(campoNaLinha("mesma_pessoa", ["decidido_por_nome", "mesma_pessoa"])).toBe("mesma_pessoa");
    expect(campoNaLinha("status", ["pedido_id", "status"])).toBe("status");
  });

  it("o rótulo novo aparece, o valor é Sim/Não e o campo NÃO fica escondido", () => {
    expect(campoLabel("mesma_pessoa_confirmou")).toBe("Quem confirmou é quem pediu");
    expect(valLegivel("mesma_pessoa_confirmou", true, {})).toBe("Sim");
    expect(valLegivel("mesma_pessoa_confirmou", false, {})).toBe("Não");
    expect(ehCampoOculto("mesma_pessoa_confirmou")).toBe(false);
    // quem não vê custos também lê o Sim/Não (booleano passa pelo espelho local do banco)
    expect(valorEscondidoNaFicha("Mural", "mesma_pessoa_confirmou", { de: null, para: true })).toBe(false);
  });

  it("Histórico do produto (campo a campo): Confirmar ganha o nome certo, Decidir fica; linha sem esse campo volta igual", () => {
    const nomes = (campos: [string, unknown][]) => desdobrarRetratoDoHistorico(campos).map(([c]) => c);
    expect(nomes([["pedido_id", "p1"], ["status", "confirmado"], ["mesma_pessoa", true]])).toEqual(["pedido_id", "status", "mesma_pessoa_confirmou"]);
    expect(nomes([["decidido_por_nome", "João"], ["mesma_pessoa", false]])).toEqual(["decidido_por_nome", "mesma_pessoa"]);
    // linha COM retrato (de/para) e Confirmar ao mesmo tempo: o retrato desdobra e o campo é renomeado
    const comRetrato = desdobrarRetratoDoHistorico([["de", { oculto: false, tipo: "x" }], ["mesma_pessoa", true]] as [string, unknown][]);
    expect(comRetrato.map(([c]) => c)).toContain("mesma_pessoa_confirmou");
    const igual: [string, unknown][] = [["nome", "A"], ["status", "b"]];
    expect(desdobrarRetratoDoHistorico(igual)).toEqual(igual);
  });
});

describe("Auditoria × Mural — o nome da tabela vira nome de gente (a UUID e o resto ficam como estão)", () => {
  it("a descrição 'Criou mural_adesivos' sai 'Criou Adesivo do Mural', com ou sem detalhe depois do travessão", () => {
    expect(partesDaDescricao("Criou mural_adesivos")).toEqual({ inicio: "Criou Adesivo do Mural", detalhe: null });
    expect(partesDaDescricao("Editou mural_vagas — texto")).toEqual({ inicio: "Editou Vaga do Mural", detalhe: "texto" });
    expect(partesDaDescricao("Excluiu mural_referencias_arranjo")).toEqual({ inicio: "Excluiu Fotos de referência do Mural", detalhe: null });
  });

  it("cada tabela do Mural tem o seu nome e o nome mais comprido não é engolido pelo mais curto", () => {
    expect(nomeDaEntidade("mural_adesivos")).toBe("Adesivo do Mural");
    expect(nomeDaEntidade("mural_vagas")).toBe("Vaga do Mural");
    expect(nomeDaEntidade("mural_referencias")).toBe("Foto de referência do Mural");
    expect(nomeDaEntidade("mural_referencias_arranjo")).toBe("Fotos de referência do Mural");
    expect(nomeDaEntidade("mural_aparencia")).toBe("Aparência do Mural");
    expect(nomeDaEntidade("mural_pedidos_troca")).toBe("Pedido de troca de lançamento");
    expect(textoComNomesDoMural("mural_referencias e mural_referencias_arranjo")).toBe("Foto de referência do Mural e Fotos de referência do Mural");
  });

  it("fora do Mural nada muda: tabela desconhecida, UUID, vazio, nulo e texto sem tabela", () => {
    expect(nomeDaEntidade("mural_outra_coisa")).toBe("mural_outra_coisa");
    expect(nomeDaEntidade("modelos")).toBe("modelos");
    expect(nomeDaEntidade("constructor")).toBe("constructor");
    expect(nomeDaEntidade(null)).toBe("");
    expect(nomeDaEntidade(undefined)).toBe("");
    const uuid = "3f2b8c1e-9a4d-4e7b-8c11-0d5e6f7a8b9c";
    expect(textoComNomesDoMural(`Criou ${uuid}`)).toBe(`Criou ${uuid}`);
    expect(partesDaDescricao(`Criou ${uuid}`)).toEqual({ inicio: `Criou ${uuid}`, detalhe: null });
    expect(textoComNomesDoMural("Criou mural_outra_coisa")).toBe("Criou mural_outra_coisa");
    expect(textoComNomesDoMural("o mural_ do quadro")).toBe("o mural_ do quadro");
    expect(partesDaDescricao(null)).toEqual({ inicio: "", detalhe: null });
  });
});

// ── Entidade `Mural` (as ações gravadas por `_audit_acao`): o nome da ação vem da TABELA; a frase do banco (só ASCII) ganha o acento na exibição. Revisão final, rodada 4.
describe("Auditoria × Mural — a entidade 'Mural' ganha o nome da ação pela tabela", () => {
  it("aparência, fotos de referência e pedido de troca saem com o nome da ação", () => {
    expect(nomeDaEntidade("Mural", "mural_aparencia")).toBe("Aparência do Mural");
    expect(nomeDaEntidade("Mural", "mural_referencias_arranjo")).toBe("Fotos de referência do Mural");
    expect(nomeDaEntidade("Mural", "mural_pedidos_troca")).toBe("Pedido de troca de lançamento");
  });

  it("'Mural' com outra tabela (o card criado pela vaga grava na `modelos`), sem tabela ou com tabela estranha fica 'Mural'", () => {
    expect(nomeDaEntidade("Mural", "modelos")).toBe("Mural");
    expect(nomeDaEntidade("Mural", null)).toBe("Mural");
    expect(nomeDaEntidade("Mural")).toBe("Mural");
    expect(nomeDaEntidade("Mural", "constructor")).toBe("Mural");
  });

  it("a tabela só vale para a entidade 'Mural': outra entidade com tabela do Mural não muda, e a entidade que já é tabela do Mural segue pelo nome dela", () => {
    expect(nomeDaEntidade("Modelo", "mural_aparencia")).toBe("Modelo");
    expect(nomeDaEntidade("Controle de Qualidade", "mural_pedidos_troca")).toBe("Controle de Qualidade");
    expect(nomeDaEntidade("mural_adesivos", "mural_aparencia")).toBe("Adesivo do Mural");
  });
});

describe("Auditoria × Mural — a frase do banco sem acento sai com acento (frase inteira, nunca palavra solta)", () => {
  const ESPERADO: Record<string, string> = {
    "Repeticao criada pela vaga do Mural": "Repetição criada pela vaga do Mural",
    "Fotos de referencia do Mural reorganizadas": "Fotos de referência do Mural reorganizadas",
    "Aparencia do Mural alterada": "Aparência do Mural alterada",
    "Aparencia do Mural voltou ao padrao": "Aparência do Mural voltou ao padrão",
    "Pedido de troca de lancamento": "Pedido de troca de lançamento",
    "Pedido de troca de lancamento cancelado": "Pedido de troca de lançamento cancelado",
    "Pedido de troca de lancamento cancelado: o card mudou por outro caminho": "Pedido de troca de lançamento cancelado: o card mudou por outro caminho",
    "Troca de lancamento recusada": "Troca de lançamento recusada",
    "Troca de lancamento aprovada": "Troca de lançamento aprovada",
    "Resultado da troca de lancamento confirmado": "Resultado da troca de lançamento confirmado",
    "Resultado da troca de lancamento confirmado ao pedir de novo": "Resultado da troca de lançamento confirmado ao pedir de novo",
  };

  it.each(Object.entries(ESPERADO))("%s", (banco, tela) => {
    expect(descricaoLegivel(banco)).toBe(tela);
    expect(partesDaDescricao(banco)).toEqual({ inicio: tela, detalhe: null });
  });

  it("o mapa tem exatamente estas frases (nenhuma a mais, nenhuma a menos)", () => {
    expect({ ...DESCRICAO_DO_MURAL }).toEqual(ESPERADO);
  });

  it("com detalhe depois do travessão, o começo ganha o acento e o detalhe fica como veio", () => {
    expect(partesDaDescricao("Troca de lancamento aprovada — lancamento 3")).toEqual({ inicio: "Troca de lançamento aprovada", detalhe: "lancamento 3" });
  });

  it("frase que já está certa em ASCII, texto de fora do Mural e frase parecida (maiúscula, espaço, a mais, só um pedaço) NÃO mudam", () => {
    for (const t of [
      "Card criado pela vaga do Mural", "Criou Modelo", "Editou Parcela — lancamento do fornecedor", "Aprovou a lancamento", "referencia", "Aparencia",
      "troca de lancamento aprovada", "Troca de lancamento aprovada.", " Troca de lancamento aprovada", "Troca de lancamento aprovada de novo", "Pedido de troca de lancamento cancelado!",
      "Alterou a data de lancamento do pedido", "",
    ]) {
      expect(descricaoLegivel(t), t).toBe(t);
    }
    expect(descricaoLegivel("constructor")).toBe("constructor");
    expect(descricaoLegivel("__proto__")).toBe("__proto__");
  });

  it("o nome da tabela do Mural dentro da descrição continua virando nome amigável", () => {
    expect(descricaoLegivel("Criou mural_adesivos")).toBe("Criou Adesivo do Mural");
    expect(descricaoLegivel("Criou mural_outra_coisa")).toBe("Criou mural_outra_coisa");
  });
});

// Anti-drift: toda frase fixa que uma função do Mural grava por `_audit_acao` com entidade 'Mural' está no mapa de acentos, ou está na lista das que já são corretas em ASCII.
// Frase nova numa migration do Mural sem entrada aqui faz este teste falhar (a Auditoria mostraria a frase sem acento).
describe("Auditoria × Mural — anti-drift das frases das migrations", () => {
  const JA_CORRETAS_EM_ASCII = new Set(["Card criado pela vaga do Mural"]);
  const PASTA = "supabase/migrations";
  const arquivos = readdirSync(PASTA).filter((n) => /^2026123194|^2026123195|^2026123196|^2026123197|^2026123198|^2026123199/.test(n) && n.endsWith(".sql") && /mural/.test(n));
  // _audit_acao(<verbo>, 'Mural', <tabela>, <registro>, <tenant>, '<frase>', ...  (a frase é a 6ª, literal entre aspas; nenhuma frase do Mural tem aspas dentro)
  const RE = /_audit_acao\(\s*'[a-z]+'\s*,\s*'Mural'\s*,\s*'[a-z_]+'\s*,\s*[A-Za-z_.]+\s*,\s*[A-Za-z_.]+\s*,\s*'([^']+)'/g;
  const frases = new Set<string>();
  for (const n of arquivos) for (const m of readFileSync(`${PASTA}/${n}`, "utf8").matchAll(RE)) frases.add(m[1]);

  it("acha as migrations do Mural e as 12 frases fixas conhecidas", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(5);
    expect(frases.size).toBe(12);
  });

  it("cada frase está no mapa de acentos ou na lista das já corretas", () => {
    for (const f of frases) expect(f in DESCRICAO_DO_MURAL || JA_CORRETAS_EM_ASCII.has(f), `frase sem acento a pôr: "${f}"`).toBe(true);
  });

  it("e o mapa não guarda frase que nenhuma migration grava", () => {
    for (const f of Object.keys(DESCRICAO_DO_MURAL)) expect(frases.has(f), `frase do mapa que sumiu das migrations: "${f}"`).toBe(true);
  });
});

// ── As chaves da linha "Resultado da troca de lançamento confirmado ao pedir de novo" (o sistema confirma sozinho quando a mesma pessoa pede de novo): `automatico` e `novo_pedido` saíam sem rótulo.
describe("Auditoria × Mural — 'Resultado confirmado ao pedir de novo' (automatico, novo_pedido, pedido_id)", () => {
  const novo = "3f2b8c1e-9a4d-4e7b-8c11-0d5e6f7a8b9c";
  // o desenho que a migration 970000 grava (trigger de pedido novo)
  const aoPedirDeNovo: Dados = { pedido_id: valor("a1b2c3d4-0000-4000-8000-000000000001"), status: valor("aprovado"), novo_pedido: valor(novo), automatico: valor(true) };

  it("a linha sai com os rótulos em português: 'Automático' Sim/Não, 'Novo pedido' e o id técnico do pedido antigo escondido", () => {
    expect(resumo(aoPedirDeNovo)).toEqual(["Status: · → aprovado", `Novo pedido: · → ${novo}`, "Automático: · → Sim"]);
    expect(resumo({ ...aoPedirDeNovo, automatico: valor(false) })).toContain("Automático: · → Não");
  });

  it("'automatico': rótulo com acento, booleano vira Sim/Não (o false não some) e quem não vê custo também lê", () => {
    expect(campoLabel("automatico")).toBe("Automático");
    expect(valLegivel("automatico", true, {})).toBe("Sim");
    expect(valLegivel("automatico", false, {})).toBe("Não");
    expect(ehCampoOculto("automatico")).toBe(false);
    expect(valorEscondidoNaFicha("Mural", "automatico", { de: null, para: true })).toBe(false);
  });

  it("'novo_pedido' tem rótulo e aparece; 'pedido_id' (id técnico, só o Mural grava) fica escondido na Auditoria e no Histórico do produto", () => {
    expect(campoLabel("novo_pedido")).toBe("Novo pedido");
    expect(ehCampoOculto("novo_pedido")).toBe(false);
    expect(ehCampoOculto("pedido_id")).toBe(true);
    // o "Confirmar" também grava `pedido_id`: sai sem ele, e o resto da linha fica igual
    const confirmar: Dados = { pedido_id: valor("p1"), status: valor("confirmado"), mesma_pessoa: valor(true) };
    expect(resumo(confirmar)).toEqual(["Status: · → confirmado", "Quem confirmou é quem pediu: · → Sim"]);
    // Histórico do produto: o mesmo filtro (`camposVisiveis` usa `ehCampoOculto`)
    const evento = { tipo: "audit", entidade: "Mural", acao: "editar", quem: "Maria", quando: "2026-12-23T12:00:00Z", dados: { pedido_id: { de: null, para: "p1" }, status: { de: null, para: "confirmado" } } } as unknown as EventoHistorico;
    expect(camposVisiveis(evento).map(([k]) => k)).toEqual(["status"]);
  });
});

// Anti-drift: toda chave que as funções do Mural gravam na Auditoria (`dados` dos registros por `_audit_acao`) tem rótulo em português (`CAMPO_LABEL`) ou está escondida (`ehCampoOculto`).
// Sem isso a chave nova sai com o nome técnico cru ("Automatico"). Lê as migrations do Mural (940000 a 991000).
describe("Auditoria × Mural — anti-drift das CHAVES gravadas pelas funções", () => {
  const PASTA = "supabase/migrations";
  const arquivos = readdirSync(PASTA).filter((n) => /^20261231(94|95|96|97|98|99)/.test(n) && n.endsWith(".sql") && /mural/.test(n));
  // só linhas que NÃO são comentário (um comentário pode citar `_audit_acao('…')`)
  const semComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");
  // O começo de cada chamada: _audit_acao(<verbo>, 'Mural', <tabela>, <registro>, <tenant>, '<frase>'  — o `dados` é o que vem DEPOIS, até o `, false);` que fecha a chamada.
  const RE_CHAMADA = /_audit_acao\(\s*'[a-z]+'\s*,\s*'Mural'\s*,\s*'[a-z_]+'\s*,\s*[A-Za-z_.]+\s*,\s*[A-Za-z_.]+\s*,\s*'[^']+'/g;
  // uma CHAVE de jsonb_build_object: um literal que vem logo depois de "(" ou "," e é seguido de ","  (o VALOR literal, como 'ocupada', vem seguido de ")" e não entra)
  const RE_CHAVE = /(?<=[(,]\s*)'([^']+)'(?=\s*,)/g;
  const chavesDe = (trecho: string) => [...trecho.matchAll(RE_CHAVE)].map((m) => m[1]);

  const chaves = new Set<string>();
  for (const n of arquivos) {
    const sql = semComentarios(readFileSync(`${PASTA}/${n}`, "utf8"));
    for (const m of sql.matchAll(RE_CHAMADA)) {
      const ini = m.index! + m[0].length;
      const fim = sql.indexOf(", false);", ini);
      for (const k of chavesDe(sql.slice(ini, fim < 0 ? undefined : fim))) chaves.add(k);
    }
    // a vaga monta o `dados` numa variável antes de chamar (`v_dados := …;`)
    for (const m of sql.matchAll(/v_dados\s*:=[^;]*;/g)) for (const k of chavesDe(m[0])) chaves.add(k);
  }
  // `de` e `para` são o ENVELOPE do antes/depois (a Auditoria os desdobra em um campo por chave: `camposDoRetrato`), não campo de negócio.
  const ENVELOPE = new Set(["de", "para"]);
  // rótulo que o PRÓPRIO banco escreve na chave (já em português, com acento e maiúscula): passa como veio
  const ehRotuloDoBanco = (k: string) => !/^[a-z][a-z0-9_]*$/.test(k);

  it("acha as 29 chaves conhecidas (se a leitura das migrations falhar, este teste cai antes dos outros)", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(5);
    expect([...chaves].sort()).toEqual([
      "Coleção", "Lançamento", "Subcoleção", "Tecido", "Vaga do Plan. Tecido", "Versão",
      "adicionou", "alvo", "automatico", "colecao_id", "cor_fundo", "cor_titulo", "de", "decidido_por_nome", "escondeu", "fonte_titulo", "fotos_na_ordem", "mesma_pessoa", "motivo",
      "motivo_decisao", "novo_pedido", "para", "pedido_id", "pedido_por_nome", "removeu", "status", "subcolecao_id", "tamanho_titulo", "voltou_a_mostrar",
    ].sort());
  });

  it("toda chave tem rótulo em CAMPO_LABEL, está escondida, é o envelope de/para ou já é rótulo escrito pelo banco", () => {
    for (const k of chaves) {
      if (ENVELOPE.has(k) || ehRotuloDoBanco(k)) continue;
      const comRotulo = Object.prototype.hasOwnProperty.call(CAMPO_LABEL, k);
      expect(comRotulo || ehCampoOculto(k), `chave do Mural sem rótulo nem esconder (sai com o nome técnico): "${k}"`).toBe(true);
    }
  });

  it("o rótulo que o banco escreve na chave passa como veio (ex.: \"Lançamento\")", () => {
    for (const k of chaves) if (ehRotuloDoBanco(k)) expect(campoLabel(k), k).toBe(k);
  });
});
