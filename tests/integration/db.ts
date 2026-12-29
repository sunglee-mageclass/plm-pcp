// Ferramenta dos testes de integração do sisTrama.
//
// Cada teste roda numa transação (BEGIN…ROLLBACK): NADA é gravado no banco — mesmo
// os testes que escrevem (corromper parcela, inserir baixa) são desfeitos no fim.
//
// ⚠️ SÓ NA CÓPIA LOCAL — fail-closed (Ruling 58; incidente 16/dez: um `npx vitest run <filtro>` casou arquivos de
// integração e um deles rodou contra PRODUÇÃO, só dentro de BEGIN…ROLLBACK):
//   • A URL vem de DATABASE_URL. SEM DATABASE_URL o padrão é a CÓPIA LOCAL
//     (postgresql://postgres:postgres@127.0.0.1:54422/postgres, Docker — ver `PLM + Criação/banco-local/`).
//   • Este arquivo NUNCA lê /tmp/dburl.txt (aquele arquivo é do dono, p/ psql/migration manual — não é dos testes).
//   • `hasDb` só é true quando o host do banco é local (`ehBancoLocal`: localhost/127.0.0.1/::1 na porta 54422).
//     DATABASE_URL de banco remoto ⇒ os testes de integração PULAM (aviso no console, só o host — nunca a senha) e
//     `withTx` recusa abrir conexão.
//   • Exceção explícita: `ALLOW_REMOTE_DB=1` libera um banco remoto (continua BEGIN…ROLLBACK). Quem decide é SÓ o
//     dono — nunca em CI/automação/agente. Mesmo com ela, DDL/migration segue exigindo a cópia local (`ehBancoLocal`).
//   • CI: usar um banco dedicado local (ou branch do Supabase + ALLOW_REMOTE_DB=1 por decisão do dono); nunca produção.
import { Client } from "pg";
import { parse as parseConnectionString } from "pg-connection-string";

export const TENANT_TESTE = "37889b78-fffb-404b-8c75-18b7e50a1d9b"; // "Loja Teste"
export const USER_TESTE = "f1378ea4-5f6a-47ed-8ac4-95accd03326e"; // usuário da Loja Teste

/** A cópia local do banco (Docker, porta 54422): o ÚNICO destino padrão dos testes. */
export const URL_COPIA_LOCAL = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
// "[::1]" = como o pg-connection-string devolve o IPv6 de URL (com colchetes); "::1" por garantia (outras versões).
const HOSTS_LOCAIS = ["localhost", "127.0.0.1", "::1", "[::1]"];
const PORTA_COPIA_LOCAL = "54422";

type EnvBanco = { DATABASE_URL?: string; ALLOW_REMOTE_DB?: string };

/**
 * URL que os testes usam: `DATABASE_URL` (aparada) ou, se ausente/vazia, a CÓPIA LOCAL. Pura (recebe o env) — nunca lê
 * arquivo nenhum (o /tmp/dburl.txt é produção e é só do dono).
 */
export function urlDeTeste(env: EnvBanco = process.env): string {
  const u = env.DATABASE_URL?.trim();
  return u ? u : URL_COPIA_LOCAL;
}

export function dbUrl(): string {
  return urlDeTeste(process.env);
}

/**
 * true quando a URL aponta para a CÓPIA LOCAL (Docker em localhost:54422/127.0.0.1:54422 — ver
 * `PLM + Criação/banco-local/`). Testes que aplicam DDL/migration SÓ podem rodar nela:
 * DDL em transação contra produção trava o app de todas as lojas mesmo com ROLLBACK
 * (incidente 23/set/2026 — AccessExclusive em tenant_config).
 *
 * Fix round 1 (achado 4, incidente 23/set): decide via `pg-connection-string` (o MESMO parser que
 * o driver `pg` usa pra abrir a conexão de verdade), não `new URL()` — `new URL(url).hostname` IGNORA
 * um `?host=` na query string, que o `pg`/libpq HONRAM (troca o host efetivo da conexão). Uma
 * DATABASE_URL como `postgresql://postgres:postgres@127.0.0.1:54422/postgres?host=db.pooler...`
 * teria hostname da URL = "127.0.0.1" (local) mas a conexão REAL iria pro host da query — `new URL`
 * daria falso positivo de "é a cópia local". Exige host ∈ {localhost,127.0.0.1,::1} E porta==="54422"
 * (a porta da cópia local no Docker) — sem porta explícita ou porta diferente não conta. URL ilegível = false.
 */
export function ehUrlLocal(url: string): boolean {
  try {
    const { host, port } = parseConnectionString(url);
    return !!host && HOSTS_LOCAIS.includes(host) && port === PORTA_COPIA_LOCAL;
  } catch {
    return false;
  }
}

/** A regra ÚNICA de "é a cópia local" sobre a URL em uso (a mesma que gateia hasDb e o DDL). */
export function ehBancoLocal(): boolean {
  return ehUrlLocal(dbUrl());
}

export type DecisaoBanco = {
  url: string;
  /** host:porta EFETIVOS (como o `pg` os resolve) — só para mensagens; nunca usuário/senha. */
  destino: string;
  local: boolean;
  remotoLiberado: boolean;
  /** true = os testes de integração podem conectar. */
  roda: boolean;
  motivo: string;
};

/**
 * Decide, de forma pura e fail-closed, se os testes de integração podem usar o banco do env:
 * `roda = local || ALLOW_REMOTE_DB==="1"`. URL ilegível ⇒ não local ⇒ só roda com a liberação explícita.
 */
export function decidirBanco(env: EnvBanco = process.env): DecisaoBanco {
  const url = urlDeTeste(env);
  const temEnv = !!env.DATABASE_URL?.trim();
  const local = ehUrlLocal(url);
  const remotoLiberado = !local && env.ALLOW_REMOTE_DB === "1";
  let destino = "(ilegível)";
  try {
    const { host, port } = parseConnectionString(url);
    destino = `${host || "(sem host)"}${port ? `:${port}` : ""}`;
  } catch {
    /* URL ilegível: destino fica "(ilegível)" */
  }
  const roda = local || remotoLiberado;
  const motivo = local
    ? `banco de teste = cópia local (${destino})${temEnv ? "" : " [sem DATABASE_URL: padrão]"}`
    : remotoLiberado
      ? `ALLOW_REMOTE_DB=1: banco REMOTO liberado pelo dono (${destino}); DDL/migration continua só na cópia local`
      : `DATABASE_URL aponta para banco NÃO local (${destino}) — testes de integração PULADOS. ` +
        `Use a cópia local (127.0.0.1:54422; tire a DATABASE_URL do shell) ou, SÓ por decisão do dono, ALLOW_REMOTE_DB=1.`;
  return { url, destino, local, remotoLiberado, roda, motivo };
}

/** true quando os testes de integração podem conectar (avaliado AGORA, no env atual). */
export function bancoLiberado(): boolean {
  return decidirBanco(process.env).roda;
}

/** Gate dos testes de integração (`describe.skipIf(!hasDb)`): só a cópia local, ou remoto com ALLOW_REMOTE_DB=1. */
export const hasDb = bancoLiberado();

if (!hasDb) {
  // Mensagem clara do porquê do skip (o skipIf não tem campo de motivo). Só host:porta — nunca credenciais.
  console.warn(`[tests/integration] ${decidirBanco(process.env).motivo}`);
}

/** A cópia local (Docker) não tem SSL; produção (pooler do Supabase) exige. */
function sslDoBanco(): false | { rejectUnauthorized: boolean } {
  return ehBancoLocal() ? false : { rejectUnauthorized: false };
}

type TxFn = (c: Client) => Promise<void>;

/** Abre conexão, BEGIN, roda fn, e SEMPRE faz ROLLBACK + fecha. */
export async function withTx(fn: TxFn): Promise<void> {
  // Fail-closed (Ruling 58): teste que chega aqui SEM o gate `hasDb` não consegue abrir conexão com banco não liberado.
  const decisao = decidirBanco(process.env);
  if (!decisao.roda) throw new Error(`withTx recusado: ${decisao.motivo}`);
  const client = new Client({ connectionString: decisao.url, ssl: sslDoBanco() });
  await client.connect();
  try {
    await client.query("BEGIN");
    // Release I3 (ensaio do estado "depois" sem tocar a cópia): com I3_TXN=1 a I3a/I3b/I3c é aplicada DENTRO desta txn
    // (mig-txn: sem BEGIN/COMMIT, nunca \i) antes do teste. Só na cópia local (exigeBancoLocal dentro de aplicaI3).
    if (process.env.I3_TXN === "1") {
      const { aplicaI3 } = await import("./integracao-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaI3(client);
    }
    // Reforço de segurança S1 (mesmo ensaio): com S1_TXN=1 as 6 migrations da S1 são aplicadas DENTRO desta txn antes do teste.
    if (process.env.S1_TXN === "1") {
      const { aplicaS1 } = await import("./seg-s1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS1(client);
    }
    // Reforço de segurança S2 (mesmo ensaio): com S2_TXN=1 as 3 migrations da S2 são aplicadas DENTRO desta txn antes do teste.
    if (process.env.S2_TXN === "1") {
      const { aplicaS2 } = await import("./seg-s2-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS2(client);
    }
    // Reforço de segurança S3a (mesmo ensaio): com S3A_TXN=1 as 3 migrations da S3a são aplicadas DENTRO desta txn antes do teste.
    if (process.env.S3A_TXN === "1") {
      const { aplicaS3a } = await import("./seg-s3a-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS3a(client);
    }
    // Reforço de segurança S3b (mesmo ensaio; aplica a S3a antes se ainda não estiver viva).
    if (process.env.S3B_TXN === "1") {
      const { aplicaS3b } = await import("./seg-s3b-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS3b(client);
    }
    // Reforço de segurança S3c (mesmo ensaio; aplica a S3a antes se ainda não estiver viva).
    if (process.env.S3C_TXN === "1") {
      const { aplicaS3c } = await import("./seg-s3c-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS3c(client);
    }
    // Reforço de segurança S3d (mesmo ensaio; aplica a S3a antes se ainda não estiver viva).
    if (process.env.S3D_TXN === "1") {
      const { aplicaS3d } = await import("./seg-s3d-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS3d(client);
    }
    // Reforço de segurança S4 (mesmo ensaio; aplica a S3d — e a S3a — antes se ainda não estiverem vivas).
    if (process.env.S4_TXN === "1") {
      const { aplicaS4 } = await import("./seg-s4-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS4(client);
    }
    // Reforço de segurança S5 (só GRANT/REVOKE; traz a cadeia S3a..S4 em ordem segura se faltar — lição do deadlock da S4).
    if (process.env.S5_TXN === "1") {
      const { aplicaS5 } = await import("./seg-s5-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS5(client);
    }
    // Reforço de segurança S6 (só CREATE OR REPLACE; sem a S3a viva traz a cadeia S3a..S5 pela ordem segura do aplicaS5).
    if (process.env.S6_TXN === "1") {
      const { aplicaS6 } = await import("./seg-s6-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaS6(client);
    }
    // Modularidade (mesmo ensaio): com MOD_TXN=1 os blocos da frente que existem no repositório (T1..T5, mod-helpers) são
    // aplicados DENTRO desta txn, na ordem, antes do teste (os já vivos na cópia são pulados).
    if (process.env.MOD_TXN === "1") {
      const { aplicaMod } = await import("./mod-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaMod(client);
    }
    // Frente Backend (mesmo ensaio): com BK_TXN=1 os blocos da frente que existem no repositório (B1, B2, B4, F2.1, F2.3, B3, B5;
    // bk-helpers) são aplicados DENTRO desta txn, na ordem, DEPOIS da Modularidade (os já vivos na cópia são pulados).
    if (process.env.BK_TXN === "1") {
      const { aplicaBk } = await import("./bk-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaBk(client);
    }
    // Camada intermediária (mesmo ensaio): com CAMADA_TXN=1 os blocos da frente que existem no repositório (C1: 160000 + 161000;
    // camada-helpers) são aplicados DENTRO desta txn, DEPOIS do Backend (os já vivos na cópia são pulados).
    if (process.env.CAMADA_TXN === "1") {
      const { aplicaCamada } = await import("./camada-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaCamada(client);
    }
    // Urgentes R1–R3 (plan-a; mesmo ensaio): com URG_A_TXN=1 os blocos da frente que existem no repositório (170000..177000;
    // urg-a-helpers) são aplicados DENTRO desta txn, DEPOIS da Camada e ANTES do plan-b (os já vivos na cópia são pulados).
    if (process.env.URG_A_TXN === "1") {
      const { aplicaUrgA } = await import("./urg-a-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaUrgA(client);
    }
    // Urgentes R4–R8 (plan-b; mesmo ensaio): com URGB_TXN=1 os blocos da frente que existem no repositório (180000..191000;
    // urgb-helpers) são aplicados DENTRO desta txn, DEPOIS da Camada (os já vivos na cópia são pulados).
    if (process.env.URGB_TXN === "1") {
      const { aplicaUrgb } = await import("./urgb-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaUrgb(client);
    }
    // Urgentes R9 (plan-c, Peça Teste; mesmo ensaio): com URGC_TXN=1 os blocos da frente que existem no repositório (192000..196000;
    // urgc-helpers) são aplicados DENTRO desta txn, DEPOIS do plan-b (os já vivos na cópia são pulados).
    if (process.env.URGC_TXN === "1") {
      const { aplicaUrgc } = await import("./urgc-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaUrgc(client);
    }
    // Urgentes R11 (plan-r11, mini explosão da Peça Teste; mesmo ensaio): com URGD_TXN=1 os blocos da frente que existem no
    // repositório (199000..199400; urgd-helpers) são aplicados DENTRO desta txn, DEPOIS da R9 (os já vivos na cópia são pulados).
    if (process.env.URGD_TXN === "1") {
      const { aplicaUrgd } = await import("./urgd-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaUrgd(client);
    }
    // R13 (OC por fornecedor com VARIOS produtos; onda 2): com URG_R13_TXN=1 a migration da R13 e aplicada DENTRO desta txn,
    // DEPOIS da cadeia (a copia4 ja e R11-final como base — o gancho so aplica/reverte o elo R13). Os ja vivos sao pulados.
    if (process.env.URG_R13_TXN === "1") {
      const { aplicaR13 } = await import("./urg-r13-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaR13(client);
    }
    // NCM so com 8 numeros (T1): com NCM_TXN=1 as 3 migrations da entrega (gatilho trg_ncm_digitos, limpeza com backup, exemplo da API;
    // ncm-helpers) sao aplicadas DENTRO desta txn, DEPOIS de tudo (as ja vivas na copia sao puladas) - ensaio do estado "depois".
    if (process.env.NCM_TXN === "1") {
      const { aplicaNcm } = await import("./ncm-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaNcm(client);
    }
    // Lançamento configurável (Cadastro › Atributos): com LANC_TXN=1 a migration 20261230100000 (tabela `lancamento_opcoes`, 3 RPCs, seed 1..5,
    // rótulo do catálogo do Relatório) é aplicada DENTRO desta txn, DEPOIS de tudo (a já viva na cópia é pulada) — ensaio do estado "depois" na suíte
    // inteira sem tocar a cópia. A ida faz SET LOCAL de 2 travas (valem para a txn inteira): o helper as zera/normaliza ao sair (lanc-helpers).
    if (process.env.LANC_TXN === "1") {
      const { aplicaLanc } = await import("./lanc-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaLanc(client);
    }
    // Status Em desenvolvimento/Aprovado + Lacrado + Molde: com SLM_TXN=1 a migration 20261230110000 (colunas `modelos.lacrado`/`molde`, 5 funções) é
    // aplicada DENTRO desta txn, DEPOIS de tudo (a já viva na cópia é pulada) — ensaio do estado "depois" na suíte inteira sem tocar a cópia. A ida faz
    // SET LOCAL de 3 configurações e segura AccessExclusive em `modelos` até o fim da txn: o helper as normaliza ao sair (slm-helpers).
    if (process.env.SLM_TXN === "1") {
      const { aplicaSlm } = await import("./slm-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaSlm(client);
    }
    // Exportar › obrigatórios da Integração (vermelho dos obrigatórios vazios): com EXPOBR_TXN=1 a migration 20261231100000 (2 funções NOVAS, só catálogo:
    // exportar_obrigatorios + _exportar_obrigatorios_core) é aplicada DENTRO desta txn, DEPOIS de tudo (a já viva na cópia é pulada) — ensaio do estado
    // "depois" na suíte inteira sem tocar a cópia. A ida faz SET LOCAL de 2 travas (valem para a txn inteira): o helper as normaliza ao sair (expobr-helpers).
    if (process.env.EXPOBR_TXN === "1") {
      const { aplicaExpobr } = await import("./expobr-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaExpobr(client);
    }
    // Exportar › Tecido por mês + `tipo` (linhas de mês sob cada variante, ordem por Tipo, oc_pedido_m oculto no front): com TECMES_TXN=1 a migration
    // 20261231110000 (redefine `_exportar_tecidos_core`, só catálogo) é aplicada DENTRO desta txn, DEPOIS de tudo (a já viva na cópia é pulada) — e a
    // 20261231111000 (nº do pedido) em seguida, se o arquivo existir — ensaio do estado "depois" na suíte inteira sem tocar a cópia. A ida faz SET LOCAL
    // de 3 configurações (valem para a txn inteira): o helper as normaliza ao sair (tecmes-helpers).
    if (process.env.TECMES_TXN === "1") {
      const { aplicaTecmes } = await import("./tecmes-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaTecmes(client);
    }
    // Exportar › Tecido por mês, AJUSTES (R21, depois do dono olhar a prévia): com TECAJ_TXN=1 a migration 20261231112000 (redefine `_exportar_tecidos_core` por cima
    // da 111000: no modo por mês só os meses COM movimento, nenhuma linha 0·0, e Mês/Ano em branco na linha do artigo e da cor; só catálogo) é aplicada DENTRO desta
    // txn — a cadeia 110000/111000 vem antes, se ainda não estiver viva (o arquivo ausente = no-op). A ida faz SET LOCAL de 3 configurações (valem para a txn inteira):
    // o helper as normaliza ao sair (tecmes-helpers). Pode vir junto de TECMES_TXN=1 (que só chega à 111000).
    if (process.env.TECAJ_TXN === "1") {
      const { aplicaTecaj } = await import("./tecmes-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaTecaj(client);
    }
    // OC Tecido › campo Entrada (frente "Entrada da OC Tecido"): com ENTRADA_TXN=1 a migration 20261231250000 (6 colunas em `ocs_tecido` + FK + índice, `_salvar_oc_tecido_core` que grava a
    // Entrada e a RPC de leitura `opcoes_entrada_oc_tecido()`) é aplicada DENTRO desta txn — e, DEPOIS dela, a 20261231260000 (`_exportar_tecidos_core` com as 5 colunas de Entrada nas linhas de pedido; só
    // catálogo; o gancho chega até ela) — DEPOIS do `TECAJ_TXN` (a 260000 parte do core do Exportar na 112000; `tecmes-helpers` a reconhece como "cadeia viva" e não a desfaz) — ensaio do estado "depois"
    // na suíte inteira sem tocar a cópia. ⚠️ A ida segura AccessExclusive em `ocs_tecido` e
    // ShareRowExclusive em `colecoes` até o fim da txn: teste com 2ª conexão nelas leva 55P03 FALSO só neste modo (mesma classe do `SLM_TXN`/`MOD_TXN`). A ida faz SET LOCAL de
    // 3 configurações (valem para a txn inteira): o helper as normaliza ao sair (entrada-helpers).
    if (process.env.ENTRADA_TXN === "1") {
      const { aplicaEntrada } = await import("./entrada-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaEntrada(client);
    }
    // Histórico do Planejamento › QUEM moveu o card (T4 do lote 61): com HISTQ_TXN=1 a migration 20261231120000 (redefine `historico_modelo(uuid)`: `quem` das etapas
    // = autor do gêmeo no audit_log; só catálogo) é aplicada DENTRO desta txn, DEPOIS de tudo (a já viva na cópia é pulada) — ensaio do estado "depois" na suíte
    // inteira sem tocar a cópia. A ida faz SET LOCAL de 3 configurações (valem para a txn inteira): o helper as normaliza ao sair (histq-helpers).
    if (process.env.HISTQ_TXN === "1") {
      const { aplicaHistq } = await import("./histq-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaHistq(client);
    }
    // E1 — grade única do card (conta única, gravação única, derivação do plano, Salvar único, correção, e o DELTA DA SOBRA §13: conta nova + colunas/gatilho das marcas na
    // 175000 e a gravação com confirmação na 176000): com E1_TXN=1 as migrations 20261231130000…176000 que existem no repositório (e1-helpers: `E1_MIGS`, arquivo ausente =
    // no-op) são aplicadas DENTRO desta txn, na ordem, DEPOIS de tudo (as já vivas na cópia são puladas) — ensaio do estado "depois" na suíte inteira sem tocar a cópia. A 175000
    // faz ALTER TABLE ADD COLUMN em modelo_grades/plan_tecido_variantes: AccessExclusive nelas até o fim da txn (teste com 2ª conexão nessas tabelas leva 55P03 só neste gancho, como o
    // MOD_TXN/SLM_TXN). A trava total (20261231180000, o ÚLTIMO do kit, horário calmo) fica de FORA: é o gancho seguinte. Cada ida faz SET LOCAL de 3 configurações (valem para
    // a txn inteira): o helper as normaliza ao sair.
    if (process.env.E1_TXN === "1") {
      const { aplicaE1 } = await import("./e1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaE1(client);
    }
    // E1 + trava: com E1_TRAVA_TXN=1 vale tudo do E1_TXN E TAMBÉM a 20261231180000 (trava total = soma + unicidade do bloco). Separado porque a trava recusa escrita que os
    // testes antigos fazem de propósito (grade que não fecha) e porque, em produção, é o último passo, em horário calmo. A ida da 180000 RECUSA com `correcao_pendente` se houver linha com
    // total ≠ Σ (a cópia local tem 119 linhas incoerentes; a BLUSA MARIENE é uma delas): `aplicaE1` chama `e1CoerenteParaTrava` ANTES dela (e1-helpers) — por padrão o `UPDATE grade_total = Σ` mínimo (~20 ms; a correção
    // T5 cheia custa ~5 s por txn e a suíte tem ~3.200 withTx); E1_TRAVA_CORRECAO=1 usa a correção T5 inteira. Os casos do e1-correcao que fixam o retrato CRU da cópia pulam neste gancho.
    if (process.env.E1_TRAVA_TXN === "1") {
      const { aplicaE1 } = await import("./e1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaE1(client, "180000");
    }
    // Integração pai por cor (T1: schema de integracao_linhas — colunas variante_key/tamanho_key, CHECK com 'pai', índice único do pai — + helper `_sku_config_sem_tamanho`; T2/T3: retrato
    // v=6 com linhas `pai` e as leituras da API): com PAICOR_TXN=1 as migrations 20261231300000/310000/320000 que existem no repositório (paicor-helpers: arquivo ausente = no-op) são
    // aplicadas DENTRO desta txn, NESTA ORDEM, no FIM da cadeia (depois do E1_TRAVA_TXN: nenhuma delas redefine função da E1/Entrada; as já vivas na cópia são puladas) — ensaio do estado
    // "depois" na suíte inteira sem tocar a cópia. A 300000 faz ALTER TABLE em integracao_linhas: AccessExclusive nela até o fim da txn (teste com 2ª conexão em integracao_linhas leva
    // 55P03 só neste gancho, como o MOD_TXN/E1_TXN). Cada ida faz SET LOCAL de 3 configurações (valem para a txn inteira): o helper as normaliza ao sair.
    if (process.env.PAICOR_TXN === "1") {
      const { aplicaPaiCor } = await import("./paicor-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaPaiCor(client);
    }
    // E1 / Debugger O-1: com E1_REPLICAR_TXN=1 vale a E1 padrão (130000…176000) E a 20261231330000 (o Replicar não reaproveita vaga com dados), DENTRO desta txn — ensaio do estado "depois" da
    // 330000 na suíte inteira (e1-helpers: `aplicaE1Replicar`; só catálogo, sem trava de tabela). No kit ela vem DEPOIS da pai-cor 320000; nenhuma redefine a função da outra.
    if (process.env.E1_REPLICAR_TXN === "1") {
      const { aplicaE1Replicar } = await import("./e1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaE1Replicar(client);
    }
    // E1 / re-revisão I-1: com E1_PROPORCAO_TXN=1 vale a E1 até a TRAVA (130000…180000) E a 20261231340000 (a guarda da proporção × marca da sobra: CONSTRAINT TRIGGER adiado em `modelos`), DENTRO desta txn — ensaio do
    // estado "depois" da 340000 na suíte inteira (e1-helpers: `aplicaE1Proporcao`). A txn do teste nunca dá COMMIT, então o gatilho adiado só dispara com `SET CONSTRAINTS … IMMEDIATE`. A ida pega ShareRowExclusive em
    // `modelos` até o fim da txn. A trava (180000) é aplicada junto (a 340000 a exige viva), com a grade deixada coerente como no `E1_TRAVA_TXN`.
    if (process.env.E1_PROPORCAO_TXN === "1") {
      const { aplicaE1Proporcao } = await import("./e1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaE1Proporcao(client);
    }
    // E1 / Debugger 2ª rodada (C-054): com E1_DERIVA_TXN=1 vale a E1 padrão (130000…176000) E a 20261231350000 (o Salvar do Plan. Tecido deriva o plano de TODO card da coleção e não carimba autor falso nas vagas que a aba não
    // tocou), DENTRO desta txn — ensaio do estado "depois" da 350000 na suíte inteira (e1-helpers: `aplicaE1Deriva`; só catálogo, sem trava de tabela). No kit ela vem DEPOIS da 340000; nenhuma redefine a função da outra.
    if (process.env.E1_DERIVA_TXN === "1") {
      const { aplicaE1Deriva } = await import("./e1-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaE1Deriva(client);
    }
    // LOSS do tecido no Plan. Tecido (Deploy A, T3): com LOSS_TXN=1 a migration 20261231370000 (helper de metros + necessidade com perda/enviada + prévia do pedido com o crédito do card cortado) fica viva DENTRO desta txn —
    // ensaio do estado "depois" na suíte inteira sem tocar a cópia (loss-helpers: `aplicaLoss`; só catálogo, sem trava de tabela; arquivo viva = no-op). No kit ela vem DEPOIS da 350000 (…350000 → 370000 → SITE);
    // nenhuma redefine a função da outra. Teste que pina o md5 da prévia/necessidade ou compara a conta SEM perda usa `lossViva`/`md5LossSucessor`/`voltaLossSePreciso` (loss-helpers).
    if (process.env.LOSS_TXN === "1") {
      const { aplicaLoss } = await import("./loss-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaLoss(client);
    }
    // LOSS GERAL (Deploy A3: Qtd necessária com perda, Explosão sem pré-preenchimento, % Loss padrão da loja): com LOSSG_TXN=1 as migrations 20261231400000 … 450000 que EXISTEM no repositório
    // (lossg-helpers: `LOSSG_REG`; arquivo ausente = no-op; arquivo sem registro = erro que manda registrar) são aplicadas DENTRO desta txn, NESTA ORDEM, DEPOIS do `LOSS_TXN` (a 400000 parte do
    // `salvar_config_loja` do Direcionamento T1, vivo na cópia; nenhuma redefine função da outra) — ensaio do estado "depois" na suíte inteira sem tocar a cópia. ⚠️ A 400000 faz ALTER TABLE em
    // `tenant_config`: AccessExclusive nela até o fim da txn (teste com 2ª conexão em tenant_config, ou que meça os locks do PRÓPRIO apply, leva 55P03/lock a mais SÓ neste gancho, como o MOD_TXN/SLM_TXN):
    // rode UM arquivo por vez, com --no-file-parallelism, e nada amplo (a prévia e outros agentes usam a mesma cópia). Cada ida faz SET LOCAL de 3 configurações: o helper as normaliza ao sair.
    if (process.env.LOSSG_TXN === "1") {
      const { aplicaLossg } = await import("./lossg-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaLossg(client);
    }
    // CORVO Fase 2 ("pode ir para" por coluna do kanban): com CORVO2_TXN=1 a migration 20261231460000 (2 colunas jsonb em `tenant_config` + as 2 chaves em `salvar_config_loja`, por cima da 400000) é aplicada DENTRO
    // desta txn, DEPOIS do `LOSSG_TXN` (corvo2-helpers: `aplicaCorvo2` aplica a 400000 pelo helper do loss se ainda não estiver viva e depois a 460000; viva = no-op; sem o arquivo no disco = erro claro). Ensaio do
    // estado "depois" sem tocar a cópia. ⚠️ ALTER TABLE em `tenant_config`: AccessExclusive até o fim da txn — teste com 2ª conexão nela leva 55P03 FALSO só neste gancho (mesma classe do LOSSG_TXN): um arquivo por vez.
    if (process.env.CORVO2_TXN === "1") {
      const { aplicaCorvo2 } = await import("./corvo2-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaCorvo2(client);
    }
    // LACRADO (Fechar/Reabrir + trava da grade): com LACRADO_TXN=1 as migrations 20261231469000…510000 que existirem no disco (ou só até a nomeada: LACRADO_TXN=470000) ficam vivas DENTRO desta txn — ensaio do estado "depois" na suíte inteira sem tocar a cópia
    // (lacrado-helpers: `aplicaLacrado`, uma por vez, em ordem; as já vivas são puladas). A 470000 pega AccessExclusive em `modelos` (ALTER TABLE) até o fim da txn: rode com --no-file-parallelism. Teste que pina o md5 das funções
    // trocadas pela 469000/500000 usa `md5LacradoSucessor`/`voltaLacradoSePreciso` (lacrado-helpers).
    if (process.env.LACRADO_TXN) {
      const { aplicaLacrado, LACRADO_ORDEM } = await import("./lacrado-helpers");
      const ate = LACRADO_ORDEM.find((id) => id === process.env.LACRADO_TXN); // LACRADO_TXN=470000 corta a cadeia nessa migration (ensaio por etapa)
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaLacrado(client, ate);
    }
    // AUDITORIA GLOBAL (Deploy B): com AUDG_TXN=1 as migrations 20261231600000 … 670000 que EXISTEM no disco (audg-helpers: `AUDG_ARQUIVOS`; ausente = no-op; as com registro em `AUDG_REG` já vivas são puladas) ficam vivas
    // DENTRO desta txn, NESTA ORDEM, DEPOIS do LACRADO_TXN (o Lacrado grava `modelos` e a auditoria precisa ver o verbo dele) — ensaio do estado "depois" na suíte inteira sem tocar a cópia. NUNCA entram por padrão: a 660000
    // (CREATE INDEX CONCURRENTLY, fora de txn) e a 690000 (liga a chave do autor obrigatório: com ela, escrita crítica pela chave de serviço SEM cabeçalho recusa); `AUDG_TXN=690000` inclui até a 690000 (nomeada).
    // ⚠️ A 610000 faz ALTER TABLE em `audit_log`: AccessExclusive até o fim da txn (teste com 2ª conexão em audit_log leva 55P03 FALSO só neste gancho): um arquivo por vez, --no-file-parallelism.
    // ⚠️ A 600000 (permissão `auditoria` nas 2 funções de gatilho da Integração) tem de vir DEPOIS de qualquer reaplicação do delta 7 (20261008100000): quem a reaplica é o `prepara` do teste da Integração, DEPOIS deste gancho.
    // Por isso, com INTEGRACAO_MIG_TXN=1 o gancho NÃO aplica a 600000 e o teste que usa os dois chama `reaplica600SeFaltar(c)` (audg-helpers) depois do `prepara`.
    // Cada ida faz SET LOCAL de 3 configurações (valem para a txn inteira): o helper as normaliza ao sair. Teste que pina o md5 de `fn_audit`/`_audit_evento_secao` usa `md5AudgSucessor` (audg-helpers).
    if (process.env.AUDG_TXN) {
      const { aplicaAudg, AUDG_ORDEM } = await import("./audg-helpers");
      const ate = AUDG_ORDEM.find((id) => id === process.env.AUDG_TXN); // AUDG_TXN=620000 corta a cadeia nessa migration; AUDG_TXN=1 = o padrão do gancho
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaAudg(client, ate, { pular600: process.env.INTEGRACAO_MIG_TXN === "1" });
    }
    // SALVAR A EXPLOSÃO ENVIADA REFAZ A BAIXA (Deploy B, migration 20261231700000): com BXE_TXN=1 ficam vivas DENTRO desta txn, nesta ordem (a do deploy), a Auditoria até a 620000, o loss até a 440000 e a 700000 (que EXIGE a
    // Auditoria e redefine, por cima da 420000, 5 funções da Explosão) — ensaio do estado "depois" na suíte inteira sem tocar a cópia (bxe-helpers: `aplicaBxe`; o que já está vivo é pulado; sem o arquivo no disco = só as dependências).
    // ⚠️ A Auditoria (610000) faz ALTER TABLE em `audit_log`: AccessExclusive até o fim da txn (2ª conexão que escreve em tabela auditada leva 55P03/40P01 FALSOS só neste gancho): um arquivo por vez. `BXE_VERMELHO=1` deixa a 700000 de fora.
    if (process.env.BXE_TXN === "1") {
      const { aplicaBxe } = await import("./bxe-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaBxe(client);
    }
    // MURAL em Estilo & Engenharia (migrations 20261231940000 / 950000 / 960000): com MURAL_TXN=1 as que EXISTEM no disco ficam vivas DENTRO desta txn, nesta ordem (mural-helpers: `aplicaMural`; ausente = no-op; já viva = pula);
    // `MURAL_TXN=940000` corta a cadeia nessa migration (ensaio por etapa). Entra DEPOIS dos outros ganchos (o card criado pela vaga do Mural usa a Auditoria e o Lacrado). Cada ida faz `SET LOCAL` de lock_timeout/transaction_timeout
    // (valem para a txn inteira): o helper as normaliza ao sair. ⚠️ A ida cria tabela com FK em `tenants`/`colecoes`/`colecao_subcolecoes`/`artigos` (ShareRowExclusive ate o fim da txn): teste com 2a conexao nelas leva 55P03 FALSO
    // so neste gancho: um arquivo por vez, --no-file-parallelism. O teste de corrida do Mural pula neste modo.
    if (process.env.MURAL_TXN) {
      const { aplicaMural, MURAL_ORDEM } = await import("./mural-helpers");
      const ate = MURAL_ORDEM.find((id) => id === process.env.MURAL_TXN); // MURAL_TXN=940000 corta a cadeia nessa migration; MURAL_TXN=1 = todas
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaMural(client, ate);
    }
    // PÓS-F (plano Exportar SLA/tecido/requisito): com POSF_TXN=1 as migrations 20261231999940 (requisito de kanban `ajustes_prova_resolvidos`: redefine `_avaliar_condicoes_kanban_core` e `_corvo_mapa_permissao`
    // por cima da 999600 + 3 gatilhos de fila em `modelo_prova_comentarios`) e, depois dela, a 999950 (SLA), as que EXISTEM no disco (posf-helpers: `POSF_FILA`; ausente = no-op; já viva na cópia = pula) ficam vivas DENTRO desta
    // txn, NESTA ORDEM, DEPOIS de todos os outros ganchos — ensaio do estado "depois" na suíte inteira SEM tocar a cópia (ela é a prévia 5190). Todo teste deste plano e todo anti-drift que compara o TS com a função viva roda com POSF_TXN=1.
    // ⚠️ A ida cria gatilho: SHARE ROW EXCLUSIVE em `modelo_prova_comentarios` até o fim da txn (2ª conexão que escreva nela leva 55P03 FALSO só neste gancho): um arquivo por vez, --no-file-parallelism. O `_down_drop` (ACCESS EXCLUSIVE) só
    // roda no teste dele, por último. Quem desfaz a 999600 (ou algo abaixo) desfaz a 999940 ANTES: `dropObrigSePreciso` → `voltaPosfSePreciso`. A ida faz SET LOCAL de lock_timeout (vale para a txn inteira): o helper o normaliza ao sair.
    if (process.env.POSF_TXN === "1") {
      const { aplicaPosf } = await import("./posf-helpers");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await aplicaPosf(client);
    }
    await fn(client);
  } finally {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    await client.end();
  }
}

/** Define o contexto JWT (auth.uid()) para as RPCs/RLS. Transaction-local. */
export async function comoUsuario(c: Client, userId: string = USER_TESTE): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  // Determinístico: fixa o tenant ativo do usuário-dono em TENANT_TESTE DENTRO da
  // transação (revertida no ROLLBACK). Sem isso, se o super_admin trocar de loja no
  // app (setActiveTenant muda users.tenant_id), os testes acoplados a TENANT_TESTE
  // quebrariam — exatamente o que aconteceu quando o dono passou a ver outra loja.
  // Não toca o estado real (txn revertida).
  if (userId === USER_TESTE) {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [TENANT_TESTE, USER_TESTE]);
  }
}

/** Sem usuário autenticado (auth.uid() nulo). */
export async function semUsuario(c: Client): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
}

/** Atalho: primeira linha de uma query. */
export async function um<T = any>(c: Client, sql: string, params: any[] = []): Promise<T> {
  const { rows } = await c.query(sql, params);
  return rows[0] as T;
}

/**
 * Roda `fn` SEM JWT (como migration/manutenção) e devolve os claims de antes. Reforço de segurança S1 (MOD-1, P-233 A):
 * com JWT, só o super admin muda `tenant_config.modules` (o gatilho devolve o valor de antes, sem erro) — teste que
 * liga/desliga módulo DENTRO da txn usa isto. Só para escrita de PREPARAÇÃO feita como `postgres` (sem SET ROLE).
 */
export async function semJwt<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  const ant = (await um<{ v: string | null }>(c, "SELECT current_setting('request.jwt.claims', true) AS v")).v ?? "";
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  try {
    return await fn();
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [ant]);
  }
}
