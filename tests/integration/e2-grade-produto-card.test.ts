/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 2: PRODUTO -> CARD e EXPLOSAO (`20261231999720_e2_grade_produto_card.sql`).
 * Salvar o produto (PA e PI) que MUDA a grade grava a mesma grade no card (so a diferenca, Programada preservada), leva a planejada e a real provisoria para a Explosao NAO enviada
 * e deixa autor + motivo + antes/depois na Auditoria (chave da casa 'Grade v<n> <tam>', visivel a quem nao ve custo - T2-c6). Estado `oc`/`real` recusa a mudanca da grade (o resto salva).
 * Explosao ja enviada ao PCP (P2): o espelho nao mexe; `_grade_comprado_explosao_difere` avisa; `salvar_explosao` conta a diferenca como mudanca de baixa e, confirmando, leva a grade.
 * Tudo na transacao do teste (BEGIN...ROLLBACK, copia local), com JWT do usuario da Loja Teste; a migration e aplicada DENTRO da txn (idempotente).
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, comoUsuario, USER_TESTE } from "./db";
import { T, aplicaE2, criaCq, criaGrupo, criaOc, criaProduto, idaVoltaE2, jwt, marcaCard, md5Fn, tenta, type CardProduto, type Fam } from "./e2-grade-helpers";
import { OBRIG_FILA, U_SUPER, criarCardComprado, entraComo, esperaRecusa, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, salvarProduto } from "./obrig-helpers";
import { usuarios, enviadoDeVerdade, salva, payloadDe, P_ESTAVEL, auditoriaExplosao, soBaixa, ok as okRes, falha } from "./bxe-fixture";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const ida = (c: Client) => aplicaE2(c, "999720", "ida");
const soma = (g: Record<string, number>) => Object.values(g).reduce((a, x) => a + Number(x), 0);

// md5 DEPOIS (pg_get_functiondef) das 9 redefinidas e das 6 novas, congelados quando a 999720 foi gerada (mig/md5-720.txt)
const REDEF: Record<string, { antes: string; depois: string }> = {
  "public.salvar_produto_acabado(uuid,jsonb,jsonb)": { antes: "7bcc5588010aa5a69381125e1a702f47", depois: "12c4f8fbdc620871bb7b6bbedabc58a4" },
  "public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)": { antes: "d7ddc947bf1b6f5dac71047e9c6ac1a1", depois: "a36946c6782c9fbf9a237c5f02d1ff1c" },
  "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)": { antes: "75c7c3692f3c5cc2a9401532d37c952b", depois: "c5c35ad97f4fc5dacea074efda618c04" },
  "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)": { antes: "4508a20893864993bbb40b9d6765b3f6", depois: "09bd2e9dfb84de6bc98971b1c7c9a06a" },
  "public._salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)": { antes: "7f998632f702dd5ba276d1ddebe9f245", depois: "4e60caec376022b368ff60e59b4082fc" },
  "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)": { antes: "dfe00a468a421b75e84a3c7f092fff24", depois: "56b6973824abe1deced20d8b023d5442" },
  "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)": { antes: "cdab275333f699b98b7a1380ce780a6e", depois: "bed58cba6d0781a23d6803d4e2163535" },
  "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)": { antes: "2f9cba23c715142a5dabceec885e49ed", depois: "dcf34d609f5c62dc5706981e026243ac" },
  "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)": { antes: "e88bbaacbe0f36571dcbb9ab826dfe97", depois: "5ae9379a08a446a1c13ad3a1f6c2a3c6" },
};
const NOVAS: Record<string, string> = {
  "public._grade_comprado_explosao_difere(uuid)": "2cde629e74fe8d25b60e4ed52dda5241",
  "public._grade_comprado_diff(jsonb,jsonb)": "f41be9c8af4c7209661a60226446bfe0",
  "public._grade_comprado_explosao(uuid,boolean)": "0e06df5333b68377e205775fa483e816",
  "public._grade_comprado_produto_foto(text,uuid)": "def694a70e25f99b725d0b0aed52456f",
  "public._grade_comprado_exige_livre(text,uuid)": "29d0737fedaa4351c6fd3eed26edb36e",
  "public._grade_comprado_produto_para_card(text,uuid,text)": "fd1b674f89ded2afbb654f0dae6990ce",
};

const tab = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colVar = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");

/** Produto + card com as linhas do card ja iguais as do produto (como depois do acerto da ida), JWT do usuario da Loja Teste. */
async function monta(c: Client, fam: Fam, o: { qtds?: number[]; proporcao?: Record<string, unknown>; semCard?: boolean; semLinhas?: boolean; grupo?: string } = {}): Promise<CardProduto> {
  await ida(c);
  await comoUsuario(c);
  const grupo = o.grupo ?? (await criaGrupo(c));
  const p = await criaProduto(c, { fam, grupo, qtds: o.qtds ?? [60, 40], proporcao: o.proporcao, semCard: o.semCard });
  if (p.card && !o.semLinhas) await c.query("SELECT public._e1_grade_gravar($1::uuid, public._grade_comprado_linhas_do_produto($2, $3::uuid), NULL, 'recusa')", [p.card, fam, p.produto]);
  return p;
}
const lePrd = async (c: Client, p: CardProduto) => ({
  r: await um<{ nome: string; qtd_total: number; grade_proporcao: unknown; grupo_id: string }>(c, `SELECT nome, qtd_total, grade_proporcao, grupo_id FROM public.${tab(p.fam)} WHERE id = $1`, [p.produto]),
  v: (await c.query(`SELECT ordem, cor_id, cor_apelido_id, peso, qtd FROM public.${tabVar(p.fam)} WHERE ${colVar(p.fam)} = $1 ORDER BY ordem`, [p.produto])).rows as { ordem: number; cor_id: string | null; cor_apelido_id: string | null; peso: number; qtd: number }[],
});
/** Salva o produto como a tela (grade inteira em todo Salvar); `qtds` troca as quantidades por cor (a cor que sobra sai, a que falta nasce); `semCor` = ordens que ficam, mas com cor e apelido limpos no Salvar. */
async function salvaPrd(c: Client, p: CardProduto, o: { nome?: string; qtds?: number[]; total?: number; prop?: unknown; extra?: Record<string, unknown>; preco?: Record<string, unknown>; semCor?: number[] } = {}): Promise<unknown> {
  const { r, v } = await lePrd(c, p);
  const qtds = o.qtds ?? v.map((x) => x.qtd);
  const dados = { nome: o.nome ?? r.nome, qtd_total: o.total ?? qtds.reduce((a, x) => a + x, 0), grade_proporcao: o.prop ?? r.grade_proporcao, grupo_id: r.grupo_id, ...(o.extra ?? {}) };
  const vars = qtds.map((q, i) => ({ ordem: i, cor_id: o.semCor?.includes(i) ? null : (v[i]?.cor_id ?? null), cor_apelido_id: o.semCor?.includes(i) ? null : (v[i]?.cor_apelido_id ?? null), peso: v[i]?.peso ?? 0, qtd: q }));
  if (o.preco) return c.query("SELECT public.salvar_produto_acabado_com_preco($1::uuid, $2::jsonb, $3::jsonb, NULL::int, $4::jsonb) AS id", [p.produto, J(dados), J(vars), J(o.preco)]); // preco + produto numa gravacao (so PA)
  return p.fam === "pa"
    ? c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb) AS id", [p.produto, J(dados), J(vars)])
    : c.query("SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb) AS id", [p.produto, J(dados), J(vars)]);
}
const linhasCard = async (c: Client, card: string) =>
  (await c.query("SELECT variante_numero AS vn, grades, grades_programada AS prog, grade_total AS total FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [card])).rows;
/** Escritas feitas nesta transacao em modelo_grades (prova que so a diferenca grava). O `rev` do card tem teste proprio abaixo: la o card nasce num SAVEPOINT liberado, senao o bump do rev e pulado (card da mesma transacao). */
const escritas = async (c: Client) =>
  Number((await um<{ n: string }>(c, "SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) AS n FROM pg_stat_xact_all_tables WHERE relid = 'public.modelo_grades'::regclass")).n);
/** Marca o card (custo fechado / lacrado) como o banco faz: sem JWT de usuario (o gatilho do lacrado so deixa pela RPC), e volta ao usuario do teste. */
const marca = async (c: Client, card: string, o: { custoFechado?: boolean; lacrado?: boolean }) => {
  await jwt(c, null);
  await marcaCard(c, card, o);
  await comoUsuario(c);
};
const audCard = async (c: Client, card: string, tabela: string) =>
  (await c.query("SELECT user_id, entidade, tabela, descricao, dados, verbo FROM public.audit_log WHERE registro_id = $1 AND tabela = $2 ORDER BY created_at, id", [card, tabela])).rows;
const mascarado = async (c: Client, tabela: string, dados: unknown) => (await um<{ r: unknown }>(c, "SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS r", [tabela, J(dados)])).r;

/** Dado LEGADO (linha antiga com cadastro de outra loja, que a trava de loja da 999801 agora impede de nascer): desliga SÓ os 2 gatilhos de loja desta tabela, dentro da transação do teste (revertida no ROLLBACK). */
async function legadoSemTravaDeLoja(c: import("pg").Client, tabela: string): Promise<void> {
  await c.query("SET CONSTRAINTS ALL IMMEDIATE"); // esvazia os eventos adiados da montagem: ALTER TABLE recusa com evento de gatilho pendente
  await c.query(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.${tabela}'::regclass AND tgname = 'trg_aab_loja_fk_ins' AND NOT tgisinternal) THEN
      EXECUTE 'ALTER TABLE public.${tabela} DISABLE TRIGGER trg_aab_loja_fk_ins';
      EXECUTE 'ALTER TABLE public.${tabela} DISABLE TRIGGER trg_aab_loja_fk_upd';
    END IF; END $$`);
  await c.query("SET CONSTRAINTS ALL DEFERRED");
}

describe.skipIf(!RODA)("e2-grade-produto-card (999720) - produto -> card e Explosao", () => {
  for (const fam of ["pa", "pi"] as const) {
    describe(`${fam.toUpperCase()}`, () => {
      it("cor nova ganha linha, cor que saiu perde, cor igual nao grava, so a cor que mudou grava (conta escritas em modelo_grades; o rev tem teste proprio); so o nome nao toca no card", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          const l0 = await linhasCard(c, card);
          expect(l0.map((l) => l.vn)).toEqual([0, 1]);
          // o Salvar do produto, por si, ja pode subir o rev do card (espelho do nome etc.): mede-se a diferenca para o mesmo Salvar sem mudar a grade
          const delta = async (fn: () => Promise<unknown>) => {
            const e0 = await escritas(c);
            await fn();
            return (await escritas(c)) - e0;
          };
          expect(await delta(() => salvaPrd(c, p)), "mesmo produto, nada mudou: nenhuma escrita no card").toBe(0);
          expect(await delta(() => salvaPrd(c, p, { nome: "So o nome " + fam })), "so o nome: nenhuma escrita nas linhas do card").toBe(0);
          expect(await linhasCard(c, card)).toEqual(l0);
          expect(await delta(() => salvaPrd(c, p, { qtds: [60, 40, 20] })), "cor nova = 1 linha nova, mais nada").toBe(1);
          const l1 = await linhasCard(c, card);
          expect(l1.map((l) => l.vn)).toEqual([0, 1, 2]);
          expect(soma(l1[2].grades)).toBe(20);
          expect(await delta(() => salvaPrd(c, p, { qtds: [60, 40] })), "cor que saiu = 1 linha a menos").toBe(1); // a cor 2 saiu
          expect((await linhasCard(c, card)).map((l) => l.vn)).toEqual([0, 1]);
          expect(await delta(() => salvaPrd(c, p, { qtds: [60, 40] })), "cor igual nao grava").toBe(0);
          expect(await delta(() => salvaPrd(c, p, { qtds: [70, 40] })), "so a cor que mudou grava").toBe(1);
        });
      });

      it("Programada do card preservada; qtd 0 numa cor tira a linha do card e voltar a 10 recria", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          await c.query("UPDATE public.modelo_grades SET grades_programada = '{\"M\": 5}'::jsonb WHERE modelo_id = $1 AND variante_numero = 0", [card]);
          await salvaPrd(c, p, { qtds: [80, 40] });
          const l = await linhasCard(c, card);
          expect(l[0].prog).toEqual({ M: 5 });
          expect(soma(l[0].grades)).toBe(80);
          await salvaPrd(c, p, { qtds: [80, 0] });
          expect((await linhasCard(c, card)).map((x) => x.vn), "qtd 0 some do card").toEqual([0]);
          await salvaPrd(c, p, { qtds: [80, 10] });
          const volta = await linhasCard(c, card);
          expect(volta.map((x) => x.vn)).toEqual([0, 1]);
          expect(soma(volta[1].grades)).toBe(10);
        });
      });

      it("custo fechado: mudar a grade recusa o Salvar inteiro (42501 custo_fechado, produto intacto); Review Focus 1: produto divergente + custo fechado, so o nome passa e o card nao muda; lacrado = lacrado_grade_travada", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          await c.query("UPDATE public.modelo_grades SET grades = '{\"P\": 20, \"M\": 20, \"G\": 20}'::jsonb WHERE modelo_id = $1 AND variante_numero = 0", [card]); // divergencia antiga (mesma soma)
          const antes = await linhasCard(c, card);
          await marca(c, card, { custoFechado: true });
          const e = await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40], nome: "novo nome" }));
          expect(e?.code).toBe("42501");
          expect(e?.message).toContain("custo_fechado");
          const prd = await lePrd(c, p);
          expect(prd.v.map((x) => x.qtd), "produto intacto (tudo ou nada)").toEqual([60, 40]);
          expect(prd.r.nome).not.toBe("novo nome");
          expect(await tenta(c, () => salvaPrd(c, p, { nome: "so nome" })), "so o nome passa").toBeNull();
          expect((await lePrd(c, p)).r.nome).toBe("so nome");
          expect(await linhasCard(c, card), "e nao toca no card").toEqual(antes);
        });
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await marca(c, p.card as string, { lacrado: true });
          await c.query("SET CONSTRAINTS ALL IMMEDIATE");
          const e = await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40] }));
          expect(e?.message).toContain("lacrado_grade_travada");
        });
      });

      it("estado oc: mudar a quantidade recusa 'grade_pela_oc: <numero>' e so o nome passa; estado real (recebido): grade_real_existe", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await criaOc(c, p, "encomendado", "OC-E2G-0001");
          const e = await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40] }));
          expect(e?.code).toBe("P0001");
          expect(e?.message).toBe("grade_pela_oc: OC-E2G-0001");
          expect(await tenta(c, () => salvaPrd(c, p, { extra: { composicao: "algodao com OC" } })), "o resto do produto salva").toBeNull();
          const r = await monta(c, fam);
          await criaOc(c, r, "recebido", "OC-E2G-0002");
          const e2 = await tenta(c, () => salvaPrd(c, r, { qtds: [70, 40] }));
          expect(e2?.code).toBe("P0001");
          expect(e2?.message).toBe("grade_real_existe");
          expect(await tenta(c, () => salvaPrd(c, r, { extra: { composicao: "algodao recebido" } }))).toBeNull();
        });
      });

      it("nao-acessorio sem proporcao e com card: mudar a quantidade recusa grade_sem_proporcao e o card fica intacto; so o nome passa", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { proporcao: {}, semLinhas: true });
          await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 0, '{\"M\": 3}'::jsonb, 3)", [p.card]);
          const antes = await linhasCard(c, p.card as string);
          const e = await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40] }));
          expect(e?.message).toBe("grade_sem_proporcao");
          expect(await linhasCard(c, p.card as string)).toEqual(antes);
          expect(await tenta(c, () => salvaPrd(c, p, { nome: "so nome sem proporcao" }))).toBeNull();
          expect(await tenta(c, () => salvaPrd(c, p)), "salvar sem mudar a grade passa (a recusa so vem quando a grade MUDA)").toBeNull();
        });
      });

      it("produto sem card: nada espelha e nada falha", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { semCard: true });
          expect(await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40, 5] }))).toBeNull();
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([70, 40, 5]);
        });
      });

      it("Auditoria: 1 linha com o autor do JWT e o motivo; chave da casa 'Grade v<n> <tam>' e 'Cores' em texto; quem NAO ve custo le os numeros (T2-c6)", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          const antes = (await audCard(c, card, "modelo_grades")).length;
          await salvaPrd(c, p, { qtds: [70, 40] });
          const novas = (await audCard(c, card, "modelo_grades")).slice(antes).filter((a) => a.descricao === "Grade espelhada do produto");
          expect(novas).toHaveLength(1);
          const [a] = novas;
          expect(a.user_id).toBe(USER_TESTE);
          expect(a.entidade).toBe("Grade");
          const chaves = Object.keys(a.dados);
          expect(chaves.length).toBeGreaterThan(0);
          for (const k of chaves) expect(k, k).toMatch(/^(Grade v[0-9]+ [^ ]+|Cores)$/);
          expect(a.dados["Grade v0 M"]).toEqual({ de: 30, para: 35 });
          expect(await mascarado(c, "modelo_grades", a.dados), "ninguem fica oculto: os numeros e o texto passam").toEqual(a.dados);
        });
      });

      it("Auditoria 'Cores' (texto): nomeia as cores que mudaram e a cor que SAIU leva '(saiu)'; quem nao ve custo le o texto", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { qtds: [60, 40, 20] });
          const card = p.card as string;
          const suf = Math.random().toString(36).slice(2, 8);
          const nomes = [`E2G Azul ${suf}`, `E2G Rosa ${suf}`, `E2G Verde ${suf}`];
          for (let i = 0; i < 3; i++) {
            const cor = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nomes[i]])).id;
            await c.query(`UPDATE public.${tabVar(fam)} SET cor_id = $1 WHERE ${colVar(fam)} = $2 AND ordem = $3`, [cor, p.produto, i]);
          }
          const antes = (await audCard(c, card, "modelo_grades")).length;
          await salvaPrd(c, p, { qtds: [70, 40] }); // a cor v0 muda de quantidade e a v2 SAI (ja apagada das variantes quando o evento e montado)
          const [a] = (await audCard(c, card, "modelo_grades")).slice(antes).filter((x) => x.descricao === "Grade espelhada do produto");
          expect(a.dados.Cores).toEqual({ para: `v0 ${nomes[0]}; v2 ${nomes[2]} (saiu)` });
          expect(await mascarado(c, "modelo_grades", a.dados), "texto passa para quem nao ve custo").toEqual(a.dados);
        });
      });

      it("Auditoria 'Cores' (T2-s1): cor e apelido de OUTRA loja nao vazam o nome (a variante aparece so como v<n>); a cor da propria loja segue com nome; a cor que saiu e era de outra loja fica so '(saiu)'", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { qtds: [60, 40, 20, 10] });
          const card = p.card as string;
          const suf = Math.random().toString(36).slice(2, 8);
          const outra = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ($1) RETURNING id", [`E2G loja vizinha ${suf}`])).id;
          const corFora = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [outra, `E2G CorVizinha ${suf}`])).id;
          const apFora = (await um<{ id: string }>(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, $2, $3, 'claro') RETURNING id", [outra, `E2G ApelidoVizinho ${suf}`, corFora])).id;
          const azul = `E2G Azul ${suf}`;
          const rosa = `E2G Rosa ${suf}`;
          const cor = async (nome: string) => (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nome])).id;
          await legadoSemTravaDeLoja(c, tabVar(fam)); // [seg-b 999801] o teste prova o mascaramento de dado LEGADO de outra loja (hoje a trava de loja nao deixa nascer)
          const poe = (ordem: number, corId: string | null, apId: string | null) =>
            c.query(`UPDATE public.${tabVar(fam)} SET cor_id = $1, cor_apelido_id = $2 WHERE ${colVar(fam)} = $3 AND ordem = $4`, [corId, apId, p.produto, ordem]);
          await poe(0, await cor(azul), null); // controle: cor da propria loja
          await poe(1, corFora, apFora); // cor E apelido de outra loja
          await poe(2, await cor(rosa), apFora); // so o apelido e de outra loja
          await poe(3, corFora, null); // vai sair; a cor de antes era de outra loja
          const antes = (await audCard(c, card, "modelo_grades")).length;
          await salvaPrd(c, p, { qtds: [70, 45, 25] }); // v0, v1, v2 mudam de quantidade e a v3 SAI
          const [a] = (await audCard(c, card, "modelo_grades")).slice(antes).filter((x) => x.descricao === "Grade espelhada do produto");
          expect(a.dados.Cores).toEqual({ para: `v0 ${azul}; v1; v2 ${rosa}; v3 (saiu)` });
          expect(JSON.stringify(a.dados), "nenhum nome da outra loja em lugar nenhum do evento").not.toMatch(/Vizinh/);
        });
      });

      it("Auditoria 'Cores' (M1): a variante que ficou mas perdeu a cor e o apelido no mesmo Salvar mostra o estado de agora (so v<n>), nao o nome antigo", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { qtds: [60, 40] });
          const card = p.card as string;
          const suf = Math.random().toString(36).slice(2, 8);
          const nomes = [`E2G Azul ${suf}`, `E2G Rosa ${suf}`];
          for (let i = 0; i < 2; i++) {
            const cor = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nomes[i]])).id;
            await c.query(`UPDATE public.${tabVar(fam)} SET cor_id = $1 WHERE ${colVar(fam)} = $2 AND ordem = $3`, [cor, p.produto, i]);
          }
          const antes = (await audCard(c, card, "modelo_grades")).length;
          await salvaPrd(c, p, { qtds: [70, 45], semCor: [1] }); // a v1 continua, com a cor limpa
          const [a] = (await audCard(c, card, "modelo_grades")).slice(antes).filter((x) => x.descricao === "Grade espelhada do produto");
          expect(a.dados.Cores).toEqual({ para: `v0 ${nomes[0]}; v1` });
          const v1 = (await lePrd(c, p)).v.find((x) => x.ordem === 1);
          expect(v1?.cor_id, "a variante ficou, sem cor").toBeNull();
        });
      });

      it("obrigatorio com a 720 no ar: o portao do produto (Fornecedor exigido e vazio) continua recusando, mesmo com mudanca de grade no Salvar; com o Fornecedor o mesmo Salvar passa e a grade chega ao card", async () => {
        await withTx(async (c) => {
          await ida(c); // a 720 por cima das RPCs de produto (995500)
          const origem = fam === "pa" ? "revenda" : "importado";
          expect(await obrigViva(c, OBRIG_FILA.find((e) => e.id === "995500")!), "pre-condicao: o portao _obrig_* (995500) esta no ar").toBe(true);
          // o texto vivo e o da 720: o wrapper (que traz _obrig_antes/_obrig_depois) e o nucleo (que chama o espelho) com os md5 de DEPOIS da 720
          const wrapper = fam === "pa" ? "public.salvar_produto_acabado(uuid,jsonb,jsonb)" : "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)";
          const nucleo = fam === "pa" ? "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)" : "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)";
          expect(await md5Fn(c, wrapper)).toBe(REDEF[wrapper].depois);
          expect(await md5Fn(c, nucleo)).toBe(REDEF[nucleo].depois);
          expect((await um<{ ok: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) ~ '_obrig_depois' AS ok", [wrapper])).ok, "o wrapper da 720 mantem o portao").toBe(true);
          await ligaModulosComprados(c);
          await prepararLoja(c, { permitidos: ["fornecedor_definido"], colunas: {}, colunasComprado: { fornecedor_definido: "em_modelagem" } });
          const card = await criarCardComprado(c, origem);
          const produto = await produtoDoCard(c, origem, card);
          const grade = { qtd_total: 5, grade_proporcao: { P: 1 } };
          const vars = [{ ordem: 0, peso: 1, qtd: 5 }];
          await esperaRecusa(salvarProduto(c, origem, produto, { composicao: "poliester", ...grade }, { variantes: vars }), card, ["fornecedor_definido"]);
          expect((await um<{ composicao: string | null }>(c, `SELECT composicao FROM public.${tab(fam)} WHERE id = $1`, [produto])).composicao, "a recusa nao grava nada").toBeNull();
          expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tabVar(fam)} WHERE ${colVar(fam)} = $1`, [produto])).n), "nenhuma variante gravada").toBe(0);
          expect(await linhasCard(c, card), "o card segue sem grade").toEqual([]);
          // controle: com o Fornecedor o mesmo Salvar passa e o espelho da 720 leva a grade ao card
          await entraComo(c, U_SUPER);
          const emp = (await um<{ id: string }>(c, "INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1, 'E2G fornecedor') RETURNING id", [T])).id;
          await salvarProduto(c, origem, produto, { empresa_id: emp, composicao: "poliester", ...grade }, { variantes: vars });
          expect(await linhasCard(c, card)).toEqual([{ vn: 0, grades: { P: 5 }, prog: null, total: 5 }]);
        });
      });

      it("Explosao nao enviada: a planejada e a real provisoria acompanham (cor nova, cor que saiu), 2 registros na Auditoria, o card nao muda de coluna; CQ confirmado: real intacta e recusa", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          const cad = await criaCq(c, card, "pendente");
          for (const l of await linhasCard(c, card)) {
            await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [cad, l.vn, J(l.grades), l.total]);
          }
          const col = async () => await um(c, "SELECT status_desenvolvimento, status_etapa_pl, status_planejamento FROM public.modelos WHERE id = $1", [card]);
          const col0 = await col();
          const cg = async () => (await c.query("SELECT variante_numero AS vn, grades_planejadas AS gp, grades_reais AS gr, grade_total_planejada AS tp, grade_total_real AS tr FROM public.cad_grades WHERE cad_id = $1 ORDER BY 1", [cad])).rows;
          const nAud = async () => (await audCard(c, card, "cad_grades")).length;
          await salvaPrd(c, p, { qtds: [70, 40, 15] });
          const l = await linhasCard(c, card);
          const g = await cg();
          expect(g.map((x) => x.vn)).toEqual([0, 1, 2]);
          for (const x of g) {
            const lc = l.find((y) => y.vn === x.vn);
            expect(x.gp).toEqual(lc.grades);
            expect(x.gr, "P1: a real provisoria acompanha").toEqual(lc.grades);
            expect(x.tp).toBe(lc.total);
            expect(x.tr).toBe(lc.total);
          }
          expect(await col(), "o card nao muda de coluna do kanban").toEqual(col0);
          const aud = (await audCard(c, card, "cad_grades")).map((a) => a.descricao).sort();
          expect(aud, "planejada e real provisoria em DOIS registros").toEqual(["Explosao: grade planejada acompanhou o card", "Explosao: grade real provisoria acompanhou o card"]);
          for (const a of await audCard(c, card, "cad_grades")) {
            for (const k of Object.keys(a.dados)) expect(k).toMatch(/^Grade v[0-9]+ [^ ]+$/);
            expect(await mascarado(c, "cad_grades", a.dados)).toEqual(a.dados);
          }
          await salvaPrd(c, p, { qtds: [70, 40] }); // a cor 2 saiu
          expect((await cg()).map((x) => x.vn)).toEqual([0, 1]);
          const n1 = await nAud();
          await salvaPrd(c, p, { nome: "outro nome" }); // nada mudou: nada de novo
          expect(await nAud()).toBe(n1);
          // CQ confirmado = estado real: a grade real nunca e tocada
          await c.query("UPDATE public.controle_qualidade SET status = 'confirmado', confirmado_at = now() WHERE cad_id = $1", [cad]);
          const antes = await cg();
          expect((await um<{ r: { mudou: boolean } }>(c, "SELECT public._grade_comprado_explosao($1::uuid) AS r", [card])).r).toEqual({ mudou: false });
          expect((await um<{ r: { mudou: boolean } }>(c, "SELECT public._grade_comprado_explosao($1::uuid, true) AS r", [card])).r).toEqual({ mudou: false });
          expect(await cg()).toEqual(antes);
          expect((await tenta(c, () => salvaPrd(c, p, { qtds: [75, 40] })))?.message).toBe("grade_real_existe");
        });
      });

      it("P2 (Explosao 'Enviada para PCP'): o espelho deixa cad_grades intacta e a diferenca aparece; com a confirmacao (true) a planejada e a real viram as do card", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const card = p.card as string;
          const cad = await criaCq(c, card, "pendente");
          for (const l of await linhasCard(c, card)) {
            await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [cad, l.vn, J(l.grades), l.total]);
          }
          await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1", [cad]);
          const dif = async () => (await um<{ r: boolean }>(c, "SELECT public._grade_comprado_explosao_difere($1::uuid) AS r", [cad])).r;
          const cg = async () => (await c.query("SELECT variante_numero AS vn, grades_planejadas AS gp, grades_reais AS gr FROM public.cad_grades WHERE cad_id = $1 ORDER BY 1", [cad])).rows;
          expect(await dif()).toBe(false);
          const antes = await cg();
          await salvaPrd(c, p, { qtds: [70, 40] });
          expect(await cg(), "o espelho nao mexe na Explosao enviada").toEqual(antes);
          expect(await dif(), "mas a tela passa a ver a diferenca").toBe(true);
          expect((await linhasCard(c, card))[0].grades, "o card mudou").not.toEqual(antes[0].gp);
          expect((await um<{ r: { mudou: boolean } }>(c, "SELECT public._grade_comprado_explosao($1::uuid) AS r", [card])).r).toEqual({ mudou: false });
          expect((await um<{ r: { mudou: boolean } }>(c, "SELECT public._grade_comprado_explosao($1::uuid, true) AS r", [card])).r).toEqual({ mudou: true });
          const g = await cg();
          const l = await linhasCard(c, card);
          for (const x of g) {
            expect(x.gp).toEqual(l.find((y) => y.vn === x.vn)?.grades);
            expect(x.gr).toEqual(l.find((y) => y.vn === x.vn)?.grades);
          }
          expect(await dif()).toBe(false);
          expect((await audCard(c, card, "cad_grades")).map((a) => a.descricao).sort()).toEqual([
            "Explosao enviada: grade planejada levada ao card (confirmado ao salvar a Explosao)",
            "Explosao enviada: grade real provisoria levada ao card (confirmado ao salvar a Explosao)",
          ]);
        });
      });
    });
  }

  it("PI: a soma das cores tem de bater com a quantidade total (como o PA)", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pi");
      const e = await tenta(c, () => salvaPrd(c, p, { qtds: [60, 40], total: 150 }));
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("difere da quantidade total");
      const pa = await monta(c, "pa");
      expect((await tenta(c, () => salvaPrd(c, pa, { qtds: [60, 40], total: 150 })))?.message).toContain("difere da quantidade total");
    });
  });


  // ───────── I1 (revisao Opus): provas de ponta a ponta que o pedido exigia ─────────
  for (const fam of ["pa", "pi"] as const) {
    it(`${fam.toUpperCase()}: o Salvar do produto que muda a grade SOBE o rev do card (pelo menos 1) e um Sheet com o rev velho leva P0409; salvar igual nao mexe no rev`, async () => {
      await withTx(async (c) => {
        await ida(c);
        await comoUsuario(c);
        // o card (e as linhas dele) nascem num SAVEPOINT liberado ANTES do Salvar: o xmin do card deixa de ser o da transacao de topo e o bump do rev
        // (fn_colab_bump_modelo) nao e pulado. Nada toca `modelos` no topo, e todo Salvar abaixo roda no proprio savepoint (`tenta`).
        await c.query("SAVEPOINT sp_card");
        const grupo = await criaGrupo(c);
        const p = await criaProduto(c, { fam, grupo, qtds: [60, 40] });
        await c.query("SELECT public._e1_grade_gravar($1::uuid, public._grade_comprado_linhas_do_produto($2, $3::uuid), NULL, 'recusa')", [p.card, fam, p.produto]);
        await c.query("RELEASE SAVEPOINT sp_card");
        const card = p.card as string;
        const rev = async () => (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [card])).rev;
        const sheet = (revBase: number) =>
          c.query("SELECT public.salvar_card_planejamento($1::uuid, '{\"observacoes_gerais\": \"sheet velho\"}'::jsonb, $2::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [card, revBase]);
        const r0 = await rev();
        expect(await tenta(c, () => salvaPrd(c, p)), "salvar igual").toBeNull();
        expect(await rev(), "salvar igual nao mexe no rev").toBe(r0);
        expect(await tenta(c, () => salvaPrd(c, p, { qtds: [70, 40] }))).toBeNull();
        const r1 = await rev();
        expect(r1, "a grade mudou: o rev do card anda").toBeGreaterThanOrEqual(r0 + 1);
        const velho = await tenta(c, () => sheet(r0));
        expect(velho?.code, "Sheet aberto antes do Salvar do produto").toBe("P0409");
        expect(velho?.message).toContain("conflito_versao: card");
        expect(await tenta(c, () => sheet(r1)), "controle: com o rev atual o mesmo Sheet passa").toBeNull();
      });
    });
  }

  for (const tipo of ["revenda", "importado"] as const) {
    it(`importar_produto_linha, ramo complementar (${tipo}): cor nova chega ao card; so a quantidade total deixa o card intacto (T2-c3); estado oc recusa e nada muda`, async () => {
      await withTx(async (c) => {
        await ida(c);
        await comoUsuario(c);
        const fam: Fam = tipo === "revenda" ? "pa" : "pi";
        const grupo = await criaGrupo(c);
        const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `E2G cat ${tipo}`])).id;
        const cor = async (n: string) => (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `E2G ${n} ${tipo}`])).id;
        const [corA, corB, corC] = [await cor("A"), await cor("B"), await cor("C")];
        const imp = async (cab: Record<string, unknown>, vars: unknown[], alvo: string | null) =>
          (await um<{ r: { acao: string; produto_id: string; modelo_id: string; variantes_novas?: number } }>(c, "SELECT public.importar_produto_linha($1::jsonb, $2::jsonb, $3::text, $4::uuid, false) AS r", [J(cab), J(vars), tipo, alvo])).r;
        const cab = { nome: `E2G import ${tipo}`, grupo_id: grupo, categoria_id: cat, grade_proporcao: { P: 1, M: 2, G: 1 } };
        const criado = await imp(cab, [{ cor_id: corA, qtd: 4 }], null);
        expect(criado.acao).toBe("criado");
        const p: CardProduto = { card: criado.modelo_id, produto: criado.produto_id, fam };
        await c.query("SELECT public._e1_grade_gravar($1::uuid, public._grade_comprado_linhas_do_produto($2, $3::uuid), NULL, 'recusa')", [p.card, fam, p.produto]);
        const card = p.card as string;
        const l0 = await linhasCard(c, card);
        expect(l0.map((l) => l.vn)).toEqual([0]);
        // 1) cor nova no complementar: a grade dela chega ao card (a de quem ja estava nao muda)
        const r1 = await imp(cab, [{ cor_id: corB, qtd: 3 }], criado.produto_id);
        expect(r1.acao).toBe("complementado");
        expect(r1.variantes_novas).toBe(1);
        const l1 = await linhasCard(c, card);
        expect(l1.map((l) => l.vn)).toEqual([0, 1]);
        expect(l1[0]).toEqual(l0[0]);
        expect(soma(l1[1].grades)).toBe(3);
        // 2) so a quantidade total no cabecalho (T2-c3: o complementar nao muda a qtd de variante que ja existe): o card fica como esta
        await imp({ ...cab, qtd_total: 99 }, [], criado.produto_id);
        expect(await linhasCard(c, card)).toEqual(l1);
        // 3) com pedido (OC) encomendado manda a OC: o complementar que mudaria a grade recusa e a linha inteira volta
        await criaOc(c, p, "encomendado", "OC-E2G-0003");
        const nVar = async () => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tabVar(fam)} WHERE ${colVar(fam)} = $1`, [p.produto])).n);
        const n0 = await nVar();
        const e = await tenta(c, () => imp(cab, [{ cor_id: corC, qtd: 2 }], criado.produto_id));
        expect(e?.code).toBe("P0001");
        expect(e?.message).toBe("grade_pela_oc: OC-E2G-0003");
        expect(await nVar(), "a cor nova nao entrou").toBe(n0);
        expect(await linhasCard(c, card)).toEqual(l1);
      });
    });
  }

  it("salvar_produto_acabado_com_preco (PA): preco + produto numa gravacao, a grade acompanha no card; recusa de estado oc volta TUDO (o preco tambem)", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pa");
      const card = p.card as string;
      const mk = async () => Number((await um<{ m: string }>(c, "SELECT markup_varejo::text AS m FROM public.produtos_acabados WHERE id = $1", [p.produto])).m);
      const m0 = await mk();
      const comMk = (qtds: number[], m: number) => salvaPrd(c, p, { qtds, extra: { markup_varejo: m }, preco: { markup_varejo: m } }); // o lote e o preco tem de trazer o mesmo markup
      expect(await tenta(c, () => comMk([70, 40], 4))).toBeNull();
      expect(await mk(), "o preco gravou").toBe(4);
      expect(m0, "o preco mudou de verdade").not.toBe(4);
      const l = await linhasCard(c, card);
      expect(soma(l[0].grades), "a grade acompanhou o produto").toBe(70);
      expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([70, 40]);
      // com pedido encomendado a grade e da OC: o Salvar inteiro (preco + produto) e recusado e nada fica pela metade
      await criaOc(c, p, "encomendado", "OC-E2G-0004");
      const e = await tenta(c, () => comMk([80, 40], 5));
      expect(e?.code).toBe("P0001");
      expect(e?.message).toBe("grade_pela_oc: OC-E2G-0004");
      expect(await mk(), "o preco NAO ficou para tras").toBe(4);
      expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([70, 40]);
      expect(await linhasCard(c, card)).toEqual(l);
    });
  });

  it("salvar_explosao em card comprado (P2): sem diferenca responde como antes; com diferenca, _enviar falso recusa explosao_muda_baixa, _enviar verdadeiro leva a grade e deixa 1 registro de baixa + os 2 da grade", async () => {
    await withTx(async (c) => {
      await ida(c);
      await usuarios(c);
      const x = await enviadoDeVerdade(c);
      const grupo = await criaGrupo(c);
      const pa = await criaProduto(c, { fam: "pa", grupo, qtds: [60, 40], semCard: true });
      await c.query("UPDATE public.produtos_acabados SET modelo_id = $1 WHERE id = $2", [x.modelo, pa.produto]);
      const p: CardProduto = { card: x.modelo, produto: pa.produto, fam: "pa" };
      await c.query("SELECT public._e1_grade_gravar($1::uuid, public._grade_comprado_linhas_do_produto('pa', $2::uuid), NULL, 'recusa')", [x.modelo, pa.produto]);
      await c.query("DELETE FROM public.cad_grades WHERE cad_id = $1", [x.cad]);
      for (const l of await linhasCard(c, x.modelo)) {
        await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [x.cad, l.vn, J(l.grades), l.total]);
      }
      const dif = async () => (await um<{ r: boolean }>(c, "SELECT public._grade_comprado_explosao_difere($1::uuid) AS r", [x.cad])).r;
      expect(await dif()).toBe(false);
      okRes(await salva(c, x, payloadDe(x, P_ESTAVEL), false)); // sem diferenca: salva como antes
      await comoUsuario(c);
      await salvaPrd(c, p, { qtds: [80, 40] }); // a Explosao enviada nao muda sozinha
      expect(await dif()).toBe(true);
      const { usuarios: _u, comoQuem } = await import("./bxe-fixture");
      void _u;
      await comoQuem(c, "e7a0c1d0-0000-4000-8000-0000000000b1");
      const f = falha(await salva(c, x, payloadDe(x, P_ESTAVEL), false));
      expect(f.msg).toContain("explosao_muda_baixa");
      okRes(await salva(c, x, payloadDe(x, P_ESTAVEL), true));
      expect(await dif()).toBe(false);
      const g = (await c.query("SELECT grades_planejadas AS gp, grades_reais AS gr FROM public.cad_grades WHERE cad_id = $1 AND variante_numero = 0", [x.cad])).rows[0];
      expect(soma(g.gp)).toBe(80);
      expect(soma(g.gr)).toBe(80);
      expect(soBaixa(await auditoriaExplosao(c, x)), "1 registro da baixa").toHaveLength(1);
      expect((await audCard(c, x.modelo, "cad_grades")).map((a) => a.descricao).sort()).toEqual([
        "Explosao enviada: grade planejada levada ao card (confirmado ao salvar a Explosao)",
        "Explosao enviada: grade real provisoria levada ao card (confirmado ao salvar a Explosao)",
      ]);
    });
  });

  it("md5 DEPOIS das 9 redefinidas e das 6 novas; ACL preservada (wrappers com EXECUTE, nucleos e novas fechados); ciclo ida -> _down (md5 ANTES) -> _down_drop -> ida", async () => {
    await withTx(async (c) => {
      const depois = async () => {
        for (const [s, m] of Object.entries(REDEF)) expect(await md5Fn(c, s), s).toBe(m.depois);
        for (const [s, m] of Object.entries(NOVAS)) expect(await md5Fn(c, s), s).toBe(m);
      };
      const exec = async (s: string, papel: string) => (await c.query("SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS ok", [papel, s])).rows[0].ok as boolean;
      const aclAntes: Record<string, string | null> = {};
      for (const s of Object.keys(REDEF)) aclAntes[s] = (await c.query("SELECT p.proacl::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [s])).rows[0]?.a ?? null;
      const r = await idaVoltaE2(c, "999720", {
        depoisIda: async () => {
          await depois();
          for (const s of Object.keys(REDEF)) expect((await c.query("SELECT p.proacl::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [s])).rows[0].a, `ACL ${s}`).toBe(aclAntes[s]);
          for (const s of Object.keys(NOVAS)) for (const papel of ["public", "anon", "authenticated"]) expect(await exec(s, papel), `${papel} ${s}`).toBe(false);
          for (const s of ["public.salvar_produto_acabado(uuid,jsonb,jsonb)", "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)", "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)"]) expect(await exec(s, "authenticated"), s).toBe(true);
          for (const s of ["public._salvar_produto_acabado_core(uuid,jsonb,jsonb)", "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)"]) expect(await exec(s, "authenticated"), s).toBe(false);
        },
        depoisDown: async () => {
          for (const [s, m] of Object.entries(REDEF)) expect(await md5Fn(c, s), `${s} volta ao ANTES`).toBe(m.antes);
          for (const [s, m] of Object.entries(NOVAS)) expect(await md5Fn(c, s), `${s} fica inerte`).toBe(m);
        },
        depoisDrop: async () => {
          for (const s of Object.keys(NOVAS)) expect(await md5Fn(c, s), `${s} apagada`).toBeNull();
        },
        depoisIdaDeNovo: depois,
      });
      expect(r.semGuc?.code).toBe("P0001");
      expect(r.semGuc?.message).toContain("confirmo_apagar_e2_grade");
      void T;
    });
  });
});
