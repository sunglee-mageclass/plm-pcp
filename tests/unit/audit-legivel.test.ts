import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ACAO_META,
  CAMPO_LABEL,
  CAMPOS_FK,
  CAMPOS_FOTO,
  CAMPOS_OCULTOS,
  CAMPOS_OCULTOS_SO_NA_EXIBICAO,
  campoLabel,
  coletarPares,
  ehCampoOculto,
  fmtDataHoraFuso,
  valLegivel,
} from "@/lib/audit-legivel";
import { paresDaLinha } from "@/lib/auditoria/agrupar";
import type { DadoAuditoria } from "@/lib/auditoria/leitor";
import { camposVisiveis } from "@/lib/historico-filtros";
import type { EventoHistorico } from "@/hooks/useHistoricoModelo";

const ID_A = "301cb509-1111-4222-8333-444455556666";
const ID_B = "9f8e7d6c-aaaa-4bbb-8ccc-ddddeeeeffff";
const ID_DESCONHECIDO = "00000000-0000-4000-8000-000000000000";
const nomes = { [ID_A]: "Maria Estilista", [ID_B]: "Linha Verão" };

describe("valLegivel", () => {
  it("UUID de campo FK conhecido vira o nome do mapa", () => {
    expect(valLegivel("estilista_id", ID_A, nomes)).toBe("Maria Estilista");
  });

  it("UUID de campo FK desconhecido vira (removido)", () => {
    expect(valLegivel("estilista_id", ID_DESCONHECIDO, nomes)).toBe("(removido)");
  });

  it("UUID em campo que NÃO é FK segue cru", () => {
    expect(valLegivel("observacoes", ID_A, nomes)).toBe(ID_A);
  });

  it("campo de foto mostra o marcador, nunca o path", () => {
    expect(valLegivel("foto_url", "tenant/abc/foto.jpg", nomes)).toBe("📷 Arquivo");
    expect(valLegivel("fotos_modelo", ["a.jpg", "b.jpg"], nomes)).toBe("📷 2 arquivo(s)");
    expect(valLegivel("fotos_modelo", [], nomes)).toBe("—");
  });

  it("array de FK resolve item a item (conhecido, desconhecido, não-UUID)", () => {
    expect(valLegivel("tecidos_planejados", [ID_A, ID_DESCONHECIDO, "texto"], nomes)).toBe(
      "Maria Estilista, (removido), texto",
    );
  });

  it("array comum vira contagem; array vazio vira traço", () => {
    expect(valLegivel("itens", [1, 2, 3], nomes)).toBe("3 item(s)");
    expect(valLegivel("itens", [], nomes)).toBe("—");
  });

  it("objeto vira contagem de chaves; objeto vazio vira traço", () => {
    expect(valLegivel("grade", { P: 1, M: 2 }, nomes)).toBe("2 item(s)");
    expect(valLegivel("grade", {}, nomes)).toBe("—");
  });

  it("null, undefined e string vazia viram traço", () => {
    expect(valLegivel("nome", null, nomes)).toBe("—");
    expect(valLegivel("nome", undefined, nomes)).toBe("—");
    expect(valLegivel("nome", "", nomes)).toBe("—");
    expect(valLegivel("foto_url", null, nomes)).toBe("—");
  });

  it("escalares comuns viram texto", () => {
    expect(valLegivel("quantidade", 12, nomes)).toBe("12");
    expect(valLegivel("ativo", false, nomes)).toBe("false");
    expect(valLegivel("nome", "Vestido", nomes)).toBe("Vestido");
  });
});

describe("campoLabel", () => {
  it("campo mapeado devolve o rótulo PT", () => {
    expect(campoLabel("preco_venda")).toBe("Preço de venda");
    expect(campoLabel("categoria_principal_id")).toBe("Categoria");
    expect(campoLabel("foto_url")).toBe("Foto");
  });

  it("campo não mapeado cai no fallback (tira _id, _ vira espaço, capitaliza)", () => {
    expect(campoLabel("estilista_id")).toBe("Estilista");
    expect(campoLabel("data_piloto_1")).toBe("Data piloto 1");
  });

  it("todo rótulo do mapa tem retorno igual ao do mapa", () => {
    for (const [k, v] of Object.entries(CAMPO_LABEL)) expect(campoLabel(k)).toBe(v);
  });
});

describe("coletarPares", () => {
  it("extrai {campo,id} de campos FK (escalar e dentro de array, de e para)", () => {
    const pares = coletarPares({
      estilista_id: { de: null, para: ID_A },
      tecidos_planejados: { de: [ID_A], para: [ID_A, ID_B] },
    });
    expect(pares).toEqual([
      { campo: "estilista_id", id: ID_A },
      { campo: "tecidos_planejados", id: ID_A },
      { campo: "tecidos_planejados", id: ID_A },
      { campo: "tecidos_planejados", id: ID_B },
    ]);
  });

  it("dados sem campo FK devolvem vazio", () => {
    expect(coletarPares({ nome: { de: "A", para: "B" }, quantidade: { de: 1, para: 2 } })).toEqual([]);
  });

  it("campo FK com valor não-UUID ou nulo é ignorado", () => {
    expect(
      coletarPares({
        estilista_id: { de: null, para: "nao-e-uuid" },
        cor_id: { de: undefined, para: 42 },
      }),
    ).toEqual([]);
  });

  it("UUID em campo que não é FK não é coletado", () => {
    expect(coletarPares({ observacoes: { de: ID_A, para: ID_B } })).toEqual([]);
  });
});

describe("constantes e campo oculto", () => {
  it("ehCampoOculto: ruído técnico e *_at somem; resto aparece", () => {
    expect(ehCampoOculto("tenant_id")).toBe(true);
    expect(ehCampoOculto("rev")).toBe(true);
    expect(ehCampoOculto("ref_auto")).toBe(true);
    expect(ehCampoOculto("updated_at")).toBe(true);
    expect(ehCampoOculto("nome")).toBe(false);
  });

  // T12 (lote 61): o `*_at` que tem rótulo em CAMPO_LABEL é campo de NEGÓCIO e aparece; os `*_at` técnicos SEM rótulo seguem ocultos.
  it("ehCampoOculto: `*_at` COM rótulo em CAMPO_LABEL aparece (ordem_criacao_enviada_at); `*_at` sem rótulo continua oculto", () => {
    expect(ehCampoOculto("ordem_criacao_enviada_at")).toBe(false);
    expect(ehCampoOculto("created_at")).toBe(true);
    expect(ehCampoOculto("updated_at")).toBe(true);
    expect(ehCampoOculto("foo_at")).toBe(true);
    expect(ehCampoOculto("data_entrega_at")).toBe(true);
    // o ruído absoluto não depende de rótulo
    for (const k of ["tenant_id", "rev", "ref_auto"]) expect(ehCampoOculto(k), k).toBe(true);
  });

  // Campos obrigatórios (migration 995700): o gatilho `fn_audit` grava `obrig_criacao_ate` (timestamptz) e `obrig_criacao_por` (uuid) na ficha do "Criou" de `modelos`.
  // Marcador técnico escrito só pelo servidor: some da Auditoria e do Histórico do produto (que passam por `ehCampoOculto`); os outros campos do card seguem aparecendo.
  // Ficam FORA de `CAMPOS_OCULTOS` (espelho do `v_ruido` do SQL, com anti-drift): escondidos só na exibição.
  it("evento 'Criou' de `modelos` com o marcador de criação dos campos obrigatórios: as 2 colunas não aparecem, nem na Auditoria nem no Histórico do produto, e o resto sim", () => {
    const ficha: Record<string, unknown> = {
      nome: "Camisa Linho", ref: "R-100", obrig_criacao_ate: "2026-12-24T18:10:00+00:00", obrig_criacao_por: "301cb509-1111-4222-8333-444455556666", rev: 1, tenant_id: ID_B,
    };
    // As 2 colunas não são `*_at` nem estão no ruído do banco: só a lista de exibição as esconde
    expect(CAMPOS_OCULTOS.has("obrig_criacao_ate")).toBe(false);
    expect(CAMPOS_OCULTOS.has("obrig_criacao_por")).toBe(false);
    expect(CAMPOS_OCULTOS_SO_NA_EXIBICAO.has("obrig_criacao_ate")).toBe(true);
    expect(CAMPOS_OCULTOS_SO_NA_EXIBICAO.has("obrig_criacao_por")).toBe(true);
    expect(ehCampoOculto("obrig_criacao_ate")).toBe(true);
    expect(ehCampoOculto("obrig_criacao_por")).toBe(true);

    // Admin › Auditoria: a linha "Criou" traz cada coluna como valor solto
    const dadosAuditoria: Record<string, DadoAuditoria> = Object.fromEntries(Object.entries(ficha).map(([k, v]) => [k, { tipo: "valor" as const, valor: v }]));
    const pares = paresDaLinha({ dados: dadosAuditoria }, { nomes: { [ID_B]: "Loja Teste" }, fuso: "America/Sao_Paulo" });
    expect(pares.map((p) => p.campo)).toEqual(["nome", "ref"]);
    expect(pares.map((p) => p.rotulo).join("|")).not.toMatch(/Obrig/i);

    // Histórico do produto: o evento de auditoria do card, com o mesmo diff (de → para)
    const evento: EventoHistorico = {
      tipo: "audit", entidade: "Modelo", acao: "criar", quem: "Ana", quando: "2026-12-24T18:00:00Z",
      dados: Object.fromEntries(Object.entries(ficha).map(([k, v]) => [k, { de: null, para: v }])),
    };
    expect(camposVisiveis(evento).map(([k]) => k)).toEqual(["nome", "ref"]);
  });

  it("todo `*_at` que a tela mostra tem rótulo PT (nenhum campo visível cai no prettify cru por ser `_at`)", () => {
    for (const k of Object.keys(CAMPO_LABEL).filter((x) => /_at$/.test(x))) {
      expect(ehCampoOculto(k), k).toBe(false);
      expect(campoLabel(k)).toBe(CAMPO_LABEL[k]);
    }
    expect(Object.keys(CAMPO_LABEL).filter((x) => /_at$/.test(x))).toEqual(["ordem_criacao_enviada_at"]);
  });

  it("ACAO_META cobre as 4 ações com rótulo e tom", () => {
    expect(ACAO_META.criar).toEqual({ label: "Criou", tone: "success" });
    expect(ACAO_META.editar).toEqual({ label: "Editou", tone: "warning" });
    expect(ACAO_META.excluir).toEqual({ label: "Excluiu", tone: "danger" });
    expect(ACAO_META.resetar).toEqual({ label: "Resetou", tone: "danger" });
    // Delta da sobra (D4): a confirmação da sobra pela proporção — 1 linha de audit_log por cor (`_e1_audit_sobra`), achável por pessoa e período na Auditoria.
    expect(ACAO_META.confirmar_sobra).toEqual({ label: "Confirmou sobra", tone: "info" });
  });

  it("CAMPOS_FK e CAMPOS_FOTO são conjuntos não vazios e disjuntos", () => {
    expect(CAMPOS_FK.size).toBeGreaterThan(0);
    expect(CAMPOS_FOTO.size).toBeGreaterThan(0);
    for (const k of CAMPOS_FOTO) expect(CAMPOS_FK.has(k)).toBe(false);
  });
});

// Status/Lacrado/Molde (dez/2026) — o histórico do card mostra os nomes da TELA, não o valor cru gravado.
describe("auditoria legível — Status (4 opções), Lacrado e Molde", () => {
  it("campoLabel: status_planejamento = Status, lacrado = Lacrado (≠ 'Lançado', que é o `lancado` do kanban), molde = Molde", () => {
    expect(campoLabel("status_planejamento")).toBe("Status");
    expect(campoLabel("lacrado")).toBe("Lacrado");
    expect(campoLabel("molde")).toBe("Molde");
    expect(campoLabel("lancado")).toBe("Lançado");
  });
  it("valLegivel('status_planejamento'): o valor gravado vira o nome da tela (planejado = Em desenvolvimento)", () => {
    expect(valLegivel("status_planejamento", "planejado", {})).toBe("Em desenvolvimento");
    expect(valLegivel("status_planejamento", "aprovado", {})).toBe("Aprovado");
    expect(valLegivel("status_planejamento", "em_planejamento", {})).toBe("Em planejamento");
    expect(valLegivel("status_planejamento", "reprovado", {})).toBe("Reprovado");
    expect(valLegivel("status_planejamento", null, {})).toBe("—");
  });
  it("valLegivel('lacrado'): booleano vira Sim/Não (false NÃO some); os outros booleanos não mudam", () => {
    expect(valLegivel("lacrado", true, {})).toBe("Sim");
    expect(valLegivel("lacrado", false, {})).toBe("Não");
    expect(valLegivel("lacrado", null, {})).toBe("—");
    expect(valLegivel("ativo", true, {})).toBe("true");
    expect(valLegivel("ativo", false, {})).toBe("false");
  });
});

// T12 (lote 61): rótulos PT para o que o histórico mostra depois de "quem moveu" e do interruptor de recálculos.
describe("auditoria legível — Etapa (Desenvolvimento), custos recalculados e Ordem de Criação (T12)", () => {
  const ROTULOS: Record<string, string> = {
    status_desenvolvimento: "Etapa (Desenvolvimento)",
    custo_peca_previsto: "Custo previsto da peça",
    custo_tecido_total: "Custo de tecido",
    custo_forro_total: "Custo de forro",
    custo_entretela_total: "Custo de entretela",
    custo_aviamento_total: "Custo de aviamentos",
    custo_terceirizados_aprovado: "Mão de obra aprovada",
    custo_terceirizados_previsto: "Mão de obra prevista",
  };
  for (const [campo, rotulo] of Object.entries(ROTULOS)) {
    it(`campoLabel('${campo}') = '${rotulo}'`, () => {
      expect(CAMPO_LABEL[campo]).toBe(rotulo);
      expect(campoLabel(campo)).toBe(rotulo);
    });
  }
  it("campoLabel('ordem_criacao_enviada_at') = 'Ordem de Criação enviada em'", () => {
    expect(campoLabel("ordem_criacao_enviada_at")).toBe("Ordem de Criação enviada em");
  });
  it("os rótulos novos não mexem nos antigos (Status, Lacrado, Molde, Lançado)", () => {
    expect(campoLabel("status_planejamento")).toBe("Status");
    expect(campoLabel("lancado")).toBe("Lançado");
  });
});

// I1 da revisão final do lote 61: o `*_at` que passou a APARECER (rótulo em CAMPO_LABEL) e os booleanos de negócio saem legíveis — nunca ISO cru nem true/false.
describe("auditoria legível — data e hora no fuso da loja e Sim/Não (I1)", () => {
  const ISO = "2026-11-09T17:32:20.128+00:00";

  it("fmtDataHoraFuso: dd/mm/aaaa hh:mm no fuso pedido (17:32Z = 14:32 em São Paulo); texto que não é data = ''", () => {
    expect(fmtDataHoraFuso(ISO, "America/Sao_Paulo")).toBe("09/11/2026 14:32");
    expect(fmtDataHoraFuso(ISO, "UTC")).toBe("09/11/2026 17:32");
    expect(fmtDataHoraFuso(ISO, "America/Manaus")).toBe("09/11/2026 13:32");
    expect(fmtDataHoraFuso("2026-03-12T15:00:00Z", "America/Sao_Paulo")).toBe("12/03/2026 12:00");
    expect(fmtDataHoraFuso("lixo", "UTC")).toBe("");
  });

  it("fmtDataHoraFuso: sem fuso (ou fuso inválido) cai no fuso padrão da loja — nunca lança nem devolve o ISO", () => {
    expect(fmtDataHoraFuso(ISO)).toBe("09/11/2026 14:32");
    expect(fmtDataHoraFuso(ISO, "Isto/Nao_Existe")).toBe("09/11/2026 14:32");
  });

  it("valLegivel('ordem_criacao_enviada_at', ISO, …, fuso): data e hora no FUSO DA LOJA, não o ISO cru", () => {
    expect(valLegivel("ordem_criacao_enviada_at", ISO, {}, "America/Sao_Paulo")).toBe("09/11/2026 14:32");
    expect(valLegivel("ordem_criacao_enviada_at", ISO, {}, "UTC")).toBe("09/11/2026 17:32");
    expect(valLegivel("ordem_criacao_enviada_at", null, {}, "UTC")).toBe("—"); // de: null (1º envio)
    expect(valLegivel("ordem_criacao_enviada_at", "", {}, "UTC")).toBe("—");
  });

  it("valLegivel sem o 4º parâmetro (fuso) formata mesmo assim, no fuso padrão — comportamento seguro: NUNCA o ISO cru", () => {
    const t = valLegivel("ordem_criacao_enviada_at", ISO, {});
    expect(t).toBe("09/11/2026 14:32");
    expect(t).not.toMatch(/T17:32|\+00:00/);
  });

  it("valor `*_at` rotulado que não é data legível não some nem lança: sai o próprio texto", () => {
    expect(valLegivel("ordem_criacao_enviada_at", "ontem", {}, "UTC")).toBe("ontem");
  });

  it("`*_at` SEM rótulo (created_at, updated_at…) segue oculto na lista e, se alguém pedir o valor, não é tratado como data (só os de negócio rotulados)", () => {
    expect(ehCampoOculto("updated_at")).toBe(true);
    expect(ehCampoOculto("ordem_criacao_enviada_at")).toBe(false);
    expect(valLegivel("updated_at", ISO, {}, "UTC")).toBe(ISO);
  });

  it("custo_terceirizados_aprovado e ordem_criacao_enviada: booleano vira Sim/Não (false NÃO some), como `lacrado`; os outros booleanos não mudam", () => {
    expect(valLegivel("custo_terceirizados_aprovado", true, {})).toBe("Sim");
    expect(valLegivel("custo_terceirizados_aprovado", false, {})).toBe("Não");
    expect(valLegivel("ordem_criacao_enviada", true, {})).toBe("Sim");
    expect(valLegivel("ordem_criacao_enviada", false, {})).toBe("Não");
    expect(valLegivel("custo_terceirizados_aprovado", null, {})).toBe("—");
    expect(valLegivel("ativo", true, {})).toBe("true");
    expect(valLegivel("ativo", false, {})).toBe("false");
    expect(valLegivel("pago", false, {})).toBe("false");
  });

  // Task 8: a tela nova da Auditoria não chama `valLegivel` direto: o fuso da loja (`useStoreTimezone`) desce por AuditoriaTela → Grupo → Detalhe → `paresDaLinha(linha, { nomes, fuso })`,
  // e `paresDaLinha` (agrupar.ts) passa o MESMO `ctx.fuso` a todo `valLegivel`. A garantia é a mesma (nenhuma data sai no fuso do navegador), um nível abaixo.
  it("as 2 telas passam o fuso da loja ao valLegivel: o Histórico do card (`fuso`) e Admin › Auditoria (`useStoreTimezone` → `paresDaLinha`)", () => {
    const sheet = readFileSync("src/components/planejamento/HistoricoProdutoSheet.tsx", "utf8");
    const chamadas = (t: string) => t.match(/valLegivel\([^)]*\)/g) ?? [];
    expect(chamadas(sheet)).toHaveLength(3);
    expect(chamadas(sheet).every((c) => /,\s*fuso\)$/.test(c))).toBe(true);
    // Auditoria: o fuso nasce em useStoreTimezone, desce até o detalhe e `paresDaLinha` o repassa a TODA chamada de valLegivel
    const tela = readFileSync("src/components/auditoria/AuditoriaTela.tsx", "utf8");
    const grupo = readFileSync("src/components/auditoria/AuditoriaGrupo.tsx", "utf8");
    const detalhe = readFileSync("src/components/auditoria/AuditoriaDetalhe.tsx", "utf8");
    const agrupar = readFileSync("src/lib/auditoria/agrupar.ts", "utf8");
    expect(tela).toContain("useStoreTimezone");
    expect(tela).toMatch(/<AuditoriaGrupo [^>]*fuso=\{fuso\}/);
    expect(grupo).toMatch(/<AuditoriaDetalhe [^>]*fuso=\{fuso\}/);
    expect(detalhe).toContain("paresDaLinha(linha, { nomes, fuso })");
    expect(chamadas(agrupar)).toHaveLength(3);
    expect(chamadas(agrupar).every((c) => /,\s*ctx\.fuso\)$/.test(c))).toBe(true);
  });
});
