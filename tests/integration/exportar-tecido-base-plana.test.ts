// Deploy D Item 1 (BANCO): Exportar dados › Tecido — nível "3" (Base plana por pedido) + filtro por Entrada (só na Base plana).
// Migration `20261231900000_exportar_tecido_base_plana.sql` + rollback `supabase/rollback/20261231900000_exportar_tecido_base_plana_down.sql`.
// Roda SÓ na cópia local / clone temporário (transações revertidas `withTx`; ciclo ida/idempotência/volta/re-ida via `aplicarArquivo` dentro da transação!).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";

const MIG_IDA = "supabase/migrations/20261231900000_exportar_tecido_base_plana.sql";
const MIG_DOWN = "supabase/rollback/20261231900000_exportar_tecido_base_plana_down.sql";

const SIG_CORE_ANTES = "public._exportar_tecidos_core(uuid,text,text[],text[],integer)";
const SIG_CORE_DEPOIS = "public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)";
const SIG_WRAP_ANTES = "public.exportar_tecidos(text,text[],text[],integer)";
const SIG_WRAP_DEPOIS = "public.exportar_tecidos(text,text[],text[],integer,text)";

const MD5_CORE_ANTES = "f59fbb1d419bae4def9f0d552e876a4c";
const MD5_CORE_DEPOIS = "88e5c565b03e5d1d56edd6455966a077";
const MD5_WRAP_ANTES = "d7f4b1829d6786716b3e467cb2da7bf8";
const MD5_WRAP_DEPOIS = "0de14c7188e526e7cb10d19c75593a84";

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

const TODOS_CAMPOS_BASE_PLANA = [
  "nome", "unidade", "composicao", "rendimento", "ncm", "preco", "preco_por_metro", "largura", "fornecedor",
  "mes", "ano", "categorias", "subcategoria_tecido", "tipo",
  "cor_base", "cor_apelido", "tonalidade", "codigo_variante",
  "oc_recebido_m", "oc_a_receber_m",
  "est_fisico_m", "est_previsto_m", "est_reservado_m",
  "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
  "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega", "oc_numero_pedido",
  "oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano",
];

async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}

async function garanteMigrada(c: Client): Promise<void> {
  if ((await md5De(c, SIG_CORE_DEPOIS)) !== MD5_CORE_DEPOIS) {
    await aplicarArquivo(c, MIG_IDA);
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
  expect(await md5De(c, SIG_CORE_DEPOIS)).toBe(MD5_CORE_DEPOIS);
  expect(await md5De(c, SIG_WRAP_DEPOIS)).toBe(MD5_WRAP_DEPOIS);
}

async function core(
  c: Client,
  tenant: string,
  categoria: string | null,
  campos: string[],
  niveis: string[],
  limite: number | null = null,
  entrada?: string | null,
): Promise<Ret> {
  if (entrada === undefined) {
    // 5 args (compatibilidade com chamadas antigas!)
    return (await um<{ j: Ret }>(
      c,
      "SELECT public._exportar_tecidos_core($1::uuid, $2::text, $3::text[], $4::text[], $5::int) AS j",
      [tenant, categoria, campos, niveis, limite],
    )).j;
  }
  return (await um<{ j: Ret }>(
    c,
    "SELECT public._exportar_tecidos_core($1::uuid, $2::text, $3::text[], $4::text[], $5::int, $6::text) AS j",
    [tenant, categoria, campos, niveis, limite, entrada],
  )).j;
}

async function wrapper(
  c: Client,
  categoria: string | null,
  campos: string[],
  niveis: string[],
  limite: number | null = null,
  entrada?: string | null,
): Promise<Ret> {
  await comoUsuario(c, USER_TESTE);
  if (entrada === undefined) {
    // 4 args (compatibilidade com chamadas antigas!)
    return (await um<{ j: Ret }>(
      c,
      "SELECT public.exportar_tecidos($1::text, $2::text[], $3::text[], $4::int) AS j",
      [categoria, campos, niveis, limite],
    )).j;
  }
  return (await um<{ j: Ret }>(
    c,
    "SELECT public.exportar_tecidos($1::text, $2::text[], $3::text[], $4::int, $5::text) AS j",
    [categoria, campos, niveis, limite, entrada],
  )).j;
}

/** Cria cenário completo de tecido + variantes + OCs (recebida CQ OK/Alerta/Pendente, encomendada, cancelada, rolo derivado de separação, rolo avulso) dentro da transação. */
async function criarCenario(c: Client, tenant: string, sufixo: string) {
  const catId = (await um<{ id: string }>(c, "INSERT INTO categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id", [tenant, `ZZ Cat BP ${sufixo}`])).id;
  const subId = (await um<{ id: string }>(c, "INSERT INTO subcategorias_tecido (tenant_id, categoria_tecido_id, nome) VALUES ($1, $2, $3) RETURNING id", [tenant, catId, `ZZ Sub BP ${sufixo}`])).id;
  const empId = (await um<{ id: string }>(c, "INSERT INTO empresas (tenant_id, nome_fantasia) VALUES ($1, $2) RETURNING id", [tenant, `Fornecedor BP ${sufixo}`])).id;
  const repId = (await um<{ id: string }>(c, "INSERT INTO representantes (tenant_id, empresa_id, nome) VALUES ($1, $2, $3) RETURNING id", [tenant, empId, `Rep BP ${sufixo}`])).id;
  const corAzul = (await um<{ id: string }>(c, "INSERT INTO cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [tenant, `Azul BP ${sufixo}`])).id;
  const corPreto = (await um<{ id: string }>(c, "INSERT INTO cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [tenant, `Preto BP ${sufixo}`])).id;
  const apClaro = (await um<{ id: string }>(c, "INSERT INTO cores_apelido (tenant_id, cor_base_id, nome, tonalidade) VALUES ($1, $2, $3, 'claro') RETURNING id", [tenant, corAzul, `Céu BP ${sufixo}`])).id;
  const apEscuro = (await um<{ id: string }>(c, "INSERT INTO cores_apelido (tenant_id, cor_base_id, nome, tonalidade) VALUES ($1, $2, $3, 'escuro') RETURNING id", [tenant, corPreto, `Noite BP ${sufixo}`])).id;
  const colId = (await um<{ id: string }>(c, "INSERT INTO colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id", [tenant, `Verão OTB ${sufixo}`])).id;

  const artId = (await um<{ id: string }>(
    c,
    `INSERT INTO artigos (tenant_id, nome, unidade_medida, composicao, rendimento, ncm, preco, preco_por_metro, largura_estimada, empresa_id, representante_id)
     VALUES ($1, $2, 'metro', '100% Viscose', 2.5, '55161100', 25.50, 25.50, 1.45, $3, $4) RETURNING id`,
    [tenant, `ZZ Tecido BP ${sufixo}`, empId, repId],
  )).id;
  await c.query("INSERT INTO artigo_categorias_tecido (artigo_id, categoria_tecido_id, subcategoria_tecido_id) VALUES ($1, $2, $3)", [artId, catId, subId]);

  const vAzul = (await um<{ id: string }>(
    c,
    "INSERT INTO variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id, nome_variante, codigo_variante) VALUES ($1, $2, $3, $4, 'Azul', $5) RETURNING id",
    [tenant, artId, corAzul, apClaro, `AZ-${sufixo}`],
  )).id;
  const vPreto = (await um<{ id: string }>(
    c,
    "INSERT INTO variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id, nome_variante, codigo_variante) VALUES ($1, $2, $3, $4, 'Preto', $5) RETURNING id",
    [tenant, artId, corPreto, apEscuro, `PR-${sufixo}`],
  )).id;

  // OC 1 (recebida, 2 cores: Azul 100m CQ OK + Preto 60m CQ Alerta; Entrada Verão OTB R1 Nov 2026)
  const oc1 = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega, entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
     VALUES ($1, 'recebido', 'BP-001', '2026-10-10', '2026-11-05', 'Entrada Verão Novembro', $2, 'Verão Antigo', 'R1', 11, '2026') RETURNING id`,
    [tenant, colId],
  )).id;
  const itemOc1Azul = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status)
     VALUES ($1, $2, $3, 100, 100, false, true, 'sem_alerta') RETURNING id`,
    [oc1, artId, vAzul],
  )).id;
  await c.query(
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status)
     VALUES ($1, $2, $3, 60, 60, false, false, 'alertado')`,
    [oc1, artId, vPreto],
  );

  // Rolo DERIVADO de separação de OC 1 (30m separados do item Azul) -> DEVE FICAR FORA da Base plana!
  const ocRoloDer = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega, is_rolo, rolo_origem_item_id)
     VALUES ($1, 'recebido', 'ROLO-DER-1', '2026-11-06', '2026-11-06', true, $2) RETURNING id`,
    [tenant, itemOc1Azul],
  )).id;
  await c.query(
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status)
     VALUES ($1, $2, $3, 30, 30, false, true, 'sem_alerta')`,
    [ocRoloDer, artId, vAzul],
  );
  await c.query(
    `INSERT INTO estoque_tecido_baixas (tenant_id, variante_tecido_id, oc_tecido_item_id, rolo_id, quantidade, origem)
     VALUES ($1, $2, $3, $4, 30, 'separacao_rolo')`,
    [tenant, vAzul, itemOc1Azul, ocRoloDer],
  );

  // OC 2 (encomendada, Azul 45m; Entrada Inverno R2 2027)
  const oc2 = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido (tenant_id, status, numero_pedido, data_pedido, entrada, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano)
     VALUES ($1, 'encomendado', 'BP-002', '2027-02-15', 'Inverno 27 R2', 'Inverno 27', 'R2', 3, '2027') RETURNING id`,
    [tenant],
  )).id;
  await c.query(
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status)
     VALUES ($1, $2, $3, 45, null, false, false, 'sem_alerta')`,
    [oc2, artId, vAzul],
  );

  // OC 3 (recebida com troca na mesma variante: 20m cancelado + 80m substituto CQ pendente; sem nº de pedido e sem Entrada)
  const oc3 = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega)
     VALUES ($1, 'recebido', NULL, '2026-12-01', '2026-12-10') RETURNING id`,
    [tenant],
  )).id;
  const itemOrig = (await um<{ id: string }>(
    c,
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status)
     VALUES ($1, $2, $3, 20, 20, true, false, 'trocado') RETURNING id`,
    [oc3, artId, vPreto],
  )).id;
  await c.query(
    `INSERT INTO ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, cancelado, cq_ok, cq_alerta_status, substitui_item_id)
     VALUES ($1, $2, $3, 80, 80, false, false, 'sem_alerta', $4)`,
    [oc3, artId, vPreto, itemOrig],
  );

  return { catId, artId, vAzul, vPreto, oc1, oc2, oc3, ocRoloDer, colId };
}

describe.skipIf(!RODA)("Exportar dados › Tecido — Base plana (nível 3) + filtro por Entrada", () => {
  it("nível '3': tabela 100% plana (sem pai/mês/subtotal), cadastro completo repetido, métricas por pedido sem duplicar, rolo derivado fora e estoque NULL", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const cen = await criarCenario(c, T, "flat1");

      const res = await wrapper(c, cen.catId, TODOS_CAMPOS_BASE_PLANA, ["3"], null, null);
      expect(res.total).toBe(1); // 1 artigo qualificado na categoria
      expect(Object.keys(res.niveis)).toEqual(["3"]);

      const linhas = res.niveis["3"];
      // 4 linhas planas: (Azul × BP-001), (Azul × BP-002), (Preto × BP-001), (Preto × (sem nº)).
      // Rolo derivado ROLO-DER-1 NÃO aparece!
      expect(linhas).toHaveLength(4);
      expect(linhas.map((l) => l.oc_numero_pedido)).not.toContain("ROLO-DER-1");

      // Nenhuma linha tem meta `_linha` / `_tipo` nem linha de subtotal/pai
      for (const l of linhas) {
        expect(l._linha).toBeUndefined();
        expect(l._tipo).toBeUndefined();
        // Cadastro completo repetido em TODA linha
        expect(l.nome).toBe("ZZ Tecido BP flat1");
        expect(l.unidade).toBe("metro");
        expect(l.composicao).toBe("100% Viscose");
        expect(l.rendimento).toBe(2.5);
        expect(l.ncm).toBe("55161100");
        expect(l.preco).toBe(25.5);
        expect(l.largura).toBe(1.45);
        expect(l.fornecedor).toBe("Fornecedor BP flat1 - Rep BP flat1");
        expect(l.categorias).toBe("ZZ Cat BP flat1");
        expect(l.subcategoria_tecido).toBe("ZZ Sub BP flat1");
        expect(l.tipo).toBe("Sem uso nas fichas");
        // Estoque físico/previsto/reservado SEMPRE NULL na Base plana
        expect(l.est_fisico_m).toBeNull();
        expect(l.est_previsto_m).toBeNull();
        expect(l.est_reservado_m).toBeNull();
      }

      // 1) Azul × BP-001 (recebida, CQ OK 100m, Entrada Verão OTB renomeada)
      const azul1 = linhas.find((l) => l.cor_base === "Azul BP flat1" && l.oc_numero_pedido === "BP-001")!;
      expect(azul1).toMatchObject({
        cor_apelido: "Céu BP flat1",
        tonalidade: "Claro",
        codigo_variante: "AZ-flat1",
        mes: "Novembro",
        ano: "2026",
        oc_recebido_m: 100,
        oc_a_receber_m: 0,
        oc_cancelado_m: 0,
        cq_ok_m: 100,
        cq_pendente_m: 0,
        cq_alerta_m: 0,
        oc_qtd: 1,
        oc_ultima_entrega: "05/11/2026",
        oc_entrada: "Entrada Verão Novembro",
        oc_entrada_colecao: "Verão OTB flat1", // nome atual do OTB
        oc_entrada_subcolecao: "R1",
        oc_entrada_mes: "Novembro",
        oc_entrada_ano: "2026",
      });

      // 2) Azul × BP-002 (encomendada, A receber 45m)
      const azul2 = linhas.find((l) => l.cor_base === "Azul BP flat1" && l.oc_numero_pedido === "BP-002")!;
      expect(azul2).toMatchObject({
        mes: "Fevereiro",
        ano: "2027",
        oc_recebido_m: 0,
        oc_a_receber_m: 45,
        oc_cancelado_m: 0,
        cq_ok_m: 0,
        cq_pendente_m: 0,
        cq_alerta_m: 0,
        oc_qtd: 1,
        oc_ultima_entrega: null,
        oc_entrada: "Inverno 27 R2",
        oc_entrada_colecao: "Inverno 27",
        oc_entrada_subcolecao: "R2",
        oc_entrada_mes: "Março",
        oc_entrada_ano: "2027",
      });

      // 3) Preto × BP-001 (recebida, CQ Alerta 60m)
      const preto1 = linhas.find((l) => l.cor_base === "Preto BP flat1" && l.oc_numero_pedido === "BP-001")!;
      expect(preto1).toMatchObject({
        cor_apelido: "Noite BP flat1",
        tonalidade: "Escuro",
        oc_recebido_m: 60,
        oc_a_receber_m: 0,
        oc_cancelado_m: 0,
        cq_ok_m: 0,
        cq_pendente_m: 0,
        cq_alerta_m: 60,
      });

      // 4) Preto × (sem nº) (troca: 20m cancelado + 80m substituto CQ pendente)
      const preto3 = linhas.find((l) => l.cor_base === "Preto BP flat1" && l.oc_numero_pedido === "(sem nº)")!;
      expect(preto3).toMatchObject({
        mes: "Dezembro",
        ano: "2026",
        oc_recebido_m: 80,
        oc_a_receber_m: 0,
        oc_cancelado_m: 20,
        cq_ok_m: 0,
        cq_pendente_m: 80,
        cq_alerta_m: 0,
        oc_entrada: null,
      });

      // Conferência de soma (Tabela Dinâmica sem duplicar):
      const soma = (k: string) => linhas.reduce((acc, l) => acc + Number(l[k] ?? 0), 0);
      expect(soma("oc_recebido_m")).toBe(240); // 100 + 60 + 80 (nunca 270 com rolo derivado!)
      expect(soma("oc_a_receber_m")).toBe(45);
      expect(soma("oc_cancelado_m")).toBe(20);
      expect(soma("cq_ok_m") + soma("cq_pendente_m") + soma("cq_alerta_m")).toBe(240);
    });
  });

  it("filtro por Entrada funciona SÓ na Base plana (casa coleção atual OTB, subcoleção, mês, ano, texto livre sem acento/caixa) e NÃO altera níveis 1 e 2", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const cen = await criarCenario(c, T, "ent1");

      // Filtra por coleção atual do OTB sem acento ("verao otb ent1") -> só OC BP-001 (2 cores)
      const rVerao = await wrapper(c, cen.catId, ["nome", "cor_base", "oc_numero_pedido", "oc_recebido_m", "oc_entrada_colecao"], ["3"], null, "verao otb ent1");
      expect(rVerao.total).toBe(1);
      expect(rVerao.niveis["3"].map((l) => l.oc_numero_pedido)).toEqual(["BP-001", "BP-001"]);

      // Filtra por subcoleção "r2" -> só OC BP-002 (1 linha)
      const rR2 = await wrapper(c, cen.catId, ["nome", "oc_numero_pedido", "oc_a_receber_m"], ["3"], null, "r2");
      expect(rR2.total).toBe(1);
      expect(rR2.niveis["3"]).toHaveLength(1);
      expect(rR2.niveis["3"][0].oc_numero_pedido).toBe("BP-002");

      // Filtra por mês em PT ("marco") -> só OC BP-002 (entrada_mes = 3)
      const rMes = await wrapper(c, cen.catId, ["nome", "oc_numero_pedido"], ["3"], null, "marco");
      expect(rMes.niveis["3"].map((l) => l.oc_numero_pedido)).toEqual(["BP-002"]);

      // Filtra por entrada inexistente -> total 0 e lista vazia na Base plana
      const rZero = await wrapper(c, cen.catId, ["nome", "oc_numero_pedido"], ["3"], null, "entrada-que-nao-existe");
      expect(rZero.total).toBe(0);
      expect(rZero.niveis["3"]).toEqual([]);

      // Níveis 1 + 2 + 3 juntos com filtro inexistente: níveis 1 e 2 continuam retornando o tecido normalmente; só o nível 3 é filtrado!
      const rMisto = await wrapper(c, cen.catId, ["nome", "est_fisico_m", "oc_numero_pedido"], ["1", "2", "3"], null, "entrada-que-nao-existe");
      expect(rMisto.total).toBe(1);
      expect(rMisto.niveis["1"]).toHaveLength(1);
      expect(rMisto.niveis["1"][0].est_fisico_m).toBe(240); // estoque físico preservado no nível 1
      expect(rMisto.niveis["2"]).toHaveLength(3); // 1 pai + 2 variantes
      expect(rMisto.niveis["3"]).toEqual([]); // só Base plana filtrada!

      // Chamada antiga de 4 args no wrapper (sem `_entrada`) e 5 args no `_core` seguem funcionando
      const r4 = await wrapper(c, cen.catId, ["nome"], ["1", "2"], null);
      expect(r4.niveis["1"]).toHaveLength(1);
      const r5 = await core(c, T, cen.catId, ["nome"], ["1", "3"], null);
      expect(r5.niveis["3"]).toHaveLength(4);
    });
  });

  it("isolamento multi-tenant e ACLs: loja A não enxerga dados/entradas da loja B; `_core` bloqueado para anon/authenticated; wrapper bloqueado para anon", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const cenA = await criarCenario(c, T, "mtA");
      const cenB = await criarCenario(c, AVE_RARA, "mtB");

      // Loja A filtrando pela entrada exclusiva da loja B não retorna nada
      const rCross = await core(c, T, null, ["nome", "oc_numero_pedido"], ["3"], null, "verao otb mtb");
      expect(rCross.total).toBe(0);
      expect(rCross.niveis["3"]).toEqual([]);

      // Loja A tentando categoria da loja B -> exportar_filtro_invalido (dentro de savepoint para manter a txn viva)
      await c.query("SAVEPOINT sp_cross");
      await expect(core(c, T, cenB.catId, ["nome"], ["3"], null, null)).rejects.toThrow(/exportar_filtro_invalido/);
      await c.query("ROLLBACK TO SAVEPOINT sp_cross");
      await c.query("RELEASE SAVEPOINT sp_cross");

      // Loja B enxerga os próprios dados normalmente
      const rB = await core(c, AVE_RARA, cenB.catId, ["nome", "oc_numero_pedido"], ["3"], null, "verao otb mtb");
      expect(rB.total).toBe(1);
      expect(rB.niveis["3"]).toHaveLength(2);

      // Loja A enxerga os próprios dados normalmente
      const rA = await core(c, T, cenA.catId, ["nome", "oc_numero_pedido"], ["3"], null, "verao otb mta");
      expect(rA.total).toBe(1);
      expect(rA.niveis["3"]).toHaveLength(2);

      // ACLs (inv. #9 / S1 / S5)
      const acl = await um<{
        core_anon: boolean; core_auth: boolean; core_svc: boolean;
        wrap_anon: boolean; wrap_auth: boolean; wrap_svc: boolean;
      }>(
        c,
        `SELECT
           has_function_privilege('anon', $1, 'EXECUTE') AS core_anon,
           has_function_privilege('authenticated', $1, 'EXECUTE') AS core_auth,
           has_function_privilege('service_role', $1, 'EXECUTE') AS core_svc,
           has_function_privilege('anon', $2, 'EXECUTE') AS wrap_anon,
           has_function_privilege('authenticated', $2, 'EXECUTE') AS wrap_auth,
           has_function_privilege('service_role', $2, 'EXECUTE') AS wrap_svc`,
        [SIG_CORE_DEPOIS, SIG_WRAP_DEPOIS],
      );
      expect(acl).toEqual({
        core_anon: false, core_auth: false, core_svc: true,
        wrap_anon: false, wrap_auth: true, wrap_svc: true,
      });

      // Wrapper sem usuário recusa
      await semUsuario(c);
      await c.query("SAVEPOINT sp_sem_user");
      await expect(c.query("SELECT public.exportar_tecidos(null, ARRAY['nome'], ARRAY['3'], null, null)")).rejects.toThrow();
      await c.query("ROLLBACK TO SAVEPOINT sp_sem_user");
      await c.query("RELEASE SAVEPOINT sp_sem_user");
    });
  });

  it("ciclo completo ida → idempotência → volta LIFO → idempotência da volta → re-ida com md5s exatos e sem overloads duplicados", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      // 1) Idempotência da ida
      await aplicarArquivo(c, MIG_IDA);
      expect(await md5De(c, SIG_CORE_DEPOIS)).toBe(MD5_CORE_DEPOIS);
      expect(await md5De(c, SIG_WRAP_DEPOIS)).toBe(MD5_WRAP_DEPOIS);
      expect(await md5De(c, SIG_CORE_ANTES)).toBeNull();
      expect(await md5De(c, SIG_WRAP_ANTES)).toBeNull();

      // 2) Volta LIFO -> devolve assinaturas e corpos ANTES exatos
      await aplicarArquivo(c, MIG_DOWN);
      expect(await md5De(c, SIG_CORE_ANTES)).toBe(MD5_CORE_ANTES);
      expect(await md5De(c, SIG_WRAP_ANTES)).toBe(MD5_WRAP_ANTES);
      expect(await md5De(c, SIG_CORE_DEPOIS)).toBeNull();
      expect(await md5De(c, SIG_WRAP_DEPOIS)).toBeNull();

      // 3) Idempotência da volta
      await aplicarArquivo(c, MIG_DOWN);
      expect(await md5De(c, SIG_CORE_ANTES)).toBe(MD5_CORE_ANTES);
      expect(await md5De(c, SIG_WRAP_ANTES)).toBe(MD5_WRAP_ANTES);

      // 4) Re-ida
      await aplicarArquivo(c, MIG_IDA);
      expect(await md5De(c, SIG_CORE_DEPOIS)).toBe(MD5_CORE_DEPOIS);
      expect(await md5De(c, SIG_WRAP_DEPOIS)).toBe(MD5_WRAP_DEPOIS);
      expect(await md5De(c, SIG_CORE_ANTES)).toBeNull();
      expect(await md5De(c, SIG_WRAP_ANTES)).toBeNull();
    });
  });
});
