/**
 * CQ do PCP (Deploy F, Tarefa 5) - Expedicao desfeita com o CQ do PCP confirmado (achado I4, opcao A do dono): o CQ do PCP volta SOZINHO a `pendente`,
 * as medidas ficam guardadas e a Auditoria registra o motivo. A regra cobre TODA entrada do `_cq_liberado`: o que muda o CQ da Expedicao (status, status_pos,
 * apagar o CQ, apagar o CAD) E o que muda os servicos pos-costura do CAD (servico novo, reativado, trocado de categoria).
 *
 * 999920 = `fn_rebaixa_cq_pcp()` + 5 gatilhos AFTER ... FOR EACH ROW (controle_qualidade x2, cad, producao_terceirizados x2). A funcao pega a trava
 * `cq_pcp:<modelo>` ANTES de conferir `_cq_liberado` (a mesma do `salvar_cq_pcp`): quem confirma o CQ do PCP e quem desfaz a Expedicao se enfileiram.
 * Excecao registrada (decisao de quem coordena): trocar a ETAPA no cadastro de servicos NAO rebaixa (`excecao_etapa_no_cadastro`).
 *
 * Cada `it` roda em `withTx` (BEGIN...ROLLBACK): nada fica gravado. A frente e aplicada DENTRO da transacao quando ainda nao esta viva (`aplicaCqPcp`).
 * A UNICA excecao e `concorrencia_portao`: 3 conexoes REAIS (commit de verdade) na copia local, que exige a 999920 JA aplicada no `postgres` e limpa tudo o que gravou.
 *
 * Deploy F (71o, migration 20261231999930 - trava das etapas anteriores): num produto INTERNO com a Expedicao confirmada o PCP nao inclui, nao troca de categoria nem
 * zera servico ATE a costura (`exp_recebimento_confirmado:`); pos-costura segue livre. O palco dos casos que mexem em servico ate a costura com a Expedicao confirmada
 * passou a ser a REVENDA (onde o caminho antigo vive e os 5 gatilhos da 999920 seguem de guarda); o INTERNO tem os casos `*_interno_*` (servicos montados ANTES de a
 * Expedicao ser confirmada, `preConfirma`). Nenhuma conferencia da trava foi afrouxada.
 *
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-rebaixa.test.ts --no-file-parallelism
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, dbUrl, um, semJwt, semUsuario, TENANT_TESTE as T } from "./db";
import { LINHA_OK, NEUTRO_REBAIXA, aplicaArquivoCq, aplicaCqPcp, arquivos999920, comoUsuario, cqPcpViva, md5Fn, palcoCqPcp, type PalcoCqPcp } from "./cq-pcp-helpers";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 120_000;
const FN = "public.fn_rebaixa_cq_pcp()";
const DESC = "Reabriu CQ do PCP (Expedicao desfeita)";
const GOLA = { chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm: 10.5 }] };
const LINHAS = [LINHA_OK, GOLA];

interface LinhaCq {
  status: string;
  rev: number;
  linhas: unknown;
  confirmado_em: string | null;
  confirmado_por: string | null;
  confirmado_por_nome: string | null;
  reaberto_em: string | null;
  reaberto_por: string | null;
  reaberto_por_nome: string | null;
  updated_at: string;
}

interface LinhaLog {
  id: string;
  verbo: string | null;
  entidade: string;
  tabela: string;
  registro_id: string | null;
  modelo_id: string | null;
  user_id: string | null;
  user_nome: string | null;
  origem: string | null;
  descricao: string | null;
  dados: any;
}

type Bloco = { id: string; catId: string };

interface Cena {
  c: Client;
  p: PalcoCqPcp;
  /** quem desfaz a Expedicao: usuario COMUM com Editar em producao_cq, producao_terceirizados e criacao_desenvolvimento */
  d: { id: string; nome: string };
  /** a linha do CQ do PCP deste modelo como DONO do banco; `null` se nao existe */
  cq: () => Promise<LinhaCq | null>;
  /** as linhas de Auditoria da tabela do CQ do PCP deste modelo com a frase do motivo */
  motivo: () => Promise<LinhaLog[]>;
  /** TODAS as linhas de Auditoria da tabela do CQ do PCP deste modelo */
  todas: () => Promise<LinhaLog[]>;
  /** executa como `quem` (papel authenticated, RLS vale) */
  como: <R>(quem: string, fn: () => Promise<R>) => Promise<R>;
  /** `desmarcar_cq`/`desmarcar_cq_pos`/`voltar_cq_para_servico`/`excluir_cad` como `d` */
  rpcD: (sql: string) => Promise<any>;
  /** cria categoria (so desta transacao) + servico direto no banco, como dono; `ativo` e a etapa escolhem o caso */
  bloco: (o: { pos: boolean; ativo: boolean; nome?: string }) => Promise<Bloco>;
  /** `salvar_terceirizados` como `d` (estado completo: o que nao vem no pacote e ativo e some) */
  salvaServicos: (blocos: object[]) => Promise<void>;
  liberado: () => Promise<boolean>;
}

async function criaD(c: Client): Promise<{ id: string; nome: string }> {
  const id = randomUUID();
  const nome = `cq desfaz ${id.slice(0, 8)}`;
  await semJwt(c, async () => {
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [id, `${id}@teste`]);
    await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [id, T, `${id}@teste`, nome]);
    for (const pagina of ["producao_cq", "producao_terceirizados", "criacao_desenvolvimento"]) {
      await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [id, T, pagina]);
    }
  });
  return { id, nome };
}

/**
 * Palco completo na transacao: modelo + CAD + CQ da Expedicao confirmado + `d`. `antes` roda ANTES de o CQ do PCP ser confirmado (monta servicos);
 * `confirmar: false` deixa o CQ do PCP sem linha ou so com rascunho (`rascunho`).
 */
async function cena(
  fn: (x: Cena) => Promise<void>,
  o: {
    origem?: "interno" | "revenda" | "importado";
    confirmar?: boolean | "rascunho";
    antes?: (x: Cena) => Promise<void>;
    /** (Deploy F) o palco nasce com a Expedicao PENDENTE, `antes` monta os servicos e SO ENTAO a Expedicao e confirmada (UPDATE direto, como a Expedicao deixa): o INTERNO nao aceita servico novo com ela confirmada */
    preConfirma?: boolean;
  } = {},
): Promise<void> {
  await withTx(async (c) => {
    await aplicaCqPcp(c);
    const p = await palcoCqPcp(c, { origem: o.origem, expedicao: o.preConfirma ? "pendente" : "confirmada" });
    const d = await criaD(c);
    const como: Cena["como"] = (quem, f) => comoUsuario(c, quem, f);
    const x: Cena = {
      c,
      p,
      d,
      como,
      cq: async () =>
        (
          await c.query(
            `SELECT status, rev, linhas, confirmado_em, confirmado_por, confirmado_por_nome, reaberto_em, reaberto_por, reaberto_por_nome, updated_at::text AS updated_at
               FROM public.producao_cq_pcp WHERE modelo_id = $1`,
            [p.modeloId],
          )
        ).rows[0] ?? null,
      todas: async () =>
        (
          await c.query(
            `SELECT id, verbo, entidade, tabela, registro_id, modelo_id, user_id, user_nome, origem, descricao, dados
               FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND modelo_id = $1 ORDER BY descricao, id`,
            [p.modeloId],
          )
        ).rows,
      motivo: async () => (await x.todas()).filter((l) => l.descricao === DESC),
      rpcD: (sql) => como(d.id, async () => (await c.query(sql, [p.cadId])).rows[0]),
      bloco: async ({ pos, ativo, nome }) => {
        const catId = (
          await um<{ id: string }>(
            c,
            "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, $3) RETURNING id",
            [T, nome ?? `ITEST ${pos ? "pos" : "pre"} ${randomUUID().slice(0, 8)}`, pos ? "pos_costura" : "ate_costura"],
          )
        ).id;
        const id = (
          await um<{ id: string }>(c, "INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, $4) RETURNING id", [
            p.cadId,
            T,
            catId,
            ativo,
          ])
        ).id;
        return { id, catId };
      },
      salvaServicos: async (blocos) => {
        await como(d.id, () => c.query("SELECT public.salvar_terceirizados($1, $2::jsonb, NULL, NULL)", [p.cadId, JSON.stringify(blocos)]));
      },
      liberado: async () => (await um<{ l: boolean }>(c, "SELECT public._cq_liberado($1) AS l", [p.cadId])).l,
    };
    if (o.antes) await o.antes(x);
    if (o.preConfirma) {
      await semJwt(c, async () => {
        await c.query("UPDATE public.controle_qualidade SET status = 'confirmado' WHERE cad_id = $1", [p.cadId]);
      });
    }
    if (o.confirmar !== false) {
      await como(p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, $3, NULL)", [p.modeloId, JSON.stringify(LINHAS), o.confirmar !== "rascunho"]));
    }
    await fn(x);
  });
}

/** O que uma Expedicao desfeita tem de deixar no CQ do PCP: pendente, medidas iguais, confirmado_* nulos, rev + 1, reaberto_* de quem desfez. */
async function esperaRebaixado(x: Cena, antes: LinhaCq): Promise<LinhaCq> {
  const dep = await x.cq();
  expect(dep, "a linha do CQ do PCP continua existindo").not.toBeNull();
  expect(dep!.status).toBe("pendente");
  expect(dep!.linhas, "as medidas ficam guardadas").toEqual(antes.linhas);
  expect(dep!.confirmado_em).toBeNull();
  expect(dep!.confirmado_por).toBeNull();
  expect(dep!.confirmado_por_nome).toBeNull();
  expect(dep!.rev).toBe(antes.rev + 1);
  expect(dep!.reaberto_por).toBe(x.d.id);
  expect(dep!.reaberto_por_nome).toBe(x.d.nome);
  expect(dep!.reaberto_em).not.toBeNull();
  return dep!;
}

const falha = async (p: Promise<unknown>, re: RegExp, code?: string) => {
  const e: any = await p.then(
    () => null,
    (z) => z,
  );
  expect(e, "devia ter recusado").not.toBeNull();
  expect(String(e?.message ?? e)).toMatch(re);
  if (code !== undefined) expect(e?.code, "codigo do erro").toBe(code);
};

describe.skipIf(!RODA)("cq-pcp-rebaixa (I4, opcao A): Expedicao desfeita devolve o CQ do PCP a pendente", () => {
  it(
    "caminho_desmarcar_cq: desmarcar_cq -> CQ do PCP 'pendente', medidas iguais, confirmado_* nulos",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        expect(antes.status).toBe("confirmado");
        expect(antes.confirmado_por_nome).not.toBeNull();
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        await esperaRebaixado(x, antes);
        expect((await x.cq())!.linhas).toEqual(LINHAS.map((l) => ({ ...l, medidas: l.medidas.map((m) => ({ ...m })) })));
      }),
    T_MAX,
  );

  it(
    "caminho_voltar_para_servico: _voltar_cq_para_servico_core -> idem",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await x.rpcD("SELECT public.voltar_cq_para_servico($1)");
        expect(Number((await um<{ n: string }>(x.c, "SELECT count(*) AS n FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).n), "o CQ da Expedicao foi apagado").toBe(0);
        await esperaRebaixado(x, antes);
        expect(await x.motivo()).toHaveLength(1);
      }),
    T_MAX,
  );

  it(
    "caminho_pcp_zera_grade: salvar_terceirizados zerando a grade (P-192 A) -> idem",
    () =>
      cena(
        async (x) => {
          const antes = (await x.cq())!;
          const b = (await um<{ id: string; categoria_terceirizado_id: string }>(x.c, "SELECT id, categoria_terceirizado_id FROM public.producao_terceirizados WHERE cad_id = $1", [x.p.cadId]))!;
          expect((await um<{ s: string }>(x.c, "SELECT status AS s FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).s, "a Expedicao esta confirmada antes").toBe("confirmado");
          await x.salvaServicos([{ id: b.id, categoria_terceirizado_id: b.categoria_terceirizado_id, ativo: true, detalhado: true, grade_detalhe: { [randomUUID()]: { "38": { recebida: 0, defeito: 0 } } } }]);
          expect((await um<{ s: string }>(x.c, "SELECT status AS s FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).s, "o P-192 A mandou a Expedicao a pendente").toBe("pendente");
          await esperaRebaixado(x, antes);
          expect(await x.motivo()).toHaveLength(1);
        },
        {
          // a fonte de confeccao (nome com 'oficina') destrinchada, com 10 recebidas: o primeiro Salvar nao zera nada
          // (Deploy F) REVENDA: num interno com a Expedicao confirmada o PCP nao zera mais a grade (ver `caminho_pcp_zera_grade_interno_recusado`)
          origem: "revenda",
          antes: async (x) => {
            const catId = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST Oficina ${randomUUID().slice(0, 8)}`])).id;
            await x.salvaServicos([{ categoria_terceirizado_id: catId, ativo: true, detalhado: true, grade_detalhe: { [randomUUID()]: { "38": { recebida: 10, defeito: 0 } } } }]);
            expect((await um<{ s: string }>(x.c, "SELECT status AS s FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).s, "10 recebidas: a Expedicao fica confirmada").toBe("confirmado");
          },
        },
      ),
    T_MAX,
  );

  it(
    "caminho_pcp_zera_grade_interno_recusado: INTERNO com a Expedicao confirmada, o PCP zerar a grade e RECUSADO (exp_recebimento_confirmado:) e nada muda",
    () =>
      cena(
        async (x) => {
          const antes = (await x.cq())!;
          const b = (await um<{ id: string; categoria_terceirizado_id: string }>(x.c, "SELECT id, categoria_terceirizado_id FROM public.producao_terceirizados WHERE cad_id = $1", [x.p.cadId]))!;
          await falha(
            x.salvaServicos([{ id: b.id, categoria_terceirizado_id: b.categoria_terceirizado_id, ativo: true, detalhado: true, grade_detalhe: { [randomUUID()]: { "38": { recebida: 0, defeito: 0 } } } }]),
            /^exp_recebimento_confirmado:/,
            "P0001",
          );
          expect((await um<{ s: string }>(x.c, "SELECT status AS s FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).s, "a Expedicao segue confirmada").toBe("confirmado");
          const dep = (await x.cq())!;
          expect(dep.status).toBe("confirmado");
          expect(dep.rev).toBe(antes.rev);
          expect(await x.motivo()).toHaveLength(0);
        },
        {
          preConfirma: true,
          antes: async (x) => {
            const catId = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST Oficina ${randomUUID().slice(0, 8)}`])).id;
            await x.salvaServicos([{ categoria_terceirizado_id: catId, ativo: true, detalhado: true, grade_detalhe: { [randomUUID()]: { "38": { recebida: 10, defeito: 0 } } } }]);
          },
        },
      ),
    T_MAX,
  );

  it(
    "caminho_excluir_cad: excluir_cad -> idem (o CQ da Expedicao some junto)",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await x.rpcD("SELECT public.excluir_cad($1)");
        expect(Number((await um<{ n: string }>(x.c, "SELECT count(*) AS n FROM public.cad WHERE id = $1", [x.p.cadId])).n)).toBe(0);
        expect(Number((await um<{ n: string }>(x.c, "SELECT count(*) AS n FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId])).n), "o CQ da Expedicao some junto").toBe(0);
        await esperaRebaixado(x, antes);
        expect(await x.motivo()).toHaveLength(1);
      }),
    T_MAX,
  );

  it(
    "caminho_servico_pos_novo: Expedicao e CQ do PCP confirmados; salvar_terceirizados, como usuario, com os blocos de hoje + 1 bloco pos_costura -> _cq_liberado = false e CQ do PCP 'pendente'",
    () => {
      let hoje: Bloco;
      let catPos: string;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(antes.status).toBe("confirmado");
          expect(await x.liberado(), "liberado antes").toBe(true);
          await x.salvaServicos([
            { id: hoje.id, categoria_terceirizado_id: hoje.catId, ativo: true },
            { categoria_terceirizado_id: catPos, ativo: true },
          ]);
          expect(await x.liberado(), "o servico pos-costura novo tira o liberado").toBe(false);
          await esperaRebaixado(x, antes);
          expect(await x.motivo()).toHaveLength(1);
        },
        {
          preConfirma: true, // INTERNO: o servico de hoje nasce antes da Expedicao confirmada; o pos-costura novo segue livre para o PCP
          antes: async (x) => {
            hoje = await x.bloco({ pos: false, ativo: true });
            catPos = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'pos_costura') RETURNING id", [T, `ITEST pos ${randomUUID().slice(0, 8)}`])).id;
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "caminho_servico_reativado: bloco pos-costura inativo volta a ativo -> idem",
    () => {
      let pos: Bloco;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(await x.liberado(), "o bloco inativo nao conta").toBe(true);
          await x.salvaServicos([{ id: pos.id, categoria_terceirizado_id: pos.catId, ativo: true }]);
          expect(await x.liberado()).toBe(false);
          await esperaRebaixado(x, antes);
        },
        { antes: async (x) => void (pos = await x.bloco({ pos: true, ativo: false })) },
      );
    },
    T_MAX,
  );

  it(
    "caminho_servico_troca_categoria: bloco passa a uma categoria pos_costura -> idem",
    () => {
      let pre: Bloco;
      let catPos: string;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(await x.liberado()).toBe(true);
          await x.salvaServicos([{ id: pre.id, categoria_terceirizado_id: catPos, ativo: true }]);
          expect(await x.liberado()).toBe(false);
          await esperaRebaixado(x, antes);
        },
        {
          // (Deploy F) REVENDA: num interno confirmado o PCP nao troca o servico ate a costura de categoria (ver `caminho_servico_troca_categoria_interno_recusada`)
          origem: "revenda",
          antes: async (x) => {
            pre = await x.bloco({ pos: false, ativo: true });
            catPos = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'pos_costura') RETURNING id", [T, `ITEST pos ${randomUUID().slice(0, 8)}`])).id;
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "caminho_servico_troca_categoria_interno_recusada: INTERNO com a Expedicao confirmada, mandar o servico ate a costura para uma categoria pos-costura e RECUSADO e nada muda (CQ do PCP segue confirmado)",
    () => {
      let pre: Bloco;
      let catPos: string;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(await x.liberado()).toBe(true);
          await falha(x.salvaServicos([{ id: pre.id, categoria_terceirizado_id: catPos, ativo: true }]), /^exp_recebimento_confirmado:/, "P0001");
          expect(await x.liberado(), "nada mudou").toBe(true);
          expect((await um<{ c: string }>(x.c, "SELECT categoria_terceirizado_id AS c FROM public.producao_terceirizados WHERE id = $1", [pre.id])).c).toBe(pre.catId);
          const dep = (await x.cq())!;
          expect(dep.status).toBe("confirmado");
          expect(dep.rev).toBe(antes.rev);
        },
        {
          preConfirma: true,
          antes: async (x) => {
            pre = await x.bloco({ pos: false, ativo: true });
            catPos = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'pos_costura') RETURNING id", [T, `ITEST pos ${randomUUID().slice(0, 8)}`])).id;
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "servico_sem_efeito: com o CQ do PCP confirmado e o portao FECHADO por um pos-costura ativo (a etapa do servico virou pos_costura no cadastro: sem gatilho), um Salvar dos servicos que atualiza a linha sem mudar ativo, categoria nem cad NAO rebaixa (a condicao WHEN do gatilho); mudar a categoria na mesma situacao rebaixa",
    () => {
      let pre: Bloco;
      let catPos2: string;
      return cena(
        async (x) => {
          // o estado em que o corpo do gatilho REBAIXARIA se rodasse: confirmado + portao fechado (nenhum gatilho disparou ate aqui)
          await x.c.query("UPDATE public.categorias_terceirizado SET etapa = 'pos_costura' WHERE id = $1", [pre.catId]);
          expect(await x.liberado(), "precondicao: o portao esta fechado (o servico ativo agora e pos-costura e o Pos nao esta confirmado)").toBe(false);
          const antes = (await x.cq())!;
          expect(antes.status, "precondicao: o CQ do PCP segue confirmado (a troca de etapa no cadastro nao rebaixa)").toBe("confirmado");
          const logAntes = (await x.todas()).length;
          const linhaDoServico = async () =>
            await um<{ ctid: string; observacao: string | null; ativo: boolean; categoria_terceirizado_id: string }>(
              x.c,
              "SELECT ctid::text AS ctid, observacao, ativo, categoria_terceirizado_id FROM public.producao_terceirizados WHERE id = $1",
              [pre.id],
            );
          const servicoAntes = await linhaDoServico();

          // o Salvar poe ativo e categoria no SET (o gatilho de UPDATE OF dispara), com os MESMOS valores; so a observacao (fora do WHEN) muda
          await x.salvaServicos([{ id: pre.id, categoria_terceirizado_id: pre.catId, ativo: true, observacao: "ITEST sem efeito" }]);
          const servicoDepois = await linhaDoServico();
          expect(servicoDepois.ctid, "o Salvar de fato atualizou a linha do servico (nova versao da linha)").not.toBe(servicoAntes.ctid);
          expect(servicoDepois).toMatchObject({ observacao: "ITEST sem efeito", ativo: true, categoria_terceirizado_id: pre.catId });
          expect(await x.liberado(), "o portao segue fechado: se o corpo do gatilho tivesse rodado, teria rebaixado").toBe(false);
          const dep = (await x.cq())!;
          expect(dep.status).toBe("confirmado");
          expect(dep.rev).toBe(antes.rev);
          expect(dep.updated_at).toBe(antes.updated_at);
          expect(await x.motivo()).toHaveLength(0);
          expect((await x.todas()).length, "0 linha nova de Auditoria").toBe(logAntes);

          // controle positivo, no MESMO estado: mudar a categoria (coluna do WHEN) para outra de pos-costura rebaixa
          await x.salvaServicos([{ id: pre.id, categoria_terceirizado_id: catPos2, ativo: true }]);
          expect(await x.liberado()).toBe(false);
          await esperaRebaixado(x, antes);
          expect(await x.motivo()).toHaveLength(1);
        },
        {
          preConfirma: true, // INTERNO: o servico nasce antes da Expedicao confirmada; a etapa dele vira pos-costura no cadastro (fora da trava)
          antes: async (x) => {
            pre = await x.bloco({ pos: false, ativo: true });
            catPos2 = (await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'pos_costura') RETURNING id", [T, `ITEST pos2 ${randomUUID().slice(0, 8)}`])).id;
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "servico_sem_efeito_com_portao_aberto: com a Expedicao liberada, Salvar dos servicos sem mudar nada e um servico NOVO que nao e pos-costura nao tiram o liberado -> CQ do PCP segue confirmado, rev igual, 0 linha de Auditoria",
    () => {
      let pre: Bloco;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          const logAntes = (await x.todas()).length;
          // o mesmo estado completo: ativo e categoria iguais (o pos-costura inativo fica de fora do Salvar de estado completo e segue inativo)
          await x.salvaServicos([{ id: pre.id, categoria_terceirizado_id: pre.catId, ativo: true }]);
          // e um servico NOVO que nao e pos-costura nem tira o liberado
          const ate = await um<{ id: string }>(x.c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST pre ${randomUUID().slice(0, 8)}`]);
          await x.salvaServicos([
            { id: pre.id, categoria_terceirizado_id: pre.catId, ativo: true },
            { categoria_terceirizado_id: ate.id, ativo: true },
          ]);
          expect(await x.liberado()).toBe(true);
          const dep = (await x.cq())!;
          expect(dep.status).toBe("confirmado");
          expect(dep.rev).toBe(antes.rev);
          expect(dep.updated_at).toBe(antes.updated_at);
          expect((await x.todas()).length, "0 linha nova de Auditoria").toBe(logAntes);
        },
        {
          // (Deploy F) REVENDA: num interno confirmado nem servico novo ate a costura entra mais (a trava recusa)
          origem: "revenda",
          antes: async (x) => {
            pre = await x.bloco({ pos: false, ativo: true });
            await x.bloco({ pos: true, ativo: false });
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "excecao_etapa_no_cadastro: UPDATE de categorias_terceirizado.etapa para pos_costura NAO rebaixa (excecao registrada; o teste fixa o comportamento)",
    () => {
      let pre: Bloco;
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(await x.liberado()).toBe(true);
          await x.c.query("UPDATE public.categorias_terceirizado SET etapa = 'pos_costura' WHERE id = $1", [pre.catId]);
          expect(await x.liberado(), "agora o servico conta como pos-costura: a Expedicao deixou de estar liberada").toBe(false);
          const dep = (await x.cq())!;
          expect(dep.status, "mas o CQ do PCP NAO foi rebaixado (sem gatilho no cadastro)").toBe("confirmado");
          expect(dep.rev).toBe(antes.rev);
          expect(await x.motivo()).toHaveLength(0);
        },
        { preConfirma: true, antes: async (x) => void (pre = await x.bloco({ pos: false, ativo: true })) },
      );
    },
    T_MAX,
  );

  it(
    "desmarcar_pos: com pos-costura ativo, desmarcar so o Pos -> idem",
    () => {
      return cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(await x.liberado(), "Pre e Pos confirmados").toBe(true);
          await x.rpcD("SELECT public.desmarcar_cq_pos($1)");
          const cqExp = await um<{ status: string; status_pos: string }>(x.c, "SELECT status, status_pos FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId]);
          expect(cqExp).toEqual({ status: "confirmado", status_pos: "pendente" });
          expect(await x.liberado()).toBe(false);
          await esperaRebaixado(x, antes);
          expect(await x.motivo()).toHaveLength(1);
        },
        {
          antes: async (x) => {
            await x.bloco({ pos: true, ativo: true });
            await x.c.query("UPDATE public.controle_qualidade SET status_pos = 'confirmado' WHERE cad_id = $1", [x.p.cadId]);
          },
        },
      );
    },
    T_MAX,
  );

  it(
    "auditoria_do_motivo: 1 linha com descricao 'Reabriu CQ do PCP (Expedicao desfeita)', dados.motivo.para = 'expedicao_desfeita', autor = quem desfez, modelo_id = modelo",
    () =>
      cena(async (x) => {
        const antes = await x.todas();
        expect(antes.map((l) => l.descricao)).toEqual(["Confirmou CQ do PCP"]);
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        const todas = await x.todas();
        // so a linha da acao: o gatilho de campo da tabela ficou calado durante a escrita
        expect(todas.map((l) => l.descricao).sort()).toEqual(["Confirmou CQ do PCP", DESC]);
        const l = await x.motivo();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({
          verbo: "editou",
          entidade: "CQ do PCP",
          tabela: "producao_cq_pcp",
          descricao: DESC,
          registro_id: x.p.modeloId,
          modelo_id: x.p.modeloId,
          user_id: x.d.id,
          user_nome: x.d.nome,
          origem: "pessoa",
        });
        expect(l[0].dados).toEqual({ status: { de: "confirmado", para: "pendente" }, motivo: { de: null, para: "expedicao_desfeita" } });
        expect(/^[\x20-\x7e]*$/.test(l[0].descricao ?? ""), "descricao so ASCII").toBe(true);
      }),
    T_MAX,
  );

  it(
    "silencio_restaurado: o app.audit_silencio volta ao valor de antes (vazio ou nao) depois do rebaixamento",
    async () => {
      for (const antes of ["", "outra_tabela"]) {
        await cena(async (x) => {
          await x.c.query("SELECT set_config('app.audit_silencio', $1, true)", [antes]);
          await x.rpcD("SELECT public.desmarcar_cq($1)");
          expect((await um<{ v: string }>(x.c, "SELECT coalesce(current_setting('app.audit_silencio', true), '') AS v")).v).toBe(antes);
          expect(await x.motivo()).toHaveLength(1);
        });
      }
    },
    T_MAX,
  );

  it(
    "rebaixa_sobe_o_rev: rev sobe 1; salvar_cq_pcp com o rev antigo -> P0409",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        const dep = await esperaRebaixado(x, antes);
        // a Expedicao volta a confirmada (isso NAO reconfirma o CQ do PCP): so entao o portao libera e e o `rev` que decide
        await x.c.query("UPDATE public.controle_qualidade SET status = 'confirmado' WHERE cad_id = $1", [x.p.cadId]);
        expect(await x.liberado()).toBe(true);
        await falha(x.como(x.p.editor, () => x.c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, false, $3)", [x.p.modeloId, JSON.stringify([LINHA_OK]), antes.rev])), /^conflito_versao: cq_pcp$/, "P0409");
        const ok = await x.como(x.p.editor, async () => (await x.c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, false, $3) AS r", [x.p.modeloId, JSON.stringify([LINHA_OK]), dep.rev])).rows[0].r);
        expect(ok.status).toBe("pendente");
        expect(ok.rev).toBe(dep.rev + 1);
      }),
    T_MAX,
  );

  it(
    "so_confirmado: CQ do PCP pendente ou inexistente -> nada muda e 0 linha de Auditoria",
    async () => {
      // pendente (rascunho)
      await cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect(antes.status).toBe("pendente");
          const logAntes = (await x.todas()).length;
          await x.rpcD("SELECT public.desmarcar_cq($1)");
          const dep = (await x.cq())!;
          expect(dep).toEqual(antes);
          expect(await x.motivo()).toHaveLength(0);
          expect((await x.todas()).length).toBe(logAntes);
        },
        { confirmar: "rascunho" },
      );
      // inexistente
      await cena(
        async (x) => {
          expect(await x.cq()).toBeNull();
          await x.rpcD("SELECT public.desmarcar_cq($1)");
          expect(await x.cq(), "o gatilho nao cria linha").toBeNull();
          expect(await x.todas()).toHaveLength(0);
        },
        { confirmar: false },
      );
    },
    T_MAX,
  );

  it(
    "nao_rebaixa_sem_motivo: UPDATE de controle_qualidade que mantem liberado -> CQ do PCP segue confirmado",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        // as 2 colunas do gatilho, sem sair do liberado (Pre confirmado e nenhum servico pos-costura): uma passada sem mudar valor, outra mudando o status_pos de verdade
        await x.c.query("UPDATE public.controle_qualidade SET status = 'confirmado', status_pos = 'pendente' WHERE cad_id = $1", [x.p.cadId]);
        await x.c.query("UPDATE public.controle_qualidade SET status_pos = 'confirmado' WHERE cad_id = $1", [x.p.cadId]);
        await x.c.query("UPDATE public.controle_qualidade SET status_pos = 'pendente' WHERE cad_id = $1", [x.p.cadId]);
        expect(await x.liberado()).toBe(true);
        const dep = (await x.cq())!;
        expect(dep.status).toBe("confirmado");
        expect(dep.rev).toBe(antes.rev);
        expect(dep.updated_at).toBe(antes.updated_at);
        expect(await x.motivo()).toHaveLength(0);
      }),
    T_MAX,
  );

  it(
    "reconfirmar_expedicao_nao_reconfirma: Expedicao confirmada de novo -> CQ do PCP segue pendente; Confirmar volta a funcionar",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        const dep = await esperaRebaixado(x, antes);
        await x.c.query("UPDATE public.controle_qualidade SET status = 'confirmado' WHERE cad_id = $1", [x.p.cadId]);
        expect(await x.liberado()).toBe(true);
        const ainda = (await x.cq())!;
        expect(ainda.status, "reconfirmar a Expedicao NAO reconfirma o CQ do PCP").toBe("pendente");
        expect(ainda.rev).toBe(dep.rev);
        const r = await x.como(x.p.editor, async () => (await x.c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, true, $3) AS r", [x.p.modeloId, JSON.stringify(LINHAS), dep.rev])).rows[0].r);
        expect(r.status).toBe("confirmado");
        expect(r.rev).toBe(dep.rev + 1);
      }),
    T_MAX,
  );

  it(
    "excluir_cad_e_depois_o_modelo: excluir_cad num PA com a Expedicao confirmada -> 1 linha 'Reabriu CQ do PCP (Expedicao desfeita)' com o autor; DELETE do modelo sem CAD -> o CQ do PCP sai pela FK em cascata, sem erro",
    () =>
      cena(
        async (x) => {
          const antes = (await x.cq())!;
          expect((await um<{ o: string }>(x.c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [x.p.modeloId])).o).toBe("revenda");
          await x.rpcD("SELECT public.excluir_cad($1)");
          await esperaRebaixado(x, antes);
          const l = await x.motivo();
          expect(l).toHaveLength(1);
          expect(l[0].user_id).toBe(x.d.id);
          expect(l[0].user_nome).toBe(x.d.nome);
          // agora o modelo sem CAD: dono do banco, sem JWT (nao existe cascata modelos -> cad: a FK e NO ACTION, por isso o CAD saiu antes)
          await semUsuario(x.c);
          await x.c.query("DELETE FROM public.modelos WHERE id = $1", [x.p.modeloId]);
          expect(await x.cq(), "o CQ do PCP saiu pela FK em cascata").toBeNull();
          expect(Number((await um<{ n: string }>(x.c, "SELECT count(*) AS n FROM public.modelos WHERE id = $1", [x.p.modeloId])).n)).toBe(0);
        },
        { origem: "revenda" },
      ),
    T_MAX,
  );

  it(
    "apagar_o_cq_da_expedicao: DELETE direto de controle_qualidade (o CAD segue) -> sem CQ da Expedicao o portao fecha: CQ do PCP 'pendente', medidas iguais, 1 linha de Auditoria; sem JWT o autor e 'Sistema'",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await semUsuario(x.c);
        await x.c.query("DELETE FROM public.controle_qualidade WHERE cad_id = $1", [x.p.cadId]);
        expect(Number((await um<{ n: string }>(x.c, "SELECT count(*) AS n FROM public.cad WHERE id = $1", [x.p.cadId])).n), "o CAD segue").toBe(1);
        expect(await x.liberado()).toBe(false);
        const dep = (await x.cq())!;
        expect(dep.status).toBe("pendente");
        expect(dep.linhas).toEqual(antes.linhas);
        expect(dep.rev).toBe(antes.rev + 1);
        expect(dep.confirmado_em).toBeNull();
        expect(dep.reaberto_por, "sem JWT").toBeNull();
        expect(dep.reaberto_por_nome).toBe("Sistema");
        expect(await x.motivo()).toHaveLength(1);
      }),
    T_MAX,
  );

  it(
    "excluir_modelo_com_cad: DELETE do modelo com o CAD ainda existindo e tudo confirmado -> a FK cad.modelo_id (NO ACTION) recusa; nada muda (CQ do PCP confirmado, 0 linha de motivo)",
    () =>
      cena(async (x) => {
        const antes = (await x.cq())!;
        await semUsuario(x.c);
        await falha(x.c.query("SAVEPOINT s_del").then(() => x.c.query("DELETE FROM public.modelos WHERE id = $1", [x.p.modeloId])), /violates foreign key constraint/);
        await x.c.query("ROLLBACK TO SAVEPOINT s_del");
        const dep = (await x.cq())!;
        expect(dep.status).toBe("confirmado");
        expect(dep.rev).toBe(antes.rev);
        expect(await x.motivo()).toHaveLength(0);
        expect(await x.liberado()).toBe(true);
      }),
    T_MAX,
  );

  it.each([false, true])(
    "wipe_com_cq_confirmado (_full=%s): _wipe_tenant_core numa loja com CQ do PCP confirmado termina sem erro e limpa tudo (o wipe roda com session_replication_role = replica: os gatilhos nem disparam)",
    (full) =>
      cena(async (x) => {
        expect((await x.cq())!.status).toBe("confirmado");
        await semUsuario(x.c);
        await x.c.query("SELECT public._wipe_tenant_core($1, $2)", [T, full]);
        for (const t of ["producao_cq_pcp", "controle_qualidade", "cad"]) {
          expect(Number((await um<{ n: string }>(x.c, `SELECT count(*) AS n FROM public.${t} WHERE tenant_id = $1`, [T])).n), `${t} da loja apagada`).toBe(0);
        }
      }),
    180_000,
  );

  it(
    "gatilhos_de_pe: a 999920 tem 1 funcao e 5 gatilhos exatos (AFTER, FOR EACH ROW, mesma funcao), DEFINER, search_path = public, sem EXECUTE para PUBLIC, anon e authenticated",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const f = (
          await c.query(
            `SELECT p.prosecdef, p.proconfig, p.prorettype::regtype::text AS ret, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                    EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS publico
               FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
            [FN],
          )
        ).rows[0];
        expect(f).toEqual({ prosecdef: true, proconfig: ["search_path=public"], ret: "trigger", anon: false, auth: false, publico: false });
        const gat = (
          await c.query(
            `SELECT t.tgname, t.tgrelid::regclass::text AS tabela, t.tgenabled, t.tgfoid::regprocedure::text AS fn, pg_get_triggerdef(t.oid) AS def
               FROM pg_trigger t WHERE t.tgname LIKE 'trg\\_rebaixa\\_cq\\_pcp%' AND NOT t.tgisinternal ORDER BY t.tgname`,
          )
        ).rows;
        expect(gat.map((g) => g.tgname)).toEqual(["trg_rebaixa_cq_pcp", "trg_rebaixa_cq_pcp_cad", "trg_rebaixa_cq_pcp_del", "trg_rebaixa_cq_pcp_serv_ins", "trg_rebaixa_cq_pcp_serv_upd"]);
        for (const g of gat) {
          expect(g.tgenabled, g.tgname).toBe("O");
          expect(g.fn, g.tgname).toBe("fn_rebaixa_cq_pcp()");
          expect(g.def, g.tgname).toMatch(/ AFTER /);
          expect(g.def, g.tgname).toMatch(/ FOR EACH ROW /);
        }
        const def = (n: string) => gat.find((g) => g.tgname === n)!.def as string;
        expect(def("trg_rebaixa_cq_pcp")).toMatch(/AFTER UPDATE OF status, status_pos ON (public\.)?controle_qualidade /);
        expect(def("trg_rebaixa_cq_pcp_del")).toMatch(/AFTER DELETE ON (public\.)?controle_qualidade /);
        expect(def("trg_rebaixa_cq_pcp_cad")).toMatch(/AFTER DELETE ON (public\.)?cad /);
        expect(def("trg_rebaixa_cq_pcp_serv_ins")).toMatch(/AFTER INSERT ON (public\.)?producao_terceirizados FOR EACH ROW EXECUTE/);
        expect(def("trg_rebaixa_cq_pcp_serv_upd")).toMatch(/AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON (public\.)?producao_terceirizados FOR EACH ROW WHEN /);
        expect(def("trg_rebaixa_cq_pcp_serv_upd")).toMatch(/old\.ativo IS DISTINCT FROM new\.ativo/i);
        expect(def("trg_rebaixa_cq_pcp_serv_upd")).toMatch(/old\.categoria_terceirizado_id IS DISTINCT FROM new\.categoria_terceirizado_id/i);
        expect(def("trg_rebaixa_cq_pcp_serv_upd")).toMatch(/old\.cad_id IS DISTINCT FROM new\.cad_id/i);
        // nenhum gatilho no cadastro de categorias (excecao registrada)
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger t WHERE t.tgfoid = to_regprocedure($1) AND t.tgrelid = 'public.categorias_terceirizado'::regclass", [FN])).n)).toBe(0);
      }),
    T_MAX,
  );

  it(
    "trava_antes_do_portao: no texto da funcao o pg_advisory_xact_lock ('cq_pcp:' || modelo) vem ANTES de _cq_liberado; nao grava 'lancado'",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [FN])).d;
        const trava = def.indexOf("pg_advisory_xact_lock(hashtextextended('cq_pcp:'");
        const portao = def.indexOf("_cq_liberado");
        expect(trava).toBeGreaterThan(-1);
        expect(portao).toBeGreaterThan(-1);
        expect(trava).toBeLessThan(portao);
        expect(def).not.toMatch(/\blancado\b/);
        expect(/^[\x00-\x7f]*$/.test(def), "texto da funcao so ASCII").toBe(true);
      }),
    T_MAX,
  );

  it(
    "freio: 999920_down -> gatilhos de pe, funcao neutra, desmarcar_cq funciona e nao rebaixa; a ida por cima do neutro volta a rebaixar; ida 2x nao muda nada",
    () => {
      const a = arquivos999920();
      expect(a, "os arquivos da 999920 existem").not.toBeNull();
      return cena(async (x) => {
        const c = x.c;
        const gatilhos = async () =>
          (await c.query("SELECT t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t WHERE t.tgfoid = to_regprocedure($1) AND NOT t.tgisinternal ORDER BY 1", [FN])).rows;
        const retrato = async () => ({
          gatilhos: await gatilhos(),
          acl: (await c.query("SELECT coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.proconfig FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [FN])).rows,
          md5: await md5Fn(c, FN),
        });
        const viva = await retrato();
        expect(viva.gatilhos).toHaveLength(5);
        // ida 2x: nada muda
        await aplicaArquivoCq(c, a!.ida);
        expect(await retrato()).toEqual(viva);

        await aplicaArquivoCq(c, a!.down);
        const neutra = await retrato();
        expect(neutra.gatilhos, "os 5 gatilhos ficam de pe").toEqual(viva.gatilhos);
        expect(neutra.md5).not.toBe(viva.md5);
        if (NEUTRO_REBAIXA) expect(neutra.md5).toBe(NEUTRO_REBAIXA);
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [FN])).d;
        expect(def, "o corpo neutro nao cita nenhum objeto").not.toMatch(/producao_cq_pcp|_cq_liberado|_audit_acao|controle_qualidade|producao_terceirizados|advisory/);
        const antes = (await x.cq())!;
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        const dep = (await x.cq())!;
        expect(dep.status, "com a funcao neutra o CQ do PCP NAO rebaixa").toBe("confirmado");
        expect(dep.rev).toBe(antes.rev);
        expect(await x.motivo()).toHaveLength(0);
        // _down 2x tambem passa
        await aplicaArquivoCq(c, a!.down);
        expect(await retrato()).toEqual(neutra);

        // ida por cima do neutro: volta a rebaixar (a Expedicao ja esta pendente: reconfirma e desfaz de novo)
        await aplicaArquivoCq(c, a!.ida);
        expect(await retrato()).toEqual(viva);
        await c.query("UPDATE public.controle_qualidade SET status = 'confirmado' WHERE cad_id = $1", [x.p.cadId]);
        expect((await x.cq())!.status).toBe("confirmado");
        await x.rpcD("SELECT public.desmarcar_cq($1)");
        expect((await x.cq())!.status).toBe("pendente");
        expect(await x.motivo()).toHaveLength(1);
      });
    },
    T_MAX,
  );
});

// ============================================================================================================================================
// concorrencia_portao: 3 conexoes REAIS (commit de verdade) na copia local. Exige a 999920 aplicada no `postgres`; limpa o que gravou.
// ============================================================================================================================================

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function conecta(): Promise<Client> {
  const c = new Client({ connectionString: dbUrl()!, ssl: false });
  await c.connect();
  return c;
}

/** a conexao `pid` esta numa fila de trava advisory (pedida e nao concedida)? */
async function esperaNaTrava(obs: Client, pid: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const r = await obs.query("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND pid = $1", [pid]);
    if (r.rowCount) return;
    await sleep(25);
  }
  throw new Error(`a conexao ${pid} nao chegou a esperar na trava advisory`);
}

/** Palco COMMITADO (modelo + CAD + CQ da Expedicao confirmado + editor + `d`), como o `palcoCqPcp` faz na transacao do teste. */
async function palcoReal(s: Client): Promise<{ p: PalcoCqPcp; d: { id: string; nome: string }; usuarios: string[] }> {
  await s.query("BEGIN");
  try {
    const p = await palcoCqPcp(s);
    const d = await criaD(s);
    await s.query("COMMIT");
    return { p, d, usuarios: [p.editor, p.leitor, p.semPermissao, p.outraLoja, d.id] };
  } catch (e) {
    await s.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

/** Apaga TUDO o que o palco real e as 2 transacoes gravaram (inclusive as linhas de Auditoria e a fila de custo) e confere que nada sobrou. */
async function limpaPalcoReal(s: Client, p: PalcoCqPcp, usuarios: string[]): Promise<void> {
  let perms: string[] = [];
  await s.query("BEGIN");
  try {
    await s.query("SELECT set_config('request.jwt.claims', '', true)");
    perms = (await s.query("SELECT id FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [usuarios])).rows.map((r) => r.id as string);
    await s.query("DELETE FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId]);
    await s.query("DELETE FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId]);
    await s.query("DELETE FROM public.cad WHERE id = $1", [p.cadId]);
    await s.query("DELETE FROM public.modelos WHERE id = $1", [p.modeloId]);
    await s.query("DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [usuarios]);
    await s.query("DELETE FROM public.users WHERE id = ANY($1::uuid[])", [usuarios]);
    await s.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [usuarios]);
    await s.query("DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1", [p.modeloId]);
    // por ultimo: as proprias exclusoes acima tambem deixam linha de Auditoria (usuarios e permissoes sao areas criticas)
    await s.query("DELETE FROM public.audit_log WHERE modelo_id = $1 OR registro_id = ANY($2::uuid[]) OR user_id = ANY($3::uuid[])", [p.modeloId, [p.modeloId, p.cadId, ...perms, ...usuarios], usuarios]);
    await s.query("COMMIT");
  } catch (e) {
    await s.query("ROLLBACK").catch(() => {});
    throw e;
  }
  const sobrou = async (sql: string, par: unknown[]) => Number((await um<{ n: string }>(s, sql, par)).n);
  expect(await sobrou("SELECT count(*) AS n FROM public.modelos WHERE id = $1", [p.modeloId]), "modelo").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.cad WHERE id = $1", [p.cadId]), "cad").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId]), "CQ do PCP").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId]), "CQ da Expedicao").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.users WHERE id = ANY($1::uuid[])", [usuarios]), "usuarios").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [usuarios]), "permissoes").toBe(0);
  expect(await sobrou("SELECT count(*) AS n FROM public.custo_recalculo_fila WHERE modelo_id = $1", [p.modeloId]), "fila de custo").toBe(0);
  expect(
    await sobrou("SELECT count(*) AS n FROM public.audit_log WHERE modelo_id = $1 OR registro_id = ANY($2::uuid[]) OR user_id = ANY($3::uuid[])", [p.modeloId, [p.modeloId, p.cadId, ...perms, ...usuarios], usuarios]),
    "Auditoria",
  ).toBe(0);
}

/** como o `comoUsuarioRls`, numa conexao propria dentro do BEGIN dela (SET LOCAL: some no COMMIT/ROLLBACK) */
async function comoRls(x: Client, userId: string): Promise<void> {
  await x.query("BEGIN");
  await x.query("SET LOCAL lock_timeout = '20s'");
  await x.query("SET LOCAL statement_timeout = '40s'");
  await x.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
  await x.query("SET LOCAL ROLE authenticated");
}

type Resultado = { ok: any } | { err: any };
const assenta = (p: Promise<any>): Promise<Resultado> => p.then((ok) => ({ ok }), (err) => ({ err }));

describe.skipIf(!RODA)("cq-pcp-rebaixa: concorrencia_portao (3 conexoes reais, commit de verdade)", () => {
  /**
   * L segura a trava `cq_pcp:<modelo>`. `primeiro` entra na fila dela antes do `segundo`; L solta e a ordem da fila decide.
   * A = `salvar_cq_pcp(modelo, [LINHA_OK], true)` (editor; Confirmar exige 1 medida); B = `desmarcar_cq` (quem desfaz a Expedicao).
   */
  async function rodada(primeiro: "A" | "B") {
    const s = await conecta();
    const L = await conecta();
    const obs = await conecta();
    const A = await conecta();
    const B = await conecta();
    let palco: Awaited<ReturnType<typeof palcoReal>> | null = null;
    try {
      // a frente tem de estar VIVA no banco (esta suite commita: nao aplica nada por conta propria)
      expect(await cqPcpViva(s), "a 999900 tem de estar aplicada no postgres local").toBe(true);
      const viva = await md5Fn(s, FN);
      expect(viva, "a 999920 tem de estar aplicada no postgres local (psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261231999920_*.sql)").not.toBeNull();
      expect(viva).not.toBe(NEUTRO_REBAIXA);
      palco = await palcoReal(s);
      const { p, d } = palco;
      const pidA = (await um<{ p: number }>(A, "SELECT pg_backend_pid() AS p")).p;
      const pidB = (await um<{ p: number }>(B, "SELECT pg_backend_pid() AS p")).p;
      const chave = `cq_pcp:${p.modeloId}`;

      await L.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [chave]);
      // atencao: o `return pr` de uma funcao async ESPERARIA a consulta terminar (e ela so anda depois do unlock): devolve-se embrulhada num array
      const iniciaA = async (): Promise<[Promise<Resultado>]> => {
        await comoRls(A, p.editor);
        const pr = assenta(A.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, true, NULL) AS r", [p.modeloId, JSON.stringify([LINHA_OK])]));
        await esperaNaTrava(obs, pidA);
        return [pr];
      };
      const iniciaB = async (): Promise<[Promise<Resultado>]> => {
        await comoRls(B, d.id);
        const pr = assenta(B.query("SELECT public.desmarcar_cq($1)", [p.cadId]));
        await esperaNaTrava(obs, pidB);
        return [pr];
      };
      let pA: Promise<Resultado>;
      let pB: Promise<Resultado>;
      if (primeiro === "A") {
        [pA] = await iniciaA();
        [pB] = await iniciaB();
      } else {
        [pB] = await iniciaB();
        [pA] = await iniciaA();
      }
      await L.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [chave]);

      // o que entrou na fila primeiro termina primeiro; o outro so anda depois do COMMIT dele
      const ordem: Array<["A" | "B", Promise<Resultado>, Client]> = primeiro === "A" ? [["A", pA, A], ["B", pB, B]] : [["B", pB, B], ["A", pA, A]];
      const res: Record<string, Resultado> = {};
      for (const [nome, pr, cx] of ordem) {
        res[nome] = await pr;
        await cx.query("err" in res[nome] ? "ROLLBACK" : "COMMIT");
      }

      const fim = (
        await s.query(
          `SELECT q.status, q.rev, public._cq_liberado($2) AS liberado,
                  (SELECT count(*)::int FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND modelo_id = $1 AND descricao = $3) AS motivos,
                  (SELECT count(*)::int FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND modelo_id = $1) AS auditorias
             FROM (SELECT 1) u LEFT JOIN public.producao_cq_pcp q ON q.modelo_id = $1`,
          [p.modeloId, p.cadId, DESC],
        )
      ).rows[0];
      return { res, fim };
    } finally {
      for (const x of [A, B]) {
        await x.query("ROLLBACK").catch(() => {});
        await x.end().catch(() => {});
      }
      await L.query("SELECT pg_advisory_unlock_all()").catch(() => {});
      await L.end().catch(() => {});
      await obs.end().catch(() => {});
      try {
        if (palco) await limpaPalcoReal(s, palco.p, palco.usuarios);
      } finally {
        await s.end().catch(() => {});
      }
    }
  }

  it(
    "ordem (i) do enunciado: B (desfaz a Expedicao) entra na fila 1o e termina 1o -> o Confirmar de A e RECUSADO ('cq_pcp_expedicao_pendente'); NUNCA 'confirmado' com _cq_liberado = false",
    async () => {
      const { res, fim } = await rodada("B");
      expect("ok" in res.B, `B: ${JSON.stringify((res.B as any).err?.message)}`).toBe(true);
      expect("err" in res.A, "A foi recusado").toBe(true);
      expect(String((res.A as any).err?.message)).toBe("cq_pcp_expedicao_pendente");
      expect(fim.liberado, "a Expedicao ficou desfeita").toBe(false);
      expect(fim.status, "nada confirmado: sem linha (null) ou pendente").not.toBe("confirmado");
      expect(fim.motivos, "sem CQ do PCP confirmado nao ha o que rebaixar").toBe(0);
    },
    T_MAX,
  );

  it(
    "ordem (ii), a inversa: A (Confirmar) entra na fila 1o e COMMITA 1o, depois B desfaz a Expedicao -> final 'pendente' com 1 linha 'Reabriu ... (Expedicao desfeita)'",
    async () => {
      const { res, fim } = await rodada("A");
      expect("ok" in res.A, `A: ${JSON.stringify((res.A as any).err?.message)}`).toBe(true);
      expect((res.A as any).ok.rows[0].r.status).toBe("confirmado");
      expect("ok" in res.B, `B: ${JSON.stringify((res.B as any).err?.message)}`).toBe(true);
      expect(fim.liberado).toBe(false);
      expect(fim.status, "o rebaixamento de B pegou o Confirmar que A tinha acabado de commitar").toBe("pendente");
      expect(fim.rev).toBe(2);
      expect(fim.motivos, "exatamente 1 linha do motivo").toBe(1);
      expect(fim.auditorias, "Confirmou + Reabriu (Expedicao desfeita)").toBe(2);
    },
    T_MAX,
  );
});
