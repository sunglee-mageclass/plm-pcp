// Unit PURO — filtros do Histórico do produto (T12 do lote 61): `src/lib/historico-filtros.ts`.
// Sem React, sem Supabase: só a lista de eventos que a RPC `historico_modelo` devolve + o estado local dos filtros do Sheet.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CAMPO_LABEL } from "@/lib/audit-legivel";
import {
  CAMPOS_CUSTO_DERIVADOS, FILTROS_HISTORICO_VAZIOS, camposVisiveis, ehRecalculoAutomatico, filtrarHistorico, pessoaDoEvento, pessoasDe, quemDoEvento, secaoDoEvento, secoesDe,
  type FiltrosHistorico,
} from "@/lib/historico-filtros";
import type { EventoHistorico } from "@/hooks/useHistoricoModelo";

const FUSO = "America/Sao_Paulo";

/** Evento de auditoria (diff por campo). */
function audit(over: Partial<EventoHistorico> & { campos?: string[] } = {}): EventoHistorico {
  const { campos, ...resto } = over;
  const dados = Object.fromEntries((campos ?? ["nome"]).map((k) => [k, { de: 1, para: 2 }]));
  return { tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Ana", quando: "2026-03-12T15:00:00Z", dados, ...resto };
}
/** Evento de etapa do kanban. */
function etapa(over: Partial<EventoHistorico> & { origem?: string; status?: string } = {}): EventoHistorico {
  const { origem = "manual", status = "em_pilotagem", ...resto } = over;
  return { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-12T15:00:00Z", dados: { status, origem }, ...resto };
}
const filtros = (o: Partial<FiltrosHistorico>): FiltrosHistorico => ({ ...FILTROS_HISTORICO_VAZIOS, ...o });

describe("FILTROS_HISTORICO_VAZIOS", () => {
  it("nada filtrado e o interruptor de recálculos DESLIGADO (nada some sem o dono pedir)", () => {
    expect(FILTROS_HISTORICO_VAZIOS).toEqual({ pessoas: [], tipo: "todos", secoes: [], de: "", ate: "", ocultarRecalculos: false });
  });
});

describe("quemDoEvento / camposVisiveis (moram na lib; o Sheet os re-exporta)", () => {
  it("etapa MANUAL com quem = o nome; etapa de outra origem com quem = 'Automático — disparado por X'", () => {
    expect(quemDoEvento(etapa({ quem: "Ianni", origem: "manual" }))).toBe("Ianni");
    expect(quemDoEvento(etapa({ quem: "Ianni", origem: "auto" }))).toBe("Automático — disparado por Ianni");
    expect(quemDoEvento(etapa({ quem: "Ianni", origem: "config" }))).toBe("Automático — disparado por Ianni");
    expect(quemDoEvento(etapa({ quem: "Ianni", origem: "restauracao" }))).toBe("Automático — disparado por Ianni");
  });
  it("etapa com quem e SEM origem gravada = o nome (nada de 'Automático' inventado)", () => {
    expect(quemDoEvento({ ...etapa({ quem: "Ianni" }), dados: { status: "x" } })).toBe("Ianni");
    expect(quemDoEvento({ ...etapa({ quem: "Ianni" }), dados: null })).toBe("Ianni");
  });
  it("etapa SEM quem = o texto de hoje (origem); auditoria = quem ou 'Sistema'", () => {
    expect(quemDoEvento(etapa({ quem: null, origem: "manual" }))).toBe("Manual");
    expect(quemDoEvento(etapa({ quem: null, origem: "auto" }))).toBe("Sistema (automático)");
    expect(quemDoEvento(etapa({ quem: null, origem: "config" }))).toBe("Sistema (configuração da loja)");
    expect(quemDoEvento(etapa({ quem: null, origem: "nova" }))).toBe("Sistema");
    expect(quemDoEvento(audit({ quem: "Ana" }))).toBe("Ana");
    expect(quemDoEvento(audit({ quem: null }))).toBe("Sistema");
  });
  it("camposVisiveis: tira o ruído técnico; etapa e dados nulos não têm diff", () => {
    expect(camposVisiveis(audit({ campos: ["nome", "rev", "updated_at", "tenant_id"] })).map(([k]) => k)).toEqual(["nome"]);
    expect(camposVisiveis(etapa())).toEqual([]);
    expect(camposVisiveis({ ...audit(), dados: null })).toEqual([]);
  });
});

describe("pessoaDoEvento (a PESSOA do filtro = o NOME; o texto exibido na linha segue sendo o de quemDoEvento)", () => {
  it("etapa com `quem`: é o nome em QUALQUER origem — 'Automático — disparado por Ianni' é a mesma pessoa 'Ianni'", () => {
    for (const origem of ["manual", "auto", "config", "restauracao"]) {
      expect(pessoaDoEvento(etapa({ quem: "Ianni", origem })), origem).toBe("Ianni");
    }
    expect(quemDoEvento(etapa({ quem: "Ianni", origem: "auto" }))).toBe("Automático — disparado por Ianni"); // o TEXTO da linha não muda
    expect(pessoaDoEvento({ ...etapa({ quem: "Ianni" }), dados: null })).toBe("Ianni");
  });
  it("auditoria: o nome; sem usuário = 'Sistema'", () => {
    expect(pessoaDoEvento(audit({ quem: "Ana" }))).toBe("Ana");
    expect(pessoaDoEvento(audit({ quem: null }))).toBe("Sistema");
  });
  it("etapa SEM `quem` (movimento antigo ou de servidor): não há pessoa — fica o texto da origem, como em quemDoEvento", () => {
    expect(pessoaDoEvento(etapa({ quem: null, origem: "manual" }))).toBe("Manual");
    expect(pessoaDoEvento(etapa({ quem: null, origem: "auto" }))).toBe("Sistema (automático)");
    expect(pessoaDoEvento(etapa({ quem: null, origem: "nova" }))).toBe("Sistema");
  });
});

describe("ehRecalculoAutomatico", () => {
  it("auditoria cujos campos VISÍVEIS são todos custo_* → true (inclui custo_terceirizados_aprovado)", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto"] }))).toBe(true);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_tecido_total", "custo_forro_total", "custo_entretela_total", "custo_aviamento_total"] }))).toBe(true);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_terceirizados_aprovado"] }))).toBe(true);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_terceirizados_previsto", "custo_peca_previsto"] }))).toBe(true);
  });
  it("o ruído oculto (rev, updated_at, tenant_id) não conta: custo_* + ruído continua sendo recálculo", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto", "rev", "updated_at", "tenant_id"] }))).toBe(true);
  });
  it("custo_* + OUTRO campo visível (ex.: nome) → false: o dono mexeu em algo", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto", "nome"] }))).toBe(false);
    expect(ehRecalculoAutomatico(audit({ campos: ["nome"] }))).toBe(false);
  });
  it("LISTA FIXA dos derivados pelo sistema (não prefixo): `custo_simulado` (a Tabela de Preço, DIGITADA pela pessoa) NÃO é recálculo; `custo_tecido_total` é", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_simulado"] }))).toBe(false);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_tecido_total"] }))).toBe(true);
    // custo_simulado + um derivado = a pessoa mexeu em algo → fica
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto", "custo_simulado"] }))).toBe(false);
    // um `custo_*` que não está na lista (campo novo, digitado ou desconhecido) NÃO some sem o dono pedir
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_inventado"] }))).toBe(false);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto", "custo_inventado"] }))).toBe(false);
  });
  it("cada um dos 7 derivados, sozinho, é recálculo", () => {
    expect([...CAMPOS_CUSTO_DERIVADOS].sort()).toEqual([
      "custo_aviamento_total", "custo_entretela_total", "custo_forro_total", "custo_peca_previsto", "custo_tecido_total",
      "custo_terceirizados_aprovado", "custo_terceirizados_previsto",
    ]);
    for (const k of CAMPOS_CUSTO_DERIVADOS) expect(ehRecalculoAutomatico(audit({ campos: [k] })), k).toBe(true);
  });
  it("'custos_adicionais' (campo digitado pelo dono) NÃO é recálculo", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["custos_adicionais"] }))).toBe(false);
    expect(ehRecalculoAutomatico(audit({ campos: ["custo_peca_previsto", "custos_adicionais"] }))).toBe(false);
  });
  describe("anti-drift da lista de derivados", () => {
    it("todo derivado tem rótulo PT (aparece no histórico) e `custo_simulado` (digitado) fica FORA da lista", () => {
      for (const k of CAMPOS_CUSTO_DERIVADOS) expect(CAMPO_LABEL[k], k).toBeTruthy();
      expect(CAMPOS_CUSTO_DERIVADOS.has("custo_simulado")).toBe(false);
    });
    it("os 5 totais que o gatilho `trg_modelo_custo_derivado` PROTEGE no banco (a pessoa não consegue gravá-los) estão na lista", () => {
      const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261019300000_custo_previsto_servidor.sql"), "utf8");
      const quando = sql.match(/CREATE TRIGGER trg_modelo_custo_derivado[^']*?WHEN \((.*?)\) EXECUTE FUNCTION/s)?.[1] ?? "";
      const colunas = [...quando.matchAll(/old\.(custo_[a-z_]+)/g)].map((m) => m[1]);
      expect(colunas.length, "colunas do WHEN do gatilho").toBe(5);
      for (const c of colunas) expect(CAMPOS_CUSTO_DERIVADOS.has(c), c).toBe(true);
    });
  });
  it("sem NENHUM campo visível (só ruído, dados vazios ou nulos) → false (precisa de ≥ 1)", () => {
    expect(ehRecalculoAutomatico(audit({ campos: ["rev", "updated_at"] }))).toBe(false);
    expect(ehRecalculoAutomatico(audit({ campos: [] }))).toBe(false);
    expect(ehRecalculoAutomatico({ ...audit(), dados: null })).toBe(false);
  });
  it("etapa do kanban → false, mesmo que a RPC mande chaves de custo no dados", () => {
    expect(ehRecalculoAutomatico(etapa())).toBe(false);
    expect(ehRecalculoAutomatico({ ...etapa(), dados: { custo_peca_previsto: { de: 1, para: 2 } } as never })).toBe(false);
  });
});

describe("filtrarHistorico", () => {
  const ianniManual = etapa({ quem: "Ianni", origem: "manual", quando: "2026-03-10T15:00:00Z" });
  const ianniAuto = etapa({ quem: "Ianni", origem: "auto", quando: "2026-03-11T15:00:00Z" });
  const laraTecido = audit({ quem: "Lara", entidade: "Tecidos", campos: ["Tecido 1 · consumo"], quando: "2026-03-12T15:00:00Z" });
  const anaCusto = audit({ quem: "Ana", entidade: "Modelo", campos: ["custo_peca_previsto", "custo_tecido_total"], quando: "2026-03-13T15:00:00Z" });
  const anaNome = audit({ quem: "Ana", entidade: "Modelo", campos: ["nome", "custo_peca_previsto"], quando: "2026-03-14T15:00:00Z" });
  const sistema = audit({ quem: null, entidade: "Grade", campos: ["quantidade"], quando: "2026-03-15T15:00:00Z" });
  const TODOS = [sistema, anaNome, anaCusto, laraTecido, ianniAuto, ianniManual]; // já na ordem DESC da RPC

  it("sem filtro nenhum devolve TUDO, na mesma ordem e com os mesmos objetos", () => {
    const r = filtrarHistorico(TODOS, FILTROS_HISTORICO_VAZIOS, FUSO);
    expect(r).toEqual(TODOS);
    r.forEach((e, i) => expect(e).toBe(TODOS[i]));
  });

  it("não muta a lista de entrada", () => {
    const antes = [...TODOS];
    filtrarHistorico(TODOS, filtros({ pessoas: ["Ana"], ocultarRecalculos: true }), FUSO);
    expect(TODOS).toEqual(antes);
  });

  it("pessoa = o NOME: 'Ianni' pega os movimentos manuais E os automáticos disparados por ela; auditoria sem usuário = 'Sistema'", () => {
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Ana"] }), FUSO)).toEqual([anaNome, anaCusto]);
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Ianni"] }), FUSO)).toEqual([ianniAuto, ianniManual]);
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Sistema"] }), FUSO)).toEqual([sistema]);
    // o texto "Automático — disparado por …" é só exibição: não é uma pessoa, escolhê-lo não casa com nada
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Automático — disparado por Ianni"] }), FUSO)).toEqual([]);
  });
  it("pessoa multi: a união (OU) das marcadas", () => {
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Lara", "Ianni"] }), FUSO)).toEqual([laraTecido, ianniAuto, ianniManual]);
  });

  it("seção: compara com `entidade` (multi = OU); a etapa é a seção 'Etapa'", () => {
    expect(filtrarHistorico(TODOS, filtros({ secoes: ["Tecidos"] }), FUSO)).toEqual([laraTecido]);
    expect(filtrarHistorico(TODOS, filtros({ secoes: ["Grade", "Tecidos"] }), FUSO)).toEqual([sistema, laraTecido]);
    expect(filtrarHistorico(TODOS, filtros({ secoes: ["Etapa"] }), FUSO)).toEqual([ianniAuto, ianniManual]);
  });

  it("tipo: 'etapa' = só movimentos do kanban; 'edicao' = só auditoria (todas as ações); 'todos' = tudo", () => {
    expect(filtrarHistorico(TODOS, filtros({ tipo: "etapa" }), FUSO)).toEqual([ianniAuto, ianniManual]);
    expect(filtrarHistorico(TODOS, filtros({ tipo: "edicao" }), FUSO)).toEqual([sistema, anaNome, anaCusto, laraTecido]);
    expect(filtrarHistorico(TODOS, filtros({ tipo: "todos" }), FUSO)).toEqual(TODOS);
    const criou = audit({ acao: "criar" });
    const excluiu = audit({ acao: "excluir" });
    expect(filtrarHistorico([criou, excluiu, ianniManual], filtros({ tipo: "edicao" }), FUSO)).toEqual([criou, excluiu]);
  });

  it("ocultarRecalculos: some SÓ o evento em que só mudou custo_*; custo_* + nome fica; desligado mostra tudo", () => {
    const r = filtrarHistorico(TODOS, filtros({ ocultarRecalculos: true }), FUSO);
    expect(r).toEqual([sistema, anaNome, laraTecido, ianniAuto, ianniManual]);
    expect(filtrarHistorico(TODOS, filtros({ ocultarRecalculos: false }), FUSO)).toContain(anaCusto);
  });

  it("filtros se combinam em E (pessoa + recálculo + seção)", () => {
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Ana"], ocultarRecalculos: true }), FUSO)).toEqual([anaNome]);
    expect(filtrarHistorico(TODOS, filtros({ pessoas: ["Ana"], secoes: ["Grade"] }), FUSO)).toEqual([]);
    expect(filtrarHistorico(TODOS, filtros({ tipo: "edicao", pessoas: ["Ana", "Lara"], ocultarRecalculos: true }), FUSO)).toEqual([anaNome, laraTecido]);
  });

  describe("período: pelo DIA no fuso da loja, inclusivo", () => {
    // 2026-03-13T02:30Z = 12/03 23:30 em São Paulo (UTC−3): o dia da LOJA é 12, o do relógio UTC é 13.
    const tardeDe12 = audit({ quem: "Ana", quando: "2026-03-13T02:30:00Z" });
    // 2026-03-12T02:30Z = 11/03 23:30 em São Paulo.
    const noiteDe11 = audit({ quem: "Ana", quando: "2026-03-12T02:30:00Z" });
    // 2026-03-12T03:00Z = 12/03 00:00 em São Paulo (1º instante do dia 12).
    const inicioDe12 = audit({ quem: "Ana", quando: "2026-03-12T03:00:00Z" });
    const lista = [tardeDe12, inicioDe12, noiteDe11];

    it("`ate` cobre o dia INTEIRO da loja (23:30 locais do dia 12 entram em ate = 12)", () => {
      expect(filtrarHistorico(lista, filtros({ ate: "2026-03-12" }), FUSO)).toEqual([tardeDe12, inicioDe12, noiteDe11]);
      expect(filtrarHistorico(lista, filtros({ ate: "2026-03-11" }), FUSO)).toEqual([noiteDe11]);
    });
    it("`de` começa no 1º instante do dia da loja (00:00 local do dia 12 entra; 23:30 do dia 11 não)", () => {
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-12" }), FUSO)).toEqual([tardeDe12, inicioDe12]);
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-13" }), FUSO)).toEqual([]);
    });
    it("de = ate = um dia só: pega só aquele dia da loja", () => {
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-12", ate: "2026-03-12" }), FUSO)).toEqual([tardeDe12, inicioDe12]);
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-11", ate: "2026-03-11" }), FUSO)).toEqual([noiteDe11]);
    });
    it("o fuso importa: no UTC o mesmo instante cai em outro dia", () => {
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-13", ate: "2026-03-13" }), "UTC")).toEqual([tardeDe12]);
    });
    it("período invertido (de > ate) não devolve nada", () => {
      expect(filtrarHistorico(lista, filtros({ de: "2026-03-14", ate: "2026-03-10" }), FUSO)).toEqual([]);
    });
    it("evento com data ilegível: some só quando há período; sem período fica", () => {
      const semData = audit({ quando: "lixo" });
      expect(filtrarHistorico([semData], FILTROS_HISTORICO_VAZIOS, FUSO)).toEqual([semData]);
      expect(filtrarHistorico([semData], filtros({ de: "2026-01-01" }), FUSO)).toEqual([]);
      expect(filtrarHistorico([semData], filtros({ ate: "2026-12-31" }), FUSO)).toEqual([]);
    });
    it("valor de data que não é yyyy-MM-dd (digitação pela metade) é ignorado, não esconde tudo", () => {
      expect(filtrarHistorico(lista, filtros({ de: "2026-03", ate: "x" }), FUSO)).toEqual(lista);
    });
  });
});

describe("pessoasDe / secoesDe", () => {
  const eventos = [
    audit({ quem: "Lara", entidade: "Tecidos" }),
    etapa({ quem: "Ianni", origem: "manual" }),
    etapa({ quem: "Ianni", origem: "auto" }),
    audit({ quem: "Ana", entidade: "Modelo" }),
    audit({ quem: "Lara", entidade: "Modelo" }),
    audit({ quem: null, entidade: "Grade" }),
    etapa({ quem: null, origem: "auto" }),
  ];
  it("pessoasDe: os NOMES distintos (a mesma pessoa vira UMA opção, manual ou automático), em ordem alfabética (pt-BR)", () => {
    expect(pessoasDe(eventos)).toEqual(["Ana", "Ianni", "Lara", "Sistema", "Sistema (automático)"]);
    expect(pessoasDe(eventos)).not.toContain("Automático — disparado por Ianni");
  });
  it("secoesDe: `entidade` distintas, em ordem alfabética (pt-BR)", () => {
    expect(secoesDe(eventos)).toEqual(["Etapa", "Grade", "Modelo", "Tecidos"]);
  });
  it("lista vazia → listas vazias; acento não quebra a ordem", () => {
    expect(pessoasDe([])).toEqual([]);
    expect(secoesDe([])).toEqual([]);
    expect(secoesDe([audit({ entidade: "Mão de obra" }), audit({ entidade: "CAD" }), audit({ entidade: "Aviamentos" })])).toEqual(["Aviamentos", "CAD", "Mão de obra"]);
  });
});

// ── Mural, rodada 4: as ações do Mural chegam ao Histórico todas como entidade "Mural" (a RPC não manda a tabela nem a descrição); o pedido de troca e as decisões dele se reconhecem pelas chaves do `dados`.
describe("secaoDoEvento — o pedido de troca do Mural ganha o nome; o resto do Mural e das outras seções não muda", () => {
  const retrato = { Coleção: "SUMMER 27", Lançamento: "1" };
  const mural = (dados: EventoHistorico["dados"], over: Partial<EventoHistorico> = {}): EventoHistorico => ({ tipo: "audit", entidade: "Mural", acao: "editar", quem: "Ana", quando: "2026-03-12T15:00:00Z", dados, ...over });
  // as formas REAIS das linhas da troca (cópia local) e do card criado pela vaga (migrations 940000 e 960000..980000)
  const PEDIDO = mural({ de: retrato, para: { ...retrato, Lançamento: "2" }, motivo: "atraso" } as never);
  const DECISAO = mural({ de: retrato, para: retrato, mesma_pessoa: true, pedido_por_nome: "Ana", decidido_por_nome: "Bia", motivo_decisao: "ok" } as never);
  const CONFIRMAR = mural({ pedido_id: "p1", status: "aprovado", mesma_pessoa: true } as never);
  const CARD_DA_VAGA = mural({ Coleção: { de: null, para: "SUMMER 27" }, Tecido: { de: null, para: "Linho" }, Lançamento: { de: null, para: "1" } } as never, { acao: "criar" });
  const REPETICAO = mural({ Coleção: { de: null, para: "SUMMER 27" }, Versão: { de: null, para: 2 } } as never, { acao: "criar" });

  it("pedido, decisão e confirmação do resultado viram 'Pedido de troca de lançamento'", () => {
    for (const e of [PEDIDO, DECISAO, CONFIRMAR]) expect(secaoDoEvento(e)).toBe("Pedido de troca de lançamento");
  });
  it("o card e a repetição criados pela vaga seguem 'Mural'; Mural sem dados também", () => {
    expect(secaoDoEvento(CARD_DA_VAGA)).toBe("Mural");
    expect(secaoDoEvento(REPETICAO)).toBe("Mural");
    expect(secaoDoEvento(mural(null))).toBe("Mural");
    expect(secaoDoEvento(mural({} as never))).toBe("Mural");
  });
  it("só vale para a entidade 'Mural' de auditoria: outra seção com chaves `de`/`para` e a etapa do kanban não mudam", () => {
    expect(secaoDoEvento(audit({ entidade: "Modelo", dados: { de: 1, para: 2 } as never }))).toBe("Modelo");
    expect(secaoDoEvento(etapa())).toBe("Etapa");
    expect(secaoDoEvento(etapa({ entidade: "Mural", dados: { de: 1, para: 2 } as never }))).toBe("Mural");
  });
  it("o filtro 'Seção' e as opções usam o mesmo nome do cabeçalho (nunca o filtro 'Mural' pegando a troca sem o cabeçalho dizer isso)", () => {
    const todos = [PEDIDO, CARD_DA_VAGA, audit({ entidade: "Tecidos" })];
    expect(secoesDe(todos)).toEqual(["Mural", "Pedido de troca de lançamento", "Tecidos"]);
    expect(filtrarHistorico(todos, filtros({ secoes: ["Pedido de troca de lançamento"] }), FUSO)).toEqual([PEDIDO]);
    expect(filtrarHistorico(todos, filtros({ secoes: ["Mural"] }), FUSO)).toEqual([CARD_DA_VAGA]);
  });
});
