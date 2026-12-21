// Deploy D Item 4 (E3 — BANCO): Exportar dados › Produto — nível "4" (Movimentações) + resumo no nível "1" (SKU).
// Migration `20261231930000_exportar_produto_movimentacoes.sql` + rollback `supabase/rollback/20261231930000_exportar_produto_movimentacoes_down.sql`.
// Roda SÓ na cópia local / clone temporário (transações revertidas `withTx`; ciclo ida/idempotência/volta/re-ida via `aplicarArquivo`).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";

const MIG_IDA = "supabase/migrations/20261231930000_exportar_produto_movimentacoes.sql";
const MIG_DOWN = "supabase/rollback/20261231930000_exportar_produto_movimentacoes_down.sql";

const SIG_CORE = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";
const SIG_WRAP = "public.exportar_produtos(text,text,text[],text[],integer,integer)";
const MD5_ANTES = "eece1ea5b84634b667fde1db46251379";
const MD5_DEPOIS = "c5b32435187427cea1953014b563891e";

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

const CAMPOS_MOV = [
  "nome", "ref_sku", "colecao",
  "tempo_total_etapas_dias", "qtd_movimentacoes",
  "mov_etapa", "mov_entrou_em", "mov_saiu_em", "mov_dias", "mov_quem_moveu", "mov_tipo", "mov_em_aberto",
];

async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}

async function garanteMigrada(c: Client): Promise<void> {
  if ((await md5De(c, SIG_CORE)) !== MD5_DEPOIS) {
    await aplicarArquivo(c, MIG_IDA);
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
  expect(await md5De(c, SIG_CORE)).toBe(MD5_DEPOIS);
}

async function core(
  c: Client,
  tenant: string,
  colecao: string | null,
  campos: string[],
  niveis: string[],
  limite: number | null = null,
  offset = 0,
): Promise<Ret> {
  return (await um<{ j: Ret }>(
    c,
    "SELECT public._exportar_produtos_core($1::uuid, $2::text, NULL, $3::text[], $4::text[], $5::int, $6::int) AS j",
    [tenant, colecao, campos, niveis, limite, offset],
  )).j;
}

async function wrapper(
  c: Client,
  colecao: string | null,
  campos: string[],
  niveis: string[],
  limite: number | null = null,
  offset = 0,
): Promise<Ret> {
  await comoUsuario(c, USER_TESTE);
  return (await um<{ j: Ret }>(
    c,
    "SELECT public.exportar_produtos($1::text, NULL, $2::text[], $3::text[], $4::int, $5::int) AS j",
    [colecao, campos, niveis, limite, offset],
  )).j;
}

describe.skipIf(!RODA)("Exportar dados › Produto — Movimentações (nível 4 + resumo SKU)", () => {
  it("nível '4' emite 1 linha por passagem, dias corridos corretos (fechada e aberta até now), passagens repetidas somam igual ao SKU, quem_moveu/tipo/etapa/fuso corretos", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const colNome = "ZZ Col Mov E3";

      // Garante timezone America/Sao_Paulo e etapa customizada no board da loja teste
      await c.query(
        `UPDATE public.tenant_config
            SET timezone = 'America/Sao_Paulo',
                status_kanban = jsonb_build_array(
                  jsonb_build_object('key', 'etapa_alfa', 'label', 'Modelagem Especial'),
                  jsonb_build_object('key', 'etapa_beta', 'label', 'Piloto Express'),
                  jsonb_build_object('key', 'aprovado', 'label', 'Aprovado')
                )
          WHERE tenant_id = $1`,
        [T],
      );

      // Produto 1: passagens repetidas em etapa_alfa (2 dias) -> etapa_beta (1 dia) -> etapa_alfa (3 dias, aberta até now())
      // + 1 passagem futura (testa GREATEST(0, ...)) em produto separado
      const m1 = (await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem, status_planejamento, status_desenvolvimento)
         VALUES ($1, 'ZZ Vestido Mov 1', 'REFMOV1', $2, 'interno', 'planejado', 'etapa_alfa') RETURNING id`,
        [T, colNome],
      )).id;
      // Produto 2: sem nenhuma movimentação no kanban (0 linhas no nível 4; qtd=0 e tempo_total=null no nível 1)
      const m2 = (await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem, status_planejamento)
         VALUES ($1, 'ZZ Vestido Sem Mov', 'REFMOV2', $2, 'interno', 'em_planejamento') RETURNING id`,
        [T, colNome],
      )).id;
      // Produto 3: origens auto / config / restauracao / manual sem gêmeo + chave fora do board + timestamp no futuro (dias >= 0)
      const m3 = (await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem, status_planejamento, status_desenvolvimento)
         VALUES ($1, 'ZZ Vestido Origens', 'REFMOV3', $2, 'interno', 'planejado', 'etapa_antiga_removida') RETURNING id`,
        [T, colNome],
      )).id;

      // Limpa eventuais linhas criadas por trigger ao inserir modelos
      await c.query("DELETE FROM public.modelo_kanban_historico WHERE modelo_id = ANY ($1::uuid[])", [[m1, m2, m3]]);
      await c.query("DELETE FROM public.audit_log WHERE registro_id = ANY ($1::uuid[])", [[m1, m2, m3]]);

      // Timestamps exatos relativos a now() para que 2 + 1 + 3 = 6.00 dias feche exato!
      const ts = await um<{ t1: string; t2: string; t3: string; t_fmt1: string; t_fmt2: string; t_fmt3: string }>(
        c,
        `SELECT (now() - interval '6 days') AS t1,
                (now() - interval '4 days') AS t2,
                (now() - interval '3 days') AS t3,
                to_char((now() - interval '6 days') AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS t_fmt1,
                to_char((now() - interval '4 days') AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS t_fmt2,
                to_char((now() - interval '3 days') AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS t_fmt3`,
      );

      // m1: 3 passagens (2d em etapa_alfa, 1d em etapa_beta, 3d em aberto em etapa_alfa)
      await c.query(
        `INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at, origem) VALUES
         ($1, $2, 'etapa_alfa', $3::timestamptz, 'manual'),
         ($1, $2, 'etapa_beta', $4::timestamptz, 'auto'),
         ($1, $2, 'etapa_alfa', $5::timestamptz, 'manual')`,
        [T, m1, ts.t1, ts.t2, ts.t3],
      );
      // Gêmeo em audit_log para t1 (user_nome explícito) e t3 (user_nome vazio -> fallback profiles.full_name)
      const prof = await um<{ id: string; nome: string }>(
        c,
        "SELECT id, full_name AS nome FROM public.profiles WHERE nullif(btrim(coalesce(full_name, '')), '') IS NOT NULL LIMIT 1",
      );
      await c.query(
        `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, dados, created_at) VALUES
         ($1, NULL, 'Ana Criadora', 'editar', 'Modelo', 'modelos', $2, '{"status_desenvolvimento":{"de":null,"para":"etapa_alfa"}}'::jsonb, $3::timestamptz),
         ($1, $4, NULL, 'editar', 'Modelo', 'modelos', $2, '{"status_desenvolvimento":{"de":"etapa_beta","para":"etapa_alfa"}}'::jsonb, $5::timestamptz)`,
        [T, m1, ts.t1, prof.id, ts.t3],
      );

      // m3: 4 passagens cobrindo origens sem gêmeo (auto, config, restauracao, manual) + etapa fora do board + timestamp futuro
      await c.query(
        `INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at, origem) VALUES
         ($1, $2, 'etapa_alfa', now() - interval '48 hours', 'auto'),
         ($1, $2, 'etapa_beta', now() - interval '36 hours', 'config'),
         ($1, $2, 'aprovado', now() - interval '12 hours', 'restauracao'),
         ($1, $2, 'etapa_antiga_removida', now() + interval '1 hour', 'manual')`,
        [T, m3],
      );

      // Chama via wrapper autenticado (níveis 1 e 4 juntos)
      const res = await wrapper(c, colNome, CAMPOS_MOV, ["1", "4"], null, 0);
      expect(res.total).toBe(3);
      expect(Object.keys(res.niveis).sort()).toEqual(["1", "4"]);

      // ---- Nível 1 (SKU): resumo ----
      const n1 = res.niveis["1"];
      expect(n1).toHaveLength(3);
      const r1 = n1.find((l) => l.ref_sku === "REFMOV1")!;
      const r2 = n1.find((l) => l.ref_sku === "REFMOV2")!;
      const r3 = n1.find((l) => l.ref_sku === "REFMOV3")!;
      expect(r1.qtd_movimentacoes).toBe(3);
      expect(r1.tempo_total_etapas_dias).toBe(6);
      expect(r1.mov_etapa).toBeNull();
      expect(r2.qtd_movimentacoes).toBe(0);
      expect(r2.tempo_total_etapas_dias).toBeNull();
      expect(r3.qtd_movimentacoes).toBe(4);
      expect(r3.tempo_total_etapas_dias).toBe(2.04); // 0.5 + 1.0 + 0.54 (13h = 0.54d) + 0.00 (futuro clamped >= 0)

      // ---- Nível 4 (Movimentações): 1 linha por passagem, 0 linhas para m2 ----
      const n4 = res.niveis["4"];
      expect(n4).toHaveLength(7); // 3 de m1 + 0 de m2 + 4 de m3
      expect(n4.filter((l) => l.ref_sku === "REFMOV2")).toHaveLength(0);

      const m1Linhas = n4.filter((l) => l.ref_sku === "REFMOV1");
      expect(m1Linhas).toHaveLength(3);
      // Passagem 1: etapa_alfa (2 dias, fechada, manual, Ana Criadora)
      expect(m1Linhas[0]).toMatchObject({
        nome: "ZZ Vestido Mov 1",
        ref_sku: "REFMOV1",
        colecao: colNome,
        mov_etapa: "Modelagem Especial",
        mov_entrou_em: ts.t_fmt1,
        mov_saiu_em: ts.t_fmt2,
        mov_dias: 2,
        mov_quem_moveu: "Ana Criadora",
        mov_tipo: "Manual",
        mov_em_aberto: "Não",
        tempo_total_etapas_dias: null,
        qtd_movimentacoes: null,
      });
      expect(m1Linhas[0]._modelo_id).toBeUndefined(); // sem chaves reservadas de edição no nível 4

      // Passagem 2: etapa_beta (1 dia, fechada, auto sem gêmeo -> "Automático")
      expect(m1Linhas[1]).toMatchObject({
        mov_etapa: "Piloto Express",
        mov_entrou_em: ts.t_fmt2,
        mov_saiu_em: ts.t_fmt3,
        mov_dias: 1,
        mov_quem_moveu: "Automático",
        mov_tipo: "Automático",
        mov_em_aberto: "Não",
      });

      // Passagem 3: etapa_alfa repetida (3 dias, em aberto até now(), fallback profiles.full_name)
      expect(m1Linhas[2]).toMatchObject({
        mov_etapa: "Modelagem Especial",
        mov_entrou_em: ts.t_fmt3,
        mov_saiu_em: null,
        mov_dias: 3,
        mov_quem_moveu: prof.nome.trim(),
        mov_tipo: "Manual",
        mov_em_aberto: "Sim",
      });

      // Soma por etapa repetida na Tabela Dinâmica: 2 + 3 = 5; soma geral = 6 == tempo_total_etapas_dias do SKU!
      const somaAlfa = m1Linhas.filter((l) => l.mov_etapa === "Modelagem Especial").reduce((acc, l) => acc + Number(l.mov_dias), 0);
      const somaGeral = m1Linhas.reduce((acc, l) => acc + Number(l.mov_dias), 0);
      expect(somaAlfa).toBe(5);
      expect(somaGeral).toBe(r1.tempo_total_etapas_dias);

      // m3: origens e etapa fora do board + clamp >= 0
      const m3Linhas = n4.filter((l) => l.ref_sku === "REFMOV3");
      expect(m3Linhas).toHaveLength(4);
      expect(m3Linhas[0]).toMatchObject({ mov_quem_moveu: "Automático", mov_tipo: "Automático", mov_dias: 0.5, mov_em_aberto: "Não" });
      expect(m3Linhas[1]).toMatchObject({ mov_quem_moveu: "Configuração", mov_tipo: "Configuração", mov_dias: 1, mov_em_aberto: "Não" });
      expect(m3Linhas[2]).toMatchObject({ mov_quem_moveu: "Restauração", mov_tipo: "Restauração", mov_em_aberto: "Não" });
      expect(m3Linhas[3]).toMatchObject({
        mov_etapa: "Etapa Antiga Removida", // fallback initcap para chave fora do board
        mov_quem_moveu: null, // manual sem gêmeo = null
        mov_tipo: "Manual",
        mov_saiu_em: null,
        mov_em_aberto: "Sim",
        mov_dias: 0, // nunca negativo
      });
    });
  });

  it("isolamento multi-tenant: movimentações de outra loja nunca vazam", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const colNome = "ZZ Col Mov MT";

      const mTeste = (await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem) VALUES ($1, 'ZZ MT Teste', 'REFMT1', $2, 'interno') RETURNING id`,
        [T, colNome],
      )).id;
      const mOutro = (await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, ref, colecao, origem) VALUES ($1, 'ZZ MT Outro', 'REFMT2', $2, 'interno') RETURNING id`,
        [AVE_RARA, colNome],
      )).id;
      await c.query("DELETE FROM public.modelo_kanban_historico WHERE modelo_id = ANY ($1::uuid[])", [[mTeste, mOutro]]);
      await c.query(
        `INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at, origem) VALUES
         ($1, $2, 'em_modelagem', now() - interval '2 days', 'manual'),
         ($3, $4, 'aprovado', now() - interval '5 days', 'manual')`,
        [T, mTeste, AVE_RARA, mOutro],
      );
      // Também testa linha anômala de outra loja apontando pro modelo (tenant_id diferente): o filtro h.tenant_id = _tenant bloqueia!
      await c.query(
        `INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at, origem)
         VALUES ($1, $2, 'reprovado', now() - interval '1 day', 'manual')`,
        [AVE_RARA, mTeste],
      );

      const res = await core(c, T, colNome, CAMPOS_MOV, ["1", "4"], null, 0);
      expect(res.total).toBe(1);
      expect(res.niveis["4"]).toHaveLength(1);
      expect(res.niveis["4"][0].ref_sku).toBe("REFMT1");
      expect(res.niveis["1"][0].qtd_movimentacoes).toBe(1);
    });
  });

  it("ACLs: _core fechado para anon/authenticated; wrapper recusado para anon", async () => {
    await withTx(async (c) => {
      await garanteMigrada(c);
      const acl = await um<{ anon_core: boolean; auth_core: boolean; anon_wrap: boolean; auth_wrap: boolean }>(
        c,
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon_core,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS auth_core,
                has_function_privilege('anon', $2, 'EXECUTE') AS anon_wrap,
                has_function_privilege('authenticated', $2, 'EXECUTE') AS auth_wrap`,
        [SIG_CORE, SIG_WRAP],
      );
      expect(acl).toEqual({ anon_core: false, auth_core: false, anon_wrap: false, auth_wrap: true });

      await semUsuario(c);
      await expect(
        c.query("SELECT public.exportar_produtos(NULL, NULL, ARRAY['nome'], ARRAY['4'], 5, 0)"),
      ).rejects.toThrow();
    });
  });

  it("ciclo completo: ida → idempotência → volta LIFO (devolve md5 ANTES e recusa nível 4) → re-ida", async () => {
    await withTx(async (c) => {
      // 1) Ida
      await garanteMigrada(c);
      expect(await md5De(c, SIG_CORE)).toBe(MD5_DEPOIS);

      // 2) Idempotência da ida
      await aplicarArquivo(c, MIG_IDA);
      await c.query("SET LOCAL transaction_timeout = 0");
      expect(await md5De(c, SIG_CORE)).toBe(MD5_DEPOIS);

      // 3) Volta LIFO -> devolve md5 EXATO de ANTES
      await aplicarArquivo(c, MIG_DOWN);
      await c.query("SET LOCAL transaction_timeout = 0");
      expect(await md5De(c, SIG_CORE)).toBe(MD5_ANTES);
      // Após down, nível '4' volta a ser recusado (SAVEPOINT para não abortar a transação)
      await c.query("SAVEPOINT sp_n4_recusa");
      let recusouNivel4 = false;
      try {
        await core(c, T, null, ["nome"], ["4"], 1, 0);
      } catch (e: any) {
        recusouNivel4 = /exportar_nivel_invalido/.test(String(e.message));
        await c.query("ROLLBACK TO SAVEPOINT sp_n4_recusa");
      }
      await c.query("RELEASE SAVEPOINT sp_n4_recusa");
      expect(recusouNivel4).toBe(true);

      // 4) Idempotência da volta
      await aplicarArquivo(c, MIG_DOWN);
      await c.query("SET LOCAL transaction_timeout = 0");
      expect(await md5De(c, SIG_CORE)).toBe(MD5_ANTES);

      // 5) Re-ida -> volta ao md5 DEPOIS e nível '4' volta a funcionar
      await aplicarArquivo(c, MIG_IDA);
      await c.query("SET LOCAL transaction_timeout = 0");
      expect(await md5De(c, SIG_CORE)).toBe(MD5_DEPOIS);
      const ok = await core(c, T, null, ["nome", "mov_etapa"], ["4"], 1, 0);
      expect(ok.niveis["4"]).toBeDefined();
    });
  });
});
