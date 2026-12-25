// [camada C4] RPCs FALSAS da Explosão, em memória, sobre as linhas do FAKE: espelham o que o banco faz de relevante para o
// R-02 — cada RPC é UMA transação que sobe o `rev` do cad (1 bump), confere `_rev_base` (P0409 se diferente), e o banco
// NORMALIZA o que grava (numeric(10,2), integer). Cada RPC pode ser SEGURADA (gate) ou falhar.
// loss-geral T5: o SERVIDOR NOVO distingue vazio de 0 — `quantidade_separar`/`quantidade_enviar` `null` grava NULL (ninguém conferiu) e 0 grava 0
// (o servidor antigo transformava null em 0; o site novo só roda com o banco novo, Task 6).
// `salvar_explosao` (RPC ÚNICA, usada pelo SALVAR da tela): grava as 3 seções numa transação e devolve { cad_id, rev, deficit }; com
// `_enviar:true` também simula a baixa do corte (marca `enviado_corte` e devolve `CTL.deficit`). As 3 estreitas
// (`salvar_explosao_metragem` / `_aviamento_separar` / `_etiqueta_enviar`) seguem aqui só por compat (a tela não as chama mais).
// `enviar_explosao_pcp` (Deploy E, Task 9: a porta do BOTÃO Enviar/Reenviar para PCP, 5 argumentos e SEM `_enviar`): o banco a roda como `salvar_explosao(…, true)`; aqui também — com `_enviar:true` INTERNO —, mas a chamada
// é REGISTRADA com o nome real e o payload como veio (sem `_enviar`), e `CTL.gates` / `CTL.falhas` são por NOME (o teste do botão usa a chave `enviar_explosao_pcp`).
// `avaliar_condicoes_kanban` (a pré-checagem dos campos obrigatórios do envio): só é servida aqui quando o teste pede (`CTL.cond` ≠ null); sem isso cai no genérico (`{data:null}` = "não sei", a tela não bloqueia).
import { FAKE } from "./fake-supabase";

export const CTL = {
  gates: {} as Record<string, { promessa: Promise<void>; soltar: () => void } | null>,
  falhas: {} as Record<string, { code?: string; message: string; details?: string } | null>, // `details` = o DETAIL do RAISE (o PostgREST o devolve em `details`)
  /** O que a baixa do corte devolve em `deficit` quando `salvar_explosao` roda com `_enviar:true` (padrão: sem falta). */
  deficit: [] as Array<{ variante: string; deficit: number }>,
  /** O mapa que `avaliar_condicoes_kanban` devolve (id do card → condições). `null` = não serve a RPC (o genérico devolve `{data:null}`). */
  cond: null as Record<string, Record<string, boolean>> | null,
};
export function segurarRpc(nome: string) {
  let soltar!: () => void;
  const promessa = new Promise<void>((r) => { soltar = r; });
  CTL.gates[nome] = { promessa, soltar };
  return () => { CTL.gates[nome] = null; soltar(); };
}
export function resetCtl() { CTL.gates = {}; CTL.falhas = {}; CTL.deficit = []; CTL.cond = null; }

/** numeric(10,2) do Postgres: meio para cima na notação decimal. */
export const numeric2 = (n: number) => Number(`${Math.round(Number(`${n}e2`))}e-2`);

export async function rpcExplosao(nome: string, nomeArgs: any): Promise<{ data: any; error: any }> {
  // A pré-checagem dos obrigatórios do envio: lê as condições do card (segurável e com falha como as outras RPCs; sem `CTL.cond` e sem gate/falha, é o genérico).
  if (nome === "avaliar_condicoes_kanban" && (CTL.cond || CTL.gates[nome] || CTL.falhas[nome])) {
    FAKE.chamadas.push({ tabela: `rpc:${nome}`, op: "rpc", filtros: [], payload: nomeArgs });
    const gc = CTL.gates[nome];
    if (gc) await gc.promessa;
    const fc = CTL.falhas[nome];
    if (fc) return { data: null, error: fc };
    return { data: CTL.cond ? JSON.parse(JSON.stringify(CTL.cond)) : null, error: null };
  }
  const ehEnvioPcp = nome === "enviar_explosao_pcp";
  if (!ehEnvioPcp && !/^salvar_explosao(_|$)/.test(nome)) return FAKE.supabase.rpc(nome, nomeArgs);
  FAKE.chamadas.push({ tabela: `rpc:${nome}`, op: "rpc", filtros: [], payload: nomeArgs });
  // O banco roda o envio como `salvar_explosao` com `_enviar:true`: de agora em diante `nome`/`args` são os da RPC LÓGICA (a registrada acima e as chaves de `CTL` seguem o nome REAL).
  const nomeReal = nome;
  const g = CTL.gates[nomeReal];
  if (g) await g.promessa;
  const f = CTL.falhas[nomeReal];
  if (f) return { data: null, error: f };
  const args = ehEnvioPcp ? { ...nomeArgs, _enviar: true } : nomeArgs;
  if (ehEnvioPcp) nome = "salvar_explosao";
  const cad = (FAKE.linhas.cad ?? []).find((c) => c.id === args._cad_id);
  if (!cad) return { data: null, error: { message: "cad inexistente" } };
  if (args._rev_base != null && args._rev_base !== cad.rev) {
    return { data: null, error: { code: "P0409", message: "conflito_versao: cad" } };
  }
  const gravaMetragem = (itens: any[]) => {
    for (const item of itens) {
      for (const t of FAKE.linhas.cad_tecidos ?? []) {
        const v = (t.cad_tecido_variantes ?? []).find((x: any) => x.id === item.id);
        if (v) { v.metragem_enviada = numeric2(Number(item.metragem_enviada)); v.quantidade_folhas = Math.round(Number(item.quantidade_folhas)); }
      }
    }
  };
  const gravaAviamento = (linhas: any[]) => {
    for (const l of linhas) {
      const r = (FAKE.linhas.cad_aviamentos ?? []).find((x) => x.cad_id === cad.id && x.aviamento_id === l.aviamento_id && (x.variante_aviamento_id ?? null) === (l.variante_aviamento_id ?? null));
      if (r) r.quantidade_separar = l.quantidade_separar == null ? null : numeric2(Number(l.quantidade_separar)); // linha do BOM sem cad_aviamentos: CONTINUE
    }
  };
  const gravaEtiqueta = (linhas: any[]) => {
    for (const l of linhas) {
      const r = (FAKE.linhas.cad_etiquetas ?? []).find((x) => x.id === l.id);
      if (r) r.quantidade_enviar = l.quantidade_enviar == null ? null : numeric2(Number(l.quantidade_enviar));
    }
  };
  let deficit: typeof CTL.deficit = [];
  if (nome === "salvar_explosao") {
    // RPC única: as 3 seções na MESMA transação (lista ausente/vazia = no-op da seção); `_enviar` baixa o corte na mesma txn.
    gravaMetragem((args._variantes as any[]) ?? []);
    gravaAviamento((args._aviamentos as any[]) ?? []);
    gravaEtiqueta((args._etiquetas as any[]) ?? []);
    if (args._enviar) { cad.enviado_corte = true; deficit = CTL.deficit; }
  } else if (nome === "salvar_explosao_metragem") gravaMetragem(args._variantes as any[]);
  else if (nome === "salvar_explosao_aviamento_separar") gravaAviamento(args._linhas as any[]);
  else if (nome === "salvar_explosao_etiqueta_enviar") gravaEtiqueta(args._linhas as any[]);
  cad.rev += 1; // 1 bump por transação (Backend B2)
  // `baixa` = o que o banco novo devolve (Deploy B): `refeita` = `_enviar` true (a baixa é SEMPRE refeita); `mudou` = só calculado no cad já enviado (o fake não o calcula: a tela não o lê)
  if (nome === "salvar_explosao") return { data: { cad_id: cad.id, rev: cad.rev, deficit, baixa: { refeita: !!args._enviar, mudou: false } }, error: null };
  return { data: cad.id, error: null };
}

/**
 * Campos obrigatórios do ENVIO (Deploy E, Task 9, item D): liga a regra na loja de teste `t1` para a pré-checagem do "Enviar/Reenviar para PCP".
 * O NCM é o campo exigido, na coluna "c" do fluxo a/b/c; o card está nela (`status_desenvolvimento: "c"`, com Ordem de Criação) — salvo `colunaDoCard`.
 * `ncmPreenchido` = o que `avaliar_condicoes_kanban` devolve para o card. Lê do que o teste já montou (`FAKE.linhas.modelos[0]` = o card `m1`).
 */
export function ligarObrigatoriosNaLoja(o: { exigeEnvio?: boolean; ncmPreenchido?: boolean; colunaDoCard?: string; colunaExigida?: string } = {}) {
  const tabela = (FAKE.linhas.tenant_config ??= []);
  let linha = tabela.find((r) => r.tenant_id === "t1");
  if (!linha) { linha = { tenant_id: "t1" }; tabela.push(linha); }
  Object.assign(linha, {
    kanban_automatico: false,
    status_kanban: ["a", "b", "c"].map((k) => ({ key: k, label: k })),
    kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {},
    obrig_colunas: { proprio: { ncm_preenchido: o.colunaExigida ?? "c" }, comprado: {} },
    obrig_exige_envio: o.exigeEnvio ?? true,
  });
  FAKE.linhas.tenant_config_obrig_permitidos = [{ tenant_id: "t1", campos: ["ncm_preenchido"] }];
  const card = FAKE.linhas.modelos[0];
  Object.assign(card, { status_desenvolvimento: o.colunaDoCard ?? "c", ordem_criacao_enviada: true });
  CTL.cond = { [card.id]: { ncm_preenchido: o.ncmPreenchido === true } };
}
