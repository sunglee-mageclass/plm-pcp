/**
 * Auditoria global — Task 3 (Deploy B): as migrations `20261231630000_auditoria_gatilhos` (gatilho do `fn_audit` nas tabelas novas) e `20261231640000_auditoria_acoes` (a ação gravada pela própria função:
 * permissões, papel, aprovar M.O., reprocessar faltas, gerar JSON da Integração e Salvar do Plan. Tecido). Plano docs/superpowers/plans/2026-12-18-auditoria-global.md (D5, D6, RF-2, RF-6) e desenho §4.3.
 *
 * Regra da casa (D6): escrita NO LUGAR (insert/update/delete de uma linha) = GATILHO; escrita que APAGA E REGRAVA tudo = SEÇÃO (a função grava 1 registro). Em cada tabela abaixo a evidência
 * é a prova: "salvar sem mudar nada = 0 linhas", "a linha sai com a loja certa e o autor certo", "uma ação = um registro".
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. As migrations NUNCA são aplicadas de vez: `aplica` as põe DENTRO da txn do teste (`aplicaAudg`, sem BEGIN/COMMIT, nunca `\i`).
 * Enquanto os arquivos não existem, `aplica` não faz nada e a bateria roda contra o banco SEM elas (vermelho "gatilho inexistente", não "arquivo não achado").
 * NÃO se testa "Sistema (…)" em `user_nome`: com origem = 'sistema' o nome fica NULO e quem mostra é a leitura (origem + motivo).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as UT } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { ROOT, AUDG_ARQUIVOS, AUDG_REG, aplicaAudg, voltaAudgSePreciso, dropAudgSePreciso, zeraTravas, lerArquivo, UID, criaUsuario, comoServico, semClaims, erroDe, tentaSql } from "./audg-helpers";
import { CAB_PA, ocPaSalvar, ocPaReceber, itensEstado } from "./oc-itens-helpers";
import { camposLoja, keywordsLoja, modeloInterno, padraoVivo } from "./integracao-helpers";
import { prepara as preparaRegerar, formatoSku, produto as produtoRegerar, geraSkus, comoSistema, rpc as rpcRegerar, tenta as tentaRegerar } from "./regerar-helpers";

const RODA = hasDb && ehBancoLocal();
const M630 = AUDG_ARQUIVOS["630000"];
const M640 = AUDG_ARQUIVOS["640000"];
const temArquivos = () => existsSync(ROOT + M630.mig) && existsSync(ROOT + M640.mig);

const UA = UID(31);
const UB = UID(32);

/** Deixa a 610000…640000 vivas NESTA txn (sem a 600000: a Task 1 tem teste próprio). Sem os arquivos = só até onde existem. */
async function aplica(c: Client, ate: "630000" | "640000" = "640000"): Promise<void> {
  await aplicaAudg(c, ate, { pular600: true });
  await zeraTravas(c);
}

type Linha = {
  acao: string; entidade: string; tabela: string; registro_id: string | null; descricao: string | null; dados: any; tenant_id: string | null; user_id: string | null; user_nome: string | null;
  verbo: string | null; modelo_id: string | null; rotulo: string | null; origem: string | null; motivo: string | null; salvar_id: string | null;
};
/**
 * As linhas de auditoria de uma tabela (e, se vier, de um registro), na ordem em que foram gravadas. O `audit_log` não tem sequência e o `created_at` é o início da txn (igual para todas): a ordem física (`ctid`)
 * pode sair da ordem de gravação quando uma página antiga tem espaço livre (acontece com o gancho AUDG_TXN). Por isso cada linha ganha a posição em que foi VISTA pela 1ª vez (o teste olha depois de cada passo);
 * linhas que aparecem juntas na mesma consulta ficam na ordem física.
 */
const vistas = new Map<string, number>();
async function rows(c: Client, tabela: string, rid: string | null = null): Promise<Linha[]> {
  const r = await c.query(
    `SELECT id, acao, entidade, tabela, registro_id, descricao, dados, tenant_id, user_id, user_nome, verbo, modelo_id, rotulo, origem, motivo, salvar_id
       FROM public.audit_log WHERE tabela = $1 AND ($2::uuid IS NULL OR registro_id = $2) ORDER BY ctid`,
    [tabela, rid],
  );
  for (const x of r.rows) if (!vistas.has(x.id)) vistas.set(x.id, vistas.size);
  return [...r.rows].sort((a, b) => vistas.get(a.id)! - vistas.get(b.id)!) as Linha[];
}
const total = async (c: Client, tabela: string, rid: string | null = null): Promise<number> => (await rows(c, tabela, rid)).length;
const nGatilhos = async (c: Client): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure`)).n;
/** Quantos dos 32 gatilhos DESTA frente já estão na base (com o gancho AUDG_TXN a 630000 já nasce viva na txn): a conta "antes + 32" desconta o que já existia. */
const nMeus = async (c: Client): Promise<number> => {
  const nomes = [...CATALOGOS.map((t) => `audit_${t}`), ...DIVIDIDOS.flatMap((t) => [`audit_${t}`, `audit_${t}_upd`])];
  return (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure AND t.tgname = ANY($1::text[])`, [nomes])).n;
};
const temGatilho = async (c: Client, tabela: string): Promise<boolean> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure AND t.tgrelid = $1::regclass`, ["public." + tabela])).n > 0;
const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

// ───────────────────────── as duas listas (a evidência de cada tabela está no relatório da tarefa) ─────────────────────────
/** GATILHO simples: INSERT, UPDATE e DELETE de uma linha, sem mais nada. */
const CATALOGOS = [
  "papeis", "cores", "cores_apelido", "categorias_produto", "categorias_tecido", "categorias_aviamento", "categorias_fornecedor", "categorias_terceirizado",
  "subcategorias1_produto", "subcategorias2_produto", "subcategorias_tecido", "subcategorias_aviamento", "tipos_insumo", "tipos_colaborador",
  "variantes_tecido", "variantes_aviamento", "ocs_etiqueta", "ocs_p_acabado", "ocs_importado", "grupos_produto", "linhas", "materiais_aviamento",
] as const;
/** GATILHO dividido: INSERT/DELETE sem filtro + UPDATE só quando muda algo que NÃO é carimbo, contador ou espelho. */
const DIVIDIDOS = ["colecoes", "ocs_p_acabado_itens", "ocs_importado_itens", "produtos_acabados", "produtos_importados"] as const;
/** SEM gatilho (decisão do coordenador, opção B): a linha não tem `tenant_id` e o `fn_audit` não acha a loja pela OC-mãe — com gatilho ela sairia sem loja e ninguém a veria. O registro de item vem da própria função de salvar a OC (foto de antes e de depois: `_audit_oc_itens_registrar`). */
const SEGURADAS = ["ocs_tecido_itens", "ocs_aviamento_itens", "ocs_etiqueta_itens"] as const;
/** SEÇÃO (apaga e regrava) ou fora: NENHUM gatilho novo. */
const SEM_GATILHO = ["papel_permissoes", "variantes_etiqueta", "plan_tecido", "plan_tecido_snapshots"] as const;
const NOVOS = [...CATALOGOS, ...DIVIDIDOS];

type Ins = (c: Client, nome: string) => Promise<string>;
const id1 = async (c: Client, sql: string, p: unknown[]): Promise<string> => (await um<{ id: string }>(c, sql, p)).id;
const INSERE: Record<(typeof CATALOGOS)[number], Ins> = {
  papeis: (c, n) => id1(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  cores: (c, n) => id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  cores_apelido: async (c, n) => {
    const cor = await INSERE.cores(c, n + " base");
    return id1(c, `INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id) VALUES ($1, $2, $3) RETURNING id`, [T, n, cor]);
  },
  categorias_produto: (c, n) => id1(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  categorias_tecido: (c, n) => id1(c, `INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  categorias_aviamento: (c, n) => id1(c, `INSERT INTO public.categorias_aviamento (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  categorias_fornecedor: (c, n) => id1(c, `INSERT INTO public.categorias_fornecedor (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  categorias_terceirizado: (c, n) => id1(c, `INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'ate_costura') RETURNING id`, [T, n]),
  subcategorias1_produto: async (c, n) =>
    id1(c, `INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id`, [T, n, await INSERE.categorias_produto(c, n + " cat")]),
  subcategorias2_produto: async (c, n) =>
    id1(c, `INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id`, [T, n, await INSERE.categorias_produto(c, n + " cat")]),
  subcategorias_tecido: async (c, n) =>
    id1(c, `INSERT INTO public.subcategorias_tecido (tenant_id, nome, categoria_tecido_id) VALUES ($1, $2, $3) RETURNING id`, [T, n, await INSERE.categorias_tecido(c, n + " cat")]),
  subcategorias_aviamento: async (c, n) =>
    id1(c, `INSERT INTO public.subcategorias_aviamento (tenant_id, nome, categoria_aviamento_id) VALUES ($1, $2, $3) RETURNING id`, [T, n, await INSERE.categorias_aviamento(c, n + " cat")]),
  tipos_insumo: (c, n) => id1(c, `INSERT INTO public.tipos_insumo (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  tipos_colaborador: (c, n) => id1(c, `INSERT INTO public.tipos_colaborador (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  variantes_tecido: async (c, n) => {
    const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, n + " art"]);
    return id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, $3) RETURNING id`, [T, art, n]);
  },
  variantes_aviamento: async (c, n) => {
    const av = await id1(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id`, [T, n + " avi"]);
    return id1(c, `INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) VALUES ($1, $2, $3) RETURNING id`, [T, av, n]);
  },
  ocs_etiqueta: (c, n) => id1(c, `INSERT INTO public.ocs_etiqueta (tenant_id, numero_pedido) VALUES ($1, $2) RETURNING id`, [T, n]),
  ocs_p_acabado: (c, n) => id1(c, `INSERT INTO public.ocs_p_acabado (tenant_id, numero) VALUES ($1, $2) RETURNING id`, [T, n]),
  ocs_importado: (c, n) => id1(c, `INSERT INTO public.ocs_importado (tenant_id, numero) VALUES ($1, $2) RETURNING id`, [T, n]),
  grupos_produto: (c, n) => id1(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  linhas: (c, n) => id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  materiais_aviamento: (c, n) => id1(c, `INSERT INTO public.materiais_aviamento (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
};
/** O campo de TEXTO que o teste altera em cada tabela (a regra de negócio dela). */
const CAMPO: Record<(typeof CATALOGOS)[number], string> = Object.fromEntries(
  CATALOGOS.map((t) => [t, t === "variantes_tecido" || t === "variantes_aviamento" ? "nome_variante" : t === "ocs_etiqueta" ? "numero_pedido" : t === "ocs_p_acabado" || t === "ocs_importado" ? "numero" : "nome"]),
) as Record<(typeof CATALOGOS)[number], string>;

describe.skipIf(!RODA)("auditoria global — 630000 (gatilhos) e 640000 (ações gravadas pela função)", () => {
  // ───────────────────────── registro e arquivos ─────────────────────────
  describe("registro e arquivos", () => {
    it("as migrations e os inversos existem; o registro do 640000 bate com o cabeçalho ACCEPTED-MD5; o _down devolve os textos de ANTES", () => {
      expect(existsSync(ROOT + M630.mig), M630.mig).toBe(true);
      expect(existsSync(ROOT + M630.down), M630.down).toBe(true);
      expect(existsSync(ROOT + M630.drop!), M630.drop).toBe(true);
      expect(existsSync(ROOT + M640.mig), M640.mig).toBe(true);
      expect(existsSync(ROOT + M640.down), M640.down).toBe(true);
      const reg = AUDG_REG["640000"];
      expect(reg, "AUDG_REG[640000]").toBeTruthy();
      const t640 = lerArquivo(M640.mig);
      const d640 = lerArquivo(M640.down);
      for (const [sig, m] of Object.entries(reg!.MD5)) {
        expect(t640, `640000 ${sig} (depois)`).toContain(m.depois);
        if (m.antes) {
          expect(t640, `640000 ${sig} (antes)`).toContain(m.antes);
          expect(d640, `640000_down ${sig} (antes)`).toContain(m.antes);
        }
      }
    });

    it("cada arquivo: 1 BEGIN e 1 COMMIT em linha própria, lock_timeout, RAISE só ASCII, sem \\i", () => {
      for (const rel of [M630.mig, M630.down, M630.drop!, M640.mig, M640.down]) {
        const t = lerArquivo(rel);
        expect((t.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
        expect((t.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
        expect(t, `${rel} lock_timeout`).toContain("SET LOCAL lock_timeout");
        expect(t, `${rel} client_encoding`).toContain("SET client_encoding = 'UTF8'");
        expect(t, `${rel} sem \\i`).not.toMatch(/^\s*\\i\b/m);
        const semFuncoes = t.replace(/\$function\$[\s\S]*?\$function\$/g, "");   // o texto vivo das 6 funcoes trocadas ja traz mensagem acentuada de ANTES (42501/P0001: o PostgREST nao as engole); so vale o que ESTA migration escreve
        for (const m of semFuncoes.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(/^[\x20-\x7e]*$/.test(m[1]), `${rel} RAISE ASCII: ${m[1]}`).toBe(true);
      }
    });
  });

  // ───────────────────────── 630000: a estrutura ─────────────────────────
  describe("630000 — a estrutura dos gatilhos", () => {
    it("cada tabela da lista tem o gatilho do fn_audit (AFTER, por linha); as divididas têm 2 (INSERT/DELETE e UPDATE com WHEN); as seguradas e as de seção NÃO têm", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        const antes = (await nGatilhos(c)) - (await nMeus(c));
        await aplica(c, "630000");
        for (const t of CATALOGOS) {
          const g = (
            await c.query(
              `SELECT t.tgname, t.tgtype, t.tgenabled, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
                WHERE NOT t.tgisinternal AND t.tgrelid = $1::regclass AND t.tgfoid = 'public.fn_audit()'::regprocedure`,
              ["public." + t],
            )
          ).rows;
          expect(g.length, `${t}: 1 gatilho do fn_audit`).toBe(1);
          expect(g[0].tgname).toBe(`audit_${t}`);
          expect(g[0].tgenabled).toBe("O");
          expect(g[0].def, t).toMatch(/AFTER INSERT OR DELETE OR UPDATE ON public\.\w+ FOR EACH ROW EXECUTE FUNCTION fn_audit\(\)/);
        }
        for (const t of DIVIDIDOS) {
          const g = (
            await c.query(
              `SELECT t.tgname, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
                WHERE NOT t.tgisinternal AND t.tgrelid = $1::regclass AND t.tgfoid = 'public.fn_audit()'::regprocedure ORDER BY t.tgname`,
              ["public." + t],
            )
          ).rows;
          expect(g.map((x) => x.tgname), t).toEqual([`audit_${t}`, `audit_${t}_upd`]);
          expect(g[0].def, t).toMatch(/AFTER INSERT OR DELETE ON/);
          expect(g[0].def, t).not.toMatch(/WHEN/);
          expect(g[1].def, t).toMatch(/AFTER UPDATE ON .* FOR EACH ROW WHEN \(/);
        }
        for (const t of [...SEGURADAS, ...SEM_GATILHO]) expect(await temGatilho(c, t), `${t} NÃO tem gatilho do fn_audit`).toBe(false);
        expect(await nGatilhos(c)).toBe(antes + CATALOGOS.length + DIVIDIDOS.length * 2);
      });
    });

    it("reaplicar a 630000 é idempotente (mesma contagem de gatilhos, sem erro)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        const n = await nGatilhos(c);
        await aplicarArquivo(c, M630.mig);
        await zeraTravas(c);
        expect(await nGatilhos(c)).toBe(n);
      });
    });

    it("sem a 620000 viva a 630000 RECUSA (P0001 audg630_620) e nada muda", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        await voltaAudgSePreciso(c); // devolve o fn_audit de ANTES
        const antes = await nGatilhos(c);
        await c.query("DROP TRIGGER IF EXISTS audit_cores ON public.cores");
        const e = await erroDe(c, await corpoSemTxn(M630.mig));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630_620/);
        expect(await nGatilhos(c)).toBe(antes - 1);
      });
    });

    it("gatilho com OUTRA função no mesmo nome = P0001 audg630_conflito (a 630000 não sobrescreve gatilho de terceiros)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        await c.query("DROP TRIGGER audit_cores ON public.cores");
        await c.query("CREATE OR REPLACE FUNCTION public._audg3_outra() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$");
        await c.query("CREATE TRIGGER audit_cores AFTER INSERT ON public.cores FOR EACH ROW EXECUTE FUNCTION public._audg3_outra()");
        const e = await erroDe(c, await corpoSemTxn(M630.mig));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630_conflito/);
      });
    });
  });

  // ───────────────────────── 630000: cada tabela de gatilho simples ─────────────────────────
  describe("630000 — criou / editou / excluiu, loja e autor certos, sem mudança = 0 linhas", () => {
    for (const t of CATALOGOS) {
      it(`${t}: 1 linha ao criar (loja e autor), 0 ao salvar igual, 1 ao mudar (só o campo), 1 ao excluir (ficha)`, async () => {
        await withTx(async (c) => {
          await aplica(c);
          await comoUsuario(c);
          const campo = CAMPO[t];
          const id = await INSERE[t](c, `AUDG3 ${t}`);
          let l = await rows(c, t, id);
          expect(l.map((x) => x.acao), "criar").toEqual(["criar"]);
          expect(l[0].verbo).toBe("criou");
          expect(l[0].tenant_id).toBe(T);
          expect(l[0].user_id).toBe(UT);
          expect(l[0].origem).toBe("pessoa");
          await c.query(`UPDATE public.${t} SET ${campo} = ${campo} WHERE id = $1`, [id]);
          expect(await total(c, t, id), "salvar igual = 0 linhas").toBe(1);
          await c.query(`UPDATE public.${t} SET ${campo} = ${campo} || ' (2)' WHERE id = $1`, [id]);
          l = await rows(c, t, id);
          expect(l.length).toBe(2);
          expect(l[1].acao).toBe("editar");
          expect(l[1].tenant_id).toBe(T);
          expect(l[1].user_id).toBe(UT);
          expect(l[1].dados[campo]).toEqual({ de: `AUDG3 ${t}`, para: `AUDG3 ${t} (2)` });
          await c.query(`DELETE FROM public.${t} WHERE id = $1`, [id]);
          l = await rows(c, t, id);
          expect(l.length).toBe(3);
          expect(l[2].acao).toBe("excluir");
          expect(l[2].verbo).toBe("excluiu");
          expect(l[2].tenant_id).toBe(T);
          expect(l[2].dados[campo].de).toBe(`AUDG3 ${t} (2)`);
        });
      });
    }

    it("OC (cabeçalho): status → recebido = verbo 'recebeu'; → cancelado = 'cancelou' (a regra única de verbo já é da 610000)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        for (const [t, st, verbo] of [["ocs_etiqueta", "recebido", "recebeu"], ["ocs_etiqueta", "cancelado", "cancelou"], ["ocs_p_acabado", "recebido", "recebeu"], ["ocs_importado", "recebido", "recebeu"]] as const) {
          const id = await INSERE[t](c, `AUDG3 ${t} ${st}`);
          await c.query(`UPDATE public.${t} SET status = $2 WHERE id = $1`, [id, st]);
          const l = await rows(c, t, id);
          expect(l[l.length - 1].verbo, t).toBe(verbo);
        }
      });
    });
  });

  // ───────────────────────── 630000: os gatilhos divididos ─────────────────────────
  describe("630000 — gatilhos divididos (o UPDATE só grava quando muda algo de verdade)", () => {
    it("colecoes: o bump de otb_rev e o `SET id = id` do Plan. Tecido = 0 linhas; mudar o nome = 1; confirmar o OTB (otb_confirmar) = exatamente 1 'confirmou_otb'; excluir = 1", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const id = await id1(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'AUDG3 col') RETURNING id`, [T]);
        expect((await rows(c, "colecoes", id)).map((x) => x.verbo)).toEqual(["criou"]);
        await c.query(`UPDATE public.colecoes SET id = id WHERE id = $1`, [id]); // o que fn_colab_bump_plan faz a cada Salvar do Plan. Tecido
        await c.query(`UPDATE public.colecoes SET nome = nome WHERE id = $1`, [id]);
        expect(await total(c, "colecoes", id), "bump e salvar igual = 0 linhas").toBe(1);
        await c.query(`UPDATE public.colecoes SET orcamento = 1000 WHERE id = $1`, [id]);
        let l = await rows(c, "colecoes", id);
        expect(l.length).toBe(2);
        expect(l[1].dados.orcamento).toEqual({ de: null, para: 1000 });
        await c.query(`SELECT public.otb_confirmar($1)`, [id]);
        l = await rows(c, "colecoes", id);
        expect(l.length, "otb_confirmar = 1 linha só").toBe(3);
        expect(l[2].verbo).toBe("confirmou_otb");
        expect(l[2].tenant_id).toBe(T);
        expect(l[2].user_id).toBe(UT);
        await c.query(`DELETE FROM public.colecoes WHERE id = $1`, [id]);
        l = await rows(c, "colecoes", id);
        expect(l[l.length - 1].verbo).toBe("excluiu");
      });
    });

    it("itens da OC (PA e PI): empurrar a `ordem` = 0 linhas; mudar a quantidade = 1; criar/excluir = 1 cada; a loja vem da própria linha", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        for (const [oc, it, nomeCol] of [["ocs_p_acabado", "ocs_p_acabado_itens", "oc_id"], ["ocs_importado", "ocs_importado_itens", "oc_id"]] as const) {
          const ocId = await INSERE[oc](c, `AUDG3 ${it}`);
          const item = await id1(c, `INSERT INTO public.${it} (tenant_id, ${nomeCol}, ordem, nome_produto) VALUES ($1, $2, 1, 'AUDG3 item') RETURNING id`, [T, ocId]);
          expect((await rows(c, it, item)).map((x) => x.verbo), it).toEqual(["criou"]);
          expect((await rows(c, it, item))[0].tenant_id).toBe(T);
          await c.query(`UPDATE public.${it} SET ordem = ordem + 1000000 WHERE id = $1`, [item]);
          await c.query(`UPDATE public.${it} SET ordem = 1 WHERE id = $1`, [item]);
          expect(await total(c, it, item), `${it}: renumerar a ordem = 0 linhas`).toBe(1);
          await c.query(`UPDATE public.${it} SET qtd_total = 7 WHERE id = $1`, [item]);
          const l = await rows(c, it, item);
          expect(l.length).toBe(2);
          expect(l[1].dados.qtd_total).toEqual({ de: 0, para: 7 });
          await c.query(`DELETE FROM public.${it} WHERE id = $1`, [item]);
          expect((await rows(c, it, item)).pop()!.verbo).toBe("excluiu");
        }
      });
    });

    it("produto acabado: criar, mudar o preço = 1 linha cada; renomear pelo CARD (modelos) = 1 linha em modelos e 0 em produtos_acabados (o espelho não duplica); renomear pelo produto = 1 em modelos e 0 no produto", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const { produtoId, modeloId } = await produtoComCard(c, "AUDG3 PA espelho");
        const criou = await rows(c, "produtos_acabados", produtoId);
        expect(criou.map((x) => x.verbo), "criar o produto + criar o card = só o 'criou' (o vínculo modelo_id é eco do card)").toEqual(["criou"]);
        expect(criou[0].tenant_id).toBe(T);
        const n0 = (await rows(c, "produtos_acabados", produtoId)).length;
        const m0 = await total(c, "modelos", modeloId);
        await c.query(`UPDATE public.modelos SET nome = 'AUDG3 PA renomeado pelo card' WHERE id = $1`, [modeloId]);
        expect(await total(c, "modelos", modeloId), "card renomeado = 1 linha em modelos").toBe(m0 + 1);
        expect(await total(c, "produtos_acabados", produtoId), "o espelho no produto NÃO duplica").toBe(n0);
        expect((await um<{ nome: string }>(c, `SELECT nome FROM public.produtos_acabados WHERE id = $1`, [produtoId])).nome).toBe("AUDG3 PA renomeado pelo card");
        const m1 = await total(c, "modelos", modeloId);
        await c.query(`UPDATE public.produtos_acabados SET nome = 'AUDG3 PA renomeado pelo produto' WHERE id = $1`, [produtoId]);
        expect(await total(c, "modelos", modeloId), "produto renomeado = 1 linha em modelos (o espelho)").toBe(m1 + 1);
        expect(await total(c, "produtos_acabados", produtoId), "e 0 no produto").toBe(n0);
        await c.query(`UPDATE public.produtos_acabados SET valor_unitario = 33 WHERE id = $1`, [produtoId]);
        const l = await rows(c, "produtos_acabados", produtoId);
        expect(l.length, "mudar o valor = 1 linha").toBe(n0 + 1);
        expect(l[l.length - 1].dados.valor_unitario.para).toBe(33);
      });
    });
  });

  // ───────────────────────── 630000: gravação por RPC (a prova do D6 em cada OC) ─────────────────────────
  describe("630000 — OC de Produto Acabado salva pela RPC: itens por diferença = 1 linha por item mexido", () => {
    it("OC com 3 itens: salvar de novo SEM mudar nada = 0 linhas de item e de cabeçalho; mudar 1 item = 1 linha de item; criar a OC = 3 linhas 'criou' de item", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const oc = await ocPaSalvar(c, null, { nome_produto: "AUDG3 item 1", qtd_total: 10, valor_unitario: 5 }, gradeDe(10));
        const cab = async () => (await c.query(`SELECT ${CAB_PA.map((k) => (k.startsWith("data_") ? `${k}::text AS ${k}` : k)).join(", ")} FROM public.ocs_p_acabado WHERE id = $1`, [oc])).rows[0];
        const base = await itensEstado(c, "pa", oc);
        const tres = [...base, ...[2, 3].map((n) => ({ nome_produto: `AUDG3 item ${n}`, qtd_total: 4 * n, valor_unitario: 3, grade_proporcao: {}, grade_detalhe: gradeDe(4 * n), variantes: [] }))];
        await c.query(`SELECT public.salvar_oc_p_acabado_itens($1, $2::jsonb, $3::jsonb, NULL)`, [oc, JSON.stringify(await cab()), JSON.stringify(tres)]);
        const itens = await itensEstado(c, "pa", oc);
        expect(itens.length).toBe(3);
        const nItens = async () => (await c.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = 'ocs_p_acabado_itens' AND registro_id = ANY($1::uuid[])`, [itens.map((i) => i.id)])).rows[0].n as number;
        expect(await nItens(), "2 itens novos = 2 'criou' (+ o 1º da criação)").toBe(3);
        const nCab0 = await total(c, "ocs_p_acabado", oc);
        await c.query(`SELECT public.salvar_oc_p_acabado_itens($1, $2::jsonb, $3::jsonb, NULL)`, [oc, JSON.stringify(await cab()), JSON.stringify(itens)]);
        expect(await nItens(), "salvar igual = 0 linhas de item (a renumeração da ordem não conta)").toBe(3);
        expect(await total(c, "ocs_p_acabado", oc), "nem de cabeçalho (rev e updated_at são ruído)").toBe(nCab0);
        const mexido = itens.map((i, k) => (k === 1 ? { ...i, qtd_total: 100, grade_detalhe: gradeDe(100) } : i));
        await c.query(`SELECT public.salvar_oc_p_acabado_itens($1, $2::jsonb, $3::jsonb, NULL)`, [oc, JSON.stringify(await cab()), JSON.stringify(mexido)]);
        expect(await nItens(), "mudar 1 item = 1 linha").toBe(4);
        const l = (await rows(c, "ocs_p_acabado_itens", itens[1].id)).pop()!;
        expect(l.acao).toBe("editar");
        expect(l.dados.qtd_total).toEqual({ de: 8, para: 100 });
        expect(l.tenant_id).toBe(T);
        expect(l.user_id).toBe(UT);
      });
    });

    it("receber 1 produto de uma OC com 2: o item recebido sai 'editou' (grade recebida) + 'recebeu' (fechamento) e o outro não grava nada", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const p1 = await produtoComCard(c, "AUDG3 rec 1");
        const p2 = await produtoComCard(c, "AUDG3 rec 2");
        const grade = { "0": { P: { pedida: 10 }, M: { pedida: 10 } }, "1": { P: { pedida: 10 }, M: { pedida: 10 } } };
        const oc = await ocPaSalvar(c, null, { nome_produto: "AUDG3 rec 1", produto_acabado_id: p1.produtoId }, grade);
        const cab = (await c.query(`SELECT ${CAB_PA.map((k) => (k.startsWith("data_") ? `${k}::text AS ${k}` : k)).join(", ")} FROM public.ocs_p_acabado WHERE id = $1`, [oc])).rows[0];
        const um1 = (await itensEstado(c, "pa", oc))[0];
        const dois = { nome_produto: "AUDG3 rec 2", produto_acabado_id: p2.produtoId, qtd_total: 40, valor_unitario: 3, grade_proporcao: { P: 1, M: 1 }, grade_detalhe: grade, variantes: [] };
        await c.query(`SELECT public.salvar_oc_p_acabado_itens($1, $2::jsonb, $3::jsonb, NULL)`, [oc, JSON.stringify(cab), JSON.stringify([um1, dois])]);
        const itens = await itensEstado(c, "pa", oc);
        const [a, b] = itens;
        const nB = await total(c, "ocs_p_acabado_itens", b.id);
        const nA = await total(c, "ocs_p_acabado_itens", a.id);
        const rec = { "0": { P: { pedida: 10, recebida: 10, defeito: 0 }, M: { pedida: 10, recebida: 10, defeito: 0 } }, "1": { P: { pedida: 10, recebida: 10, defeito: 0 }, M: { pedida: 10, recebida: 10, defeito: 0 } } };
        await ocPaReceber(c, oc, { data_entrega: "2026-12-10", nota_fiscal: "NF-AUDG3" }, rec, { itemId: a.id });
        const la = await rows(c, "ocs_p_acabado_itens", a.id);
        // O recebimento grava DUAS coisas no item, em 2 UPDATEs separados: a grade recebida (`grade_detalhe`) e o fechamento (status/NF/data). Os dois registros são verdadeiros: 'editou' (a grade) e 'recebeu'.
        // (O `ordem` que aparece no 1º é o ruído conhecido do empurra+renumera da OC; o fn_audit ainda não o ignora — ver o relatório.)
        const novas = la.slice(nA);
        expect(novas.map((x) => x.verbo), "o item recebido: " + JSON.stringify(novas.map((x) => Object.keys(x.dados ?? {})))).toEqual(["editou", "recebeu"]);
        expect(Object.keys(novas[0].dados)).toContain("grade_detalhe");
        expect(Object.keys(novas[1].dados).sort()).toEqual(["data_entrega", "nota_fiscal", "status"]);
        expect(novas[1].dados.status).toEqual({ de: "encomendado", para: "recebido" });
        expect(la[la.length - 1].tenant_id).toBe(T);
        expect(await total(c, "ocs_p_acabado_itens", b.id), "o outro item: nada").toBe(nB);
      });
    });
  });

  // ───────────────────────── tabelas SEGURADAS ─────────────────────────
  describe("itens da OC de tecido / aviamento / insumo (sem tenant_id na linha) — SEM gatilho: o registro vem da própria função (opção B, abaixo)", () => {
    it("essas 3 tabelas NÃO têm gatilho do fn_audit (a linha sairia sem loja = invisível para a loja e para quem tem Ver Auditoria)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        for (const t of SEGURADAS) {
          expect(await temGatilho(c, t), t).toBe(false);
          expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'tenant_id'`, [t])).n, `${t} sem tenant_id`).toBe(0);
        }
      });
    });
  });

  // ───────────────────────── 640000: itens das OCs (foto de antes, foto de depois: 1 registro por Salvar) ─────────────────────────
  describe("640000 — itens das OCs de tecido / aviamento / insumo: 1 registro por Salvar, só quando algum item mudou de verdade (opção B)", () => {
    type FamId = "tecido" | "aviamento" | "insumo";
    /** Uma opção de item: o material + a cor (a variante), com o texto que a auditoria escreve para ela. */
    type Op = { mat: string; vid: string; label: string };
    type It = { op: Op; qp: number; qr?: number; preco?: number | null; canc?: boolean };
    type Fam = {
      id: FamId; tabela: string; entidade: string; num: string; colVar: string; ops: [Op, Op, Op];
      payload: (i: It) => any;
      troca: (linha: any, op: Op) => any;
      estado: (c: Client, oc: string) => Promise<any[]>;
      salva: (c: Client, oc: string | null, itens: any[], extra?: Record<string, unknown>) => Promise<string>;
    };
    const cor = (c: Client, nome: string) => id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, nome]);
    const NUMEROS = { tecido: "AUDG3-T-90001", aviamento: "AUDG3-A-90001", insumo: "AUDG3-I-90001" } as const;

    /** A fábrica de cada família: cria o material, as cores e devolve como salvar (pela RPC que a tela chama) e reler os itens. Tudo morre no ROLLBACK. */
    async function monta(c: Client, id: FamId, nomes: [string, string] = ["AUDG3 Azul", "AUDG3 Verde"]): Promise<Fam> {
      const emp = (await um<{ id: string }>(c, `SELECT id FROM public.empresas WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
      const azul = await cor(c, nomes[0]);
      const verde = await cor(c, nomes[1]);
      const num = NUMEROS[id];
      const cab = { numero_pedido: num, responsavel_nome: null, empresa_id: emp, representante_id: null, data_pedido: "2026-12-01", data_prevista_entrega: "2026-12-30", data_entrega: null, prazo_pagamento: "30", quantidade_prazos: 1, nf_url: null, parcelas_recebimento: [], status: "encomendado" };
      const num2 = (k: string) => `${k}::float8 AS ${k}`;
      if (id === "tecido") {
        const art = (n: string) => id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, n]);
        const vt = (a: string, cr: string) => id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, a, cr]);
        const malha = await art("AUDG3 Malha");
        const linho = await art("AUDG3 Linho");
        const ops: [Op, Op, Op] = [
          { mat: malha, vid: await vt(malha, azul), label: `AUDG3 Malha - ${nomes[0]}` },
          { mat: linho, vid: await vt(linho, azul), label: `AUDG3 Linho - ${nomes[0]}` },
          { mat: malha, vid: await vt(malha, verde), label: `AUDG3 Malha - ${nomes[1]}` },
        ];
        return {
          id, tabela: "ocs_tecido", entidade: "Itens da OC de Tecido", num, colVar: "variante_tecido_id", ops,
          payload: (i) => ({ id: null, artigo_id: i.op.mat, artigo_numero: 1, variante_tecido_id: i.op.vid, quantidade_pedida: i.qp, quantidade_recebida: i.qr ?? 0, rendimento: null, cancelado: !!i.canc, preco: i.preco ?? null }),
          troca: (l, op) => ({ ...l, artigo_id: op.mat, variante_tecido_id: op.vid }),
          estado: async (c2, oc) => (await c2.query(`SELECT id, artigo_id, artigo_numero, variante_tecido_id, ${num2("quantidade_pedida")}, ${num2("quantidade_recebida")}, ${num2("rendimento")}, cancelado, ${num2("preco")} FROM public.ocs_tecido_itens WHERE oc_tecido_id = $1 ORDER BY created_at, id`, [oc])).rows,
          salva: async (c2, oc, itens, extra = {}) => id1(c2, `SELECT public.salvar_oc_tecido($1::uuid, $2::jsonb, $3::jsonb, null::int, null::jsonb) AS id`, [oc, JSON.stringify({ ...cab, ...extra }), JSON.stringify(itens)]),
        };
      }
      if (id === "aviamento") {
        const avi = (n: string) => id1(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id`, [T, n]);
        const va = (a: string, cr: string) => id1(c, `INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, a, cr]);
        const botao = await avi("AUDG3 Botao");
        const ziper = await avi("AUDG3 Ziper");
        const ops: [Op, Op, Op] = [
          { mat: botao, vid: await va(botao, azul), label: `AUDG3 Botao - ${nomes[0]}` },
          { mat: ziper, vid: await va(ziper, azul), label: `AUDG3 Ziper - ${nomes[0]}` },
          { mat: botao, vid: await va(botao, verde), label: `AUDG3 Botao - ${nomes[1]}` },
        ];
        return {
          id, tabela: "ocs_aviamento", entidade: "Itens da OC de Aviamento", num, colVar: "variante_aviamento_id", ops,
          payload: (i) => ({ id: null, aviamento_id: i.op.mat, variante_aviamento_id: i.op.vid, quantidade_pedida: i.qp, quantidade_recebida: i.qr ?? 0, cancelado: !!i.canc, preco: i.preco ?? null }),
          troca: (l, op) => ({ ...l, aviamento_id: op.mat, variante_aviamento_id: op.vid }),
          estado: async (c2, oc) => (await c2.query(`SELECT id, aviamento_id, variante_aviamento_id, ${num2("quantidade_pedida")}, ${num2("quantidade_recebida")}, cancelado, ${num2("preco")} FROM public.ocs_aviamento_itens WHERE oc_aviamento_id = $1 ORDER BY created_at, id`, [oc])).rows,
          // 4 args explícitos: a de 3 args é uma sobrecarga morta (qualquer chamada dá "is not unique")
          salva: async (c2, oc, itens, extra = {}) => id1(c2, `SELECT public.salvar_oc_aviamento($1::uuid, $2::jsonb, $3::jsonb, null::int) AS id`, [oc, JSON.stringify({ ...cab, ...extra }), JSON.stringify(itens)]),
        };
      }
      const etq = (n: string) => id1(c, `INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]);
      const ve = (e: string, tam: string, cr: string) => id1(c, `INSERT INTO public.variantes_etiqueta (tenant_id, etiqueta_id, tamanho, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, e, tam, cr]);
      const etiqueta = await etq("AUDG3 Etiqueta");
      const lacre = await etq("AUDG3 Lacre");
      const ops: [Op, Op, Op] = [
        { mat: etiqueta, vid: await ve(etiqueta, "P", azul), label: `AUDG3 Etiqueta - P ${nomes[0]}` },
        { mat: lacre, vid: await ve(lacre, "G", azul), label: `AUDG3 Lacre - G ${nomes[0]}` },
        { mat: etiqueta, vid: await ve(etiqueta, "M", verde), label: `AUDG3 Etiqueta - M ${nomes[1]}` },
      ];
      return {
        id, tabela: "ocs_etiqueta", entidade: "Itens da OC de Insumo", num, colVar: "variante_etiqueta_id", ops,
        payload: (i) => ({ id: null, etiqueta_id: i.op.mat, variante_etiqueta_id: i.op.vid, quantidade_pedida: i.qp, quantidade_recebida: i.qr ?? 0, preco: i.preco ?? null, cancelado: !!i.canc }),
        troca: (l, op) => ({ ...l, etiqueta_id: op.mat, variante_etiqueta_id: op.vid }),
        estado: async (c2, oc) => (await c2.query(`SELECT id, etiqueta_id, variante_etiqueta_id, ${num2("quantidade_pedida")}, ${num2("quantidade_recebida")}, ${num2("preco")}, cancelado FROM public.ocs_etiqueta_itens WHERE oc_etiqueta_id = $1 ORDER BY created_at, id`, [oc])).rows,
        salva: async (c2, oc, itens, extra = {}) => id1(c2, `SELECT public.salvar_oc_etiqueta($1::uuid, $2::jsonb, $3::jsonb, null::int) AS id`, [oc, JSON.stringify({ ...cab, nfs: [], ...extra }), JSON.stringify(itens)]),
      };
    }
    /** Os registros de ITEM desta OC (o cabeçalho tem os dele, do gatilho). */
    const doItens = async (c: Client, f: Fam, oc: string): Promise<Linha[]> => (await rows(c, f.tabela, oc)).filter((x) => x.entidade === f.entidade);
    /** A linha de item de uma opção (pela variante). */
    const deOp = (f: Fam, est: any[], op: Op) => est.find((e) => e[f.colVar] === op.vid);
    /** A máscara da 650000: a chave é de valor sensível (esconde de quem não vê custo)? */
    const sensivel = async (c: Client, tabela: string, chave: string): Promise<boolean> => (await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, $2) AS s`, [tabela, chave])).s;

    for (const id of ["tecido", "aviamento", "insumo"] as const) {
      describe(`OC de ${id}`, () => {
        it("criar a OC com 2 itens = 1 registro 'editou' (itens acrescentados) com loja, OC e autor; o preço só numa chave de preço, nunca na descrição", async () => {
          await withTx(async (c) => {
            await aplica(c);
            await comoUsuario(c);
            const f = await monta(c, id);
            const [o1, o2] = f.ops;
            const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 }), f.payload({ op: o2, qp: 20 })]);
            const l = await doItens(c, f, oc);
            expect(l.length, "1 registro por Salvar").toBe(1);
            expect(l[0]).toMatchObject({ acao: "editar", verbo: "editou", entidade: f.entidade, tabela: f.tabela, registro_id: oc, tenant_id: T, user_id: UT, origem: "pessoa", salvar_id: null });
            expect(l[0].user_nome).toBeTruthy();
            expect(l[0].descricao).toBe(`Alterou os itens da OC ${f.num}: 2 acrescentados`);
            expect(l[0].descricao).not.toMatch(/5[.,]5|R\$/);
            const d = l[0].dados;
            expect(d[`${o1.label} · Status`]).toEqual({ de: null, para: "acrescentado" });
            expect(d[`${o1.label} · Quantidade pedida`]).toEqual({ de: null, para: 10 });
            expect(d[`${o1.label} · Preço`]).toEqual({ de: null, para: 5.5 });
            expect(d[`${o2.label} · Quantidade pedida`]).toEqual({ de: null, para: 20 });
            expect(d[`${o2.label} · Preço`], "item sem preço = sem a chave").toBeUndefined();
          });
        });

        it("Salvar sem mudar nada = 0 registros; dois Salvar iguais seguidos = 0; o mesmo valor escrito de outro jeito ('10.00', 5.50) = 0; mexer só no cabeçalho = 0 de item", async () => {
          await withTx(async (c) => {
            await aplica(c);
            await comoUsuario(c);
            const f = await monta(c, id);
            const [o1, o2] = f.ops;
            const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 }), f.payload({ op: o2, qp: 20 })]);
            expect((await doItens(c, f, oc)).length).toBe(1);
            await f.salva(c, oc, await f.estado(c, oc));
            await f.salva(c, oc, await f.estado(c, oc));
            expect((await doItens(c, f, oc)).length, "iguais, uma e outra vez").toBe(1);
            const texto = (await f.estado(c, oc)).map((e) => ({ ...e, quantidade_pedida: Number(e.quantidade_pedida).toFixed(2), preco: e.preco == null ? null : Number(e.preco).toFixed(2) }));
            await f.salva(c, oc, texto);
            expect((await doItens(c, f, oc)).length, "mesmo número escrito de outro jeito").toBe(1);
            await f.salva(c, oc, await f.estado(c, oc), { data_prevista_entrega: "2026-12-31" });
            expect((await doItens(c, f, oc)).length, "só o cabeçalho mudou: o registro de item não sai").toBe(1);
          });
        });

        it("mudar quantidade pedida/recebida, preço e cancelar = 1 registro com de→para POR ITEM (e só o que mudou); o item que não mexeu não aparece", async () => {
          await withTx(async (c) => {
            await aplica(c);
            await comoUsuario(c);
            const f = await monta(c, id);
            const [o1, o2, o3] = f.ops;
            const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 }), f.payload({ op: o2, qp: 20 }), f.payload({ op: o3, qp: 30 })]);
            const est = await f.estado(c, oc);
            deOp(f, est, o1).quantidade_pedida = 12;
            deOp(f, est, o1).quantidade_recebida = 8;
            deOp(f, est, o1).preco = 6.5;
            deOp(f, est, o2).cancelado = true;
            await f.salva(c, oc, est);
            const l = await doItens(c, f, oc);
            expect(l.length, "criar (1) + este Salvar (1)").toBe(2);
            expect(l[1]).toMatchObject({ acao: "editar", verbo: "editou", registro_id: oc, tenant_id: T, user_id: UT, origem: "pessoa", salvar_id: null });
            expect(l[1].dados).toEqual({
              [`${o1.label} · Quantidade pedida`]: { de: 10, para: 12 },
              [`${o1.label} · Quantidade recebida`]: { de: 0, para: 8 },
              [`${o1.label} · Preço`]: { de: 5.5, para: 6.5 },
              [`${o2.label} · Cancelado`]: { de: false, para: true },
            });
            expect(l[1].descricao).toBe(`Alterou os itens da OC ${f.num}: 2 alterados`);
            expect(l[1].descricao).not.toMatch(/6[.,]5|R\$/);
          });
        });

        it("tirar um item e acrescentar outro no mesmo Salvar = 1 registro (tirado: o que tinha; acrescentado: o que entrou)", async () => {
          await withTx(async (c) => {
            await aplica(c);
            await comoUsuario(c);
            const f = await monta(c, id);
            const [o1, o2, o3] = f.ops;
            const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5 }), f.payload({ op: o2, qp: 20, preco: 7 })]);
            const est = await f.estado(c, oc);
            await f.salva(c, oc, [deOp(f, est, o1), f.payload({ op: o3, qp: 30 })]);
            const l = await doItens(c, f, oc);
            expect(l.length).toBe(2);
            expect(l[1].dados).toEqual({
              [`${o2.label} · Status`]: { de: "na OC", para: "tirado" },
              [`${o2.label} · Quantidade pedida`]: { de: 20, para: null },
              [`${o2.label} · Preço`]: { de: 7, para: null },
              [`${o3.label} · Status`]: { de: null, para: "acrescentado" },
              [`${o3.label} · Quantidade pedida`]: { de: null, para: 30 },
            });
            expect(l[1].descricao).toBe(`Alterou os itens da OC ${f.num}: 1 acrescentado, 1 tirado`);
          });
        });

        it("trocar a cor e depois o material de um item = 1 registro cada, com a variante de→para (o texto do material + cor)", async () => {
          await withTx(async (c) => {
            await aplica(c);
            await comoUsuario(c);
            const f = await monta(c, id);
            const [o1, o2, o3] = f.ops;
            const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10 })]);
            let est = await f.estado(c, oc);
            await f.salva(c, oc, [f.troca(est[0], o3)]);
            let l = await doItens(c, f, oc);
            expect(l.length).toBe(2);
            expect(l[1].dados).toEqual({ [`${o3.label} · Variante`]: { de: o1.label, para: o3.label } });
            expect(l[1].descricao).toBe(`Alterou os itens da OC ${f.num}: 1 alterado`);
            est = await f.estado(c, oc);
            await f.salva(c, oc, [f.troca(est[0], o2)]);
            l = await doItens(c, f, oc);
            expect(l.length).toBe(3);
            expect(l[2].dados).toEqual({ [`${o2.label} · Variante`]: { de: o3.label, para: o2.label } });
          });
        });
      });
    }

    it("a máscara da 650000: as chaves de PREÇO são as que ela esconde de quem não vê custo; quantidade, cancelado, status e variante seguem à vista", async () => {
      await withTx(async (c) => {
        await aplicaAudg(c, "650000");
        await zeraTravas(c);
        await comoUsuario(c);
        for (const id of ["tecido", "aviamento", "insumo"] as const) {
          const f = await monta(c, id, [`AUDG3 Azul ${id}`, `AUDG3 Verde ${id}`]);
          const [o1] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 })]);
          const dados = (await doItens(c, f, oc))[0].dados as Record<string, unknown>;
          expect(Object.keys(dados).length, `${id}: chaves`).toBeGreaterThanOrEqual(3);
          for (const k of Object.keys(dados)) {
            const esperado = k.endsWith(" · Preço");
            expect(await sensivel(c, f.tabela, k), `${id}: ${k}`).toBe(esperado);
          }
          for (const k of [`${o1.label} · Variante`, `${o1.label} · Cancelado`, `${o1.label} · Quantidade recebida`]) expect(await sensivel(c, f.tabela, k), `${id}: ${k}`).toBe(false);
        }
      });
    });

    it("com o papel REAL de login (SET ROLE authenticated, sem EXECUTE nas auxiliares): o Salvar das 3 OCs grava o registro dos itens (as RPCs são DEFINER)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        for (const id of ["tecido", "aviamento", "insumo"] as const) {
          const f = await monta(c, id, [`AUDG3 Azul ${id}`, `AUDG3 Verde ${id}`]);
          const [o1] = f.ops;
          await comoUsuario(c);
          await c.query("SET LOCAL ROLE authenticated");
          let oc: string;
          try {
            oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 })]);
          } finally {
            await c.query("RESET ROLE");
          }
          const l = await doItens(c, f, oc);
          expect(l.length, `${id}: 1 registro`).toBe(1);
          expect(l[0], id).toMatchObject({ user_id: UT, verbo: "editou", origem: "pessoa", tenant_id: T, registro_id: oc });
        }
      });
    });

    it("a máscara da 650000 aplicada ao `dados` de verdade (_auditoria_dados_mascarados): o preço some de quem não vê custo; o texto de status segue à vista", async () => {
      await withTx(async (c) => {
        await aplicaAudg(c, "650000");
        await zeraTravas(c);
        await comoUsuario(c);
        for (const id of ["tecido", "aviamento", "insumo"] as const) {
          const f = await monta(c, id, [`AUDG3 Azul ${id}`, `AUDG3 Verde ${id}`]);
          const [o1] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 })]);
          const dados = (await doItens(c, f, oc))[0].dados as Record<string, { de: unknown; para: unknown }>;
          const m = (await um<{ m: Record<string, { de: unknown; para: unknown; oculto?: boolean }> }>(c, `SELECT public._auditoria_dados_mascarados($1, $2::jsonb) AS m`, [f.tabela, JSON.stringify(dados)])).m;
          const oculto = { de: null, para: null, oculto: true };
          expect(m[`${o1.label} · Preço`], `${id}: preço`).toEqual(oculto);
          expect(m[`${o1.label} · Status`], `${id}: status`).toEqual(dados[`${o1.label} · Status`]);
          // A quantidade (número) hoje também some para quem não vê custo: a lista de números da 650000 (`_auditoria_numjson_ok`) não tem "quantidade pedida/recebida". Não é vazamento (fecha para o lado seguro) e não é arquivo meu: fica no relatório da Task 3 para a Task 4 decidir; por isso o teste não trava esse comportamento.
          expect(m[`${o1.label} · Quantidade pedida`], `${id}: quantidade pedida (hoje oculta; sem asserção de propósito)`).toBeDefined();
        }
      });
    });
  });

  // ───────────────────────── 640000: reset_loja e regerar_skus_loja_aplicar (opção A: o INSERT direto ganha verbo, origem e autor) ─────────────────────────
  describe("640000 — reset_loja e regerar_skus_loja_aplicar: o texto da ação não muda ('resetar' / 'regerar_skus_loja'); a linha ganha verbo 'editou', origem e autor", () => {
    it("reset_loja: 1 linha (acao 'resetar', entidade Loja, tabela tenants, sem loja), verbo editou, origem pessoa, autor e nome preenchidos", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const loja = (await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('AUDG3 Loja a resetar') RETURNING id`)).id;
        await c.query(`SELECT public.reset_loja($1)`, [loja]);
        const l = (await rows(c, "tenants", loja)).filter((x) => x.acao === "resetar");
        expect(l.length, "1 registro do reset").toBe(1);
        expect(l[0]).toMatchObject({ acao: "resetar", entidade: "Loja", tabela: "tenants", registro_id: loja, tenant_id: null, user_id: UT, verbo: "editou", origem: "pessoa", salvar_id: null, descricao: 'Resetou Loja "AUDG3 Loja a resetar"' });
        expect(l[0].user_nome).toBeTruthy();
      });
    });

    it("regerar_skus_loja_aplicar: a linha-resumo (acao 'regerar_skus_loja', SKU, modelo_skus, com a loja) ganha verbo editou, origem pessoa e o autor", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await preparaRegerar(c, null);
        await formatoSku(c);
        const k = await produtoRegerar(c, { ref: "AUDG3R1" });
        await geraSkus(c, k.m);
        await comoSistema(c, () => c.query("UPDATE public.modelos SET ref = $2 WHERE id = $1", [k.m, "AUDG3R1N"]));
        const pg = await rpcRegerar(c, "public.regerar_skus_loja_previa($1::uuid, $2::uuid, $3::integer)", [T, null, 25]);
        const item = (pg.itens as any[]).find((i) => i.modelo_id === k.m);
        const r = await tentaRegerar(c, "SELECT public.regerar_skus_loja_aplicar($1::uuid, $2::jsonb) AS v", [T, JSON.stringify([{ modelo_id: item.modelo_id, assinatura: item.assinatura }])]);
        expect(r.ok, JSON.stringify(r)).toBe(true);
        // só os desta txn (a cópia já traz registros antigos com a mesma ação): o created_at de todas as linhas da txn é o início dela (now())
        const l = (await c.query(
          `SELECT acao, entidade, tabela, registro_id, descricao, tenant_id, user_id, user_nome, verbo, origem, salvar_id FROM public.audit_log WHERE acao = 'regerar_skus_loja' AND created_at = now()`,
        )).rows as Linha[];
        expect(l.length, "1 registro-resumo por página gravada").toBe(1);
        expect(l[0]).toMatchObject({ acao: "regerar_skus_loja", entidade: "SKU", tabela: "modelo_skus", registro_id: null, tenant_id: T, user_id: UT, verbo: "editou", origem: "pessoa", salvar_id: null, descricao: "Regerou os SKUs de 1 produto(s) (lote da loja)" });
        expect(l[0].user_nome).toBeTruthy();
      });
    });
  });

  // ───────────────────────── 640000: set_user_permissions ─────────────────────────
  describe("640000 — set_user_permissions: 1 registro crítico com + / − e o gatilho de user_permissions calado só ali dentro", () => {
    const P = (v: { [p: string]: [boolean, boolean] }) => JSON.stringify(Object.entries(v).map(([pagina, [ver, ed]]) => ({ pagina, pode_ver: ver, pode_editar: ed })));
    const setPerm = (c: Client, perms: string) => c.query(`SELECT public.set_user_permissions($1, $2, $3::jsonb)`, [UA, T, perms]);

    it("muda as permissões = 1 registro (verbo editou, crítico, autor e loja certos, +N/−M); repetir igual = 0; tirar = 1 de novo; as linhas por página NÃO saem", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await criaUsuario(c, UA, T, "Pessoa AUDG A");
        await comoUsuario(c);
        const n0 = await total(c, "user_permissions");
        await setPerm(c, P({ dashboard_colecao: [true, false], planejamento: [true, true] }));
        let l = (await rows(c, "user_permissions")).slice(n0);
        expect(l.length, "1 registro, não 1 por página").toBe(1);
        expect(l[0].registro_id).toBe(UA);
        expect(l[0].verbo).toBe("editou");
        expect(l[0].acao).toBe("editar");
        expect(l[0].entidade).toBe("Permissões de Usuário");
        expect(l[0].tenant_id).toBe(T);
        expect(l[0].user_id).toBe(UT);
        expect(l[0].origem).toBe("pessoa");
        expect(l[0].descricao).toBe("Alterou permissões de Pessoa AUDG A: +2, -0");
        expect(l[0].dados.dashboard_colecao).toEqual({ de: "sem acesso", para: "ver" });
        expect(l[0].dados.planejamento).toEqual({ de: "sem acesso", para: "ver e editar" });
        await setPerm(c, P({ dashboard_colecao: [true, false], planejamento: [true, true] }));
        expect(await total(c, "user_permissions"), "igual = 0 registros").toBe(n0 + 1);
        await setPerm(c, P({ dashboard_colecao: [true, true] }));
        l = (await rows(c, "user_permissions")).slice(n0 + 1);
        expect(l.length).toBe(1);
        expect(l[0].descricao).toBe("Alterou permissões de Pessoa AUDG A: +0, -1, ~1");
        expect(l[0].dados.dashboard_colecao).toEqual({ de: "ver", para: "ver e editar" });
        expect(l[0].dados.planejamento).toEqual({ de: "ver e editar", para: "sem acesso" });
      });
    });

    it("o silêncio vale SÓ dentro da função: depois dela, um DELETE direto em user_permissions volta a ser registrado; o valor anterior da chave é devolvido", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await criaUsuario(c, UA, T, "Pessoa AUDG A");
        await comoUsuario(c);
        await c.query(`SELECT set_config('app.audit_silencio', 'outra_tabela', true)`);
        await setPerm(c, P({ dashboard_colecao: [true, false] }));
        expect((await um<{ v: string }>(c, `SELECT current_setting('app.audit_silencio', true) AS v`)).v, "devolve o valor de antes").toBe("outra_tabela");
        const n0 = await total(c, "user_permissions");
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [UA]);
        const l = (await rows(c, "user_permissions")).slice(n0);
        expect(l.length, "o gatilho voltou a registrar").toBeGreaterThanOrEqual(1);
        expect(l[0].verbo).toBe("excluiu");
      });
    });

    it("falha ao registrar (CRÍTICA): a função inteira volta com auditoria_obrigatoria e as permissões ficam como estavam", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await criaUsuario(c, UA, T, "Pessoa AUDG A");
        await comoUsuario(c);
        await setPerm(c, P({ dashboard_colecao: [true, false] }));
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg3_forca CHECK (entidade <> 'Permissões de Usuário') NOT VALID`);
        const e = await erroDe(c, `SELECT public.set_user_permissions('${UA}', '${T}', '${P({ dashboard_colecao: [true, true] })}'::jsonb)`);
        expect(e.code).toBe("P0001");
        expect(e.message).toBe("auditoria_obrigatoria: user_permissions");
        const p = await um<{ ed: boolean }>(c, `SELECT pode_editar AS ed FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UA]);
        expect(p.ed, "a gravação do negócio voltou").toBe(false);
      });
    });

    it("excluir o usuário pela CHAVE DE SERVIÇO (cabeçalho do autor): as permissões apagadas saem registradas, com o autor do cabeçalho e a ficha", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await criaUsuario(c, UA, T, "Pessoa AUDG A");
        await criaUsuario(c, UB, T, "Pessoa AUDG B");
        await comoUsuario(c);
        await setPerm(c, P({ dashboard_colecao: [true, false], planejamento: [true, true] }));
        await comoServico(c, { ator: UB });
        const n0 = await total(c, "user_permissions");
        await c.query(`DELETE FROM public.users WHERE id = $1`, [UA]);
        const l = (await rows(c, "user_permissions")).slice(n0);
        expect(l.length, "uma linha por permissão apagada").toBe(2);
        for (const x of l) {
          expect(x.verbo).toBe("excluiu");
          expect(x.user_id).toBe(UB);
          expect(x.origem).toBe("pessoa");
          expect(x.tenant_id).toBe(T);
          expect(x.dados.pagina.de).toMatch(/dashboard_colecao|planejamento/);
        }
      });
    });
  });

  // ───────────────────────── 640000: salvar_papel ─────────────────────────
  describe("640000 — salvar_papel: 1 registro 'Papel' (criou/editou) com nome e +/− de páginas; sem mudança = 0; excluir = 1", () => {
    const salva = (c: Client, id: string | null, nome: string, desc: string | null, perms: unknown[]) =>
      um<{ r: string }>(c, `SELECT public.salvar_papel($1, $2, $3, $4, $5::jsonb) AS r`, [id, T, nome, desc, JSON.stringify(perms)]).then((x) => x.r);
    const pg = (pagina: string, ver: boolean, ed: boolean) => ({ pagina, pode_ver: ver, pode_editar: ed });

    it("papel novo = 1 'criou'; mudar o nome = 1 'editou' com Nome de→para; mudar as páginas = 1 com +/−; salvar igual = 0; as linhas de papel_permissoes não saem", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const id = await salva(c, null, "AUDG3 Papel", null, [pg("dashboard_colecao", true, false)]);
        let l = await rows(c, "papeis", id);
        expect(l.length, "criou = 1 registro (não 1 do gatilho + 1 da função)").toBe(1);
        expect(l[0].verbo).toBe("criou");
        expect(l[0].acao).toBe("criar");
        expect(l[0].entidade).toBe("Papel");
        expect(l[0].tenant_id).toBe(T);
        expect(l[0].user_id).toBe(UT);
        expect(l[0].dados.dashboard_colecao).toEqual({ de: "sem acesso", para: "ver" });
        expect(await total(c, "papel_permissoes")).toBe(0);
        await salva(c, id, "AUDG3 Papel", null, [pg("dashboard_colecao", true, false)]);
        expect(await total(c, "papeis", id), "salvar igual = 0").toBe(1);
        await salva(c, id, "AUDG3 Papel 2", "descrição nova", [pg("dashboard_colecao", true, false)]);
        l = await rows(c, "papeis", id);
        expect(l.length).toBe(2);
        expect(l[1].verbo).toBe("editou");
        expect(l[1].dados.Nome).toEqual({ de: "AUDG3 Papel", para: "AUDG3 Papel 2" });
        await salva(c, id, "AUDG3 Papel 2", "descrição nova", [pg("planejamento", true, true)]);
        l = await rows(c, "papeis", id);
        expect(l.length).toBe(3);
        expect(l[2].dados.dashboard_colecao).toEqual({ de: "ver", para: "sem acesso" });
        expect(l[2].dados.planejamento).toEqual({ de: "sem acesso", para: "ver e editar" });
        expect(l[2].descricao).toBe('Alterou o papel "AUDG3 Papel 2": +1, -1');
        await c.query(`SELECT public.excluir_papel($1, $2)`, [id, T]);
        l = await rows(c, "papeis", id);
        expect(l.length, "excluir = 1 (o gatilho; a ficha vem pronta)").toBe(4);
        expect(l[3].verbo).toBe("excluiu");
      });
    });

    it("a função cala só `papeis` por dentro; depois dela, um UPDATE direto em papeis volta a ser registrado", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const id = await salva(c, null, "AUDG3 Papel guc", null, []);
        const n0 = await total(c, "papeis", id);
        await c.query(`UPDATE public.papeis SET nome = 'AUDG3 direto' WHERE id = $1`, [id]);
        expect(await total(c, "papeis", id)).toBe(n0 + 1);
      });
    });

    it("falha ao registrar (CRÍTICA): salvar_papel volta inteiro (papel novo não nasce) com auditoria_obrigatoria", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg3_forca CHECK (entidade <> 'Papel') NOT VALID`);
        const e = await erroDe(c, `SELECT public.salvar_papel(NULL, '${T}', 'AUDG3 nao nasce', NULL, '[]'::jsonb)`);
        expect(e.code).toBe("P0001");
        expect(e.message).toBe("auditoria_obrigatoria: papeis");
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.papeis WHERE nome = 'AUDG3 nao nasce'`)).n).toBe(0);
      });
    });
  });

  // ───────────────────────── 640000: aprovar M.O. ─────────────────────────
  describe("640000 — aprovar_servico_mo: o registro de seção vira 'Aprovou' / 'Reprovou' (1 linha, a mesma de hoje)", () => {
    async function cardComMo(c: Client): Promise<{ modelo: string; linha: string }> {
      await comoUsuario(c);
      const modelo = await id1(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento) VALUES ($1, 'AUDG3 MO', 'interno', 'planejado') RETURNING id`, [T]);
      const cat = await id1(c, `INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, 'AUDG3 Costura', 'ate_costura') RETURNING id`, [T]);
      const linha = await id1(c, `INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 10) RETURNING id`, [T, modelo, cat]);
      return { modelo, linha };
    }
    const secao = async (c: Client, m: string) => (await rows(c, "modelo_servico_mo", m)).filter((x) => x.entidade === "Mão de obra");

    it("aprovar = 1 linha 'Mão de obra' verbo aprovou; repetir = 0; reprovar com motivo = 1 'reprovou'; a mesma identidade de hoje (registro = o card, dados, acao editar)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const { modelo, linha } = await cardComMo(c);
        const n0 = (await secao(c, modelo)).length;
        await c.query(`SELECT public.aprovar_servico_mo($1, $2, true, NULL)`, [modelo, linha]);
        let l = (await secao(c, modelo)).slice(n0);
        expect(l.length, "1 linha").toBe(1);
        expect(l[0].verbo).toBe("aprovou");
        expect(l[0].acao).toBe("editar");
        expect(l[0].registro_id).toBe(modelo);
        expect(l[0].modelo_id).toBe(modelo);
        expect(l[0].tenant_id).toBe(T);
        expect(l[0].user_id).toBe(UT);
        expect(l[0].descricao).toBe('Aprovou "AUDG3 Costura"');
        expect(l[0].dados["AUDG3 Costura: aprovado"]).toEqual({ de: "pendente", para: "aprovado" });
        await c.query(`SELECT public.aprovar_servico_mo($1, $2, true, NULL)`, [modelo, linha]);
        expect((await secao(c, modelo)).length, "mesma decisão = 0").toBe(n0 + 1);
        await c.query(`SELECT public.aprovar_servico_mo($1, $2, false, 'valor alto')`, [modelo, linha]);
        l = (await secao(c, modelo)).slice(n0 + 1);
        expect(l.length).toBe(1);
        expect(l[0].verbo).toBe("reprovou");
        expect(l[0].descricao).toBe('Reprovou "AUDG3 Costura"');
        expect(l[0].dados["AUDG3 Costura: reprovado"]).toEqual({ de: "aprovado", para: "reprovado", motivo: "valor alto" });
      });
    });

    it("o histórico do produto (historico_modelo) mostra o mesmo evento 'Mão de obra' de antes: entidade, acao, dados (a 640000 só acrescenta o verbo)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const { modelo, linha } = await cardComMo(c);
        await c.query(`SELECT public.aprovar_servico_mo($1, $2, true, NULL)`, [modelo, linha]);
        const h = (await um<{ h: any[] }>(c, `SELECT public.historico_modelo($1) AS h`, [modelo])).h;
        const ev = h.filter((e) => e.tipo === "audit" && e.entidade === "Mão de obra");
        expect(ev.length).toBe(1);
        expect(ev[0].acao).toBe("editar");
        expect(ev[0].dados["AUDG3 Costura: aprovado"]).toEqual({ de: "pendente", para: "aprovado" });
      });
    });
  });

  // ───────────────────────── 640000: reprocessar faltas e gerar JSON ─────────────────────────
  describe("640000 — reprocessar_faltas_corte e integracao_gerar_json_confirmar: 1 registro-resumo cada", () => {
    it("reprocessar as faltas: 1 registro 'Faltas do corte' (verbo editou, com as contagens); quem não é admin continua recusado e NADA grava", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const r = (await um<{ r: any }>(c, `SELECT public.reprocessar_faltas_corte(NULL) AS r`)).r;
        const l = (await rows(c, "cad")).filter((x) => x.entidade === "Faltas do corte");
        expect(l.length).toBe(1);
        expect(l[0].verbo).toBe("editou");
        expect(l[0].tenant_id).toBe(T);
        expect(l[0].user_id).toBe(UT);
        expect(l[0].descricao).toBe("Reprocessou as faltas do corte");
        expect(l[0].dados["Variantes"]).toEqual({ para: r.variantes });
        // usuário comum (sem admin): 42501 e nenhuma linha
        await criaUsuario(c, UA, T, "Pessoa AUDG A");
        await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: UA, role: "authenticated" })]);
        const n1 = await total(c, "cad");
        const e = await erroDe(c, `SELECT public.reprocessar_faltas_corte(NULL)`);
        expect(e.code).toBe("42501");
        expect(await total(c, "cad")).toBe(n1);
      });
    });

    it("gerar o JSON da Integração (integracao_gerar_json_confirmar): 1 registro 'Integração' (verbo editou) com novos/relidos; entrega vazia = nenhum registro", async () => {
      await withTx(async (c) => {
        if (!(await md5Vivo(c, "public.integracao_gerar_json_confirmar(uuid,jsonb)"))) return; // cópia sem o Gerar JSON: nada a provar
        await aplica(c);
        await comoUsuario(c);
        await keywordsLoja(c, "k");
        await camposLoja(c, await padraoVivo(c));
        const m = await modeloInterno(c);
        const a = (await um<{ r: any }>(c, `SELECT public.integracao_previa(ARRAY[$1::uuid]) AS r`, [m.id])).r.produtos[0].assinatura;
        await c.query(`SELECT public.integracao_marcar(jsonb_build_array(jsonb_build_object('modelo_id', $1::uuid, 'assinatura', $2::text)))`, [m.id, a]);
        const ler = (await um<{ r: any }>(c, `SELECT public.integracao_gerar_json_ler($1::uuid[], $2::uuid) AS r`, [[m.id], T])).r;
        // 1ª reserva: entrega VAZIA = nada entregue = nenhum registro
        const vazio = (await um<{ r: any }>(c, `SELECT public.integracao_gerar_json_confirmar($1::uuid, $2::jsonb) AS r`, [ler.acesso_id, JSON.stringify({ produtos: [], fotos_descartadas: 0, fotos_ausentes: 0 })])).r;
        expect(vazio.novos + vazio.relidos).toBe(0);
        expect(await total(c, "integracao_acessos", ler.acesso_id), "entrega vazia: 0 registros").toBe(0);
        // 2ª reserva: entrega do produto
        const ler2 = (await um<{ r: any }>(c, `SELECT public.integracao_gerar_json_ler($1::uuid[], $2::uuid) AS r`, [[m.id], T])).r;
        const entrega = { produtos: ler2.produtos.map((p: any) => ({ modelo_id: p.modelo_id, assinatura: p.assinatura })), fotos_descartadas: 2, fotos_ausentes: 1 };
        const cf = (await um<{ r: any }>(c, `SELECT public.integracao_gerar_json_confirmar($1::uuid, $2::jsonb) AS r`, [ler2.acesso_id, JSON.stringify(entrega)])).r;
        expect(cf).toMatchObject({ status: "ok", novos: 1, relidos: 0 });
        const l = await rows(c, "integracao_acessos", ler2.acesso_id);
        expect(l.length, "1 registro por Gerar JSON").toBe(1);
        expect(l[0]).toMatchObject({ acao: "editar", verbo: "editou", entidade: "Integração", tenant_id: T, user_id: UT, descricao: "Gerou o JSON da Integração (1 produto(s))" });
        expect(l[0].dados).toEqual({ "Produtos novos": { para: 1 }, "Produtos relidos": { para: 0 }, "Fotos descartadas": { para: 2 }, "Fotos ausentes": { para: 1 } });
        // a reserva já usada não confirma de novo: nenhum registro a mais
        const de_novo = (await um<{ r: any }>(c, `SELECT public.integracao_gerar_json_confirmar($1::uuid, $2::jsonb) AS r`, [ler2.acesso_id, JSON.stringify(entrega)])).r;
        expect(de_novo.status).toBe("parametro_invalido");
        expect(await total(c, "integracao_acessos", ler2.acesso_id)).toBe(1);
      });
    });
  });

  // ───────────────────────── 640000: excluir_loja (o INSERT direto vira _audit_acao crítico, a MESMA linha de antes) ─────────────────────────
  describe("640000 — excluir_loja: 1 registro 'Loja' (acao excluir, sem loja) agora com verbo, origem e autor; a falha ao registrar recusa a exclusão", () => {
    it("excluir uma loja = 1 linha (acao 'excluir', entidade Loja, tabela tenants, tenant nulo, descricao 'Excluiu Loja ...', verbo excluiu, autor e origem pessoa); a loja some", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const loja = (await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('AUDG3 Loja descartavel') RETURNING id`)).id;
        await c.query(`SELECT public.excluir_loja($1)`, [loja]);
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.tenants WHERE id = $1`, [loja])).n).toBe(0);
        const l = (await rows(c, "tenants", loja)).filter((x) => x.entidade === "Loja");
        expect(l.length, "1 registro da exclusão (o gatilho de tenants não duplica: a limpeza roda em replica)").toBe(1);
        expect(l[0]).toMatchObject({ acao: "excluir", verbo: "excluiu", tabela: "tenants", registro_id: loja, tenant_id: null, user_id: UT, origem: "pessoa", descricao: 'Excluiu Loja "AUDG3 Loja descartavel"' });
        expect(l[0].user_nome).toBeTruthy();
      });
    });

    it("falha ao registrar (CRÍTICA): a exclusão volta inteira com auditoria_obrigatoria e a loja continua", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const loja = (await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('AUDG3 Loja que fica') RETURNING id`)).id;
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg3_falha_loja CHECK (entidade <> 'Loja') NOT VALID`);
        const e = await erroDe(c, `SELECT public.excluir_loja('${loja}')`);
        expect(e.code).toBe("P0001");
        expect(e.message).toContain("auditoria_obrigatoria: tenants");
        await c.query(`ALTER TABLE public.audit_log DROP CONSTRAINT audg3_falha_loja`);
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.tenants WHERE id = $1`, [loja])).n, "a loja continua").toBe(1);
      });
    });
  });

  // ───────────────────────── 640000: Salvar do Plan. Tecido ─────────────────────────
  describe("640000 — salvar_plan_tecido_cards (o Salvar da tela): 1 registro com as contagens e o nº da foto de segurança", () => {
    it("o 1º Salvar de um plano vazio não tem foto; o 2º tem (a foto do estado de antes); cada Salvar = 1 registro 'Plan. Tecido' (verbo salvou) com a loja e o autor", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const col = await id1(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'AUDG3 plano') RETURNING id`, [T]);
        await c.query(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2)`, [T, col]);
        const plano = (await um<{ id: string }>(c, `SELECT id FROM public.plan_tecido WHERE colecao_id = $1`, [col])).id;
        const arvore = JSON.stringify({ subcolecoes: [{ ordem: 0, linhas: [] }] });
        const salva = () => c.query(`SELECT public.salvar_plan_tecido_cards($1, $2::jsonb, NULL, '[]'::jsonb)`, [col, arvore]);
        await salva();
        let l = await rows(c, "plan_tecido", plano);
        expect(l.length).toBe(1);
        expect(l[0].verbo).toBe("salvou");
        expect(l[0].entidade).toBe("Plan. Tecido");
        expect(l[0].tenant_id).toBe(T);
        expect(l[0].user_id).toBe(UT);
        expect(l[0].dados["Cards enviados"]).toEqual({ para: 0 });
        expect(l[0].dados["Foto de segurança"], "plano vazio: sem foto").toBeUndefined();
        await salva();
        l = await rows(c, "plan_tecido", plano);
        expect(l.length).toBe(2);
        const foto = (await um<{ id: string }>(c, `SELECT id FROM public.plan_tecido_snapshots WHERE plan_id = $1 ORDER BY created_at DESC, id LIMIT 1`, [plano])).id;
        expect(l[1].dados["Foto de segurança"]).toEqual({ para: foto });
        expect((await rows(c, "colecoes", col)).filter((x) => x.verbo !== "criou").length, "o bump do plano na coleção não grava").toBe(0);
      });
    });
  });

  // ───────────────────────── as voltas ─────────────────────────
  describe("as voltas", () => {
    it("640000_down devolve os textos de ANTES das 12 funções (md5), tira as 4 auxiliares e mantém a ACL das RPCs; reaplicar a 640000 depois volta ao DEPOIS", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c);
        const reg = AUDG_REG["640000"]!;
        const acl = async (sig: string) => (await um<{ a: string }>(c, `SELECT coalesce(proacl::text, '') AS a FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).a;
        const aclAntes: Record<string, string> = {};
        for (const sig of Object.keys(reg.MD5)) if (reg.MD5[sig].antes) aclAntes[sig] = await acl(sig);
        for (const [sig, m] of Object.entries(reg.MD5)) expect(await md5Vivo(c, sig), `${sig} depois`).toBe(m.depois);
        await aplicarArquivo(c, M640.down);
        await zeraTravas(c);
        for (const [sig, m] of Object.entries(reg.MD5)) {
          if (m.antes) {
            expect(await md5Vivo(c, sig), `${sig} antes`).toBe(m.antes);
            expect(await acl(sig), `${sig} ACL igual`).toBe(aclAntes[sig]);
          } else expect(await md5Vivo(c, sig), `${sig} (nova) some`).toBeNull();
        }
        await aplicarArquivo(c, M640.mig);
        await zeraTravas(c);
        for (const [sig, m] of Object.entries(reg.MD5)) expect(await md5Vivo(c, sig), `${sig} depois de novo`).toBe(m.depois);
      });
    });

    it("630000_down só recusa enquanto a 640000 está viva; _down_drop tira os gatilhos novos (e nenhum outro)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c);
        const e = await erroDe(c, await corpoSemTxn(M630.down));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630d_640_viva/);
        await voltaAudgSePreciso(c); // 640000_down (e 620000_down...)
        await aplicarArquivo(c, M630.down);
        await zeraTravas(c);
        expect(await temGatilho(c, "cores")).toBe(true);
        const n0 = await nGatilhos(c);
        await c.query(`SELECT set_config('app.confirmo_apagar_gatilhos_auditoria', 'sim', false)`);
        await aplicarArquivo(c, M630.drop!);
        await zeraTravas(c);
        await c.query(`SELECT set_config('app.confirmo_apagar_gatilhos_auditoria', '', false)`);
        for (const t of NOVOS) expect(await temGatilho(c, t), t).toBe(false);
        expect(await nGatilhos(c)).toBe(n0 - CATALOGOS.length - DIVIDIDOS.length * 2);
        expect(await temGatilho(c, "users"), "os 33 de antes ficam").toBe(true);
        await dropAudgSePreciso(c);
      });
    });
  });
});

/** Grade pedida de 1 variante com `n` peças (P + M), para a soma bater com a quantidade total do item. */
const gradeDe = (n: number) => ({ "0": { P: { pedida: n / 2 }, M: { pedida: n / 2 } } });

/** Cria um produto acabado + o card dele (como a tela). Devolve os 2 ids. */
async function produtoComCard(c: Client, nome: string): Promise<{ produtoId: string; modeloId: string }> {
  const g = await id1(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Fem ${nome}`]);
  const cat = await id1(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestido ${nome}`]);
  const dados = { nome, grupo_id: g, categoria_id: cat, qtd_total: 40, grade_proporcao: { P: 1, M: 1 } };
  const variantes = [{ ordem: 0, peso: 1, qtd: 20 }, { ordem: 1, peso: 1, qtd: 20 }];
  const prod = await id1(c, `SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb) AS id`, [JSON.stringify(dados), JSON.stringify(variantes)]);
  const modelo = await id1(c, `SELECT public.criar_card_produto_acabado($1) AS id`, [prod]);
  return { produtoId: prod, modeloId: modelo };
}

/** O arquivo SEM o BEGIN/COMMIT, como o harness o aplica (para provar uma recusa sem derrubar a txn). */
async function corpoSemTxn(rel: string): Promise<string> {
  return lerArquivo(rel).replace(/^BEGIN;$/m, "-- BEGIN").replace(/^COMMIT;$/m, "-- COMMIT");
}
void tentaSql;
void UB;
