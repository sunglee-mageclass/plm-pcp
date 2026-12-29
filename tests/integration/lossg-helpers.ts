/**
 * Frente LOSS GERAL (Deploy A3: Qtd necessária com perda + "a separar/a enviar" sem pré-preenchimento + % Loss padrão da loja): as migrations
 * `20261231400000` … `20261231450000` aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho
 * `LOSSG_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem precisar do estado "depois"/"antes" num teste.
 * ⚠️ CONTRATO DO GANCHO (Task 17): o deploy é em 2 tempos (spec 12.8): banco 1º tempo `400000 → 440000` (chave `_explosao_semente_vazia()` DESLIGADA) → SITE → banco 2º tempo
 * `450000` (LIGA a chave). `LOSSG_ATE_PADRAO` = "440000": o padrão de `aplicaLossg`/`lossgViva` (e, portanto, do gancho `LOSSG_TXN=1`) é o estado do 1º tempo, com a chave DESLIGADA —
 * é o que os testes que não falam da chave esperam. A 450000 entra SÓ por pedido explícito (`aplicaLossg(c, "450000")` e `lossgViva(c, "450000")`), nunca por padrão.
 * Mesmo molde do `loss-helpers.ts` (370000) e do `urg-a-dados.ts` (registro por bloco). Plano: docs/superpowers/plans/2026-12-18-loss-planejado-e-padrao.md (T7, Step 1).
 *
 * UM REGISTRO POR MIGRATION (`LOSSG_REG`), preenchido por quem cria a migration (Tasks 7, 10, 6, 14, 11, 17 — o registro nasce junto do arquivo):
 *   • `sentinela` + `MD5` = as funções que ela cria/redefine, com o md5 ANTES (null = função NOVA) e DEPOIS (o `md5(pg_get_functiondef)` do catálogo; sai do
 *     `md5.txt` do gerador e é conferido contra o cabeçalho ACCEPTED-MD5 do arquivo pelo teste "registro" do bloco);
 *   • `dropGuc` = a GUC de confirmação do `_down_drop` (se houver `drop` em `LOSSG_ARQUIVOS`).
 * Arquivo da migration no disco SEM registro = o harness PARA com a instrução de registrar (nunca aplica às cegas); registro sem arquivo = ignorado (no-op).
 *   • `lossgBlocos()`           = os blocos da frente que existem no disco, na ordem do deploy;
 *   • `lossgViva(c)`            = TODOS esses blocos estão no md5 DEPOIS (sem nenhum bloco no disco = false);
 *   • `aplicaLossg(c, ate?)`    = aplica NESTA txn, na ordem, o que ainda não está vivo (no-op se viva; a guarda md5 de cada arquivo recusa texto estranho; devolve as travas da suíte);
 *   • `voltaLossgSePreciso(c)`  = desfaz NESTA txn, em ordem inversa (LIFO), os blocos que têm alguma função no DEPOIS (o `_down` deixa colunas/chaves inertes: a coluna `loss_padrao` FICA);
 *   • `dropLossgSePreciso(c)`   = `voltaLossgSePreciso` + os `_down_drop` (coluna/CHECK apagados) — para o teste que precisa do estado "antes" SEM a coluna;
 *   • `md5LossgSucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela
 *                               (e, em cadeia, o DEPOIS do bloco seguinte que a redefina de novo — ex.: outra coluna da Config da Loja por cima da 400000).
 *   • SUCESSORAS (`LOSSG_SUCESSORAS`) = migrations de OUTRA frente que redefinem, POR CIMA, uma função desta (ex.: o corvo, `460000`, redefine `salvar_config_loja` depois da 400000). O bloco desta frente
 *     segue "vivo" quando a função está no md5 de uma sucessora (cadeia `antes → depois`), `aplicaLossg` NÃO reaplica a ida por cima dela (a guarda `loss400_fn` recusaria), e
 *     `voltaLossgSePreciso`/`dropLossgSePreciso` desfazem a(s) sucessora(s) ANTES (LIFO; molde: `SUCESSORA.voltaSePreciso` do urg-a-helpers). Quem cria a sucessora só REGISTRA uma entrada em `LOSSG_SUCESSORAS`.
 * ⚠️ A 400000 faz ALTER TABLE em `tenant_config`: AccessExclusive nela até o fim da txn (teste com 2ª conexão em tenant_config, ou que meça os locks do PRÓPRIO apply, leva 55P03/lock
 * a mais SÓ neste gancho — mesma classe do `MOD_TXN`/`SLM_TXN`). Gancho ligado = rodar UM arquivo por vez, com `--no-file-parallelism`, e nada amplo (a prévia 5190 e outros agentes
 * usam a mesma cópia).
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { voltaExpTravaSePreciso } from "./exp-trava-volta";
import { EXP_TRAVA_ARQUIVOS, EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados"; // só dados (sem vitest): a 999930 do Deploy F entra no registro das sucessoras (md5 ANTES/DEPOIS das 6 funções que ela redefine)
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaPosfSePreciso } from "./posf-helpers"; // pos-F (999940): fica por cima da 999600 no avaliador e no mapa; sai ANTES de qualquer `_down` da cadeia
import { dropObrigSePreciso } from "./obrig-helpers";
import { MD5_700_ANTES, MD5_700_DEPOIS } from "./bxe-md5";
import { OBRIG_998000_MD5, OBRIG_998700_MD5 } from "./obrig-envio-dados";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type LossgId = "400000" | "410000" | "420000" | "430000" | "440000" | "450000";
/** Ordem do deploy (banco 1º tempo: 400000 → 440000; SITE; banco 2º tempo: 450000). A volta é a inversa (LIFO). */
export const LOSSG_ORDEM: readonly LossgId[] = ["400000", "410000", "420000", "430000", "440000", "450000"];
/** Fim do 1º tempo do deploy (chave DESLIGADA): o padrão de `aplicaLossg`/`lossgViva`. A 450000 (que liga a chave) só entra pedida pelo nome. */
export const LOSSG_ATE_PADRAO: LossgId = "440000";

export interface LossgArquivos {
  mig: string;
  down: string;
  drop?: string;
}
const arq = (id: LossgId, stem: string, drop = false): LossgArquivos => ({
  mig: `supabase/migrations/20261231${id}_${stem}.sql`,
  down: `supabase/rollback/20261231${id}_${stem}_down.sql`,
  ...(drop ? { drop: `supabase/rollback/20261231${id}_${stem}_down_drop.sql` } : {}),
});
/** Nomes dos arquivos (do plano: Tasks 7, 10, 6, 14, 11, 17). Existir aqui não significa existir no disco: `lossgBlocos` confere. */
export const LOSSG_ARQUIVOS: Record<LossgId, LossgArquivos> = {
  "400000": arq("400000", "loss_padrao_config", true),
  "410000": arq("410000", "loss_padrao_insumos"),
  "420000": arq("420000", "explosao_conferencia", true),
  "430000": arq("430000", "explosao_gravadores"),
  "440000": arq("440000", "loss_estoque_aviamento"),
  "450000": arq("450000", "explosao_semente_vazia_liga"),
};

export interface LossgBloco {
  /** Uma das funções de `MD5` (a que diz "o bloco está vivo"). */
  sentinela: string;
  /**
   * md5 ANTES (null = função NOVA, criada pelo bloco) e DEPOIS de cada função que o bloco cria/redefine (assinatura completa com `public.`).
   * `antes` = o texto da CÓPIA local; `antesOficial` (só quando difere) = o texto OFICIAL das migrations antigas, o de PRODUÇÃO (a cópia, recriada com `supabase db dump`, perdeu as linhas `--` da coluna 0
   * do corpo: mesma lógica, md5 diferente — molde do commit 520da435). A ida aceita os dois ANTES e o `_down` devolve o oficial.
   */
  MD5: Record<string, { antes: string | null; depois: string; antesOficial?: string }>;
  /** GUC de confirmação do `_down_drop` (`SET LOCAL <guc> = 'sim'`), quando o bloco tem `drop`. */
  dropGuc?: string;
}

const SIG_SALVAR_CONFIG_LOJA = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
const SIG_SALVAR_EXPLOSAO = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";

/** Registro por migration. A 400000: o `md5.txt` do gerador (.superpowers/sdd/2026-12-18-loss-geral/mig/gen_400000.py) e o cabeçalho ACCEPTED-MD5 do arquivo. */
export const LOSSG_REG: Partial<Record<LossgId, LossgBloco>> = {
  "400000": {
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "b8a42330d722be4bee5601be04b6507b", depois: "163068aa89de84c98fd1192e1ca18f35" },
    },
    dropGuc: "app.confirmo_apagar_loss_padrao",
  },
  // 410000 (Task 10): o insumo criado pelo sistema (lista "Insumos padrão" da loja e linhas do "Criar card") nasce com o % Loss padrão da loja em vez de 0. SÓ 2 funções (sem `drop`: nada é criado). Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_410000.py (md5_410000.txt).
  "410000": {
    sentinela: "public._insumos_padrao_aplicar(uuid)",
    MD5: {
      "public._insumos_padrao_aplicar(uuid)": { antes: "21ef2312ed1e7ac86c6fa931ae5b25d5", antesOficial: "8e51a47dadb9b56970e2903f2bf2624f", depois: "cb43e5a85e9c28487d446d1a8040c097" },
      "public.salvar_insumos_iniciais(uuid,jsonb)": { antes: "c174ac10e95c1902354d18a2ef80b5e7", antesOficial: "44da042744bc302a7b129201de93aeac", depois: "fc4bfee5ccb47165b5d88116a6458c66" },
    },
  },
  // 420000 (Task 6): a Explosão aceita linha vazia, o envio sem conferência é bloqueado e o Salvar entra na Auditoria. Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_420000.py
  // (md5.txt). SÓ as 4 funções REDEFINIDAS entram aqui: os 3 helpers NOVOS (`_explosao_semente_vazia`, `_explosao_exige_conferencia`, `_explosao_foto`) FICAM no catálogo depois do `_down`
  // (inertes), então registrá-los faria `voltaLossgSePreciso` achar o bloco "vivo" para sempre; o md5 deles é conferido pelo teste explosao-conferencia.test.ts (cabeçalho ACCEPTED-MD5).
  "420000": {
    sentinela: SIG_SALVAR_EXPLOSAO,
    MD5: {
      "public._salvar_explosao_aviamento_separar_core(uuid,jsonb)": { antes: "8a80a182942dc55f5bdf46de7aa759a0", depois: "45552a29b1fa999d3c2f0f9693928b5d" },
      "public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)": { antes: "3eae6b9b7ef286e1eef9956895b1dd25", depois: "efbd6567dff7f7d503bb1b0faa84aa45" },
      [SIG_SALVAR_EXPLOSAO]: { antes: "c64e79a7bb2fb8aafcf7e297fafa4940", depois: "d7849ee9f7515a4bce1fef719df8dde4" },
      "public.baixar_estoque_tecido_corte(uuid,integer)": { antes: "599d3e6fee1c6876aefdbec6777fbc4b", depois: "479cdb6b622619c568872ec6de81f556" },
    },
    dropGuc: "app.confirmo_apagar_explosao_conferencia",
  },
  // 430000 (Task 14): o card CHEGA vazio e os gravadores de fora da Explosão (Salvar do Sheet, envio, 3 recebimentos do comprado) preservam a conferência — tudo atrás da chave
  // `_explosao_semente_vazia()` (desligada = como hoje). Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_430000.py (md5_430000.txt). Só CREATE OR REPLACE das 5 (nada novo, sem `_down_drop`).
  // O ANTES de cada uma = o texto vivo da cópia/produção de hoje (o mesmo que o E1_MD5 da 176000 e o DEPOIS do fechamento-guarda-preco pinam).
  "430000": {
    sentinela: "public._enviar_modelo_para_cad_core(uuid,text,text)",
    MD5: {
      "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "7a44c25fd9c0dbc24f47ba6ac19b4647", depois: "bfdc37242949bbdfe027edadad6bede9" },
      "public._enviar_modelo_para_cad_core(uuid,text,text)": { antes: "8127c96945953e4147af4687c051ddc6", depois: "104866f446b359076106a92c9235e08d" },
      "public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)": { antes: "632059dd1005b5932e4490fb5ed11574", depois: "27f6ff6e3cfacc1cb4e8faf2f8ef9771" },
      "public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)": { antes: "61928b34ac82136a45eb04928cb309ed", depois: "280b9e268b2c6928862f9ad001d6f01d" },
      "public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)": { antes: "c7cc50cf15d81ef673b2422d4b0698dd", depois: "214fe15acd25bb6135e571d0918fed96" },
    },
  },
  // 440000 (Task 11): a baixa de aviamento é só o número informado ("a separar" 0/vazio baixa 0) e a reserva conta o % Loss. As 3 funções mudam JUNTAS. Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_440000.py (md5_440000.txt). Sem `drop`.
  "440000": {
    sentinela: "public._estoque_aviamento_core(uuid)",
    MD5: {
      "public._estoque_aviamento_core(uuid)": { antes: "439093c8501001c17e71f283b1dcef92", depois: "aaa258d9ef7969bbdf9dba9e7ca293ba" },
      "public._estoque_extrato_aviamento_core(uuid,uuid)": { antes: "2c0a9988462d3889f91d6835b3af37e9", antesOficial: "00759c836dd9ee40a4dcf1db427c9276", depois: "efff7ce7b58ec64a6eb9577440244319" },
      "public.fn_estoque_mov_log()": { antes: "aa7c26935839b47e1b2afc9f0a764ef7", antesOficial: "b50b96f26df262c55a4a9085e56bbb10", depois: "332edc7b7c05041ae10639ceeb6ad1ba" },
    },
  },
  // 450000 (Task 17): LIGA a chave `_explosao_semente_vazia()` (SELECT false -> SELECT true), DEPOIS do site. Uma função só, sem `drop` (nada é criado). O ANTES = o texto que a 420000 criou (c8ef4d93…, o
  // mesmo que o `comChaveLigada` devolve); o DEPOIS = o texto que o `comChaveLigada` instala (`SELECT true`; receita do md5: texto da função + "\n", a mesma do `md5Func` dos testes de arquivo).
  "450000": {
    sentinela: "public._explosao_semente_vazia()",
    MD5: {
      "public._explosao_semente_vazia()": { antes: "c8ef4d938824285d432d758bc9187618", depois: "02c5769aace20e3f71f3a57d4c4f397e" },
    },
  },
};

export interface LossgBlocoNoDisco {
  id: LossgId;
  arq: LossgArquivos;
  reg: LossgBloco;
}

/** Os blocos cuja migration existe no disco, na ordem do deploy. `existe`/`reg` injetáveis só para testar o próprio harness. */
export function lossgBlocos(
  existe: (rel: string) => boolean = (rel) => existsSync(ROOT + rel),
  reg: Partial<Record<LossgId, LossgBloco>> = LOSSG_REG,
): LossgBlocoNoDisco[] {
  const out: LossgBlocoNoDisco[] = [];
  for (const id of LOSSG_ORDEM) {
    const a = LOSSG_ARQUIVOS[id];
    if (!existe(a.mig)) continue;
    const r = reg[id];
    if (!r) {
      throw new Error(
        `lossg: a migration ${id} (${a.mig}) existe no disco mas NÃO tem registro em LOSSG_REG (tests/integration/lossg-helpers.ts) — registre as funções dela com o md5 ANTES/DEPOIS (o md5.txt do gerador)`,
      );
    }
    out.push({ id, arq: a, reg: r });
  }
  return out;
}

/**
 * Uma migration de OUTRA frente que redefine, por cima, funções desta (a "sucessora"). Mesma forma de um bloco (`sentinela` + `MD5` com antes/depois; o `antes` de cada função
 * = o `depois` do bloco desta frente que ela sucede) + os arquivos. Registro por ordem de APLICAÇÃO (a volta é a inversa); entrada com arquivo ausente no disco é ignorada pelo
 * apply/volta (o md5 dela continua sendo aceito na cadeia).
 */
export interface LossgSucessora extends LossgBloco {
  id: string;
  arq: LossgArquivos;
  /**
   * `true` = a sucessora NÃO entra no gancho `LOSSG_TXN=1` (`aplicaLossg` a pula): ela depende de OUTRA frente que o gancho do loss não aplica (ex.: a 700000 exige a Auditoria viva, `bxe_dep_auditoria`).
   * Ela segue VISÍVEL para `blocoViva`/`md5LossgSucessor`/`voltaSucessorasSePreciso` (o pino antigo aceita o DEPOIS dela; a volta a desfaz antes do `_down` da 420000). Quem a aplica é o gancho próprio (`BXE_TXN`).
   */
  foraDoGancho?: boolean;
}
/**
 * REGISTRO DAS SUCESSORAS. O corvo (migration `20261231460000`, redefine `salvar_config_loja` por cima da 400000) acrescenta AQUI a entrada dele, e mais nada:
 *   { id: "460000",
 *     arq: { mig: "supabase/migrations/20261231460000_<nome>.sql", down: "supabase/rollback/20261231460000_<nome>_down.sql", drop: "supabase/rollback/20261231460000_<nome>_down_drop.sql" (drop só se houver) },
 *     sentinela: SIG_SALVAR_CONFIG_LOJA,
 *     MD5: { [SIG_SALVAR_CONFIG_LOJA]: { antes: "163068aa89de84c98fd1192e1ca18f35" (= o DEPOIS da 400000), depois: "<md5 do corvo>" } },
 *     dropGuc: "app.confirmo_..." (só se houver `drop`) }
 * Ordem do deploy: 440000 → 460000 → SITE → 450000; a volta: 450000_down → SITE → 460000_down → 440000_down … → 400000_down (aqui a sucessora sai antes de TODOS os blocos: o `_down` dela
 * só mexe em `salvar_config_loja`, independente da 450000).
 */
export const LOSSG_SUCESSORAS: LossgSucessora[] = [
  // 460000 (corvo, Fase 2, Task 3): "pode ir para" por coluna do kanban = 2 colunas novas em `tenant_config` + as 2 chaves em `salvar_config_loja` por cima da 400000. Gerador:
  // .superpowers/sdd/2026-12-18-corvo-fase-2/mig/gerar.mjs (md5.txt); o teste "registro" de corvo-transicoes.test.ts confere estes números contra o cabeçalho ACCEPTED-MD5 do arquivo.
  // O `_down_drop` NÃO fixa o md5 da função (só confirma pela GUC e recusa enquanto alguma função citar `kanban_transicoes`): roda com a função já no ANTES da 400000 ou da 400000_down.
  {
    id: "460000",
    arq: {
      mig: "supabase/migrations/20261231460000_corvo_transicoes.sql",
      down: "supabase/rollback/20261231460000_corvo_transicoes_down.sql",
      drop: "supabase/rollback/20261231460000_corvo_transicoes_down_drop.sql",
    },
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "163068aa89de84c98fd1192e1ca18f35", depois: "75dc8381110529fe3300f4d0e87c2c6f" },
    },
    dropGuc: "app.confirmo_apagar_kanban_transicoes",
  },
  // 700000 (Deploy B, "salvar a Explosão enviada refaz a baixa"): redefine, POR CIMA da 420000, `salvar_explosao` e `baixar_estoque_tecido_corte` (as duas que a 420000 redefiniu) e mais 3 funções estreitas da Explosão.
  // O ANTES de cada uma = o DEPOIS da 420000 (c64e79a7… → d7849ee9… em salvar_explosao); o DEPOIS sai do `bxe-md5.ts` (GERADO pelo gerador da migration) e o teste "registro" de bxe-detector.test.ts o confere contra o
  // cabeçalho ACCEPTED-MD5 do arquivo. `foraDoGancho`: exige a Auditoria viva (`bxe_dep_auditoria`), que o `LOSSG_TXN=1` não aplica — o gancho dela é o `BXE_TXN=1` (bxe-helpers). Sem `drop` (nada é criado nas tabelas).
  {
    id: "700000",
    arq: {
      mig: "supabase/migrations/20261231700000_explosao_baixa_ao_salvar.sql",
      down: "supabase/rollback/20261231700000_explosao_baixa_ao_salvar_down.sql",
    },
    sentinela: SIG_SALVAR_EXPLOSAO,
    MD5: Object.fromEntries(Object.keys(MD5_700_DEPOIS).map((sig) => [sig, { antes: MD5_700_ANTES[sig], depois: MD5_700_DEPOIS[sig] }])),
    foraDoGancho: true,
  },
  // 993000 (Deploy E, campos obrigatórios em 2 níveis, Task 1): catálogo + tabela do nível 1 + 2 colunas de `tenant_config` + as 2 chaves em `salvar_config_loja`, POR CIMA da 460000 do corvo (a 1ª sucessora registrada
  // por cima de OUTRA sucessora: por isso o laço de `aplicaLossg` passa as sucessoras SEGUINTES a `blocoViva`). O ANTES = o DEPOIS da 460000; o DEPOIS = o md5 do cabeçalho ACCEPTED-MD5 do arquivo (o teste "registro" de
  // obrig-config.test.ts o confere). `foraDoGancho`: é migration de OUTRA frente (a mesma marca da 700000) — sem ela todo `aplicaLossg(c)` padrão criaria a tabela e as colunas do Deploy E dentro dos testes do loss; a
  // Auditoria NÃO é o motivo (já está viva na cópia local, e `_auditoria_area` devolve `configuracoes` pelo prefixo `tenant_config`). Nenhum gancho a aplica: ela vive pela cópia local; segue visível para `md5LossgSucessor`,
  // `blocoViva` e `voltaSucessorasSePreciso` (o pino antigo aceita o DEPOIS dela e a volta a desfaz antes da 460000). O `_down_drop` leva a GUC de confirmação.
  {
    id: "993000",
    arq: {
      mig: "supabase/migrations/20261231993000_obrig_config.sql",
      down: "supabase/rollback/20261231993000_obrig_config_down.sql",
      drop: "supabase/rollback/20261231993000_obrig_config_down_drop.sql",
    },
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "75dc8381110529fe3300f4d0e87c2c6f", depois: "c7bedf2d79ae66c10e31e1add7189397" },
    },
    dropGuc: "app.confirmo_apagar_obrig_config",
    foraDoGancho: true,
  },
  // 995700 (Deploy E, campos obrigatórios, Task 3C, rodada de correção 1): REDEFINE `salvar_insumos_iniciais` (a 410000 é o ANTES: a tela só a chama logo depois do INSERT do card novo; agora ela confere os obrigatórios SEM o marcador
  // de criação válido) e cria as 3 portas de criação, o marcador e as colunas. Só a função de insumos é registrada aqui (a das outras 3 RPCs redefinidas é pinada em obrig-portas.test.ts e em seg-s3c-helpers.ts). `foraDoGancho`: é de OUTRA
  // frente (exige a 995000 e a 995500): nenhum gancho a aplica; vive pela cópia local, e o pino antigo aceita o DEPOIS dela. O `down` devolve o texto da 410000; o `_down_drop` dela não leva GUC (a limpeza fica no harness do Deploy E).
  {
    id: "995700",
    arq: {
      mig: "supabase/migrations/20261231995700_obrig_portas_criacao.sql",
      down: "supabase/rollback/20261231995700_obrig_portas_criacao_down.sql",
      drop: "supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql",
    },
    sentinela: "public.salvar_insumos_iniciais(uuid,jsonb)",
    MD5: {
      "public.salvar_insumos_iniciais(uuid,jsonb)": { antes: "fc4bfee5ccb47165b5d88116a6458c66", depois: "ec246b78985e17c6c686fa89a007a555" },
    },
    foraDoGancho: true,
  },
  // 998000 (Deploy E, campos obrigatórios, Task 6): REDEFINE, POR CIMA da 700000, `salvar_explosao` e `baixar_estoque_tecido_corte` (e `enviar_modelo_para_cad`, do bloco Mod, ver `md5ModSucessor`) para conferir os obrigatórios no envio.
  // O ANTES = o DEPOIS da 700000; o DEPOIS sai de `obrig-envio-dados.ts` (o teste "registro" de obrig-envio.test.ts o confere contra o cabeçalho ACCEPTED-MD5). `foraDoGancho`: é de OUTRA frente (exige a 993000…997500): nenhum gancho
  // a aplica. O `_down` devolve as duas ao texto da 700000; o `_down_drop` só apaga as funções novas e NÃO leva GUC (a limpeza fica em `dropObrigSePreciso`, `OBRIG_FILA`). A volta da 700000 (`voltaBxeSePreciso`) a desfaz ANTES.
  {
    id: "998000",
    arq: {
      mig: "supabase/migrations/20261231998000_obrig_envio.sql",
      down: "supabase/rollback/20261231998000_obrig_envio_down.sql",
      drop: "supabase/rollback/20261231998000_obrig_envio_down_drop.sql",
    },
    sentinela: SIG_SALVAR_EXPLOSAO,
    MD5: {
      [OBRIG_998000_MD5.salvar.sig]: { antes: OBRIG_998000_MD5.salvar.antes, depois: OBRIG_998000_MD5.salvar.depois },
      [OBRIG_998000_MD5.baixar.sig]: { antes: OBRIG_998000_MD5.baixar.antes, depois: OBRIG_998000_MD5.baixar.depois },
    },
    foraDoGancho: true,
  },
  // 998700 (Deploy E, campos obrigatórios, Task 6C): REDEFINE `salvar_explosao` e `baixar_estoque_tecido_corte` POR CIMA da 998000 (e `kanban_restaurar` e `kanban_previa_restauracao`, de OUTRA cadeia: ver `OBRIG_998700_SUCESSORAS_BK`) para recusar o card em
  // Reprovado no envio ao PCP. O ANTES = o DEPOIS da 998000; o DEPOIS sai de `obrig-envio-dados.ts` (o teste "registro" de obrig-envio-reprovado.test.ts o confere contra o cabeçalho ACCEPTED-MD5). Sem `drop`: o único objeto novo (o helper `_kanban_restaurar_destinos`) é apagado pelo próprio `_down`.
  // O `_down` devolve as duas ao texto da 998000: a 998000_down só passa depois dele (LIFO; `voltaObrigEnvioSePreciso` e `OBRIG_FILA` tiram a 998700 primeiro).
  {
    id: "998700",
    arq: {
      mig: "supabase/migrations/20261231998700_obrig_envio_reprovado.sql",
      down: "supabase/rollback/20261231998700_obrig_envio_reprovado_down.sql",
    },
    sentinela: SIG_SALVAR_EXPLOSAO,
    MD5: {
      [OBRIG_998700_MD5.salvar.sig]: { antes: OBRIG_998700_MD5.salvar.antes, depois: OBRIG_998700_MD5.salvar.depois },
      [OBRIG_998700_MD5.baixar.sig]: { antes: OBRIG_998700_MD5.baixar.antes, depois: OBRIG_998700_MD5.baixar.depois },
    },
    foraDoGancho: true,
  },
  // 999500 (Deploy E, campos obrigatórios, Task 12): REDEFINE `salvar_config_loja` POR CIMA da 993000 (o ramo de `obrig_colunas` aceita a chave `inicio`; o resto da migration redefine funções da régua, fora desta cadeia). O ANTES = o DEPOIS da 993000;
  // o DEPOIS é o md5 do cabeçalho ACCEPTED-MD5 do arquivo (o teste "registro" de obrig-inicio-kanban.test.ts o confere). `foraDoGancho`: é de OUTRA frente (exige a 993000/994000/998600): nenhum gancho a aplica. O `_down` devolve o texto da 993000; sem `drop`.
  {
    id: "999500",
    arq: {
      mig: "supabase/migrations/20261231999500_obrig_inicio_kanban.sql",
      down: "supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql",
    },
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "c7bedf2d79ae66c10e31e1add7189397", depois: "3ec8cdbdc0cd3e57e639d77d9ee472d4" },
    },
    foraDoGancho: true,
  },
  // 999600 (Deploy E, campos obrigatórios, Task 14b): as 4 condições da Integração. NÃO redefine nenhuma função do loss nem `salvar_config_loja`; entra aqui só porque a volta (`voltaSucessorasSePreciso`) precisa desfazê-la ANTES da 999500
  // (o `_down` da 999500 só aceita o texto de `_obrig_colunas_efetivas` de antes da 999600). O ANTES = o DEPOIS da 999500; o DEPOIS = o md5 do cabeçalho ACCEPTED-MD5 do arquivo (o teste "registro" de obrig-campos-integracao.test.ts o confere).
  {
    id: "999600",
    arq: {
      mig: "supabase/migrations/20261231999600_obrig_campos_integracao.sql",
      down: "supabase/rollback/20261231999600_obrig_campos_integracao_down.sql",
    },
    sentinela: "public._obrig_cond_ref_sku(uuid)",
    MD5: {
      "public._obrig_colunas_efetivas(uuid,boolean,text[])": { antes: "58cb369a1e737cc06bd27a8431dbd018", depois: "b7553bb9aabdc9d9fe94463775c54145" },
      "public._obrig_veredito(text[],jsonb,text[],boolean)": { antes: "8d3aea7ad9693b0d671a9e07fb5b2bb2", depois: "775581463c28d54c8da2eb73afdc14e9" },
    },
    foraDoGancho: true,
  },
  // 999700 (Deploy E, parte c / E4): card nasce direto no Desenvolvimento (3 colunas booleanas em `tenant_config` + `salvar_config_loja` por cima da 999500 + 2 gatilhos). `foraDoGancho`: vive pela cópia local; `voltaSucessorasSePreciso` a desfaz antes da 999500.
  {
    id: "999700",
    arq: {
      mig: "supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql",
      down: "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql",
      drop: "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql",
    },
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "3ec8cdbdc0cd3e57e639d77d9ee472d4", depois: "e7133f6e7e2ae345b50598ba56ace974" },
    },
    dropGuc: "app.confirmo_apagar_nasce_dev",
    foraDoGancho: true,
  },
  // 999720 (Deploy E, parte d / E2, Tarefa 2): produto -> card e Explosao. Redefine `salvar_explosao` POR CIMA da 998700 (e 8 funcoes de produto/importar). `foraDoGancho`: vive pela copia local.
  {
    id: "999720",
    arq: {
      mig: "supabase/migrations/20261231999720_e2_grade_produto_card.sql",
      down: "supabase/rollback/20261231999720_e2_grade_produto_card_down.sql",
      drop: "supabase/rollback/20261231999720_e2_grade_produto_card_down_drop.sql",
    },
    sentinela: "public._grade_comprado_explosao(uuid,boolean)",
    MD5: {
      "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)": { antes: "e88bbaacbe0f36571dcbb9ab826dfe97", depois: "5ae9379a08a446a1c13ad3a1f6c2a3c6" },
      "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)": { antes: "2f9cba23c715142a5dabceec885e49ed", depois: "dcf34d609f5c62dc5706981e026243ac" },
      "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)": { antes: "dfe00a468a421b75e84a3c7f092fff24", depois: "56b6973824abe1deced20d8b023d5442" },
      "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)": { antes: "cdab275333f699b98b7a1380ce780a6e", depois: "bed58cba6d0781a23d6803d4e2163535" },
    },
    dropGuc: "app.confirmo_apagar_e2_grade",
    foraDoGancho: true,
  },
  // 999730 (Deploy E, parte d / E2, Tarefa 3): card -> produto. Redefine 9 funcoes POR CIMA do E1 (140000/176000), da 430000/450000 (CAD), da 995500 (salvar_grade_revenda), da 995000 (salvar_card_planejamento) e do custo previsto. `foraDoGancho`: vive pela copia local.
  {
    id: "999730",
    arq: {
      mig: "supabase/migrations/20261231999730_e2_grade_card_produto.sql",
      down: "supabase/rollback/20261231999730_e2_grade_card_produto_down.sql",
      drop: "supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql",
    },
    sentinela: "public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)",
    MD5: {
      "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "bfdc37242949bbdfe027edadad6bede9", depois: "a2770de6fd9b977e923df8ee86d8c52d" },
      "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "75c452b668becb51a3e873c831ac8478", depois: "7c3c0fbc506952e1f338806a6eef1c8f" },
      "public._salvar_grade_revenda_core(uuid,jsonb,integer)": { antes: "5b28bacde0a2b66db319627430892206", depois: "fd9fc52896cc4fec8072371a8edd7193" },
      "public.salvar_grade_revenda(uuid,jsonb,integer)": { antes: "2172a08c7047499bee90e50db9a7bb9b", depois: "14c47d17a808c6799e966a2f8690430f" },
      "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)": { antes: "ecd24d9a56e543d4a9588cf68c3c248a", depois: "52dea1d74aefeb293904fb22782ed541" },
      "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)": { antes: "6aa7dcfb2bf754e404f4b0233c55bbb7", depois: "b0e134aa6f0081abd0a0053267669d97" },
      // rodada de correcao 2 (ruling T3-r1b): a troca de origem do Sheet, por cima da 995000 (obrig_trava_rpcs)
      "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": { antes: "c62fcd83a40dbb270cb23e7d50ce875e", depois: "16e639b95b1c66c3d6120a4b951c0256" },
    },
    dropGuc: "app.confirmo_apagar_e2_grade",
    foraDoGancho: true,
  },
  // 999740 (Deploy E, parte d / E2, Tarefa 4): OC -> produto -> card. Redefine os 2 nucleos do Salvar dos itens da OC (R13) POR CIMA da 730. `foraDoGancho`: vive pela copia local.
  {
    id: "999740",
    arq: {
      mig: "supabase/migrations/20261231999740_e2_grade_oc.sql",
      down: "supabase/rollback/20261231999740_e2_grade_oc_down.sql",
      drop: "supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql",
    },
    sentinela: "public._grade_comprado_oc_para_produto(text,uuid,text,boolean)",
    MD5: {
      "public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)": { antes: "b7965b2e1bc88602b6a0599bb7d590eb", depois: "1b665d371106aaeb574364cb8e8d5397" },
      "public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "bb1b85d5e55e15bf62468f83ef6396c8", depois: "83deb9b5974778bde7aa834317fcb12d" },
      // etapa (ii): vincular (PA e PI) e reabrir o custo
      "public._vincular_oc_p_acabado_core(uuid,uuid)": { antes: "68df0a0954571d756a62f3e3c570893b", depois: "da612d20909589fc28b17a9a3db10e58" },
      "public._vincular_oc_importado_core(uuid,uuid)": { antes: "191ea33250d7de6b3b9fc7610c356af6", depois: "64210d182ed3bd7dd911a8cd37ac7337" },
      "public._reabrir_custo_core(uuid)": { antes: "49246c02994ba431499e1a59e2a7ef5d", depois: "2196c9f51c9a952ac090efb2afdac39b" },
    },
    dropGuc: "app.confirmo_apagar_e2_grade",
    foraDoGancho: true,
  },
  // 999750 (Deploy E, parte d / E2, Tarefa 5): aposenta o "Aplicar ao modelo" (so redefine o nucleo; nada da frente do loss). Por cima da 740: sai ANTES (LIFO). Sem `drop`: nao cria objeto. `foraDoGancho`: vive pela copia local.
  {
    id: "999750",
    arq: {
      mig: "supabase/migrations/20261231999750_e2_aplicar_aposentado.sql",
      down: "supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql",
    },
    sentinela: "public._aplicar_produto_ao_modelo_core(uuid)",
    MD5: {
      "public._aplicar_produto_ao_modelo_core(uuid)": { antes: "24c3488391ac79b8d9646517eaf97b44", depois: "e390be31844a06aa20e3ea92f2710567" },
    },
    foraDoGancho: true,
  },
  // 999900 (Deploy F / CQ do PCP, Tarefa 2): REDEFINE `salvar_config_loja` POR CIMA da 999700 (as 4 chaves `cq_pcp_*`) e cria a tabela `producao_cq_pcp` e as 2 RPCs. O ANTES = o DEPOIS da 999700; o DEPOIS = o md5 do cabecalho ACCEPTED-MD5 do arquivo.
  // `foraDoGancho`: vive pela copia local. Sem `drop` aqui: o `_down_drop` dela e do ciclo da propria frente (cq-pcp-helpers) e recusa com a 999910/999920 vivas; o `_down` devolve `salvar_config_loja` a `e7133f6e` (tabela, colunas e RPCs ficam inertes).
  {
    id: "999900",
    arq: {
      mig: "supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql",
      down: "supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql",
    },
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "e7133f6e7e2ae345b50598ba56ace974", depois: "7bfbf7431d63bddab711878ce6adefb5" },
    },
    foraDoGancho: true,
  },
  // 999930 (Deploy F / trava das etapas anteriores, Tarefa 2): REDEFINE 6 funcoes POR CIMA de tudo (entre elas `salvar_card_planejamento` e `salvar_modelo_bom`, que a 999730 redefiniu). O ANTES de cada uma = o texto vivo antes dela
  // (`salvar_card_planejamento` 16e639b9 e `salvar_modelo_bom` 52dea1d7 = o DEPOIS da 999730); os md5 vem de `exp-trava-dados.ts` (o teste "registro" de exp-trava-ciclo.test.ts os confere contra o cabecalho ACCEPTED-MD5 do arquivo).
  // `foraDoGancho`: vive pela copia local. Sem `drop` aqui: o `_down_drop` dela e do ciclo da propria frente. O `_down` (FREIO) devolve as 6 ao ANTES; a volta (LIFO) a tira ANTES da 999900 e de todas as outras.
  {
    id: "999930",
    arq: {
      mig: EXP_TRAVA_ARQUIVOS.ida,
      down: EXP_TRAVA_ARQUIVOS.down,
    },
    sentinela: EXP_TRAVA_REDEFINIDAS[2].sig,
    MD5: Object.fromEntries(EXP_TRAVA_REDEFINIDAS.map((r) => [r.sig, { antes: r.antes, depois: r.depois }])),
    foraDoGancho: true,
  },
];

/** As sucessoras cuja migration existe no disco, na ordem de aplicação. `existe`/`reg` injetáveis só para testar o próprio harness. */
export function lossgSucessoras(
  existe: (rel: string) => boolean = (rel) => existsSync(ROOT + rel),
  reg: readonly LossgSucessora[] = LOSSG_SUCESSORAS,
): LossgSucessora[] {
  return reg.filter((s) => existe(s.arq.mig));
}

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do loss-helpers/e1-helpers). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

/** Todas as funções do bloco estão no DEPOIS — ou num texto de uma SUCESSORA (blocos desta frente por cima ou `LOSSG_SUCESSORAS`, cadeia `antes → depois`)? */
export async function blocoViva(c: Client, b: LossgBloco, sucessoras: readonly LossgSucessora[] = LOSSG_SUCESSORAS): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if (!md5LossgSucessor(sig, depois, sucessoras).includes((await md5De(c, sig)) ?? "")) return false;
  return true;
}

/** Alguma função do bloco está no DEPOIS (ou num texto de sucessora)? (decide se o `_down` tem o que desfazer). */
async function blocoAlgumaViva(c: Client, b: LossgBloco, sucessoras: readonly LossgSucessora[] = LOSSG_SUCESSORAS): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if (md5LossgSucessor(sig, depois, sucessoras).includes((await md5De(c, sig)) ?? "")) return true;
  return false;
}

/**
 * LIFO: desfaz NESTA txn, na ordem inversa do registro, as sucessoras (no disco) que têm alguma função no DEPOIS DELAS. Ao sair, a função volta ao DEPOIS do bloco desta frente — o que o `_down`
 * deste bloco exige. No-op sem sucessora registrada. `aplica` injetável só para testar o harness.
 */
export async function voltaSucessorasSePreciso(
  c: Client,
  sucessoras: readonly LossgSucessora[] = LOSSG_SUCESSORAS,
  aplica: (c: Client, rel: string) => Promise<void> = aplicarArquivo,
): Promise<void> {
  // Deploy F (999930): ela redefine `salvar_card_planejamento` e `salvar_modelo_bom` POR CIMA da 999730 e fica no topo da cadeia. Lista filtrada (ex.: so a 995700 e a 999730) nao a traz, entao quem desfaz uma
  // sucessora que tem uma das 6 funcoes dela chama a volta LIFO dela antes (vale so com o `aplicarArquivo` de verdade; `aplica` injetado e o teste do proprio harness). No-op sem ela viva.
  // Pos-F (999940): LIFO, ela e a ultima a entrar (por cima da 999600 no `_avaliar_condicoes_kanban_core` e no `_corvo_mapa_permissao`); com ela viva o `_down` da 999600 (entrada desta lista) RECUSA.
  // So quando esta volta TOCA a 999600 (como o `obrig-helpers`): lista filtrada sem ela nao desfaz a 999940. No-op sem ela viva.
  if (aplica === aplicarArquivo && lossgSucessoras(undefined, sucessoras).some((s) => s.id === "999600")) await voltaPosfSePreciso(c);
  const sigsExpTrava = new Set(EXP_TRAVA_REDEFINIDAS.map((r) => r.sig));
  if (aplica === aplicarArquivo && lossgSucessoras(undefined, sucessoras).some((s) => Object.keys(s.MD5).some((sig) => sigsExpTrava.has(sig)))) await voltaExpTravaSePreciso(c);
  for (const s of lossgSucessoras(undefined, sucessoras).reverse()) {
    if (!(await blocoAlgumaViva(c, s, []))) continue; // só o md5 DELA (a cadeia seguinte já saiu antes, no laço reverso)
    exigeBancoLocal();
    try {
      await aplica(c, s.arq.down);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** Tudo o que existe no disco da frente (até `ate`, inclusive; padrão = o 1º tempo do deploy, SEM a chave) está no DEPOIS? Sem nenhum bloco no disco = false. */
export async function lossgViva(c: Client, ate: LossgId = LOSSG_ATE_PADRAO): Promise<boolean> {
  const bs = lossgBlocos().filter((b) => b.id <= ate);
  if (bs.length === 0) return false;
  for (const b of bs) if (!(await blocoViva(c, b.reg))) return false;
  return true;
}

/**
 * Aplica NESTA txn, na ordem do deploy, as migrations da frente (até `ate`) que ainda não estão vivas. No-op se vivas. A guarda md5 de cada arquivo recusa (P0001) texto estranho.
 * PADRÃO = `LOSSG_ATE_PADRAO` (o 1º tempo, `…440000`, chave DESLIGADA); `"450000"` (que liga a chave) só quando pedida. Ordem aplicada = a do deploy: blocos do 1º tempo → as sucessoras de outra
 * frente (ex.: o corvo, 460000; só quando o 1º tempo foi pedido por inteiro, `ate` ≥ `LOSSG_ATE_PADRAO`) → a chave (450000), por último, DEPOIS do "site".
 */
export async function aplicaLossg(
  c: Client,
  ate: LossgId = LOSSG_ATE_PADRAO,
  sucessoras: readonly LossgSucessora[] = LOSSG_SUCESSORAS,
  aplica: (c: Client, rel: string) => Promise<void> = aplicarArquivo,
): Promise<void> {
  const bs = lossgBlocos().filter((b) => b.id <= ate);
  if (bs.length === 0) return;
  exigeBancoLocal();
  const aplicaBloco = async (b: LossgBlocoNoDisco) => {
    if (await blocoViva(c, b.reg, sucessoras)) return;
    if (b.id === "440000") await isolaLinhasQueMudariamABaixa(c); // a ida da 440000 tem guarda de DADOS (`lossg_baixa_mudaria`) e a cópia tem 2 linhas que a disparam
    try {
      await aplica(c, b.arq.mig);
    } finally {
      await zeraTravas(c);
    }
  };
  for (const b of bs.filter((x) => x.id <= LOSSG_ATE_PADRAO)) await aplicaBloco(b); // 1º tempo do deploy
  // as sucessoras registradas (outra frente por cima, ex.: o corvo) entram DEPOIS do 1º tempo e ANTES da chave — só quando se pediu o 1º tempo inteiro (`ate` ≥ o último dele)
  if (ate >= LOSSG_ATE_PADRAO) {
    const naDisco = lossgSucessoras(undefined, sucessoras);
    for (const [i, s] of naDisco.entries()) {
      if (s.foraDoGancho) continue; // depende de outra frente (ex.: 700000 exige a Auditoria): quem a aplica é o gancho dela
      // viva = no texto DELA OU no de uma sucessora REGISTRADA DEPOIS (cadeia `antes → depois`): com a 993000 viva por cima da 460000, reaplicar a 460000 faria a guarda `corvo460_fn` recusar
      if (await blocoViva(c, s, naDisco.slice(i + 1))) continue;
      try {
        await aplica(c, s.arq.mig);
      } finally {
        await zeraTravas(c);
      }
    }
  }
  for (const b of bs.filter((x) => x.id > LOSSG_ATE_PADRAO)) await aplicaBloco(b); // 2º tempo (450000: liga a chave), depois do "site"
}

/**
 * A confirmação que o `_down` da 450000 e o da 440000 PEDEM, de propósito, quando a cópia tem linha de aviamento de CAD já cortado com 0 digitado e planejada > 0 (hoje: 2 linhas da "Loja Debugger 64-A",
 * REF ROVMI10000003 e ROVMI10000005; `supabase/consultas/lossg_passo0_linhas.sql`): sem ela o `_down` PARA (P0001 `lossg450_down` / `lossg440_down`) e a volta do harness morria nessas 2 linhas, em ≈100 casos das suítes
 * lossg. Na produção a pessoa decide (a baixa volta a ser a planejada, ou corrige os dados); no teste a txn é desfeita no fim, então o harness a dá SÓ em volta do `_down` do bloco que a pede. Os testes que provam a
 * PARADA aplicam o arquivo direto (`aplicarArquivo(c, A450.down)`), sem passar por aqui. Nada é apagado da cópia.
 */
const GUC_CONFIRMA_BAIXA_VOLTAR: Partial<Record<LossgId, string>> = {
  "450000": "app.confirmo_baixa_voltar_450000",
  "440000": "app.confirmo_baixa_voltar_440000",
};

/**
 * Aplica o `_down` do bloco NESTA txn. Nos 2 blocos acima, dá a confirmação com `set_config(…, true)` (vale só nesta txn; o `aplicarArquivo` tira o BEGIN/COMMIT do arquivo, então o valor chega à guarda) e devolve
 * o valor de antes. Sem `finally` para restaurar de propósito: se o `_down` falhar a txn do teste está abortada e um `set_config` ali lançaria 25P02, escondendo o erro de verdade.
 */
async function aplicaDownDoBloco(c: Client, b: LossgBlocoNoDisco): Promise<void> {
  const guc = GUC_CONFIRMA_BAIXA_VOLTAR[b.id];
  const antes = guc ? ((await c.query("SELECT current_setting($1, true) AS v", [guc])).rows[0].v as string | null) : null;
  if (guc) await c.query("SELECT set_config($1, 'sim', true)", [guc]);
  try {
    await aplicarArquivo(c, b.arq.down);
  } finally {
    await zeraTravas(c);
  }
  if (guc) await c.query("SELECT set_config($1, $2, true)", [guc, antes ?? ""]);
}

/**
 * A ida da 440000 tem uma guarda de DADOS que não pede confirmação (`lossg_baixa_mudaria`, P0001): recusa enquanto houver linha de aviamento de CAD já cortado com 0 digitado (ou vazio) e planejada > 0 — a baixa mudaria.
 * A cópia tem 2 dessas linhas (as mesmas da "Loja Debugger 64-A": REF ROVMI10000003 e ROVMI10000005; `supabase/consultas/lossg_passo0_linhas.sql`), então todo teste que DESFAZ a 440000 e a REAPLICA pelo harness
 * (`aplicaLossg`) morria nelas. Aqui as linhas são ISOLADAS só nesta txn (a do teste, desfeita no fim): `quantidade_separar` recebe o `quantidade_enviar`, que é o que a conta da guarda considera "sem mudança".
 * Nada é apagado nem mudado na cópia. Só o `aplicaLossg` chama; os testes que provam a RECUSA da guarda aplicam o arquivo direto (`aplicarArquivo(c, A.mig)`) e continuam vendo as linhas.
 */
export async function isolaLinhasQueMudariamABaixa(c: Client): Promise<void> {
  exigeBancoLocal();
  await c.query(
    `UPDATE public.cad_aviamentos ca SET quantidade_separar = ca.quantidade_enviar
       FROM public.cad k
      WHERE k.id = ca.cad_id AND k.enviado_corte AND ca.aviamento_id IS NOT NULL
        AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)`,
  );
}

/** Desfaz NESTA txn, em ordem inversa (LIFO), os blocos que têm alguma função no DEPOIS. No-op se nenhum. Colunas/chaves que o `_down` deixa inertes FICAM. */
export async function voltaLossgSePreciso(c: Client): Promise<void> {
  await voltaSucessorasSePreciso(c); // LIFO: a(s) sucessora(s) por cima (ex.: o corvo, 460000) saem ANTES — o `_down` de cada bloco só aceita o texto do próprio DEPOIS
  const bs = lossgBlocos().reverse();
  for (const b of bs) {
    if (!(await blocoAlgumaViva(c, b.reg))) continue;
    exigeBancoLocal();
    await aplicaDownDoBloco(c, b);
  }
}

/**
 * Desfaz NESTA txn, em LIFO, só o que vem DEPOIS do bloco `id` (as sucessoras de outra frente e os blocos seguintes desta, se estiverem vivos). No-op se nada está vivo.
 * Serve ao teste do `_down` de um bloco que as seguintes CITAM (ex.: a 420000 recusa a volta enquanto a 430000 viver): com o gancho LOSSG_TXN=1 elas já entram vivas na txn e saem primeiro.
 */
export async function voltaLossgDepoisDe(c: Client, id: LossgId): Promise<void> {
  await voltaSucessorasSePreciso(c);
  const bs = lossgBlocos();
  const i = bs.findIndex((b) => b.id === id);
  if (i < 0) return;
  for (const b of bs.slice(i + 1).reverse()) {
    if (!(await blocoAlgumaViva(c, b.reg))) continue;
    exigeBancoLocal();
    await aplicaDownDoBloco(c, b);
  }
}

/**
 * Ordem (LIFO) dos `_down_drop`: o que foi aplicado POR ÚLTIMO sai primeiro. As sucessoras (outra frente por cima) entram depois dos blocos desta frente, então saem ANTES deles;
 * dentro de cada grupo, a ordem inversa da aplicação. Pura: só junta `arq` + o registro de md5/GUC de cada um.
 */
export function ordemDropLossg(
  sucessoras: readonly LossgSucessora[],
  blocos: readonly { id: string; arq: LossgArquivos; reg: LossgBloco }[],
): { id: string; arq: LossgArquivos; reg: LossgBloco }[] {
  const aplicados = [...blocos, ...sucessoras.map((s) => ({ id: s.id, arq: s.arq, reg: s as LossgBloco }))]; // ordem de APLICAÇÃO: blocos, depois sucessoras
  return aplicados.reverse();
}

/** `voltaLossgSePreciso` + os `_down_drop` (em ordem inversa): o estado "antes" SEM a coluna/CHECK da 400000. DDL na txn do teste — só na cópia local. */
export async function dropLossgSePreciso(c: Client): Promise<void> {
  // A fila do Deploy E (994000 …) CITA `_obrig_catalogo(`: o `_down_drop` da 993000 (1º da ordem abaixo) recusa enquanto ela estiver viva. As de cima saem ANTES, em LIFO (no-op se nenhuma está viva).
  await dropObrigSePreciso(c);
  await voltaLossgSePreciso(c);
  for (const b of ordemDropLossg(lossgSucessoras(), lossgBlocos())) {
    if (!b.arq.drop || !b.reg.dropGuc) continue;
    exigeBancoLocal();
    await c.query("SELECT set_config($1, 'sim', true)", [b.reg.dropGuc]);
    try {
      await aplicarArquivo(c, b.arq.drop);
    } finally {
      await c.query("SELECT set_config($1, '', true)", [b.reg.dropGuc]);
      await zeraTravas(c);
    }
  }
}

/**
 * Regra da casa `md5…Sucessor` (como `md5LossSucessor`/`md5E1Sucessor`): um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela
 * — e, em cadeia, o DEPOIS do bloco seguinte que redefina a mesma função (o ANTES do seguinte = o DEPOIS do anterior). Outra função ou outro md5 = só o pinado.
 * Aceita a assinatura com ou sem `public.`. NUNCA trocar o número do pino à mão: ele continua valendo para o estado "antes" (cópia de hoje, produção até o deploy).
 */
export function md5LossgSucessor(sig: string, pinado: string, sucessoras: readonly LossgSucessora[] = LOSSG_SUCESSORAS): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const out = [pinado];
  const entra = (m: { antes: string | null; depois: string; antesOficial?: string } | undefined) => {
    if (m && m.antes !== null && (out.includes(m.antes) || (m.antesOficial !== undefined && out.includes(m.antesOficial))) && !out.includes(m.depois)) out.push(m.depois);
  };
  for (const id of LOSSG_ORDEM) entra(LOSSG_REG[id]?.MD5[chave]);
  for (const s of sucessoras) entra(s.MD5[chave]); // as sucessoras (outra frente por cima) seguem a cadeia, na ordem do registro
  return out;
}

/** Texto EXATO da chave como a 420000 a cria (md5 c8ef4d93…): quem a liga num teste TEM de devolver este texto, senão o `420000_down` recusa (a guarda confere o md5). */
const CHAVE_SIG = "public._explosao_semente_vazia()";
const CHAVE_CORPO_DESLIGADA = "SELECT false";
const CHAVE_CORPO_LIGADA = "SELECT true";
const chaveSql = (corpo: string): string =>
  `CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$ ${corpo} $function$`;

/**
 * Liga a chave `_explosao_semente_vazia()` NESTA txn (só a cópia local), roda `fn` e, no `finally`, devolve o texto EXATO de ANTES do bloco (`SELECT false` se estava desligada, `SELECT true` se já
 * estava ligada — ex.: a 450000 aplicada por arquivo): senão o `420000_down`/`450000_down` recusaria (a guarda confere o md5) ou a chave de quem já a ligou seria desligada calada.
 * A 450000 faz a mesma troca de corpo em produção; aqui é só o ensaio da frente. Exige a 420000 viva (a função existe). `fn` roda DEPOIS de ligar (planos em cache de funções plpgsql
 * já chamadas na txn podem guardar `false`: chame a função DEPOIS, ou numa conexão nova — o `v_vazia` das 5 é lido no DECLARE, a cada chamada).
 */
export async function comChaveLigada<T>(c: Client, fn: () => Promise<T>): Promise<T> {
  exigeBancoLocal();
  const estavaLigada = (await c.query("SELECT public._explosao_semente_vazia() AS v")).rows[0]?.v === true;
  // SAVEPOINT: se `fn` falhar no meio da txn (erro de SQL aborta a txn), o `ROLLBACK TO` desfaz o que `fn` fez E o texto ligado da chave — nada fica ligado e o erro de verdade sobe como veio.
  await c.query("SAVEPOINT lossg_chave");
  await c.query(chaveSql(CHAVE_CORPO_LIGADA));
  let r: T;
  try {
    r = await fn();
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lossg_chave");
    await c.query("RELEASE SAVEPOINT lossg_chave");
    throw e;
  }
  await c.query(chaveSql(estavaLigada ? CHAVE_CORPO_LIGADA : CHAVE_CORPO_DESLIGADA));
  await c.query("RELEASE SAVEPOINT lossg_chave");
  return r;
}
export { CHAVE_SIG };
