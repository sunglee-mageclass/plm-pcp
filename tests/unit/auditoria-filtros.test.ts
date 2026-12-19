import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHAVES_FILTRO_RPC,
  FILTROS_TELA_VAZIOS,
  PESSOA_SISTEMA,
  TAMANHO_MINIMO_BUSCA,
  diaSeguinte,
  filtroPessoaNoDia,
  filtroVerTudoDoProduto,
  filtrosRpcValidos,
  inicioDoDiaNoFuso,
  montarFiltrosRpc,
  periodoPredefinido,
  type FiltrosTela,
} from "@/lib/auditoria/filtros";
import type { GrupoAuditoria } from "@/lib/auditoria/leitor";

const SQL_LEITURA = readFileSync("supabase/migrations/20261231650000_auditoria_leitura.sql", "utf8");
const SP = "America/Sao_Paulo";
const UID = "301cb509-1111-4222-8333-444455556666";
const TID = "9f8e7d6c-aaaa-4bbb-8ccc-ddddeeeeffff";

const tela = (p: Partial<FiltrosTela> = {}): FiltrosTela => ({ ...FILTROS_TELA_VAZIOS, ...p });
const comoAdmin = { fuso: SP, superAdmin: false };
const comoSuper = { fuso: SP, superAdmin: true };

describe("contrato dos filtros da RPC auditoria_listar", () => {
  it("são exatamente 8 chaves, as mesmas que a 650000 lê (anti-drift TS ⇄ SQL)", () => {
    expect([...CHAVES_FILTRO_RPC].sort()).toEqual(["areas", "ate", "busca", "de", "mostrar_sistema", "tenant_id", "user_id", "verbos"]);
    const i = SQL_LEITURA.indexOf("FUNCTION public._auditoria_where");
    const corpo = SQL_LEITURA.slice(i, SQL_LEITURA.indexOf("$function$;", i));
    const lidas = new Set([...corpo.matchAll(/_f\s*(?:->>|->|\?)\s*'([a-z_]+)'/g)].map((m) => m[1]));
    expect([...lidas].sort()).toEqual([...CHAVES_FILTRO_RPC].sort());
  });

  it("filtrosRpcValidos: aceita só objeto com chaves do contrato; chave de fora é erro", () => {
    expect(filtrosRpcValidos({})).toBe(true);
    expect(filtrosRpcValidos({ busca: "abc", mostrar_sistema: true })).toBe(true);
    expect(filtrosRpcValidos({ modelo_id: UID })).toBe(false);
    expect(filtrosRpcValidos({ busca: "abc", outra: 1 })).toBe(false);
    expect(filtrosRpcValidos(null)).toBe(false);
    expect(filtrosRpcValidos([])).toBe(false);
    expect(filtrosRpcValidos("busca")).toBe(false);
  });

  it("filtro vazio vira {} (nada enviado, nada inventado)", () => {
    expect(montarFiltrosRpc(tela(), comoAdmin)).toEqual({});
  });

  it("monta SÓ chaves do contrato, nunca copia o que a tela tenha a mais", () => {
    const comLixo = { ...tela({ busca: "camisa" }), modeloId: UID, outraCoisa: 1 } as unknown as FiltrosTela;
    const r = montarFiltrosRpc(comLixo, comoAdmin);
    expect(r).toEqual({ busca: "camisa" });
    expect(filtrosRpcValidos(r)).toBe(true);
    const cheio = montarFiltrosRpc(
      tela({ busca: "camisa", pessoa: UID, deDia: "2026-12-10", ateDia: "2026-12-12", verbos: ["pagou"], areas: ["financeiro"], tenantId: TID, mostrarSistema: true }),
      comoSuper,
    );
    expect(filtrosRpcValidos(cheio)).toBe(true);
    for (const k of Object.keys(cheio)) expect((CHAVES_FILTRO_RPC as readonly string[]).includes(k), k).toBe(true);
  });

  it("busca: corta os espaços e só envia com 3 caracteres ou mais (menos que isso o banco recusa)", () => {
    expect(TAMANHO_MINIMO_BUSCA).toBe(3);
    expect(montarFiltrosRpc(tela({ busca: "ab" }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ busca: "  ab  " }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ busca: "   " }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ busca: "  abc " }), comoAdmin)).toEqual({ busca: "abc" });
  });

  it("pessoa: um uuid, ou o texto \"sistema\" (a opção Sistema do filtro)", () => {
    expect(montarFiltrosRpc(tela({ pessoa: UID }), comoAdmin)).toEqual({ user_id: UID });
    expect(PESSOA_SISTEMA).toBe("sistema");
    expect(montarFiltrosRpc(tela({ pessoa: PESSOA_SISTEMA }), comoAdmin)).toEqual({ user_id: "sistema" });
    expect(montarFiltrosRpc(tela({ pessoa: "" }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ pessoa: null }), comoAdmin)).toEqual({});
  });

  it("verbos e áreas: listas só entram quando têm item; item de fora da lista fechada é tirado", () => {
    expect(montarFiltrosRpc(tela({ verbos: [] }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ verbos: ["pagou", "recebeu"] }), comoAdmin)).toEqual({ verbos: ["pagou", "recebeu"] });
    expect(montarFiltrosRpc(tela({ verbos: ["pagou", "verbo_inventado", "alterou_baixa"] }), comoAdmin)).toEqual({ verbos: ["pagou"] });
    expect(montarFiltrosRpc(tela({ verbos: ["verbo_inventado"] }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ areas: ["estoque", "planejamento"] }), comoAdmin)).toEqual({ areas: ["estoque", "planejamento"] });
    expect(montarFiltrosRpc(tela({ areas: ["area_inventada", "compras"] }), comoAdmin)).toEqual({ areas: ["compras"] });
    // repetido não vai duas vezes
    expect(montarFiltrosRpc(tela({ areas: ["compras", "compras"] }), comoAdmin)).toEqual({ areas: ["compras"] });
  });

  it("mostrar_sistema só vai quando ligado (o padrão do banco é false)", () => {
    expect(montarFiltrosRpc(tela({ mostrarSistema: false }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ mostrarSistema: true }), comoAdmin)).toEqual({ mostrar_sistema: true });
  });

  it("loja (tenant_id): só o super admin envia; admin da loja nunca manda a chave", () => {
    expect(montarFiltrosRpc(tela({ tenantId: TID }), comoAdmin)).toEqual({});
    expect(montarFiltrosRpc(tela({ tenantId: TID }), comoSuper)).toEqual({ tenant_id: TID });
    expect(montarFiltrosRpc(tela({ tenantId: "" }), comoSuper)).toEqual({});
  });
});

describe("período no fuso da loja", () => {
  it("inicioDoDiaNoFuso: meia-noite LOCAL, com o deslocamento escrito (o banco recebe o instante certo)", () => {
    expect(inicioDoDiaNoFuso("2026-12-19", SP)).toBe("2026-12-19T00:00:00-03:00");
    expect(inicioDoDiaNoFuso("2026-12-19", "UTC")).toBe("2026-12-19T00:00:00+00:00");
    expect(inicioDoDiaNoFuso("2026-12-19", "Asia/Kolkata")).toBe("2026-12-19T00:00:00+05:30");
    expect(inicioDoDiaNoFuso("2026-12-19", "America/Manaus")).toBe("2026-12-19T00:00:00-04:00");
    // o instante é o mesmo que o relógio da loja marca
    expect(Date.parse(inicioDoDiaNoFuso("2026-12-19", SP))).toBe(Date.UTC(2026, 11, 19, 3, 0, 0));
  });

  it("inicioDoDiaNoFuso: acerta a virada de horário de verão (fuso com verão)", () => {
    // Nova York: 2026-03-08 começa o verão às 2h; meia-noite do dia 8 ainda é -05:00, a do dia 9 é -04:00
    expect(inicioDoDiaNoFuso("2026-03-08", "America/New_York")).toBe("2026-03-08T00:00:00-05:00");
    expect(inicioDoDiaNoFuso("2026-03-09", "America/New_York")).toBe("2026-03-09T00:00:00-04:00");
    expect(inicioDoDiaNoFuso("2026-11-01", "America/New_York")).toBe("2026-11-01T00:00:00-04:00");
    expect(inicioDoDiaNoFuso("2026-11-02", "America/New_York")).toBe("2026-11-02T00:00:00-05:00");
  });

  it("inicioDoDiaNoFuso: data malformada devolve null (nunca manda lixo ao banco)", () => {
    expect(inicioDoDiaNoFuso("19/12/2026", SP)).toBeNull();
    expect(inicioDoDiaNoFuso("", SP)).toBeNull();
    expect(inicioDoDiaNoFuso("2026-13-40", SP)).toBeNull();
  });

  it("diaSeguinte soma 1 dia no calendário (fim de mês e de ano)", () => {
    expect(diaSeguinte("2026-12-19")).toBe("2026-12-20");
    expect(diaSeguinte("2026-12-31")).toBe("2027-01-01");
    expect(diaSeguinte("2028-02-28")).toBe("2028-02-29");
    expect(diaSeguinte("2026-02-28")).toBe("2026-03-01");
  });

  it("de/ate: [de, ate) — o dia final INTEIRO entra, porque ate é o começo do dia seguinte", () => {
    const f = montarFiltrosRpc(tela({ deDia: "2026-12-10", ateDia: "2026-12-12" }), comoAdmin);
    expect(f).toEqual({ de: "2026-12-10T00:00:00-03:00", ate: "2026-12-13T00:00:00-03:00" });
    // 12/12 às 23:59:59 da loja (= 13/12 02:59:59Z) está dentro; 13/12 00:00 da loja não
    expect(Date.parse("2026-12-13T02:59:59Z")).toBeLessThan(Date.parse(f.ate!));
    expect(Date.parse("2026-12-13T03:00:00Z")).toBe(Date.parse(f.ate!));
  });

  it("só uma ponta preenchida manda só aquela ponta", () => {
    expect(montarFiltrosRpc(tela({ deDia: "2026-12-10" }), comoAdmin)).toEqual({ de: "2026-12-10T00:00:00-03:00" });
    expect(montarFiltrosRpc(tela({ ateDia: "2026-12-10" }), comoAdmin)).toEqual({ ate: "2026-12-11T00:00:00-03:00" });
    expect(montarFiltrosRpc(tela({ deDia: "lixo", ateDia: "" }), comoAdmin)).toEqual({});
  });

  it("periodoPredefinido: hoje, 7 dias e 30 dias contados pelo dia da LOJA (não pelo do navegador)", () => {
    // 20/12 01:30 UTC = 19/12 22:30 em São Paulo → "hoje" é 19/12
    const agora = new Date("2026-12-20T01:30:00Z");
    expect(periodoPredefinido("hoje", SP, agora)).toEqual({ deDia: "2026-12-19", ateDia: "2026-12-19" });
    expect(periodoPredefinido("7dias", SP, agora)).toEqual({ deDia: "2026-12-13", ateDia: "2026-12-19" });
    expect(periodoPredefinido("30dias", SP, agora)).toEqual({ deDia: "2026-11-20", ateDia: "2026-12-19" });
    // no mesmo instante, em Tóquio já é dia 20
    expect(periodoPredefinido("hoje", "Asia/Tokyo", agora)).toEqual({ deDia: "2026-12-20", ateDia: "2026-12-20" });
  });
});

function grupo(p: Partial<GrupoAuditoria> = {}): GrupoAuditoria {
  return {
    chave: "s:1", quando: "2026-12-19T13:30:00+00:00",
    pessoa: { userId: UID, nome: "Maria", removida: false },
    origem: "pessoa", motivo: null, verbo: "editou", area: "planejamento", rotulo: "Camisa Linho", modeloId: "m1", tenantId: TID, lojaNome: "Loja A",
    qtd: 1, linhasTruncadas: false, linhas: [], ...p,
  };
}

describe("atalhos: ver tudo deste produto / desta pessoa neste dia", () => {
  it("ver tudo deste produto: não existe filtro por modelo_id, então usa a BUSCA com o nome do produto", () => {
    const f = filtroVerTudoDoProduto(grupo({ rotulo: "Camisa Linho" }));
    expect(f).not.toBeNull();
    expect(montarFiltrosRpc({ ...FILTROS_TELA_VAZIOS, ...f! }, comoAdmin)).toEqual({ busca: "Camisa Linho" });
  });

  it("ver tudo deste produto: sem produto no grupo (ou nome curto demais para buscar) não oferece o atalho", () => {
    expect(filtroVerTudoDoProduto(grupo({ modeloId: null }))).toBeNull();
    expect(filtroVerTudoDoProduto(grupo({ rotulo: null }))).toBeNull();
    expect(filtroVerTudoDoProduto(grupo({ rotulo: "  " }))).toBeNull();
    expect(filtroVerTudoDoProduto(grupo({ rotulo: "AB" }))).toBeNull();
  });

  it("desta pessoa neste dia: a pessoa + o dia da loja (13:30Z = 10:30 em SP; 02:00Z já é o dia anterior)", () => {
    expect(filtroPessoaNoDia(grupo(), SP)).toEqual({ pessoa: UID, deDia: "2026-12-19", ateDia: "2026-12-19" });
    expect(filtroPessoaNoDia(grupo({ quando: "2026-12-19T02:00:00+00:00" }), SP)).toEqual({ pessoa: UID, deDia: "2026-12-18", ateDia: "2026-12-18" });
  });

  it("desta pessoa neste dia: origem sistema usa a pessoa \"sistema\"; sem pessoa e sem origem sistema não oferece", () => {
    expect(filtroPessoaNoDia(grupo({ origem: "sistema", pessoa: { userId: null, nome: "Sistema (manutenção)", removida: false } }), SP)).toEqual({
      pessoa: "sistema", deDia: "2026-12-19", ateDia: "2026-12-19",
    });
    expect(filtroPessoaNoDia(grupo({ pessoa: { userId: null, nome: null, removida: false } }), SP)).toBeNull();
    expect(filtroPessoaNoDia(grupo({ quando: null }), SP)).toBeNull();
    expect(filtroPessoaNoDia(grupo({ quando: "ontem" }), SP)).toBeNull();
  });
});
