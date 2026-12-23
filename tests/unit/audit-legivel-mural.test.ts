// Auditoria × Mural (Task 17): as linhas que o Mural grava (pedido de troca, aparência, fotos de referência) saem legíveis. O "de" e o "para" delas são RETRATOS (um objeto chato),
// não um valor só: a tela mostra um par por chave ("Lançamento: 1 → —") em vez de "De: 3 item(s)". Puro: só `paresDaLinha` e `valLegivel`.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { desdobrarRetratoDoHistorico, paresDaLinha, partesDaDescricao } from "@/lib/auditoria/agrupar";
import { CAMPO_LABEL, CAMPOS_FOTO, DESCRICAO_DO_MURAL, TEXTO_VALOR_OCULTO, campoLabel, campoNaLinha, coletarPares, descricaoLegivel, ehCampoOculto, nomeDaEntidade, textoComNomesDoMural, valLegivel } from "@/lib/audit-legivel";
import { valorEscondidoNaFicha } from "@/lib/auditoria/mascara";
import type { LinhaAuditoria } from "@/lib/auditoria/leitor";
import { camposVisiveis } from "@/lib/historico-filtros";
import { MURAL_ADESIVO_COR } from "@/lib/chart-colors";
import { FONTES_TITULO } from "@/lib/mural/aparencia";
import { CORES_ADESIVO } from "@/lib/mural/tipos";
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
    expect(t).toContain("Fonte do título: — → Playfair Display");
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

// ── As chaves da linha "Resultado da troca de lançamento confirmado ao pedir de novo" (o sistema confirma sozinho quando a mesma pessoa pede de novo): `automatico` saía sem rótulo; `novo_pedido` (o UUID do pedido novo) é id técnico.
describe("Auditoria × Mural — 'Resultado confirmado ao pedir de novo' (automatico, novo_pedido, pedido_id)", () => {
  const novo = "3f2b8c1e-9a4d-4e7b-8c11-0d5e6f7a8b9c";
  // o desenho que a migration 970000 grava (trigger de pedido novo)
  const aoPedirDeNovo: Dados = { pedido_id: valor("a1b2c3d4-0000-4000-8000-000000000001"), status: valor("aprovado"), novo_pedido: valor(novo), automatico: valor(true) };

  it("a linha sai com 'Automático' Sim/Não e SEM os dois ids técnicos (o do pedido antigo e o do pedido novo)", () => {
    expect(resumo(aoPedirDeNovo)).toEqual(["Status: · → aprovado", "Automático: · → Sim"]);
    expect(resumo({ ...aoPedirDeNovo, automatico: valor(false) })).toContain("Automático: · → Não");
    expect(resumo(aoPedirDeNovo).join("\n")).not.toContain(novo);
  });

  it("'automatico': rótulo com acento, booleano vira Sim/Não (o false não some) e quem não vê custo também lê", () => {
    expect(campoLabel("automatico")).toBe("Automático");
    expect(valLegivel("automatico", true, {})).toBe("Sim");
    expect(valLegivel("automatico", false, {})).toBe("Não");
    expect(ehCampoOculto("automatico")).toBe(false);
    expect(valorEscondidoNaFicha("Mural", "automatico", { de: null, para: true })).toBe(false);
  });

  it("'novo_pedido' e 'pedido_id' (ids técnicos, só o Mural grava) ficam escondidos na Auditoria e no Histórico do produto", () => {
    expect(ehCampoOculto("novo_pedido")).toBe(true);
    expect(ehCampoOculto("pedido_id")).toBe(true);
    // o "Confirmar" também grava `pedido_id`: sai sem ele, e o resto da linha fica igual
    const confirmar: Dados = { pedido_id: valor("p1"), status: valor("confirmado"), mesma_pessoa: valor(true) };
    expect(resumo(confirmar)).toEqual(["Status: · → confirmado", "Quem confirmou é quem pediu: · → Sim"]);
    // Histórico do produto: o mesmo filtro (`camposVisiveis` usa `ehCampoOculto`)
    const evento = { tipo: "audit", entidade: "Mural", acao: "editar", quem: "Maria", quando: "2026-12-23T12:00:00Z", dados: { pedido_id: { de: null, para: "p1" }, novo_pedido: { de: null, para: "p2" }, status: { de: null, para: "confirmado" } } } as unknown as EventoHistorico;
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

// ── Revisão final, rodada 5: as COLUNAS das tabelas do Mural que o gatilho `fn_audit` cobre (adesivo, vaga, foto de referência, aparência) saíam pelo "prettify" sem acento ("Nome provisorio", "x", "autor_nome"…), com ids de pessoa e carimbos
// técnicos à vista. Cada coluna ganha rótulo em português ou fica escondida. As linhas abaixo têm o desenho REAL que o gatilho grava (conferido no `audit_log` da cópia local): INSERT sai sem `dados`, UPDATE traz só o que mudou
// (mais o `atualizado_em`, que muda junto com tudo) e DELETE traz a ficha inteira (`{campo: {de: valor, para: null}}`).
describe("Auditoria × Mural — colunas das tabelas do Mural nas linhas do gatilho (desenho real)", () => {
  const troca = (de: unknown, para: unknown) => ({ tipo: "troca" as const, de, para });
  const COL = "890e16dc-0926-4cf4-adf4-cdb82d28205a";
  const SUB = "1b2b61e5-9f95-4479-8aa1-e2e3e8234fb9";
  const PESSOA = "f1378ea4-5f6a-47ed-8ac4-95accd03326e";
  const TECIDO = "3f2b8c1e-9a4d-4e7b-8c11-0d5e6f7a8b9c";
  const nomes = { [COL]: "SUMMER 27", [TECIDO]: "Linho Premium" };
  const lerLinhas = (dados: Dados) => paresDaLinha({ dados }, { nomes, fuso: "America/Sao_Paulo" }).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);
  const CARIMBO = troca("2026-12-22T19:43:50.480893+00:00", "2026-12-23T13:16:24.311207+00:00");

  it("adesivo movido: só a posição aparece (o carimbo e a subcoleção que mudou junto ficam escondidos)", () => {
    expect(lerLinhas({ x: troca(479, 1720), y: troca(108, 44), atualizado_em: CARIMBO, subcolecao_id: troca(SUB, null) })).toEqual(["Posição horizontal: 479 → 1720", "Posição vertical: 108 → 44"]);
  });

  it("adesivo redimensionado: Largura e Altura, com '—' no lado que estava vazio", () => {
    expect(lerLinhas({ altura: troca(null, 156), largura: troca(null, 167), atualizado_em: CARIMBO })).toEqual(["Altura: — → 156", "Largura: — → 167"]);
  });

  it("adesivo excluído (a ficha): texto, cor e autor com nome de gente; coleção pelo nome; id da pessoa, carimbos e subcoleção escondidos", () => {
    const ficha: Dados = {
      x: troca(1585, null), y: troca(1008, null), cor: troca("amarelo", null), texto: troca("Testando 1234", null), autor_id: troca(PESSOA, null), criado_em: troca("2026-12-22T17:28:35.465889+00:00", null),
      autor_nome: troca("Sung Lee", null), colecao_id: troca(COL, null), atualizado_em: troca("2026-12-22T17:29:02.301381+00:00", null), subcolecao_id: troca(SUB, null), largura: troca(167, null), altura: troca(156, null),
    };
    expect(lerLinhas(ficha)).toEqual([
      "Posição horizontal: 1585 → —", "Posição vertical: 1008 → —", "Cor: Amarelo → —", "Texto: Testando 1234 → —", "Autor: Sung Lee → —", "Coleção: SUMMER 27 → —", "Largura: 167 → —", "Altura: 156 → —",
    ]);
  });

  it("vaga excluída: semana, grupo, tecido (pelo NOME), nome provisório e quem criou", () => {
    const ficha: Dados = {
      colecao_id: troca(COL, null), subcolecao_id: troca(SUB, null), semana: troca("3", null), grupo: troca("novidade", null), artigo_id: troca(TECIDO, null), nome_provisorio: troca("Vestido azul", null),
      criado_por: troca(PESSOA, null), criado_por_nome: troca("Maria", null), criado_em: troca("2026-12-22T17:28:35.465889+00:00", null),
    };
    expect(lerLinhas(ficha)).toEqual(["Coleção: SUMMER 27 → —", "Semana: 3 → —", "Grupo: Novidade → —", "Tecido: Linho Premium → —", "Nome provisório: Vestido azul → —", "Criado por: Maria → —"]);
  });

  it("foto de referência excluída: nunca mostra o caminho do arquivo no storage", () => {
    const ficha: Dados = {
      colecao_id: troca(COL, null), subcolecao_id: troca(null, null), path: troca("tenant-1/mural/ref-123.jpg", null), enviado_por: troca(PESSOA, null), enviado_por_nome: troca("Maria", null), criado_em: troca("2026-12-22T17:28:35+00:00", null),
    };
    const t = lerLinhas(ficha);
    expect(t).toEqual(["Coleção: SUMMER 27 → —", "Foto: 📷 Arquivo → —", "Enviado por: Maria → —"]);
    expect(t.join("\n")).not.toContain("ref-123");
    expect(CAMPOS_FOTO.has("path")).toBe(true);
  });

  it("arranjo das fotos e aparência (escrita direta no gatilho): rótulos em português, 'Atualizado por' pelo nome, id e carimbo escondidos", () => {
    expect(lerLinhas({ ordem: troca(["a", "b"], ["b", "a", "c"]), escondidas: troca([], ["a"]), atualizado_por: troca(PESSOA, null), atualizado_por_nome: troca("Ana", "Maria"), atualizado_em: CARIMBO, rev: troca(2, 3) })).toEqual([
      "Ordem: 2 item(s) → 3 item(s)", "Fotos escondidas: — → 1 item(s)", "Atualizado por: Ana → Maria",
    ]);
    expect(lerLinhas({ alvo: troca("faixa", "painel"), cor_fundo: troca("#ffffff", "#1c2742"), tamanho_titulo: troca("M", "G"), atualizado_por_nome: troca("Ana", "Maria"), atualizado_em: CARIMBO })).toEqual([
      "Parte do quadro: Faixa da coleção → Painel da subcoleção", "Cor de fundo: #ffffff → #1c2742", "Tamanho do título: M → G", "Atualizado por: Ana → Maria",
    ]);
  });

  it("aparência e fotos gravadas por `_audit_acao`: a `subcolecao_id` (UUID sem nome) não aparece; a coleção sai pelo nome", () => {
    const aparencia: Dados = {
      de: valor(null), alvo: valor("painel"), para: valor({ cor_fundo: "#1a1a1a", cor_titulo: "#ffffff", fonte_titulo: "caveat", tamanho_titulo: "GG" }), colecao_id: valor(COL), subcolecao_id: valor(SUB),
    };
    const t = lerLinhas(aparencia);
    expect(t).toContain("Coleção: · → SUMMER 27");
    expect(t).toContain("Parte do quadro: · → Painel da subcoleção");
    expect(t).toContain("Fonte do título: — → Caveat");
    expect(t.join("\n")).not.toContain(SUB);
    expect(t.join("\n")).not.toMatch(/Subcoleção/);
    const fotos = lerLinhas({ colecao_id: valor(COL), subcolecao_id: valor(SUB), fotos_na_ordem: valor(4), escondeu: valor([]), voltou_a_mostrar: valor([]), adicionou: valor(["a"]), removeu: valor([]) });
    expect(fotos.join("\n")).not.toContain(SUB);
  });

  it("o tecido (`artigo_id`) é perguntado ao banco como `tecidos_planejados` e sai pelo nome; id que o banco não acha = '(removido)'; nome de outra chave não muda", () => {
    expect(coletarPares({ artigo_id: { de: null, para: TECIDO } })).toEqual([{ campo: "tecidos_planejados", id: TECIDO }]);
    expect(coletarPares({ tecidos_planejados: { de: null, para: [TECIDO] } })).toEqual([{ campo: "tecidos_planejados", id: TECIDO }]);
    expect(valLegivel("artigo_id", TECIDO, nomes)).toBe("Linho Premium");
    expect(valLegivel("artigo_id", TECIDO, {})).toBe("(removido)");
    expect(valLegivel("artigo_id", "texto qualquer", nomes)).toBe("texto qualquer");
    expect(coletarPares({ nome: { de: TECIDO, para: null } })).toEqual([]);
    // o resolvedor do banco (`audit_resolver_referencias`) conhece mesmo o nome `tecidos_planejados` → `artigos.nome`: sem isso o alias perguntaria por um campo que o banco ignora
    expect(readFileSync("supabase/migrations/20260831190000_audit_resolver_referencias.sql", "utf8")).toMatch(/'tecidos_planejados',\s*jsonb_build_array\('artigos',\s*'nome'\)/);
  });

  it("o que as outras tabelas já mostravam não muda: ordem e semana (mesmos nomes de antes), cor_id, modelo_id e status", () => {
    expect(lerLinhas({ ordem: troca(1, 2), semana: troca("3", "5"), cor_id: troca(COL, null), status: troca("a", "b") })).toEqual(["Ordem: 1 → 2", "Semana: 3 → 5", "Cor: SUMMER 27 → —", "Status: a → b"]);
    expect(campoLabel("ordem")).toBe("Ordem");
    expect(campoLabel("semana")).toBe("Semana");
    for (const k of ["id", "modelo_id", "status", "ordem", "semana", "cor_id", "colecao_id", "nome"]) expect(ehCampoOculto(k), k).toBe(false);
  });

  it("Histórico do produto: as colunas técnicas do Mural somem do mesmo jeito", () => {
    const dados: Record<string, { de: unknown; para: unknown }> = { x: { de: 1, para: 2 }, autor_id: { de: PESSOA, para: null }, criado_em: { de: "2026-12-22T17:28:35+00:00", para: null }, atualizado_em: { de: "a", para: "b" }, subcolecao_id: { de: SUB, para: null }, criado_por: { de: PESSOA, para: null }, enviado_por: { de: PESSOA, para: null }, atualizado_por: { de: PESSOA, para: null } };
    const evento = { tipo: "audit", entidade: "Adesivo do Mural", acao: "editar", quem: "Maria", quando: "2026-12-23T12:00:00Z", dados } as unknown as EventoHistorico;
    expect(camposVisiveis(evento).map(([k]) => k)).toEqual(["x"]);
  });
});

// Anti-drift das COLUNAS: lê as migrations do Mural (CREATE TABLE e ALTER TABLE ... ADD COLUMN) e exige, para cada coluna das tabelas que o gatilho `fn_audit` cobre, um rótulo em português (`CAMPO_LABEL`) ou "escondida" (`ehCampoOculto`).
// Coluna nova numa migration do Mural sem uma coisa ou outra faz este teste falhar (a Auditoria mostraria o nome técnico, sem acento).
describe("Auditoria × Mural — anti-drift das COLUNAS das tabelas mural_*", () => {
  const PASTA = "supabase/migrations";
  const arquivos = readdirSync(PASTA).filter((n) => /^20261231(94|95|96|97|98|99)/.test(n) && n.endsWith(".sql") && /mural/.test(n));
  // tira as linhas de comentário (970000 e 990000 citam `ALTER TABLE ... ADD COLUMN` só no cabeçalho)
  const semComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");

  const colunasDe = new Map<string, Set<string>>();
  const auditadas = new Set<string>(); // as tabelas com o gatilho `fn_audit`
  const somar = (t: string, c: string) => colunasDe.set(t, (colunasDe.get(t) ?? new Set<string>()).add(c));
  for (const n of arquivos) {
    const sql = semComentarios(readFileSync(`${PASTA}/${n}`, "utf8"));
    // CREATE TABLE [IF NOT EXISTS] public.mural_x ( <uma coluna por linha>, CONSTRAINT ... ); — a linha de CONSTRAINT começa em maiúscula e não casa
    for (const m of sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+public\.(mural_\w+)\s*\(([\s\S]*?)\n\);/g)) {
      for (const linha of m[2].split("\n")) {
        const c = /^\s*([a-z_][a-z0-9_]*)\s+\S/.exec(linha)?.[1];
        if (c) somar(m[1], c);
      }
    }
    // ALTER TABLE public.mural_x ADD COLUMN [IF NOT EXISTS] a ..., ADD COLUMN [IF NOT EXISTS] b ...;  (vários ADD COLUMN na mesma instrução, na mesma linha ou em linhas seguidas)
    for (const m of sql.matchAll(/ALTER TABLE\s+(?:ONLY\s+)?public\.(mural_\w+)\b([^;]*);/g)) {
      for (const c of m[2].matchAll(/ADD COLUMN(?: IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)/g)) somar(m[1], c[1]);
    }
    // gatilho de auditoria: `CREATE TRIGGER audit_mural_x ... fn_audit()` direto, ou `FOREACH t IN ARRAY ARRAY['mural_a', ...] LOOP ... CREATE TRIGGER %I ... fn_audit()`
    for (const m of sql.matchAll(/CREATE TRIGGER\s+audit_(mural_\w+)\s[^;]*?EXECUTE FUNCTION public\.fn_audit\(\)/g)) auditadas.add(m[1]);
    for (const m of sql.matchAll(/FOREACH\s+t\s+IN\s+ARRAY\s+ARRAY\[([^\]]*)\]\s+LOOP[\s\S]{0,700}?CREATE TRIGGER %I[^;]*?EXECUTE FUNCTION public\.fn_audit\(\)/g)) {
      for (const t of m[1].matchAll(/'(mural_\w+)'/g)) auditadas.add(t[1]);
    }
  }
  // `id`: o gatilho tira o `id` da ficha (`_audit_ficha`) e um UPDATE nunca o muda; `tenant_id` e `rev` já estão em `CAMPOS_OCULTOS`. Só `id` precisa de licença aqui.
  const NUNCA_APARECE = new Set(["id"]);
  // `mural_pedidos_troca` NÃO tem o gatilho `fn_audit`: o que a Auditoria mostra dela são as chaves que as funções gravam por `_audit_acao` (o teste das CHAVES, acima, cobre essas).
  const SEM_GATILHO = ["mural_pedidos_troca"];

  it("acha as 6 tabelas do Mural e todas as colunas (se a leitura das migrations falhar, este teste cai antes dos outros)", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(5);
    expect(Object.fromEntries([...colunasDe].map(([t, c]) => [t, [...c].sort()]))).toEqual({
      mural_adesivos: ["altura", "atualizado_em", "autor_id", "autor_nome", "colecao_id", "cor", "criado_em", "id", "largura", "rev", "subcolecao_id", "tenant_id", "texto", "x", "y"],
      mural_aparencia: ["alvo", "atualizado_em", "atualizado_por", "atualizado_por_nome", "colecao_id", "cor_fundo", "cor_titulo", "fonte_titulo", "id", "rev", "subcolecao_id", "tamanho_titulo", "tenant_id"],
      mural_pedidos_troca: [
        "de_colecao_id", "de_colecao_nome", "de_semana", "de_subcolecao_id", "de_subcolecao_nome", "decidido_em", "decidido_por", "decidido_por_nome", "id", "modelo_id", "motivo", "motivo_decisao",
        "para_colecao_id", "para_colecao_nome", "para_semana", "para_subcolecao_id", "para_subcolecao_nome", "pedido_em", "pedido_por", "pedido_por_nome", "status", "tenant_id", "visto_em", "visto_por", "visto_por_nome",
      ],
      mural_referencias: ["colecao_id", "criado_em", "enviado_por", "enviado_por_nome", "id", "path", "subcolecao_id", "tenant_id"],
      mural_referencias_arranjo: ["atualizado_em", "atualizado_por", "atualizado_por_nome", "colecao_id", "escondidas", "id", "ordem", "rev", "subcolecao_id", "tenant_id"],
      mural_vagas: ["artigo_id", "colecao_id", "criado_em", "criado_por", "criado_por_nome", "grupo", "id", "nome_provisorio", "semana", "subcolecao_id", "tenant_id"],
    });
  });

  it("o gatilho `fn_audit` cobre exatamente 5 das 6 tabelas (a que fica de fora é a dos pedidos de troca)", () => {
    expect([...auditadas].sort()).toEqual(["mural_adesivos", "mural_aparencia", "mural_referencias", "mural_referencias_arranjo", "mural_vagas"]);
    expect([...colunasDe.keys()].filter((t) => !auditadas.has(t)).sort()).toEqual(SEM_GATILHO);
  });

  it("toda coluna de tabela com o gatilho tem rótulo em CAMPO_LABEL ou está escondida (ehCampoOculto)", () => {
    for (const t of auditadas) {
      for (const c of colunasDe.get(t) ?? []) {
        if (NUNCA_APARECE.has(c)) continue;
        const comRotulo = Object.prototype.hasOwnProperty.call(CAMPO_LABEL, c);
        expect(comRotulo || ehCampoOculto(c), `coluna de ${t} sem rótulo nem esconder (sai com o nome técnico): "${c}"`).toBe(true);
      }
    }
  });

  it("os rótulos são em português com acento, sem '_' e com inicial maiúscula (nada de 'Nome provisorio' nem 'x')", () => {
    const ESPERADO: Record<string, string> = {
      x: "Posição horizontal", y: "Posição vertical", largura: "Largura", altura: "Altura", texto: "Texto", cor: "Cor", autor_nome: "Autor", criado_por_nome: "Criado por", enviado_por_nome: "Enviado por",
      atualizado_por_nome: "Atualizado por", nome_provisorio: "Nome provisório", semana: "Semana", grupo: "Grupo", artigo_id: "Tecido", path: "Foto", ordem: "Ordem", escondidas: "Fotos escondidas",
      alvo: "Parte do quadro", cor_fundo: "Cor de fundo", cor_titulo: "Cor do título", fonte_titulo: "Fonte do título", tamanho_titulo: "Tamanho do título", colecao_id: "Coleção",
    };
    for (const [k, rotulo] of Object.entries(ESPERADO)) expect(campoLabel(k), k).toBe(rotulo);
    // e todo rótulo das colunas que APARECEM (não escondidas) segue o formato: sem '_', inicial maiúscula
    for (const t of auditadas) {
      for (const c of colunasDe.get(t) ?? []) {
        if (NUNCA_APARECE.has(c) || ehCampoOculto(c)) continue;
        expect(campoLabel(c), `${t}.${c}`).toMatch(/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^_]*$/);
      }
    }
  });

  it("as colunas que são id de pessoa, carimbo ou id sem nome ficam escondidas; `id` nunca é escondido por aqui (o banco o tira)", () => {
    for (const c of ["autor_id", "criado_por", "enviado_por", "atualizado_por", "criado_em", "atualizado_em", "subcolecao_id", "tenant_id", "rev"]) expect(ehCampoOculto(c), c).toBe(true);
    expect(ehCampoOculto("id")).toBe(false);
  });
});

// Os valores que o banco grava em minúsculas e sem acento (o CHECK das tabelas `mural_*`: grupo da vaga, cor do adesivo, fonte do título) saem com o nome que a TELA mostra. Valor que a lista não conhece passa como veio.
describe("Auditoria × Mural — valores crus com o texto da tela (grupo, cor do adesivo, fonte do título)", () => {
  const lerLinhas = (dados: Dados) => paresDaLinha({ dados }, { nomes: {}, fuso: "America/Sao_Paulo" }).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);
  const troca = (de: unknown, para: unknown) => ({ tipo: "troca" as const, de, para });

  it("grupo da vaga: 'novidade' → 'Novidade', 'repeticao' → 'Repetição' (com acento), nos dois lados da troca e na ficha da vaga excluída", () => {
    expect(valLegivel("grupo", "novidade", {})).toBe("Novidade");
    expect(valLegivel("grupo", "repeticao", {})).toBe("Repetição");
    expect(lerLinhas({ grupo: troca("repeticao", null) })).toEqual(["Grupo: Repetição → —"]);
    expect(lerLinhas({ grupo: troca("novidade", "repeticao") })).toEqual(["Grupo: Novidade → Repetição"]);
  });

  it("cor do adesivo: o nome do botão de cor da tela, e a aparência mostra o nome da fonte da janela", () => {
    expect(valLegivel("cor", "amarelo", {})).toBe("Amarelo");
    expect(lerLinhas({ cor: troca("rosa", "laranja") })).toEqual(["Cor: Rosa → Laranja"]);
    expect(valLegivel("fonte_titulo", "caveat", {})).toBe("Caveat");
    expect(valLegivel("fonte_titulo", "dm_serif", {})).toBe("DM Serif Display");
    expect(valLegivel("fonte_titulo", "playfair", {})).toBe("Playfair Display");
    const aparencia = lerLinhas({ alvo: valor("faixa"), de: valor({ fonte_titulo: "cormorant", tamanho_titulo: "M" }), para: valor({ fonte_titulo: "bebas", tamanho_titulo: "G" }) });
    expect(aparencia).toContain("Fonte do título: Cormorant Garamond → Bebas Neue");
    expect(aparencia).toContain("Tamanho do título: M → G"); // o tamanho já é P/M/G/GG nas duas pontas: não muda
  });

  it("valor que a lista não conhece passa como veio (outra maiúscula, texto novo, vazio, número); o vazio segue '—'", () => {
    expect(valLegivel("cor", "Amarelo", {})).toBe("Amarelo");
    expect(valLegivel("cor", "turquesa", {})).toBe("turquesa");
    expect(valLegivel("grupo", "outro", {})).toBe("outro");
    expect(valLegivel("fonte_titulo", "comic", {})).toBe("comic");
    expect(valLegivel("cor", 3, {})).toBe("3");
    expect(valLegivel("cor", null, {})).toBe("—");
    expect(valLegivel("grupo", "", {})).toBe("—");
  });

  it("nome que existe em todo objeto ('constructor', 'toString', '__proto__') não vira função nem lixo", () => {
    for (const campo of ["grupo", "cor", "fonte_titulo"]) for (const v of ["constructor", "toString", "__proto__", "hasOwnProperty"]) expect(valLegivel(campo, v, {}), `${campo}=${v}`).toBe(v);
  });

  it("só as 3 chaves mudam: o mesmo texto em outra chave segue cru (cor_id, status, tamanho_titulo, nome)", () => {
    for (const campo of ["status", "nome", "tamanho_titulo", "cor_fundo", "texto", "semana"]) {
      expect(valLegivel(campo, "amarelo", {}), campo).toBe("amarelo");
      expect(valLegivel(campo, "repeticao", {}), campo).toBe("repeticao");
      expect(valLegivel(campo, "caveat", {}), campo).toBe("caveat");
    }
  });

  // Anti-drift: as listas do CHECK nas migrations do Mural são as que a Auditoria sabe traduzir (valor novo no banco sem texto aqui faz o teste cair).
  describe("anti-drift dos valores", () => {
    const PASTA = "supabase/migrations";
    const arquivos = readdirSync(PASTA).filter((n) => /^20261231(94|95|96|97|98|99)/.test(n) && n.endsWith(".sql") && /mural/.test(n));
    const semComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");
    const possiveis = new Map<string, Set<string>>();
    for (const n of arquivos) {
      for (const m of semComentarios(readFileSync(`${PASTA}/${n}`, "utf8")).matchAll(/CHECK\s*\(\s*(grupo|cor|fonte_titulo)\s+IN\s*\(([^)]*)\)\s*\)/g)) {
        const conj = possiveis.get(m[1]) ?? new Set<string>();
        for (const v of m[2].matchAll(/'([^']*)'/g)) conj.add(v[1]);
        possiveis.set(m[1], conj);
      }
    }

    it("acha as listas do CHECK nas migrations: grupo 2, cor 5, fonte_titulo 8 (se a leitura falhar, este teste cai antes dos outros)", () => {
      expect(arquivos.length).toBeGreaterThanOrEqual(5);
      expect([...(possiveis.get("grupo") ?? [])].sort()).toEqual(["novidade", "repeticao"]);
      expect([...(possiveis.get("cor") ?? [])].sort()).toEqual(["amarelo", "azul", "laranja", "rosa", "verde"]);
      expect(possiveis.get("fonte_titulo")?.size).toBe(8);
    });

    it("todo valor que o banco aceita sai com o nome que a tela mostra (maiúscula, e diferente do cru)", () => {
      for (const v of possiveis.get("grupo") ?? []) {
        const nome = valLegivel("grupo", v, {});
        expect(nome, `grupo ${v}`).not.toBe(v);
        expect(nome, `grupo ${v}`).toMatch(/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/);
      }
      for (const v of possiveis.get("cor") ?? []) expect(valLegivel("cor", v, {}), `cor ${v}`).toBe(MURAL_ADESIVO_COR[v as keyof typeof MURAL_ADESIVO_COR].nome);
      for (const v of possiveis.get("fonte_titulo") ?? []) {
        const fonte = FONTES_TITULO.find((f) => f.chave === v);
        expect(fonte, `fonte_titulo ${v} sem fonte na janela de Aparência`).toBeDefined();
        expect(valLegivel("fonte_titulo", v, {}), `fonte_titulo ${v}`).toBe(fonte!.nome);
      }
    });

    it("o código e o banco falam das mesmas listas: as cores e as fontes da tela são exatamente as do CHECK", () => {
      expect([...CORES_ADESIVO].sort()).toEqual([...(possiveis.get("cor") ?? [])].sort());
      expect(Object.keys(MURAL_ADESIVO_COR).sort()).toEqual([...(possiveis.get("cor") ?? [])].sort());
      expect(FONTES_TITULO.map((f) => f.chave).sort()).toEqual([...(possiveis.get("fonte_titulo") ?? [])].sort());
    });

    it("o grupo da vaga sai com o mesmo texto que a tela escreve ('Repetição' / 'Novidade' em `vagas.ts`)", () => {
      expect(readFileSync("src/lib/mural/vagas.ts", "utf8")).toMatch(/grupoNome: vaga\.grupo === "repeticao" \? "Repetição" : "Novidade"/);
    });
  });
});
