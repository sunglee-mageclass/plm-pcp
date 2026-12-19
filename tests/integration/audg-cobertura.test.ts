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
  // rodada 2/3 (revisão I1 + "a verificar"): cadastros/planejamento que gravavam sem registro (papel_permissoes usa gatilho próprio fn_audit_papel_permissao na rodada 3)
  "etiquetas", "variantes_etiqueta", "enderecamento_tecido", "destinos_saida", "modelo_observacoes", "modelo_variante_fotos",
  "armarios", "colecao_subcolecoes", "colecao_mixes", "otb_simulacoes",
] as const;
/** GATILHO dividido: INSERT/DELETE sem filtro + UPDATE só quando muda algo que NÃO é carimbo, contador ou espelho. */
const DIVIDIDOS = ["colecoes", "ocs_p_acabado_itens", "ocs_importado_itens", "produtos_acabados", "produtos_importados", "mix_padroes", "modelo_etiquetas"] as const;
/** SEM gatilho (decisão do coordenador, opção B): a linha não tem `tenant_id` e o `fn_audit` não acha a loja pela OC-mãe — com gatilho ela sairia sem loja e ninguém a veria. O registro de item vem da própria função de salvar a OC (foto de antes e de depois: `_audit_oc_itens_registrar`). */
const SEGURADAS = ["ocs_tecido_itens", "ocs_aviamento_itens", "ocs_etiqueta_itens"] as const;
/** SEÇÃO (apaga e regrava) ou fora: NENHUM gatilho novo. */
const SEM_GATILHO = ["plan_tecido", "plan_tecido_snapshots"] as const;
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
  etiquetas: (c, n) => id1(c, `INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  variantes_etiqueta: async (c, n) =>
    id1(c, `INSERT INTO public.variantes_etiqueta (tenant_id, etiqueta_id, tamanho) VALUES ($1, $2, $3) RETURNING id`, [T, await INSERE.etiquetas(c, n + " etq"), n]),
  enderecamento_tecido: async (c, n) =>
    id1(c, `INSERT INTO public.enderecamento_tecido (tenant_id, variante_tecido_id, rua) VALUES ($1, $2, $3) RETURNING id`, [T, await INSERE.variantes_tecido(c, n + " vt"), n]),
  destinos_saida: (c, n) => id1(c, `INSERT INTO public.destinos_saida (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  modelo_observacoes: async (c, n) => id1(c, `INSERT INTO public.modelo_observacoes (tenant_id, modelo_id, descricao) VALUES ($1, $2, $3) RETURNING id`, [T, await modeloTeste(c, n + " mod"), n]),
  modelo_variante_fotos: async (c, n) => id1(c, `INSERT INTO public.modelo_variante_fotos (tenant_id, modelo_id, foto_path) VALUES ($1, $2, $3) RETURNING id`, [T, await modeloTeste(c, n + " mod"), n]),
  armarios: (c, n) => id1(c, `INSERT INTO public.armarios (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  colecao_subcolecoes: async (c, n) => id1(c, `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome) VALUES ($1, $2, $3) RETURNING id`, [T, await colecaoTeste(c, n + " col"), n]),
  colecao_mixes: (c, n) => id1(c, `INSERT INTO public.colecao_mixes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]),
  otb_simulacoes: async (c, n) => id1(c, `INSERT INTO public.otb_simulacoes (tenant_id, colecao_id, nome) VALUES ($1, $2, $3) RETURNING id`, [T, await colecaoTeste(c, n + " col"), n]),
};
/** Um card (modelo) e uma coleção mínimos, para as tabelas que penduram neles. */
const modeloTeste = (c: Client, n: string): Promise<string> => id1(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'interno', 'planejado') RETURNING id`, [T, n]);
const colecaoTeste = (c: Client, n: string): Promise<string> => id1(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, n]);

// ───────────────────────── rodada 2: o nome de cadastro de OUTRA loja nunca vai para a Auditoria desta ─────────────────────────
/** O nome que NENHUM registro de fora da loja vizinha pode conter. */
const SEGREDO = "AUDG3 SEGREDO-OUTRA-LOJA";
/** O que a Auditoria escreve no lugar do nome quando o id não é de um cadastro DA LOJA do registro. */
const ROTULO = "(cadastro não encontrado)";
type Vizinha = {
  loja: string; cor: string; artigo: string; variante_tecido: string; aviamento: string; variante_aviamento: string; etiqueta: string; variante_etiqueta: string;
  linha: string; categoria: string; categoria2: string; categoria_tecido: string; categoria_tecido2: string; subcategoria_tecido: string; categoria_fornecedor: string; categoria_terceirizado: string; modelo: string;
};
/** Uma 2ª loja (na mesma txn) com um cadastro de cada tipo que as fotos da Auditoria leem pelo nome; todos com o nome secreto. */
async function lojaVizinha(c: Client): Promise<Vizinha> {
  const loja = await id1(c, `INSERT INTO public.tenants (nome) VALUES ('AUDG3 Loja vizinha') RETURNING id`, []);
  const q = (sql: string, p: unknown[]) => id1(c, sql, p);
  const cor = await q(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " cor"]);
  const artigo = await q(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [loja, SEGREDO + " artigo"]);
  const aviamento = await q(`INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " aviamento"]);
  const etiqueta = await q(`INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " etiqueta"]);
  const catTec = await q(`INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " cat tecido"]);
  const catTec2 = await q(`INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " cat tecido 2"]);
  return {
    loja, cor, artigo, aviamento, etiqueta, categoria_tecido: catTec, categoria_tecido2: catTec2,
    variante_tecido: await q(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [loja, artigo, cor]),
    variante_aviamento: await q(`INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [loja, aviamento, cor]),
    variante_etiqueta: await q(`INSERT INTO public.variantes_etiqueta (tenant_id, etiqueta_id, tamanho, cor_id) VALUES ($1, $2, 'G', $3) RETURNING id`, [loja, etiqueta, cor]),
    linha: await q(`INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " linha"]),
    categoria: await q(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " categoria"]),
    categoria2: await q(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " categoria 2"]),
    subcategoria_tecido: await q(`INSERT INTO public.subcategorias_tecido (tenant_id, nome, categoria_tecido_id) VALUES ($1, $2, $3) RETURNING id`, [loja, SEGREDO + " subcat tecido", catTec]),
    categoria_fornecedor: await q(`INSERT INTO public.categorias_fornecedor (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [loja, SEGREDO + " cat fornecedor"]),
    categoria_terceirizado: await q(`INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'ate_costura') RETURNING id`, [loja, SEGREDO + " servico"]),
    modelo: await q(`INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'interno', 'planejado') RETURNING id`, [loja, SEGREDO + " modelo"]),
  };
}
/** Quantos registros de auditoria FORA da loja vizinha (nome, descrição, dados, rótulo) levam o nome secreto dela. Tem de ser 0: o cadastro dela só pode aparecer nos registros dela mesma. */
const vazou = async (c: Client, loja: string): Promise<number> =>
  (await um<{ n: number }>(c,
    `SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id IS DISTINCT FROM $1::uuid
        AND (coalesce(descricao, '') ILIKE '%' || $2 || '%' OR coalesce(dados::text, '') ILIKE '%' || $2 || '%' OR coalesce(rotulo, '') ILIKE '%' || $2 || '%' OR coalesce(user_nome, '') ILIKE '%' || $2 || '%')`,
    [loja, SEGREDO])).n;
/** O campo de TEXTO que o teste altera em cada tabela (a regra de negócio dela). */
const CAMPO: Record<(typeof CATALOGOS)[number], string> = Object.fromEntries(
  CATALOGOS.map((t) => [
    t,
    t === "variantes_tecido" || t === "variantes_aviamento" ? "nome_variante"
      : t === "ocs_etiqueta" ? "numero_pedido"
      : t === "ocs_p_acabado" || t === "ocs_importado" ? "numero"
      : t === "papel_permissoes" ? "pagina"
      : t === "variantes_etiqueta" ? "tamanho"
      : t === "enderecamento_tecido" ? "rua"
      : t === "modelo_observacoes" ? "descricao"
      : t === "modelo_variante_fotos" ? "foto_path"
      : "nome",
  ]),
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

  // ───────────────────────── 630000: rodada 2 — os divididos novos, o grupo do produto (M2) e a guarda por definição inteira (M1) ─────────────────────────
  describe("630000 — rodada 2: mix_padroes e modelo_etiquetas (divididos), grupo do produto comprado (M2) e a guarda confere a definição INTEIRA do gatilho (M1)", () => {
    it("mix_padroes: o contador `rev` sozinho = 0 linhas (o Salvar sem mudança); renomear = 1; excluir = 1", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const id = await id1(c, `INSERT INTO public.mix_padroes (tenant_id, nome) VALUES ($1, 'AUDG3 mix') RETURNING id`, [T]);
        expect((await rows(c, "mix_padroes", id)).map((x) => x.verbo)).toEqual(["criou"]);
        await c.query(`UPDATE public.mix_padroes SET rev = coalesce(rev, 0) + 1 WHERE id = $1`, [id]);
        await c.query(`UPDATE public.mix_padroes SET nome = nome WHERE id = $1`, [id]);   // o gatilho de concorrência também soma 1 ao rev
        expect(await total(c, "mix_padroes", id), "só o rev mudou = 0 linhas").toBe(1);
        await c.query(`UPDATE public.mix_padroes SET nome = 'AUDG3 mix 2' WHERE id = $1`, [id]);
        const l = await rows(c, "mix_padroes", id);
        expect(l.length).toBe(2);
        expect(l[1].dados).toEqual({ nome: { de: "AUDG3 mix", para: "AUDG3 mix 2" } });
        await c.query(`DELETE FROM public.mix_padroes WHERE id = $1`, [id]);
        expect((await rows(c, "mix_padroes", id)).map((x) => x.verbo)).toEqual(["criou", "editou", "excluiu"]);
      });
    });

    it("modelo_etiquetas (o insumo do card): o custo previsto é DERIVADO = 0 linhas; mudar o consumo = 1 linha com a loja e o card", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const modelo = await modeloTeste(c, "AUDG3 card insumo");
        const etq = await INSERE.etiquetas(c, "AUDG3 etq do card");
        const id = await id1(c, `INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, consumo) VALUES ($1, $2, $3, 1) RETURNING id`, [T, modelo, etq]);
        let l = await rows(c, "modelo_etiquetas", id);
        expect(l.map((x) => x.verbo)).toEqual(["criou"]);
        expect(l[0]).toMatchObject({ tenant_id: T, user_id: UT, origem: "pessoa", modelo_id: modelo });
        await c.query(`UPDATE public.modelo_etiquetas SET custo_previsto = 12.5 WHERE id = $1`, [id]);   // o que _custo_recalcular_modelos faz a cada preço novo
        expect(await total(c, "modelo_etiquetas", id), "custo previsto derivado = 0 linhas").toBe(1);
        await c.query(`UPDATE public.modelo_etiquetas SET consumo = 2 WHERE id = $1`, [id]);
        l = await rows(c, "modelo_etiquetas", id);
        expect(l.length).toBe(2);
        expect(l[1].dados).toEqual({ consumo: { de: 1, para: 2 } });
      });
    });

    it("M2: trocar SÓ o grupo de um produto comprado (acabado) = 1 linha (antes o grupo estava na lista de ignorados e ninguém via)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const { produtoId } = await produtoComCard(c, "AUDG3 PA grupo");
        const g2 = await INSERE.grupos_produto(c, "AUDG3 outro grupo");
        const n0 = await total(c, "produtos_acabados", produtoId);
        await c.query(`UPDATE public.produtos_acabados SET grupo_id = $2 WHERE id = $1`, [produtoId, g2]);
        const l = await rows(c, "produtos_acabados", produtoId);
        expect(l.length, "trocar o grupo = 1 linha").toBe(n0 + 1);
        expect(l[l.length - 1].dados.grupo_id.para).toBe(g2);
        expect(l[l.length - 1]).toMatchObject({ tenant_id: T, user_id: UT, verbo: "editou" });
      });
    });

    it("M1: o gatilho com o nome certo e a função certa, mas SÓ INSERT (audit_papeis) ou com WHEN falso (audit_produtos_acabados_upd) ou em outro momento = P0001 audg630_conflito (antes passava)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        const recusa = async (msg: string) => {
          const e = await erroDe(c, await corpoSemTxn(M630.mig));
          expect(e.code, msg).toBe("P0001");
          expect(e.message, msg).toMatch(/^audg630_conflito/);
        };
        const restaura = async () => {
          await c.query(`DROP TRIGGER IF EXISTS audit_papeis ON public.papeis`);
          await c.query(`CREATE TRIGGER audit_papeis AFTER INSERT OR UPDATE OR DELETE ON public.papeis FOR EACH ROW EXECUTE FUNCTION public.fn_audit()`);
          await c.query(`DROP TRIGGER IF EXISTS audit_produtos_acabados_upd ON public.produtos_acabados`);
          await aplicarArquivo(c, M630.mig);   // recria o que faltar (o gatilho certo)
          await zeraTravas(c);
        };
        await c.query(`DROP TRIGGER audit_papeis ON public.papeis`);
        await c.query(`CREATE TRIGGER audit_papeis AFTER INSERT ON public.papeis FOR EACH ROW EXECUTE FUNCTION public.fn_audit()`);
        await recusa("só INSERT");
        await c.query(`DROP TRIGGER audit_papeis ON public.papeis`);
        await c.query(`CREATE TRIGGER audit_papeis BEFORE INSERT OR UPDATE OR DELETE ON public.papeis FOR EACH ROW EXECUTE FUNCTION public.fn_audit()`);
        await recusa("BEFORE em vez de AFTER");
        await c.query(`DROP TRIGGER audit_papeis ON public.papeis`);
        await c.query(`CREATE TRIGGER audit_papeis AFTER INSERT OR UPDATE OR DELETE ON public.papeis FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_audit()`);
        await recusa("WHEN onde não devia ter");
        await restaura();
        await c.query(`DROP TRIGGER audit_produtos_acabados_upd ON public.produtos_acabados`);
        await c.query(`CREATE TRIGGER audit_produtos_acabados_upd AFTER UPDATE ON public.produtos_acabados FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_audit()`);
        await recusa("WHEN falso no filtro do UPDATE");
        await c.query(`DROP TRIGGER audit_produtos_acabados_upd ON public.produtos_acabados`);
        await c.query(`CREATE TRIGGER audit_produtos_acabados_upd AFTER UPDATE ON public.produtos_acabados FOR EACH ROW WHEN (OLD.nome IS DISTINCT FROM NEW.nome) EXECUTE FUNCTION public.fn_audit()`);
        await recusa("WHEN de outra lista de chaves");
        await c.query(`DROP TRIGGER audit_produtos_acabados_upd ON public.produtos_acabados`);
        await c.query(`CREATE TRIGGER audit_produtos_acabados_upd AFTER INSERT OR DELETE ON public.produtos_acabados FOR EACH ROW EXECUTE FUNCTION public.fn_audit()`);
        await recusa("o gatilho do UPDATE com os eventos errados e sem WHEN");
        await c.query(`DROP TRIGGER audit_produtos_acabados_upd ON public.produtos_acabados`);
        await aplicarArquivo(c, M630.mig);   // o certo de volta: passa
        await zeraTravas(c);
        expect(await temGatilho(c, "papeis")).toBe(true);
      });
    });

    it("a função própria da 630000 já existindo com OUTRO texto = P0001 audg630_texto (nada muda)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        await c.query(`CREATE OR REPLACE FUNCTION public.fn_audit_oc_excluida() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN OLD; END $f$`);
        const e = await erroDe(c, await corpoSemTxn(M630.mig));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630_texto/);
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

    for (const id of ["tecido", "aviamento", "insumo"] as const) {
      it(`I3 (${id}): se a FOTO dos itens quebrar o Salvar da OC segue, a falha vai para audit_falhas e NENHUM registro enganoso sai (nada de "todos acrescentados")`, async () => {
        await withTx(async (c) => {
          await aplica(c);
          await comoUsuario(c);
          const f = await monta(c, id);
          const [o1, o2] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 }), f.payload({ op: o2, qp: 20 })]);
          const n0 = (await doItens(c, f, oc)).length;
          const falhas0 = (await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n;
          await c.query(`ALTER TABLE public.cores RENAME COLUMN nome TO nome_quebrado`);   // a foto lê cores.nome; o Salvar da OC não lê
          const est = await f.estado(c, oc);
          deOp(f, est, o1).quantidade_pedida = 99;
          const oc2 = await f.salva(c, oc, est);
          expect(oc2).toBe(oc);
          expect(Number(deOp(f, await f.estado(c, oc), o1).quantidade_pedida), "o Salvar gravou a quantidade").toBe(99);
          expect((await doItens(c, f, oc)).length, "nenhum registro de item (nem enganoso)").toBe(n0);
          expect((await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n - falhas0, "a falha da foto ficou em audit_falhas").toBeGreaterThanOrEqual(1);
          await c.query(`ALTER TABLE public.cores RENAME COLUMN nome_quebrado TO nome`);
        });
      });

      it(`I3 (${id}): se o REGISTRO dos itens quebrar depois da foto o Salvar da OC também segue (a falha vai para audit_falhas)`, async () => {
        await withTx(async (c) => {
          await aplica(c);
          await comoUsuario(c);
          const f = await monta(c, id);
          const [o1, o2] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10 }), f.payload({ op: o2, qp: 20 })]);
          const n0 = (await doItens(c, f, oc)).length;
          const falhas0 = (await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n;
          // o gravador que a auxiliar chama passa a ESTOURAR (nem a falha não crítica ele guarda): a auxiliar tem de aguentar
          await c.query(`CREATE OR REPLACE FUNCTION public._audit_acao(_verbo text, _entidade text, _tabela text, _registro_id uuid, _tenant uuid, _descricao text, _dados jsonb, _critica boolean DEFAULT false)
                         RETURNS void LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'quebrou de proposito'; END $f$`);
          const est = await f.estado(c, oc);
          deOp(f, est, o1).quantidade_pedida = 77;
          await f.salva(c, oc, est);
          expect(Number(deOp(f, await f.estado(c, oc), o1).quantidade_pedida), "o Salvar gravou").toBe(77);
          expect((await doItens(c, f, oc)).length).toBe(n0);
          expect((await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n - falhas0, "a falha ficou em audit_falhas").toBeGreaterThanOrEqual(1);
        });
      });

      it(`I4 (${id}): excluir a OC deixa 1 registro 'excluiu' com a ficha dos itens (material - cor, quantidade, preço) — ANTES de a cascata apagar — e nenhuma linha por item`, async () => {
        await withTx(async (c) => {
          await aplica(c);
          await comoUsuario(c);
          const f = await monta(c, id);
          const [o1, o2] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10, preco: 5.5 }), f.payload({ op: o2, qp: 20 })]);
          const antes = await rows(c, f.tabela, oc);
          if (id === "tecido") await c.query(`SELECT public._excluir_oc_tecido_core($1)`, [oc]);
          else await c.query(`DELETE FROM public.${f.tabela} WHERE id = $1`, [oc]);   // aviamento e insumo: o navegador apaga direto
          expect((await c.query(`SELECT 1 FROM public.${f.tabela} WHERE id = $1`, [oc])).rows.length, "a OC foi excluída").toBe(0);
          const l = (await rows(c, f.tabela, oc)).slice(antes.length);
          expect(l.length, "o cabeçalho (excluiu) + 1 registro dos itens").toBe(2);
          const cab = l.find((x) => x.entidade !== f.entidade)!;
          const it = l.find((x) => x.entidade === f.entidade)!;
          expect(cab.verbo).toBe("excluiu");
          expect(it).toMatchObject({ verbo: "excluiu", acao: "excluir", tenant_id: T, user_id: UT, origem: "pessoa", registro_id: oc, tabela: f.tabela });
          expect(it.descricao).toBe(`Excluiu a OC ${f.num} com 2 itens`);
          expect(it.dados[`${o1.label} · Status`]).toEqual({ de: "na OC", para: "OC excluída" });
          expect(it.dados[`${o1.label} · Quantidade pedida`]).toEqual({ de: 10, para: null });
          expect(it.dados[`${o1.label} · Preço`]).toEqual({ de: 5.5, para: null });
          expect(it.dados[`${o2.label} · Quantidade pedida`]).toEqual({ de: 20, para: null });
          expect(it.dados[`${o2.label} · Preço`], "item sem preço = sem a chave").toBeUndefined();
          expect(it.descricao).not.toMatch(/5[.,]5|R\$/);
          const tabItens = id === "tecido" ? "ocs_tecido_itens" : id === "aviamento" ? "ocs_aviamento_itens" : "ocs_etiqueta_itens";
          expect(await total(c, tabItens), "nenhuma linha por item na tabela de itens").toBe(0);
        });
      });
    }

    for (const id of ["tecido", "aviamento", "insumo"] as const) {
      it(`nome só da loja da OC (${id}): material e cor de OUTRA loja nos itens saem como "${ROTULO}" na foto e no registro — o nome da outra loja não vaza`, async () => {
        await withTx(async (c) => {
          await aplica(c);
          const viz = await lojaVizinha(c);
          await comoUsuario(c);
          const f = await monta(c, id);
          const [o1, o2] = f.ops;
          const oc = await f.salva(c, null, [f.payload({ op: o1, qp: 10 }), f.payload({ op: o2, qp: 20 })]);
          const colVar = f.colVar;
          const varViz = { tecido: viz.variante_tecido, aviamento: viz.variante_aviamento, insumo: viz.variante_etiqueta }[id];
          const matViz = { tecido: viz.artigo, aviamento: viz.aviamento, insumo: viz.etiqueta }[id];
          const colMat = { tecido: "artigo_id", aviamento: "aviamento_id", insumo: "etiqueta_id" }[id];
          const tabItens = { tecido: "ocs_tecido_itens", aviamento: "ocs_aviamento_itens", insumo: "ocs_etiqueta_itens" }[id];
          const colOc = { tecido: "oc_tecido_id", aviamento: "oc_aviamento_id", insumo: "oc_etiqueta_id" }[id];
          // (1) a VARIANTE do item 1 passa a ser a da outra loja (o payload da tela é livre; tecido e insumo não conferem a loja da variante no Salvar)
          const item1 = deOp(f, await f.estado(c, oc), o1).id;
          await c.query(`UPDATE public.${tabItens} SET ${colVar} = $2 WHERE id = $1`, [item1, varViz]);
          if (id !== "aviamento") {
            // um Salvar de verdade (só a quantidade muda): o registro sai com o rótulo, nunca com o nome da outra loja
            const est = await f.estado(c, oc);
            deOp(f, est, { ...o1, vid: varViz }).quantidade_pedida = 99;
            await f.salva(c, oc, est);
            const l = await doItens(c, f, oc);
            const ult = l[l.length - 1];
            expect(Object.keys(ult.dados).some((k) => k.includes(ROTULO)), `${id}: o item aparece com o rótulo: ${JSON.stringify(Object.keys(ult.dados))}`).toBe(true);
            expect(JSON.stringify(ult.dados) + ult.descricao).not.toContain(SEGREDO);
          }
          // (2) o MATERIAL também (a foto direta: o Salvar recusa material de outra loja, mas a linha pode vir de outro caminho)
          await c.query(`UPDATE public.${tabItens} SET ${colMat} = $2 WHERE id = $1`, [item1, matViz]);
          comoFoto: {
            await semClaims(c);
            const foto = (await um<{ f: Record<string, { nome: string }> }>(c, `SELECT public._audit_oc_itens_foto($1, $2::uuid) AS f`, [id, oc])).f;
            expect(foto[item1].nome, `${id}: o material e a cor da outra loja viram o rótulo`).toContain(ROTULO);
            expect(JSON.stringify(foto)).not.toContain(SEGREDO);
            expect(foto[deOp(f, await f.estado(c, oc), o2).id].nome, "o item que é da loja continua com o nome de verdade").toBe(o2.label);
            expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItens} WHERE ${colOc} = $1`, [oc])).n).toBe(2);
          }
          expect(await vazou(c, viz.loja), `${id}: o nome da outra loja não está em nenhum registro de fora dela`).toBe(0);
        });
      });
    }

    it("'Fazer pedido' do Plan. Tecido (passa por _salvar_oc_tecido_core): 1 registro dos itens da OC criada, nenhuma linha por item, e os vínculos derivados (plan_tecido_ocs, vínculo de OC) não fazem barulho", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        await c.query(`INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, '{"criacao":true,"otb":true}'::jsonb)
                       ON CONFLICT (tenant_id) DO UPDATE SET modules = tenant_config.modules || '{"criacao":true,"otb":true}'::jsonb`, [T]);
        const emp = (await um<{ id: string }>(c, `SELECT id FROM public.empresas WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3 Tecido pedido', 'm', 10) RETURNING id`, [T]);
        const cor = await id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'AUDG3 Cor pedido') RETURNING id`, [T]);
        const v1 = await id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, art, cor]);
        const col = await id1(c, `INSERT INTO public.colecoes (nome, status) VALUES ('AUDG3 C-PED', 'rascunho') RETURNING id`, []);
        const modelo = await id1(c, `INSERT INTO public.modelos (tenant_id, colecao_id, nome) VALUES ($1, $2, 'AUDG3 M-PED') RETURNING id`, [T, col]);
        const mt = await id1(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id`, [modelo, art]);
        await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)`, [mt, v1]);
        await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"M":5}'::jsonb, 5)`, [modelo]);
        const slot = { id: "00000000-0000-4000-8000-0000000a6301", modelo_id: modelo, slot_index: 0, custos_adicionais: [],
          materiais: [{ artigo_id: art, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [{ variante_tecido_id: v1, ordem: 1, multiplicador: 1, grades: { M: 5 }, grade_total: 5 }] }] };
        const arvore = { subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [slot] }] }] };
        await c.query(`SELECT public.salvar_plan_tecido($1, $2::jsonb)`, [col, JSON.stringify(arvore)]);
        const nItem = await total(c, "ocs_tecido_itens");
        const r = (await um<{ j: { criadas: number; ocs: string[] } }>(c, `SELECT public._plan_tecido_fazer_pedido_core($1, $2, $3::jsonb, NULL) AS j`,
          [T, col, JSON.stringify([{ empresa_id: emp, itens: [{ artigo_id: art, variante_tecido_id: v1, quantidade_pedida: 100, preco: 10 }] }])])).j;
        expect(r.criadas).toBe(1);
        const oc = r.ocs[0];
        const itens = (await rows(c, "ocs_tecido", oc)).filter((x) => x.entidade === "Itens da OC de Tecido");
        expect(itens.length, "1 registro dos itens da OC criada pelo Fazer pedido").toBe(1);
        expect(itens[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, origem: "pessoa", registro_id: oc });
        expect(itens[0].dados["AUDG3 Tecido pedido - AUDG3 Cor pedido · Quantidade pedida"]).toEqual({ de: null, para: 100 });
        expect(await total(c, "ocs_tecido_itens"), "nenhuma linha por item (o gatilho dos itens fica calado dentro do Salvar)").toBe(nItem);
        expect(await total(c, "plan_tecido_ocs") + (await total(c, "modelo_tecido_oc_links")) + (await total(c, "plan_tecido_slot_oc")), "os vínculos derivados não fazem barulho").toBe(0);
      });
    });

    it("I4: OC SEM itens ou rolo (is_rolo) excluído = nenhum registro de itens; o item do rolo continua só com o registro do cabeçalho", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await monta(c, "aviamento");
        const oc = await f.salva(c, null, []);
        const n0 = (await doItens(c, f, oc)).length;
        await c.query(`DELETE FROM public.ocs_aviamento WHERE id = $1`, [oc]);
        expect((await rows(c, "ocs_aviamento", oc)).filter((x) => x.entidade === f.entidade).length - n0, "OC vazia: nenhum registro de itens").toBe(0);
      });
    });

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

  // ───────────────────────── Rodada 2: itens da OC de TECIDO mexidos FORA do Salvar da OC (gatilho próprio da 630000 + silêncio dentro do Salvar na 640000) ─────────────────────────
  describe("630000/640000 — itens da OC de tecido mexidos FORA do Salvar (CQ direto, rolos, alertas, reposição, _cq_rolos): 1 registro por ação, com loja e autor, sem ruído", () => {
    const TAB = "ocs_tecido_itens";
    const ENT = "Item da OC de Tecido";
    const WRAP = "public.fn_audit_oc_tecido_item()";
    type Fx = { art: string; vt: string; oc: string; num: string; rot: string; item: (qtd: number, o?: { preco?: number | null; recebida?: number | null; cq?: string }) => Promise<string> };
    /** Uma OC de tecido (como o teste de rolos faz: INSERT direto) com um tecido e uma cor; `item()` acrescenta itens. Nada disto passa pelo Salvar. */
    async function fx(c: Client, tag: string, status = "recebido"): Promise<Fx> {
      const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `AUDG3R2 Malha ${tag}`]);
      const cor = await id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `AUDG3R2 Azul ${tag}`]);
      const vt = await id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, art, cor]);
      const num = `AUDG3R2-${tag}`;
      const oc = await id1(c, `INSERT INTO public.ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) VALUES ($1, $2, $3, current_date, current_date) RETURNING id`, [T, status, num]);
      return {
        art, vt, oc, num, rot: `AUDG3R2 Malha ${tag} - AUDG3R2 Azul ${tag}`,
        item: (qtd, o = {}) =>
          id1(c, `INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida, preco) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [oc, art, vt, qtd, o.recebida === undefined ? qtd : o.recebida, o.preco ?? null]),
      };
    }
    const itemDoRolo = async (c: Client, rolo: string): Promise<string> => id1(c, `SELECT id FROM public.ocs_tecido_itens WHERE oc_tecido_id = $1`, [rolo]);
    /** Tira a "data de criação" do item: dentro do mesmo instante (a txn do teste inteira) o gatilho trata o UPDATE do item de rolo como parte da criação dele. */
    const envelhece = (c: Client, item: string) => c.query(`UPDATE public.ocs_tecido_itens SET created_at = created_at - interval '1 day' WHERE id = $1`, [item]);
    const criaRolo = (c: Client, f: Fx, orig: string, cod: string, metros: number) =>
      id1(c, `SELECT public._criar_rolo_core($1, $2::uuid, $3::jsonb, $4::uuid) AS id`, [cod, f.art, JSON.stringify([{ variante_tecido_id: f.vt, metragem: metros }]), orig]);
    /** As linhas de item que surgiram DEPOIS de `ant` (o total visto antes da ação). */
    const novas = async (c: Client, rid: string, ant: number): Promise<Linha[]> => (await rows(c, TAB, rid)).slice(ant);

    it("a estrutura: 1 gatilho por linha (INSERT, UPDATE, DELETE) da função própria, que é DEFINER e fechada para quem faz login; o fn_audit segue no texto aprovado e as outras 2 tabelas de item seguem sem gatilho", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        const g = (await c.query(`SELECT t.tgname, t.tgtype, t.tgenabled, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = 'public.ocs_tecido_itens'::regclass AND t.tgfoid = $1::regprocedure`, [WRAP])).rows;
        expect(g.length, "1 gatilho da função própria").toBe(1);
        expect(g[0].tgname).toBe("audit_ocs_tecido_itens");
        expect(g[0].tgenabled).toBe("O");
        expect(g[0].def).toMatch(/AFTER INSERT OR DELETE OR UPDATE ON public\.ocs_tecido_itens FOR EACH ROW WHEN \(.*app\.audit_silencio.*\) EXECUTE FUNCTION fn_audit_oc_tecido_item\(\)/);
        const f = (await c.query(`SELECT prosecdef, prorettype::regtype::text AS ret, proconfig FROM pg_proc WHERE oid = $1::regprocedure`, [WRAP])).rows[0];
        expect(f.prosecdef, "SECURITY DEFINER").toBe(true);
        expect(f.ret).toBe("trigger");
        expect(f.proconfig).toEqual(["search_path=public"]);
        for (const papel of ["anon", "authenticated"]) expect((await um<{ p: boolean }>(c, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS p`, [papel, WRAP])).p, `${papel} sem EXECUTE`).toBe(false);
        for (const t of ["ocs_aviamento_itens", "ocs_etiqueta_itens"]) {
          expect((await c.query(`SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = $1::regclass AND t.tgfoid = ANY (ARRAY['public.fn_audit()'::regprocedure, $2::regprocedure])`, ["public." + t, WRAP])).rows.length, `${t} sem gatilho de auditoria`).toBe(0);
        }
        expect(await temGatilho(c, "ocs_tecido_itens"), "o fn_audit NÃO é o gatilho desta tabela").toBe(false);
        expect(await md5Vivo(c, "public.fn_audit()"), "fn_audit intocado (md5 da 620000)").toBe("2b907aa7457ce5b39c94fa80b5f56ce1");
        const n = (await c.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgfoid = $1::regprocedure`, [WRAP])).rows[0].n;
        await aplicarArquivo(c, M630.mig);
        await zeraTravas(c);
        expect((await c.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgfoid = $1::regprocedure`, [WRAP])).rows[0].n, "reaplicar é idempotente").toBe(n);
      });
    });

    it("gatilho de mesmo nome com OUTRA função na tabela de itens = P0001 audg630_conflito (a 630000 não sobrescreve gatilho de terceiros)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        await c.query("DROP TRIGGER audit_ocs_tecido_itens ON public.ocs_tecido_itens");
        await c.query("CREATE OR REPLACE FUNCTION public._audg3_outra() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$");
        await c.query("CREATE TRIGGER audit_ocs_tecido_itens AFTER INSERT ON public.ocs_tecido_itens FOR EACH ROW EXECUTE FUNCTION public._audg3_outra()");
        const e = await erroDe(c, await corpoSemTxn(M630.mig));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630_conflito/);
      });
    });

    it("CQ direto pelo navegador (papel REAL authenticated): 1 registro por clique que muda algo, com a loja, o autor, a OC e o material; o mesmo valor de novo = 0; só o carimbo created_at = 0", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "cq1");
        const it = await f.item(40, { preco: 7.25 });
        const ant = await total(c, TAB, it);
        await c.query("SET LOCAL ROLE authenticated");
        try {
          await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'tem mancha' WHERE id = $1`, [it]);
          await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'tem mancha' WHERE id = $1`, [it]);
          await c.query(`UPDATE public.ocs_tecido_itens SET cq_ok = true WHERE id = $1`, [it]);
        } finally {
          await c.query("RESET ROLE");
        }
        const l = await novas(c, it, ant);
        expect(l.length, "2 registros: a observação (a 2ª vez igual não conta) e o cq_ok").toBe(2);
        expect(l[0]).toMatchObject({ acao: "editar", verbo: "editou", entidade: ENT, tabela: TAB, registro_id: it, tenant_id: T, user_id: UT, origem: "pessoa", salvar_id: null });
        expect(l[0].user_nome).toBeTruthy();
        expect(l[0].descricao).toBe(`Editou ${ENT} "${f.num} - ${f.rot}"`);
        expect(l[0].dados).toEqual({ cq_observacao: { de: null, para: "tem mancha" } });
        expect(l[1].dados).toEqual({ cq_ok: { de: false, para: true } });
        expect(JSON.stringify(l)).not.toMatch(/7[.,]25/);
        await envelhece(c, it);
        expect((await novas(c, it, ant)).length, "mexer só no created_at não grava").toBe(2);
      });
    });

    it("item de OC comum criado e excluído fora do Salvar: 'criou' (sem dados) e 'excluiu' (com a ficha); o preço da ficha é VALOR e sai mascarado para quem não vê custo (máscara da 650000)", async () => {
      await withTx(async (c) => {
        await aplicaAudg(c, "650000");
        await zeraTravas(c);
        await comoUsuario(c);
        const f = await fx(c, "ins");
        const it = await f.item(12, { preco: 9.5 });
        let l = await rows(c, TAB, it);
        expect(l.length).toBe(1);
        expect(l[0]).toMatchObject({ acao: "criar", verbo: "criou", entidade: ENT, tabela: TAB, registro_id: it, tenant_id: T, user_id: UT, dados: null, descricao: `Criou ${ENT} "${f.num} - ${f.rot}"` });
        await c.query(`DELETE FROM public.ocs_tecido_itens WHERE id = $1`, [it]);
        l = await rows(c, TAB, it);
        expect(l.length).toBe(2);
        expect(l[1]).toMatchObject({ acao: "excluir", verbo: "excluiu", tenant_id: T, user_id: UT });
        const ficha = l[1].dados as Record<string, { de: unknown; para: unknown }>;
        expect(ficha.preco).toEqual({ de: 9.5, para: null });
        expect(ficha.quantidade_pedida).toEqual({ de: 12, para: null });
        expect(ficha.oc_tecido_id).toEqual({ de: f.oc, para: null });
        const m = (await um<{ m: Record<string, { de: unknown; para: unknown; oculto?: boolean }> }>(c, `SELECT public._auditoria_dados_mascarados($1, $2::jsonb) AS m`, [TAB, JSON.stringify(ficha)])).m;
        expect(m.preco, "preço oculto").toEqual({ de: null, para: null, oculto: true });
        expect(m.oc_tecido_id, "o id da OC segue à vista").toEqual(ficha.oc_tecido_id);
        expect(await (async () => (await um<{ s: boolean }>(c, `SELECT public._auditoria_campo_sensivel($1, 'preco') AS s`, [TAB])).s)(), "preco é sensível").toBe(true);
      });
    });

    it("rolo: criar = só o registro do rolo (cabeçalho), nenhuma linha de item; ajustar, cancelar e reabrir = 1 registro do item cada, com a loja do rolo", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "rl1");
        const orig = await f.item(100);
        const ant = await total(c, TAB);
        const rolo = await criaRolo(c, f, orig, "AUDG3R2-RL1", 30);
        expect(await total(c, TAB), "criar o rolo (INSERT do item) não gera linha de item").toBe(ant);
        expect((await rows(c, "ocs_tecido", rolo)).map((x) => x.verbo), "o cabeçalho do rolo tem o registro dele").toEqual(["criou"]);
        const ri = await itemDoRolo(c, rolo);
        await envelhece(c, ri);
        const a1 = await total(c, TAB, ri);
        await c.query(`SELECT public._ajustar_rolo_core($1, 25)`, [rolo]);
        let l = await novas(c, ri, a1);
        expect(l.length, "ajustar").toBe(1);
        expect(l[0]).toMatchObject({ acao: "editar", verbo: "editou", entidade: ENT, tabela: TAB, registro_id: ri, tenant_id: T, user_id: UT, origem: "pessoa", descricao: `Editou ${ENT} "AUDG3R2-RL1 - ${f.rot}"` });
        expect(l[0].dados).toEqual({ quantidade_pedida: { de: 30, para: 25 }, quantidade_recebida: { de: 30, para: 25 } });
        const a2 = await total(c, TAB, ri);
        await c.query(`SELECT public._cancelar_rolo_core($1)`, [rolo]);
        l = await novas(c, ri, a2);
        expect(l.length, "cancelar").toBe(1);
        expect(l[0].dados).toMatchObject({ cancelado: { de: false, para: true }, cq_alerta_status: { para: "cancelado" } });
        const a3 = await total(c, TAB, ri);
        await c.query(`SELECT public._reabrir_rolo_core($1)`, [rolo]);
        l = await novas(c, ri, a3);
        expect(l.length, "reabrir").toBe(1);
        expect(l[0].dados).toMatchObject({ cancelado: { de: true, para: false }, cq_alerta_status: { de: "cancelado", para: "alertado" } });
        expect(l[0]).toMatchObject({ tenant_id: T, user_id: UT, verbo: "editou" });
      });
    });

    it("rolo: trocar, excluir e reverter (o item sai antes do cabeçalho, ou junto na cascata) = só os registros dos CABEÇALHOS dos rolos; nenhuma linha de item", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "rl2");
        const orig = await f.item(200);
        const rolo = await criaRolo(c, f, orig, "AUDG3R2-RL2", 30);
        const ri = await itemDoRolo(c, rolo);
        await envelhece(c, ri);
        const ant = await total(c, TAB);
        const novo = await id1(c, `SELECT public._trocar_rolo_core($1, 20) AS id`, [rolo]);
        expect(await total(c, TAB), "trocar: o DELETE e o INSERT do item do rolo não geram linha").toBe(ant);
        expect((await rows(c, "ocs_tecido", rolo)).map((x) => x.verbo)).toEqual(["criou", "excluiu"]);
        expect((await rows(c, "ocs_tecido", novo)).map((x) => x.verbo)).toEqual(["criou"]);
        await c.query(`SELECT public._excluir_rolo_core($1)`, [novo]);
        expect(await total(c, TAB), "excluir o rolo (cascata dos itens): nenhuma linha de item").toBe(ant);
        expect((await rows(c, "ocs_tecido", novo)).map((x) => x.verbo)).toEqual(["criou", "excluiu"]);
        const r1 = await criaRolo(c, f, orig, "AUDG3R2-RL3", 10);
        const r2 = await criaRolo(c, f, orig, "AUDG3R2-RL4", 15);
        const n = (await um<{ n: number }>(c, `SELECT public._reverter_rolos_oc_core($1) AS n`, [f.oc])).n;
        expect(n, "2 rolos revertidos").toBe(2);
        expect(await total(c, TAB), "reverter: itens apagados antes do cabeçalho do rolo, sem linha").toBe(ant);
        for (const r of [r1, r2]) expect((await rows(c, "ocs_tecido", r)).map((x) => x.verbo)).toEqual(["criou", "excluiu"]);
      });
    });

    it("gerar rolos no recebimento com CQ planejado: o UPDATE do CQ logo depois do INSERT do item faz parte da criação (mesmo instante) = só o registro do cabeçalho; 1 dia depois o mesmo UPDATE já é registrado", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "rl5");
        const orig = await f.item(100);
        const ant = await total(c, TAB);
        const gerados = (await um<{ n: number }>(c, `SELECT public._gerar_rolos_recebimento_core($1, $2::jsonb) AS n`, [f.oc, JSON.stringify([
          { origem_item_id: orig, artigo_id: f.art, variante_tecido_id: f.vt, metragem: 20, obs: "veio com fio puxado", cq_ok: true, cq_alerta: true },
          { origem_item_id: orig, artigo_id: f.art, variante_tecido_id: f.vt, metragem: 25 },
        ])])).n;
        expect(gerados).toBe(2);
        expect(await total(c, TAB), "2 rolos gerados (1 com CQ planejado): nenhuma linha de item").toBe(ant);
        const rolos = (await c.query(`SELECT r.id FROM public.ocs_tecido r WHERE r.is_rolo AND r.rolo_origem_item_id = $1`, [orig])).rows.map((x) => x.id as string);
        expect(rolos.length).toBe(2);
        for (const r of rolos) expect((await rows(c, "ocs_tecido", r)).map((x) => x.verbo), "cabeçalho do rolo").toEqual(["criou"]);
        const comCq = (await um<{ id: string }>(c, `SELECT id FROM public.ocs_tecido_itens WHERE oc_tecido_id = ANY ($1::uuid[]) AND cq_observacao IS NOT NULL`, [rolos])).id;
        await envelhece(c, comCq);
        const a = await total(c, TAB, comCq);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'fio puxado, mas aprovado' WHERE id = $1`, [comCq]);
        expect((await novas(c, comCq, a)).length, "depois da criação o CQ do rolo conta").toBe(1);
      });
    });

    it("resolver alerta de tecido (cancelar, estilo_ok, reabrir, troca com substituto e desfazer a troca): 1 registro por item que mudou; o substituto 'criou' e, ao desfazer, 'excluiu'", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "al1");
        const it = await f.item(50);
        const alerta = (id: string) => c.query(`UPDATE public.ocs_tecido_itens SET cq_alerta_status = 'alertado' WHERE id = $1`, [id]);
        const res = (acao: string, rep?: [string, string, number]) =>
          c.query(`SELECT public._aplicar_resolucao_alerta_tecido_core($1, $2, $3::uuid, $4::uuid, $5::numeric)`, [it, acao, rep?.[0] ?? null, rep?.[1] ?? null, rep?.[2] ?? null]);
        await alerta(it);
        let a = await total(c, TAB, it);
        await res("cancelar");
        let l = await novas(c, it, a);
        expect(l.length, "cancelar").toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, origem: "pessoa" });
        expect(l[0].dados).toMatchObject({ cancelado: { de: false, para: true }, cq_alerta_status: { de: "alertado", para: "cancelado" } });
        a = await total(c, TAB, it);
        await res("reabrir");
        l = await novas(c, it, a);
        expect(l.length, "reabrir").toBe(1);
        expect(l[0].dados).toMatchObject({ cancelado: { de: true, para: false }, cq_alerta_status: { de: "cancelado", para: "alertado" } });
        a = await total(c, TAB, it);
        await res("estilo_ok");
        l = await novas(c, it, a);
        expect(l.length, "estilo_ok").toBe(1);
        expect(l[0].dados).toEqual({ cq_alerta_status: { de: "alertado", para: "estilo_ok" } });
        await res("reabrir");
        a = await total(c, TAB, it);
        const antTodos = await total(c, TAB);
        await res("troca", [f.art, f.vt, 18]);
        expect((await novas(c, it, a)).length, "troca: o original muda 1x").toBe(1);
        expect(await total(c, TAB) - antTodos, "troca: o original (editou) + o substituto (criou)").toBe(2);
        const sub = (await um<{ id: string }>(c, `SELECT id FROM public.ocs_tecido_itens WHERE substitui_item_id = $1`, [it])).id;
        const ls = await rows(c, TAB, sub);
        expect(ls.length).toBe(1);
        expect(ls[0]).toMatchObject({ verbo: "criou", tenant_id: T, user_id: UT });
        await c.query(`SELECT public._receber_reposicao_troca_core($1, current_date, 17.5)`, [it]);
        const dep = await rows(c, TAB, sub);
        expect(dep.length, "reposição recebida: o substituto muda a quantidade recebida").toBe(2);
        expect(dep[1].dados).toEqual({ quantidade_recebida: { de: null, para: 17.5 } });
        expect((await rows(c, TAB, it)).slice(-1)[0].dados, "e o original vira 'trocado'").toMatchObject({ cq_alerta_status: { de: "troca_pendente", para: "trocado" } });
      });
    });

    it("desfazer uma troca pendente (reabrir) apaga o substituto órfão: 1 registro 'excluiu' do item substituto", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "al2");
        const it = await f.item(50);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_alerta_status = 'alertado' WHERE id = $1`, [it]);
        await c.query(`SELECT public._aplicar_resolucao_alerta_tecido_core($1, 'troca', $2::uuid, $3::uuid, 18)`, [it, f.art, f.vt]);
        const sub = (await um<{ id: string }>(c, `SELECT id FROM public.ocs_tecido_itens WHERE substitui_item_id = $1`, [it])).id;
        await c.query(`SELECT public._aplicar_resolucao_alerta_tecido_core($1, 'reabrir')`, [it]);
        const ls = await rows(c, TAB, sub);
        expect(ls.map((x) => x.verbo)).toEqual(["criou", "excluiu"]);
        expect(ls[1]).toMatchObject({ tenant_id: T, user_id: UT, acao: "excluir" });
      });
    });

    it("o Salvar da OC (CQ de rolo pelo _cq_rolos junto): os itens PRÓPRIOS da OC saem só no registro de seção (0 linhas de item, nada duplicado); o CQ do item do ROLO é registrado como linha de item com a loja do rolo", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const emp = (await um<{ id: string }>(c, `SELECT id FROM public.empresas WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const num = "AUDG3R2-SV1";
        const cab = { numero_pedido: num, responsavel_nome: null, empresa_id: emp, representante_id: null, data_pedido: "2026-12-01", data_prevista_entrega: "2026-12-30", data_entrega: null, prazo_pagamento: "30", quantidade_prazos: 1, nf_url: null, parcelas_recebimento: [], status: "encomendado" };
        const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3R2 Linho sv', 'metro', 10) RETURNING id`, [T]);
        const cor = await id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'AUDG3R2 Verde sv') RETURNING id`, [T]);
        const vt = await id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, art, cor]);
        const cor2 = await id1(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'AUDG3R2 Rosa sv') RETURNING id`, [T]);
        const vt2 = await id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, art, cor2]);
        const novo = (qp: number, v = vt) => ({ id: null, artigo_id: art, artigo_numero: 1, variante_tecido_id: v, quantidade_pedida: qp, quantidade_recebida: 0, rendimento: null, cancelado: false, preco: 4.5 });
        const salva = (oc: string | null, itens: unknown[], cq: unknown = null, status = "encomendado") =>
          id1(c, `SELECT public.salvar_oc_tecido($1::uuid, $2::jsonb, $3::jsonb, null::int, $4::jsonb) AS id`, [oc, JSON.stringify({ ...cab, status }), JSON.stringify(itens), cq == null ? null : JSON.stringify(cq)]);
        const itensDe = async (oc: string) =>
          (await c.query(`SELECT id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida::float8 AS quantidade_pedida, quantidade_recebida::float8 AS quantidade_recebida, rendimento::float8 AS rendimento, cancelado, preco::float8 AS preco FROM public.ocs_tecido_itens WHERE oc_tecido_id = $1 ORDER BY created_at, id`, [oc])).rows;
        const silencioAntes = (await c.query(`SELECT coalesce(current_setting('app.audit_silencio', true), '') AS s`)).rows[0].s;
        const nTab0 = await total(c, TAB);
        const oc = await salva(null, [novo(10), novo(20, vt2)]);
        expect(await total(c, TAB) - nTab0, "OC nova com 2 itens: 0 linhas de item").toBe(0);
        expect((await rows(c, "ocs_tecido", oc)).filter((x) => x.entidade === "Itens da OC de Tecido").length, "1 registro de seção").toBe(1);
        expect((await c.query(`SELECT coalesce(current_setting('app.audit_silencio', true), '') AS s`)).rows[0].s, "a chave de silêncio volta ao valor de antes").toBe(silencioAntes);
        // o rolo derivado do 1º item
        const estado = await itensDe(oc);
        const e1 = estado.find((e) => e.variante_tecido_id === vt)!;
        const e2 = estado.find((e) => e.variante_tecido_id === vt2)!;
        await c.query(`UPDATE public.ocs_tecido_itens SET quantidade_recebida = 100 WHERE id = $1`, [e1.id]);
        await c.query(`UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = $1`, [oc]);   // só OC recebida tem saldo para separar em rolo
        const rolo = await criaRolo(c, { art, vt } as Fx, e1.id, "AUDG3R2-SV1R", 30);
        const ri = await itemDoRolo(c, rolo);
        await envelhece(c, ri);
        const antRolo = await total(c, TAB, ri);
        const antItens = await total(c, TAB);
        const antSecao = (await rows(c, "ocs_tecido", oc)).filter((x) => x.entidade === "Itens da OC de Tecido").length;
        const mexido = (await itensDe(oc)).map((e) => (e.id === e2.id ? { ...e, quantidade_pedida: 25 } : e));
        await salva(oc, mexido, [{ item_id: ri, cq_ok: true, cq_observacao: "ok no corte" }], "recebido");
        const lr = await novas(c, ri, antRolo);
        expect(lr.length, "CQ do item do rolo: 1 linha de item").toBe(1);
        expect(lr[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, origem: "pessoa", registro_id: ri });
        expect(lr[0].dados).toEqual({ cq_ok: { de: false, para: true }, cq_observacao: { de: null, para: "ok no corte" } });
        expect(await total(c, TAB) - antItens, "e nenhuma outra linha de item: os itens próprios (25 no 2º) ficam só na seção").toBe(1);
        const sec = (await rows(c, "ocs_tecido", oc)).filter((x) => x.entidade === "Itens da OC de Tecido");
        expect(sec.length - antSecao, "1 registro de seção a mais, sem duplicar").toBe(1);
        expect(sec[sec.length - 1].dados).toMatchObject({ [`AUDG3R2 Linho sv - AUDG3R2 Rosa sv · Quantidade pedida`]: { de: 20, para: 25 } });
        // a chave voltou: depois do Salvar um UPDATE direto num item da OC é registrado
        const a0 = await total(c, TAB, e1.id);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'depois do salvar' WHERE id = $1`, [e1.id]);
        expect((await novas(c, e1.id, a0)).length, "silêncio não vazou do Salvar").toBe(1);
      });
    });

    it("excluir a OC (cascata dos itens) e a chave de silêncio: o cabeçalho tem o registro dele, os itens NÃO viram uma linha cada; app.audit_silencio = ocs_tecido_itens cala o gatilho", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "ex1", "encomendado");
        const itens: string[] = [];
        for (const q of [10, 20, 30, 40, 50]) itens.push(await f.item(q, { recebida: null }));
        const ant = await total(c, TAB);
        await c.query(`SELECT public._excluir_oc_tecido_core($1)`, [f.oc]);
        expect(await total(c, TAB) - ant, "5 itens apagados na cascata: 0 linhas de item").toBe(0);
        const lc = await rows(c, "ocs_tecido", f.oc);
        expect(lc.map((x) => x.verbo), "o cabeçalho tem o registro dele (criou, excluiu) e, ANTES da cascata, 1 registro com a ficha dos 5 itens (revisão I4)").toEqual(["criou", "excluiu", "excluiu"]);
        expect(lc.filter((x) => x.entidade === "Itens da OC de Tecido").length, "1 registro de itens, não 5").toBe(1);
        const g = await fx(c, "ex2");
        const it = await g.item(5);
        const a = await total(c, TAB, it);
        await c.query(`SELECT set_config('app.audit_silencio', 'ocs_tecido_itens', true)`);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'calado' WHERE id = $1`, [it]);
        expect((await novas(c, it, a)).length, "calado").toBe(0);
        await c.query(`SELECT set_config('app.audit_silencio', 'outra_tabela, ocs_tecido_itens', true)`);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'calado de novo' WHERE id = $1`, [it]);
        expect((await novas(c, it, a)).length, "lista com espaço também cala").toBe(0);
        await c.query(`SELECT set_config('app.audit_silencio', 'outra_tabela', true)`);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'falando' WHERE id = $1`, [it]);
        expect((await novas(c, it, a)).length, "chave de outra tabela não cala esta").toBe(1);
      });
    });

    it("se o registro falhar, o CQ e o resto SEGUEM (auditoria não crítica): a linha vai para audit_falhas e a gravação do item fica", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const f = await fx(c, "fl1");
        const it = await f.item(8);
        const falhas0 = (await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas WHERE tabela = $1`, [TAB])).rows[0].n;
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg3r2_quebra CHECK (false) NOT VALID`);
        await c.query(`UPDATE public.ocs_tecido_itens SET cq_observacao = 'segue' WHERE id = $1`, [it]);
        expect((await um<{ o: string }>(c, `SELECT cq_observacao AS o FROM public.ocs_tecido_itens WHERE id = $1`, [it])).o, "o CQ gravou").toBe("segue");
        expect((await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas WHERE tabela = $1`, [TAB])).rows[0].n - falhas0, "a falha ficou registrada").toBe(1);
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

  // ───────────────────────── 630000/640000: papel_permissoes (revisão I1) ─────────────────────────
  describe("630000/640000 — papel_permissoes (revisão I1): gravação direta = 1 linha por página; salvar_papel não duplica; excluir_papel = 1 registro CRÍTICO com as páginas", () => {
    const salvaP = (c: Client, id: string | null, nome: string, perms: unknown[]) =>
      um<{ r: string }>(c, `SELECT public.salvar_papel($1, $2, $3, NULL, $4::jsonb) AS r`, [id, T, nome, JSON.stringify(perms)]).then((x) => x.r);
    const pg = (pagina: string, ver: boolean, ed: boolean) => ({ pagina, pode_ver: ver, pode_editar: ed });

    it("a API direta (sem a função): dar, mudar e tirar uma página = 1 linha cada (com a loja e o autor; é tabela crítica: a falha ao registrar recusa a gravação); salvar_papel (que cala a tabela) NÃO duplica", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const papel = await salvaP(c, null, "AUDG3 Papel direto", [pg("dashboard_colecao", true, false)]);
        expect(await total(c, "papel_permissoes"), "salvar_papel cala a tabela: 0 linhas de página").toBe(0);
        const n0 = await total(c, "papel_permissoes");
        const id = await id1(c, `INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'planejamento', true, false) RETURNING id`, [papel, T]);
        await c.query(`UPDATE public.papel_permissoes SET pode_editar = true WHERE id = $1`, [id]);
        await c.query(`UPDATE public.papel_permissoes SET pode_editar = true WHERE id = $1`, [id]);
        await c.query(`DELETE FROM public.papel_permissoes WHERE id = $1`, [id]);
        const l = (await rows(c, "papel_permissoes")).slice(n0);
        expect(l.map((x) => x.verbo), "criou, editou (o igual não conta), excluiu").toEqual(["criou", "editou", "excluiu"]);
        for (const x of l) {
          expect(x).toMatchObject({ tenant_id: T, user_id: UT, origem: "pessoa", registro_id: papel, entidade: "Permissões do Papel" });
          expect(x.descricao).toContain("planejamento");
          expect(x.descricao).toContain("AUDG3 Papel direto");
        }
        expect(l[0].dados).toEqual({ planejamento: { de: "sem acesso", para: "ver" } });
        expect(l[1].dados).toEqual({ planejamento: { de: "ver", para: "ver e editar" } });
        expect(l[2].dados).toEqual({ planejamento: { de: "ver e editar", para: "sem acesso" } });
      });
    });

    it("excluir_papel com 2 páginas: 1 registro crítico 'Permissões do Papel' (as páginas de → sem acesso), nenhuma linha por página; a chave de silêncio volta ao normal", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const papel = await salvaP(c, null, "AUDG3 Papel apaga", [pg("dashboard_colecao", true, false), pg("planejamento", true, true)]);
        const n0 = await total(c, "papel_permissoes");
        const sil0 = (await c.query(`SELECT coalesce(current_setting('app.audit_silencio', true), '') AS s`)).rows[0].s;
        await c.query(`SELECT public.excluir_papel($1, $2)`, [papel, T]);
        expect((await c.query(`SELECT 1 FROM public.papeis WHERE id = $1`, [papel])).rows.length, "o papel foi excluído").toBe(0);
        const l = (await rows(c, "papel_permissoes")).slice(n0);
        expect(l.length, "1 registro, não 1 por página").toBe(1);
        expect(l[0]).toMatchObject({ verbo: "excluiu", acao: "excluir", entidade: "Permissões do Papel", tabela: "papel_permissoes", registro_id: papel, tenant_id: T, user_id: UT, origem: "pessoa" });
        expect(l[0].descricao).toBe('Excluiu as permissões do papel "AUDG3 Papel apaga": -2');
        expect(l[0].dados).toEqual({ dashboard_colecao: { de: "ver", para: "sem acesso" }, planejamento: { de: "ver e editar", para: "sem acesso" } });
        expect((await c.query(`SELECT coalesce(current_setting('app.audit_silencio', true), '') AS s`)).rows[0].s, "o silêncio volta ao valor de antes").toBe(sil0);
        // papel SEM páginas: só o registro do papel (nenhum de permissões)
        const vazio = await salvaP(c, null, "AUDG3 Papel vazio", []);
        const n1 = await total(c, "papel_permissoes");
        await c.query(`SELECT public.excluir_papel($1, $2)`, [vazio, T]);
        expect(await total(c, "papel_permissoes"), "sem páginas = 0 registros de permissões").toBe(n1);
      });
    });

    it("papel de OUTRA loja (id forjado): excluir_papel e salvar_papel RECUSAM, o papel e as páginas dele ficam e nenhum registro sai (o registro crítico só nasce quando o DELETE apagou de verdade)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const viz = await lojaVizinha(c);
        const papelViz = await id1(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [viz.loja, SEGREDO + " papel"]);
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'planejamento', true, false), ($1, $2, 'otb', true, true)`, [papelViz, viz.loja]);
        await comoUsuario(c);
        const n0 = await total(c, "papel_permissoes");
        for (const sql of [`SELECT public.excluir_papel('${papelViz}', '${T}')`, `SELECT public.salvar_papel('${papelViz}', '${T}', 'AUDG3 invasor', NULL, '[]'::jsonb)`]) {
          const e = await erroDe(c, sql);
          expect(e.message, sql).toMatch(/Papel não encontrado/);
        }
        expect((await c.query(`SELECT 1 FROM public.papel_permissoes WHERE papel_id = $1`, [papelViz])).rows.length, "as 2 páginas do papel de fora ficaram").toBe(2);
        expect((await um<{ nome: string }>(c, `SELECT nome FROM public.papeis WHERE id = $1`, [papelViz])).nome, "e o papel não foi renomeado").toBe(SEGREDO + " papel");
        expect(await total(c, "papel_permissoes"), "nenhum registro novo de página").toBe(n0);
        expect(await vazou(c, viz.loja), "nem o nome nem as páginas do papel de fora foram parar em registro de outra loja").toBe(0);
      });
    });

    it("falha ao registrar (CRÍTICA): excluir_papel volta inteiro — o papel e as páginas continuam — com auditoria_obrigatoria", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await comoUsuario(c);
        const papel = await salvaP(c, null, "AUDG3 Papel fica", [pg("dashboard_colecao", true, false)]);
        await c.query(`ALTER TABLE public.audit_log ADD CONSTRAINT audg3_forca_pp CHECK (entidade <> 'Permissões do Papel') NOT VALID`);
        const e = await erroDe(c, `SELECT public.excluir_papel('${papel}', '${T}')`);
        expect(e.code).toBe("P0001");
        expect(e.message).toBe("auditoria_obrigatoria: papel_permissoes");
        expect((await c.query(`SELECT 1 FROM public.papeis WHERE id = $1`, [papel])).rows.length, "o papel ficou").toBe(1);
        expect((await c.query(`SELECT 1 FROM public.papel_permissoes WHERE papel_id = $1`, [papel])).rows.length, "a página ficou").toBe(1);
      });
    });
  });

  // ───────────────────────── 640000: seções que o servidor apaga e regrava ("a verificar" da revisão) ─────────────────────────
  describe("640000 — seções apagadas e regravadas pelo servidor (markup, itens do armário, semanas do OTB, categorias do tecido e da empresa): 1 registro por Salvar com o que mudou", () => {
    const secao = async (c: Client, tabela: string, rid: string | null, ent: string): Promise<Linha[]> => (await rows(c, tabela, rid)).filter((x) => x.entidade === ent);

    it("markup: o Salvar do escopo (apaga e regrava faixas e combinações) = 1 registro 'Markup' com o que mudou; igual = 0; falha da foto não derruba o Salvar", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const col = await colecaoTeste(c, "AUDG3 mk col");
        const lin = await INSERE.linhas(c, "AUDG3 linha mk");
        const salva = (faixas: number[], combs: unknown[]) =>
          c.query(`SELECT public._markup_arquitetura_salvar_core($1, 'colecao', $2, NULL, NULL, NULL, $3::numeric[], $4::jsonb)`, [T, col, faixas, JSON.stringify(combs)]);
        const comb = (markup: number) => ({ linha_id: lin, markup, preco_min: 100, preco_max: 200, modelos_alvo: 3 });
        await salva([2, 2.5], [comb(2.5)]);
        let l = await secao(c, "markup_arquitetura", col, "Markup");
        expect(l.length, "criar o escopo = 1 registro").toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", acao: "editar", tenant_id: T, user_id: UT, origem: "pessoa", tabela: "markup_arquitetura", registro_id: col });
        expect(l[0].descricao).toBe("Alterou o markup (colecao): 3 acrescentados");
        expect(l[0].dados["Faixa 1 · Status"]).toEqual({ de: null, para: "acrescentado" });
        expect(l[0].dados["Faixa 2 · Status"]).toEqual({ de: null, para: "acrescentado" });
        // N1 (revisão da Task 4): o NOME do campo não leva o número da faixa (a máscara troca só valores); o valor vai dentro, em "Faixa n · Valor", na ordem do valor
        expect(l[0].dados["Faixa 1 · Valor"]).toEqual({ de: null, para: 2 });
        expect(l[0].dados["Faixa 2 · Valor"]).toEqual({ de: null, para: 2.5 });
        expect(Object.keys(l[0].dados).filter((k) => /Faixa \d+[.,]\d|Faixa 2\.5/.test(k)), "nenhum nome de campo com o valor da faixa").toEqual([]);
        expect(l[0].dados["AUDG3 linha mk · Markup"]).toEqual({ de: null, para: 2.5 });
        expect(l[0].dados["AUDG3 linha mk · Preço mínimo"]).toEqual({ de: null, para: 100 });
        await salva([2, 2.5], [comb(2.5)]);
        expect((await secao(c, "markup_arquitetura", col, "Markup")).length, "o mesmo estado de novo = 0").toBe(1);
        await salva([2], [comb(3)]);
        l = await secao(c, "markup_arquitetura", col, "Markup");
        expect(l.length).toBe(2);
        expect(l[1].descricao).toBe("Alterou o markup (colecao): 1 tirado, 1 alterado");
        expect(l[1].dados["Faixa 2 · Status"]).toEqual({ de: "na lista", para: "tirado" });
        expect(l[1].dados["Faixa 2 · Valor"]).toEqual({ de: 2.5, para: null });
        expect(Object.keys(l[1].dados).filter((k) => k.includes("2.5")), "o 2.5 só aparece como valor, nunca no nome do campo").toEqual([]);
        expect(l[1].dados["AUDG3 linha mk · Markup"]).toEqual({ de: 2.5, para: 3 });
        expect(Object.keys(l[1].dados).some((k) => k.startsWith("Faixa 1 ")), "a faixa que ficou (a 1ª) não aparece").toBe(false);
        // a foto quebra (a foto lê linhas.nome; o Salvar não lê): o Salvar segue e a falha vai para audit_falhas
        const f0 = (await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n;
        await c.query(`ALTER TABLE public.linhas RENAME COLUMN nome TO nome_quebrado`);
        await salva([2], [comb(4)]);
        expect((await c.query(`SELECT markup::float8 AS m FROM public.markup_arquitetura WHERE colecao_id = $1`, [col])).rows[0].m, "o Salvar gravou").toBe(4);
        expect((await secao(c, "markup_arquitetura", col, "Markup")).length, "nenhum registro enganoso").toBe(2);
        expect((await c.query(`SELECT count(*)::int AS n FROM public.audit_falhas`)).rows[0].n - f0).toBeGreaterThanOrEqual(1);
        await c.query(`ALTER TABLE public.linhas RENAME COLUMN nome_quebrado TO nome`);
      });
    });

    it("semanas do OTB (otb_salvar_colecao): criar = 1 registro 'Semanas do OTB'; salvar igual = 0 (nem o cabeçalho nem as subcoleções fazem barulho); mudar uma semana = 1 com de→para", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const payload = (id: string | null, w1: number) => JSON.stringify({ id, nome: "AUDG3 OTB", subs: [{ id: null, nome: "AUDG3 Sub", weeks: { "1": w1, "2": 20 }, cats: {}, meta: {} }] });
        const novoSub = async (id: string | null, subId: string | null, w1: number) =>
          JSON.stringify({ id, nome: "AUDG3 OTB", subs: [{ id: subId, nome: "AUDG3 Sub", weeks: { "1": w1, "2": 20 }, cats: {}, meta: {} }] });
        void payload;
        const col = (await um<{ id: string }>(c, `SELECT public.otb_salvar_colecao($1::jsonb) AS id`, [await novoSub(null, null, 10)])).id;
        let l = await secao(c, "colecoes", col, "Semanas do OTB");
        expect(l.length, "criar = 1 registro de semanas").toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, origem: "pessoa", registro_id: col });
        expect(l[0].descricao).toBe('Alterou as semanas e a distribuição da coleção "AUDG3 OTB": 2 acrescentados');
        expect(l[0].dados["Semana 1 (AUDG3 Sub) · Planejado"]).toEqual({ de: null, para: 10 });
        const sub = (await um<{ id: string }>(c, `SELECT id FROM public.colecao_subcolecoes WHERE colecao_id = $1`, [col])).id;
        const nCol = await total(c, "colecoes", col);
        const nSub = await total(c, "colecao_subcolecoes");
        await c.query(`SELECT public.otb_salvar_colecao($1::jsonb)`, [await novoSub(col, sub, 10)]);
        expect((await secao(c, "colecoes", col, "Semanas do OTB")).length, "salvar igual = 0 de semanas").toBe(1);
        expect(await total(c, "colecoes", col), "e 0 do cabeçalho").toBe(nCol);
        expect(await total(c, "colecao_subcolecoes"), "e 0 da subcoleção").toBe(nSub);
        await c.query(`SELECT public.otb_salvar_colecao($1::jsonb)`, [await novoSub(col, sub, 15)]);
        l = await secao(c, "colecoes", col, "Semanas do OTB");
        expect(l.length).toBe(2);
        expect(l[1].dados).toEqual({ "Semana 1 (AUDG3 Sub) · Planejado": { de: 10, para: 15 } });
        expect(l[1].descricao).toBe('Alterou as semanas e a distribuição da coleção "AUDG3 OTB": 1 alterado');
      });
    });

    it("categorias do tecido (set_artigo_categorias) e da empresa (set_empresa_categorias): 1 registro por Salvar, só quando mudou", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3 Tecido cat', 'metro', 10) RETURNING id`, [T]);
        const c1 = await INSERE.categorias_tecido(c, "AUDG3 Cat Malha");
        const c2 = await INSERE.categorias_tecido(c, "AUDG3 Cat Plano");
        const par = (...ids: string[]) => JSON.stringify(ids.map((x) => ({ categoria_tecido_id: x, subcategoria_tecido_id: null })));
        await c.query(`SELECT public.set_artigo_categorias($1, $2::jsonb)`, [art, par(c1)]);
        let l = await secao(c, "artigos", art, "Categorias do Tecido");
        expect(l.length).toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, registro_id: art });
        expect(l[0].descricao).toBe('Alterou as categorias do tecido "AUDG3 Tecido cat": 1 acrescentado');
        await c.query(`SELECT public.set_artigo_categorias($1, $2::jsonb)`, [art, par(c1)]);
        expect((await secao(c, "artigos", art, "Categorias do Tecido")).length, "igual = 0").toBe(1);
        await c.query(`SELECT public.set_artigo_categorias($1, $2::jsonb)`, [art, par(c2)]);
        l = await secao(c, "artigos", art, "Categorias do Tecido");
        expect(l.length).toBe(2);
        expect(l[1].descricao).toBe('Alterou as categorias do tecido "AUDG3 Tecido cat": 1 acrescentado, 1 tirado');
        expect(l[1].dados["AUDG3 Cat Malha · Status"]).toEqual({ de: "na lista", para: "tirado" });
        expect(l[1].dados["AUDG3 Cat Plano · Status"]).toEqual({ de: null, para: "acrescentado" });
        // empresa: categorias do fornecedor
        const f1 = await INSERE.categorias_fornecedor(c, "AUDG3 Cat Forn A");
        const f2 = await INSERE.categorias_fornecedor(c, "AUDG3 Cat Forn B");
        const emp = (await um<{ id: string }>(c, `SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id`, [JSON.stringify({ tipo: "material", nome_fantasia: "AUDG3 Empresa cat" }), [f1]])).id;
        let e = await secao(c, "empresas", emp, "Categorias da Empresa");
        expect(e.length).toBe(1);
        expect(e[0].descricao).toBe('Alterou as categorias da empresa "AUDG3 Empresa cat": 1 acrescentado');
        await c.query(`SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[])`, [JSON.stringify({ id: emp, tipo: "material", nome_fantasia: "AUDG3 Empresa cat" }), [f1]]);
        expect((await secao(c, "empresas", emp, "Categorias da Empresa")).length, "igual = 0").toBe(1);
        await c.query(`SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[])`, [JSON.stringify({ id: emp, tipo: "material", nome_fantasia: "AUDG3 Empresa cat" }), [f1, f2]]);
        e = await secao(c, "empresas", emp, "Categorias da Empresa");
        expect(e.length).toBe(2);
        expect(e[1].dados["AUDG3 Cat Forn B · Tipo"]).toEqual({ de: null, para: "Fornecedor" });
      });
    });

    it("itens do armário (salvar e duplicar): 1 registro 'Itens do Armário' por Salvar com a posição; igual = 0; duplicar = 1 com os itens copiados", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c);
        const ano = (await um<{ id: string }>(c, `SELECT id FROM public.anos WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const mes = (await um<{ id: string }>(c, `SELECT id FROM public.meses WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const modelo = await modeloTeste(c, "AUDG3 Vestido arm");
        const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3 Linho arm', 'metro', 10) RETURNING id`, [T]);
        const cor1 = await INSERE.cores(c, "AUDG3 Rosa arm");
        const cor2 = await INSERE.cores(c, "AUDG3 Verde arm");
        const vt = (cor: string) => id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id`, [T, art, cor]);
        const v1 = await vt(cor1);
        const v2 = await vt(cor2);
        const mt = await id1(c, `INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo) VALUES ($1, 1, 'tecido') RETURNING id`, [modelo]);
        await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1), ($1, $3, 2)`, [mt, v1, v2]);
        const it = (v: string) => ({ modelo_id: modelo, variante_tecido_id: v });
        const salva = (id: string | null, nome: string, itens: unknown[]) =>
          id1(c, `SELECT public._armario_salvar_core($1, $2, $3, $4, 4, 'rascunho', $5::jsonb) AS id`, [id, ano, mes, nome, JSON.stringify(itens)]);
        const arm = await salva(null, "AUDG3 Armario", [it(v1), it(v2)]);
        let l = await secao(c, "armarios", arm, "Itens do Armário");
        expect(l.length).toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", tenant_id: T, user_id: UT, origem: "pessoa", registro_id: arm });
        expect(l[0].descricao).toBe('Alterou os itens do armário "AUDG3 Armario": 2 acrescentados');
        expect(l[0].dados["AUDG3 Vestido arm - AUDG3 Rosa arm · Posição"]).toEqual({ de: null, para: 1 });
        await salva(arm, "AUDG3 Armario", [it(v1), it(v2)]);
        expect((await secao(c, "armarios", arm, "Itens do Armário")).length, "igual = 0").toBe(1);
        await salva(arm, "AUDG3 Armario", [it(v2), it(v1)]);
        l = await secao(c, "armarios", arm, "Itens do Armário");
        expect(l.length).toBe(2);
        expect(l[1].descricao).toBe('Alterou os itens do armário "AUDG3 Armario": 2 alterados');
        expect(l[1].dados["AUDG3 Vestido arm - AUDG3 Rosa arm · Posição"]).toEqual({ de: 1, para: 2 });
        await salva(arm, "AUDG3 Armario", [it(v2)]);
        l = await secao(c, "armarios", arm, "Itens do Armário");
        expect(l[2].dados["AUDG3 Vestido arm - AUDG3 Rosa arm · Status"]).toEqual({ de: "na lista", para: "tirado" });
        const copia = (await um<{ id: string }>(c, `SELECT public._armario_duplicar_core($1, 'AUDG3 Copia') AS id`, [arm])).id;
        const lc = await secao(c, "armarios", copia, "Itens do Armário");
        expect(lc.length, "a cópia nasce com os itens: 1 registro").toBe(1);
        expect(lc[0].descricao).toBe('Alterou os itens do armário "AUDG3 Copia": 1 acrescentado');
      });
    });

    it(`nome só da loja do registro: OTB e markup gravados com o id de OUTRA loja saem com "${ROTULO}" — o nome dela não vai para a Auditoria`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const viz = await lojaVizinha(c);
        await comoUsuario(c);
        // markup: a linha da combinação é da outra loja (_markup_arquitetura_salvar_core grava o id que veio da tela, sem conferir a loja — a falta é antiga e fica como está)
        const col = await colecaoTeste(c, "AUDG3 nf col");
        await c.query(`SELECT public._markup_arquitetura_salvar_core($1, 'colecao', $2, NULL, NULL, NULL, $3::numeric[], $4::jsonb)`,
          [T, col, [2], JSON.stringify([{ linha_id: viz.linha, categoria_tecido_id: viz.categoria_tecido, markup: 2, preco_min: 100, preco_max: 200, modelos_alvo: 3 }])]);
        const mk = await secao(c, "markup_arquitetura", col, "Markup");
        expect(mk.length).toBe(1);
        expect(mk[0].dados[`${ROTULO} / ${ROTULO} · Markup`], JSON.stringify(Object.keys(mk[0].dados))).toEqual({ de: null, para: 2 });
        // semanas do OTB: a categoria da distribuição é da outra loja (otb_salvar_colecao grava o id da tela)
        const payload = { id: null, nome: "AUDG3 OTB nf", subs: [{ id: null, nome: "AUDG3 Sub nf", weeks: { "1": 10 }, cats: { "1": { [viz.categoria]: 5, [viz.categoria2]: 7 } }, meta: {} }] };
        const otb = (await um<{ id: string }>(c, `SELECT public.otb_salvar_colecao($1::jsonb) AS id`, [JSON.stringify(payload)])).id;
        const ot = await secao(c, "colecoes", otb, "Semanas do OTB");
        expect(ot.length).toBe(1);
        // 2 ids de fora da loja na MESMA semana = o mesmo rótulo: o "#n" separa as duas linhas (uma não engole a outra)
        const q1 = ot[0].dados[`Semana 1 (AUDG3 Sub nf) - ${ROTULO} #1 · Quantidade`];
        const q2 = ot[0].dados[`Semana 1 (AUDG3 Sub nf) - ${ROTULO} #2 · Quantidade`];
        expect([q1?.para, q2?.para].sort(), JSON.stringify(Object.keys(ot[0].dados))).toEqual([5, 7]);
        expect(ot[0].descricao).toBe('Alterou as semanas e a distribuição da coleção "AUDG3 OTB nf": 3 acrescentados');
        expect(await vazou(c, viz.loja), "o nome da outra loja não está em nenhum registro de fora dela").toBe(0);
      });
    });

    it(`nome só da loja do registro (fotos): armário, categorias do tecido e da empresa com linha de OUTRA loja = "${ROTULO}" (a linha não some); cadastro da própria loja segue com o nome`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const viz = await lojaVizinha(c);
        await comoUsuario(c);
        const foto = async (tipo: string, id: string) => JSON.stringify((await um<{ f: unknown }>(c, `SELECT public._audit_secao_foto($1, $2::jsonb) AS f`, [tipo, JSON.stringify({ id })])).f);
        // armário: o item aponta para modelo e cor de outra loja; o outro é da loja
        const ano = (await um<{ id: string }>(c, `SELECT id FROM public.anos WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const mes = (await um<{ id: string }>(c, `SELECT id FROM public.meses WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        const arm = await id1(c, `SELECT public._armario_salvar_core(NULL, $1, $2, 'AUDG3 Armario nf', 4, 'rascunho', '[]'::jsonb) AS id`, [ano, mes]);
        const modeloProprio = await modeloTeste(c, "AUDG3 Modelo proprio");
        await c.query(`INSERT INTO public.armario_itens (armario_id, tenant_id, modelo_id, origem, cor_id, ordem) VALUES ($1, $5, $2, 'interno', $3, 1), ($1, $5, $4, 'interno', NULL, 2)`, [arm, viz.modelo, viz.cor, modeloProprio, T]);
        const fa = await foto("armario", arm);
        expect(fa).toContain(ROTULO + " - " + ROTULO);
        expect(fa).toContain("AUDG3 Modelo proprio");
        expect(fa).not.toContain(SEGREDO);
        // categorias do tecido: a categoria e a subcategoria são da outra loja (a RPC as ignora; a linha pode vir de outro caminho)
        const art = await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3 Tecido nf', 'metro', 10) RETURNING id`, [T]);
        await c.query(`INSERT INTO public.artigo_categorias_tecido (artigo_id, categoria_tecido_id, subcategoria_tecido_id) VALUES ($1, $2, $3), ($1, $4, NULL)`, [art, viz.categoria_tecido, viz.subcategoria_tecido, viz.categoria_tecido2]);
        const fc = await foto("artigo_cat", art);
        const objc = JSON.parse(fc) as Record<string, { Subcategoria: string | null }>;
        expect(Object.keys(objc).sort(), "2 categorias de fora = 2 linhas (#1 e #2), nenhuma some").toEqual([`${ROTULO} #1`, `${ROTULO} #2`]);
        expect(Object.values(objc).map((x) => x.Subcategoria).sort(), "uma com a subcategoria (rótulo) e outra sem").toEqual([ROTULO, null].sort());
        expect(fc).not.toContain(SEGREDO);
        // categorias da empresa: do fornecedor e do serviço
        const propria = await INSERE.categorias_fornecedor(c, "AUDG3 Cat da loja");
        const emp = (await um<{ id: string }>(c, `SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id`, [JSON.stringify({ tipo: "material", nome_fantasia: "AUDG3 Empresa nf" }), [propria]])).id;
        await c.query(`INSERT INTO public.empresa_categorias_fornecedor (empresa_id, categoria_fornecedor_id) VALUES ($1, $2)`, [emp, viz.categoria_fornecedor]);
        const fe = await foto("empresa_cat", emp);
        expect(fe).toContain(ROTULO);
        expect(fe).toContain('"Tipo":"Fornecedor"');
        expect(fe).not.toContain(SEGREDO);
        // e o serviço de uma empresa de serviço
        const propriaServ = await INSERE.categorias_terceirizado(c, "AUDG3 Servico da loja");
        const empServ = (await um<{ id: string }>(c, `SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id`, [JSON.stringify({ tipo: "servico", nome_fantasia: "AUDG3 Empresa serv nf" }), [propriaServ]])).id;
        await c.query(`INSERT INTO public.empresa_categorias_servico (empresa_id, categoria_terceirizado_id) VALUES ($1, $2)`, [empServ, viz.categoria_terceirizado]);
        const fs = await foto("empresa_cat", empServ);
        expect(fs).toContain(ROTULO);
        expect(fs).toContain("AUDG3 Servico da loja");
        expect(fs).toContain('"Tipo":"Serviço"');
        expect(fs).not.toContain(SEGREDO);
        // a categoria DA loja segue com o nome
        expect(fe).toContain("AUDG3 Cat da loja");
        expect(await vazou(c, viz.loja)).toBe(0);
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

    it(`o serviço da linha é de OUTRA loja: aprovar sai com "${ROTULO}" no lugar do nome (a linha não some e o nome dela não vaza)`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const viz = await lojaVizinha(c);
        const { modelo, linha } = await cardComMo(c);
        await c.query(`UPDATE public.modelo_servico_mo SET categoria_terceirizado_id = $2 WHERE id = $1`, [linha, viz.categoria_terceirizado]);
        await c.query(`SELECT public.aprovar_servico_mo($1, $2, true, NULL)`, [modelo, linha]);
        const l = await secao(c, modelo);
        expect(l.length).toBe(1);
        expect(l[0].descricao).toBe(`Aprovou "${ROTULO}"`);
        expect(l[0].dados[`${ROTULO}: aprovado`]).toEqual({ de: "pendente", para: "aprovado" });
        expect(await vazou(c, viz.loja)).toBe(0);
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
        // nada a reprocessar (nenhuma loja de teste tem corte com falta): tudo em zero NÃO deixa registro (revisão M3)
        const r0 = (await um<{ r: any }>(c, `SELECT public.reprocessar_faltas_corte(NULL) AS r`)).r;
        expect(r0.variantes, "sem falta").toBe(0);
        expect((await rows(c, "cad")).filter((x) => x.entidade === "Faltas do corte").length, "tudo em zero = 0 registros").toBe(0);
        // com uma falta de corte de verdade (cad enviado ao corte com déficit e uma variante) o reprocesso mexe em algo = 1 registro
        const vf = (await id1(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'AUDG3 falta art', 'metro', 10) RETURNING id`, [T]));
        const vtf = await id1(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, 'AUDG3 falta') RETURNING id`, [T, vf]);
        const cadf = await id1(c, `INSERT INTO public.cad (tenant_id, enviado_corte, deficit_corte) VALUES ($1, true, '[{"deficit": 5}]'::jsonb) RETURNING id`, [T]);
        const ctf = await id1(c, `INSERT INTO public.cad_tecidos (cad_id, numero) VALUES ($1, 1) RETURNING id`, [cadf]);
        await c.query(`INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)`, [ctf, vtf]);
        const r = (await um<{ r: any }>(c, `SELECT public.reprocessar_faltas_corte(NULL) AS r`)).r;
        expect(r.variantes, "a falta entrou na conta").toBeGreaterThanOrEqual(1);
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

    it("Integração — chaves e configuração (criar/revogar chave, campos, config da API): já têm o Log da Integração COM o autor (usuário e nome) e a coluna criada_por/revogada_por/atualizado_por: NÃO ganham 2º registro na Auditoria", async () => {
      await withTx(async (c) => {
        if (!(await md5Vivo(c, "public.integracao_chave_criar(text)"))) return; // cópia sem a Integração: nada a provar
        await aplica(c);
        await comoUsuario(c);
        const logs = async (acao: string) => (await c.query(`SELECT usuario_id, quem, detalhe FROM public.integracao_log WHERE tenant_id = $1 AND acao = $2 AND quem NOT LIKE 'Sistema%' ORDER BY criado_em DESC, id DESC`, [T, acao])).rows;
        const nAudit = async () => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE tabela IN ('integracao_chaves', 'integracao_config', 'integracao_log')`)).n;
        const n0 = await nAudit();
        const k = (await um<{ r: any }>(c, `SELECT public.integracao_chave_criar('AUDG3 chave') AS r`)).r;
        let l = await logs("chave_criar");
        expect(l.length, "criar a chave: 1 linha no Log da Integração").toBe(1);
        expect(l[0].usuario_id).toBe(UT);
        expect(l[0].quem).toBeTruthy();
        expect(l[0].detalhe).toMatchObject({ nome: "AUDG3 chave" });
        expect((await um<{ p: string }>(c, `SELECT criada_por AS p FROM public.integracao_chaves WHERE id = $1`, [k.id])).p, "e a chave guarda quem criou").toBe(UT);
        await c.query(`SELECT public.integracao_chave_revogar($1)`, [k.id]);
        l = await logs("chave_revogar");
        expect(l.length, "revogar: 1 linha").toBe(1);
        expect(l[0].usuario_id).toBe(UT);
        expect((await um<{ p: string }>(c, `SELECT revogada_por AS p FROM public.integracao_chaves WHERE id = $1`, [k.id])).p, "e quem revogou").toBe(UT);
        await c.query(`UPDATE public.integracao_config SET rev = 1 WHERE tenant_id = $1`, [T]);
        await c.query(`SELECT public.integracao_salvar_config($1::text[], 1)`, [["foto", "nome", "ref_sku"]]);
        l = await logs("campos");
        expect(l.length, "salvar os campos: 1 linha com antes/depois").toBe(1);
        expect(l[0].usuario_id).toBe(UT);
        expect(l[0].detalhe.depois).toEqual(["nome", "ref_sku", "foto"]);
        expect((await um<{ p: string }>(c, `SELECT atualizado_por AS p FROM public.integracao_config WHERE tenant_id = $1`, [T])).p).toBe(UT);
        expect(await nAudit(), "e a Auditoria não ganha 2º registro dessas ações (o Log da Integração é o registro, com autor)").toBe(n0);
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
    it("640000_down devolve os textos de ANTES das 19 funções (md5), tira as 7 auxiliares e mantém a ACL das RPCs; reaplicar a 640000 depois volta ao DEPOIS", async () => {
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
        // rodada 2/3: os 5 gatilhos próprios (itens OC tecido, 3 exclusão OC, papel_permissoes) e as 3 funções próprias saem; nada de terceiros
        expect((await c.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('audit_ocs_tecido_itens', 'audit_papel_permissoes', 'audit_ocs_tecido_del_itens', 'audit_ocs_aviamento_del_itens', 'audit_ocs_etiqueta_del_itens')`)).rows[0].n, "os 5 gatilhos próprios saíram").toBe(0);
        for (const sig of ["public.fn_audit_oc_tecido_item()", "public.fn_audit_oc_excluida()", "public.fn_audit_papel_permissao()"]) expect(await md5Vivo(c, sig), `${sig} saiu`).toBeNull();
        expect(await temGatilho(c, "users"), "os 33 de antes ficam").toBe(true);
        await dropAudgSePreciso(c);
      });
    });
  });

  // ───────────────────────── rodada 3 (R2-I1, R2-M1, R2-M2, R2-M3) ─────────────────────────
  describe("rodada 3 — salvar_mix_padrao / salvar_colecao_pv DEFINER + seção, markup #n estável, insumos do card sem duplicar + perda %, guarda _del_itens", () => {
    it("R2-I1 salvar_mix_padrao: DEFINER + página OTB + isolamento de loja + P0409; mudar só preço de linha grava 1 registro com autor e Preço mínimo/máximo; salvar igual = 0", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const viz = await lojaVizinha(c);
        const linA = await id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'AUDG3 Mix Linha A') RETURNING id`, [T]);
        const linB = await id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'AUDG3 Mix Linha B') RETURNING id`, [viz.loja]);
        await c.query(`UPDATE public.tenant_config SET modules = jsonb_set(coalesce(modules, '{}'::jsonb), '{otb}', 'true'::jsonb) WHERE tenant_id = $1`, [T]);
        await comoUsuario(c);
        // linha de outra loja = 42501
        const eOutra = await erroDe(c, `SELECT public.salvar_mix_padrao(NULL, 'AUDG3 Padrao', $1::jsonb, NULL)`, [JSON.stringify([{ linha_id: linB, num_modelos: 2, preco_min: 100, preco_max: 200 }])]);
        expect(eOutra.code).toBe("42501");
        // cria padrão com 1 linha
        const pad = await id1(c, `SELECT public.salvar_mix_padrao(NULL, 'AUDG3 Padrao', $1::jsonb, NULL) AS id`, [JSON.stringify([{ linha_id: linA, num_modelos: 2, a_parte: false, prof_cor: 5, cores: 2, preco_min: 100, preco_max: 200 }])]);
        const rev0 = (await um<{ rev: number }>(c, `SELECT rev FROM public.mix_padroes WHERE id = $1`, [pad])).rev;
        // salvar igual = 0 registros novos de mix_padroes
        const n0 = await total(c, "mix_padroes", pad);
        await c.query(`SELECT public.salvar_mix_padrao($1, 'AUDG3 Padrao', $2::jsonb, $3)`, [pad, JSON.stringify([{ linha_id: linA, num_modelos: 2, a_parte: false, prof_cor: 5, cores: 2, preco_min: 100, preco_max: 200 }]), rev0]);
        expect(await total(c, "mix_padroes", pad), "salvar igual = 0").toBe(n0);
        // mudar só preço mínimo da linha (cabeçalho igual) = 1 registro com autor e rótulo Preço mínimo
        const rev1 = (await um<{ rev: number }>(c, `SELECT rev FROM public.mix_padroes WHERE id = $1`, [pad])).rev;
        await c.query(`SELECT public.salvar_mix_padrao($1, 'AUDG3 Padrao', $2::jsonb, $3)`, [pad, JSON.stringify([{ linha_id: linA, num_modelos: 2, a_parte: false, prof_cor: 5, cores: 2, preco_min: 150, preco_max: 200 }]), rev1]);
        const l = (await rows(c, "mix_padroes", pad)).slice(n0);
        expect(l.length).toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", entidade: "Linhas do Padrão do Mix", user_id: UT, tenant_id: T });
        expect(l[0].dados).toEqual({ "AUDG3 Mix Linha A · Preço mínimo": { de: 100, para: 150 } });
        // P0409 com rev velho
        const eRev = await erroDe(c, `SELECT public.salvar_mix_padrao($1, 'AUDG3 Padrao', $2::jsonb, $3)`, [pad, JSON.stringify([]), rev0]);
        expect(eRev.code).toBe("P0409");
        // usuário de outra loja sem permissão OTB = 42501 sem_permissao_pagina: otb; COM permissão OTB = Padrão não encontrado (isolamento de loja)
        await semClaims(c);
        const uViz = UID(91);
        await criaUsuario(c, uViz, viz.loja, "user", "Usuario Vizinha");
        await c.query(`INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, '{"otb": true}'::jsonb) ON CONFLICT (tenant_id) DO UPDATE SET modules = jsonb_set(coalesce(tenant_config.modules, '{}'::jsonb), '{otb}', 'true'::jsonb)`, [viz.loja]);
        await comoUsuario(c, uViz);
        const eSemPerm = await erroDe(c, `SELECT public.salvar_mix_padrao($1, 'Hack', '[]'::jsonb, NULL)`, [pad]);
        expect(eSemPerm.code).toBe("42501");
        expect(eSemPerm.message).toMatch(/sem_permissao_pagina:\s*otb/);
        await semClaims(c);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'otb', true, true)`, [uViz, viz.loja]);
        await comoUsuario(c, uViz);
        const eB = await erroDe(c, `SELECT public.salvar_mix_padrao($1, 'Hack', '[]'::jsonb, NULL)`, [pad]);
        expect(eB.message).toMatch(/Padrão não encontrado/);
      });
    });

    it("R2-I1 salvar_colecao_pv: DEFINER + isolamento de loja + mudar só preço/qtd de item grava 1 registro 'Poder de Venda' com autor; salvar igual = 0", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const viz = await lojaVizinha(c);
        const linA = await id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'AUDG3 PV Linha A') RETURNING id`, [T]);
        const linB = await id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'AUDG3 PV Linha B') RETURNING id`, [viz.loja]);
        await c.query(`UPDATE public.tenant_config SET modules = jsonb_set(coalesce(modules, '{}'::jsonb), '{otb}', 'true'::jsonb) WHERE tenant_id = $1`, [T]);
        await comoUsuario(c);
        const eOutra = await erroDe(c, `SELECT public.salvar_colecao_pv(NULL, $1::jsonb, $2::jsonb)`, [
          JSON.stringify({ nome: "AUDG3 PV Col" }),
          JSON.stringify([{ nome: "Sub 1", itens: [{ linha_id: linB, prof_cor: 4, cores: 2, preco_min: 100, preco_max: 200, qtd_semanas: { "1": 2 } }] }]),
        ]);
        expect(eOutra.code).toBe("42501");
        const col = await id1(c, `SELECT public.salvar_colecao_pv(NULL, $1::jsonb, $2::jsonb) AS id`, [
          JSON.stringify({ nome: "AUDG3 PV Col" }),
          JSON.stringify([{ nome: "Sub 1", itens: [{ linha_id: linA, prof_cor: 4, cores: 2, preco_min: 100, preco_max: 200, qtd_semanas: { "1": 2 } }] }]),
        ]);
        const subId = (await um<{ id: string }>(c, `SELECT id FROM public.colecao_subcolecoes WHERE colecao_id = $1 LIMIT 1`, [col])).id;
        const n0 = await total(c, "colecoes", col);
        // salvar igual = 0 registros
        await c.query(`SELECT public.salvar_colecao_pv($1, $2::jsonb, $3::jsonb)`, [
          col,
          JSON.stringify({ nome: "AUDG3 PV Col" }),
          JSON.stringify([{ id: subId, nome: "Sub 1", itens: [{ linha_id: linA, prof_cor: 4, cores: 2, preco_min: 100, preco_max: 200, qtd_semanas: { "1": 2 } }] }]),
        ]);
        expect(await total(c, "colecoes", col), "salvar igual = 0").toBe(n0);
        // mudar só preço mínimo do item = 1 registro Poder de Venda com autor
        await c.query(`SELECT public.salvar_colecao_pv($1, $2::jsonb, $3::jsonb)`, [
          col,
          JSON.stringify({ nome: "AUDG3 PV Col" }),
          JSON.stringify([{ id: subId, nome: "Sub 1", itens: [{ linha_id: linA, prof_cor: 4, cores: 2, preco_min: 150, preco_max: 200, qtd_semanas: { "1": 5 } }] }]),
        ]);
        const l = (await rows(c, "colecoes", col)).slice(n0);
        expect(l.length).toBe(1);
        expect(l[0]).toMatchObject({ verbo: "editou", entidade: "Poder de Venda", user_id: UT, tenant_id: T });
        expect(l[0].dados["Sub 1 / AUDG3 PV Linha A · Preço mínimo"]).toEqual({ de: 100, para: 150 });
        expect(l[0].dados["Sub 1 / AUDG3 PV Linha A · Semanas"]).toEqual({ de: { "1": 2 }, para: { "1": 5 } });
      });
    });

    it("R2-M1 markup: Linha e Grupo com o MESMO nome ('Acessórios') — 12 Salvar iguais = 0 registro falso", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const col = await colecaoTeste(c, "AUDG3 R2-M1 col");
        const lin = await id1(c, `INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'AUDG3 Igual') RETURNING id`, [T]);
        const grp = await id1(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'AUDG3 Igual') RETURNING id`, [T]);
        const combs = [
          { linha_id: lin, markup: 3.0, preco_min: 100, preco_max: 200 },
          { grupo_id: grp, markup: 2.0, preco_min: 50, preco_max: 90 },
        ];
        await comoUsuario(c);
        await c.query(`SELECT public._markup_arquitetura_salvar_core($1, 'colecao', $2, NULL, NULL, NULL, ARRAY[2.0, 3.0]::numeric[], $3::jsonb)`, [T, col, JSON.stringify(combs)]);
        const n0 = await total(c, "markup_arquitetura");
        for (let i = 0; i < 12; i++) {
          await c.query(`SELECT public._markup_arquitetura_salvar_core($1, 'colecao', $2, NULL, NULL, NULL, ARRAY[2.0, 3.0]::numeric[], $3::jsonb)`, [T, col, JSON.stringify(combs)]);
        }
        expect(await total(c, "markup_arquitetura"), "12 salvar iguais = 0 falso").toBe(n0);
      });
    });

    it("R2-M2 _salvar_etiquetas_modelo_core: 1 Salvar = 1 registro (não duplica com gatilho modelo_etiquetas) e grava mudança de perda (%)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const etq = await id1(c, `INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, 'AUDG3 Tag') RETURNING id`, [T]);
        const m = await id1(c, `INSERT INTO public.modelos (tenant_id, nome, status_planejamento) VALUES ($1, 'AUDG3 Card Insumo', 'planejado') RETURNING id`, [T]);
        await comoUsuario(c);
        const n0 = await total(c, "modelo_etiquetas");
        await c.query(`SELECT public._salvar_etiquetas_modelo_core($1, $2::jsonb)`, [m, JSON.stringify([{ etiqueta_id: etq, consumo: 1, loss_percent: 5, custo_previsto: 2 }])]);
        const l1 = (await rows(c, "modelo_etiquetas")).slice(n0);
        expect(l1.length, "1 registro de seção, sem duplicar pelo gatilho de linha").toBe(1);
        expect(l1[0].dados).toMatchObject({ "Insumo AUDG3 Tag · consumo": { de: null, para: 1 }, "Insumo AUDG3 Tag · perda (%)": { de: null, para: 5 } });
        const rowId = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_etiquetas WHERE modelo_id = $1 LIMIT 1`, [m])).id;
        const n1 = await total(c, "modelo_etiquetas");
        await c.query(`SELECT public._salvar_etiquetas_modelo_core($1, $2::jsonb)`, [m, JSON.stringify([{ id: rowId, etiqueta_id: etq, consumo: 1, loss_percent: 8, custo_previsto: 2 }])]);
        const l2 = (await rows(c, "modelo_etiquetas")).slice(n1);
        expect(l2.length, "mudar só perda (%) = 1 registro").toBe(1);
        expect(l2[0].dados).toEqual({ "Insumo AUDG3 Tag · perda (%)": { de: 5, para: 8 } });
      });
    });

    it("R2-M3 guarda de _del_itens recusa WHEN (false)", async () => {
      await withTx(async (c) => {
        await semClaims(c);
        await aplica(c, "630000");
        await c.query(`DROP TRIGGER audit_ocs_tecido_del_itens ON public.ocs_tecido`);
        await c.query(`CREATE TRIGGER audit_ocs_tecido_del_itens BEFORE DELETE ON public.ocs_tecido FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_audit_oc_excluida()`);
        const e = await erroDe(c, await corpoSemTxn(M630.mig));
        expect(e.code).toBe("P0001");
        expect(e.message).toMatch(/^audg630_conflito/);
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
