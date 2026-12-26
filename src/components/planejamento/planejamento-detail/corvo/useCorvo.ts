/**
 * CORVO (Fase 1, T5) — o que liga o corvo ao Sheet do Planejamento: monta o estado do card (`montarEstadoCorvo`, PURA), decide QUANDO ele fala
 * (`avancarGatilho`, PURA) e junta tudo no hook `useCorvo` (prefs por usuário, "quem pode" da RPC, janela, balão).
 *
 * O corvo só CONSOME: destinos/faltas = `destinosDoCorvo` (T1: a mesma conta do quadro), pendências do Enviar à Explosão = `pendenciasEnvioExplosao`,
 * bloqueios da Ordem/Lançar = os que o Sheet já calcula, frases = `falaDoCorvo` (T2). Nenhum requisito é recalculado aqui.
 * Campos obrigatórios (Deploy E, Task 10C): o que a loja exige vem dos destinos (`obrigFaltando`/`obrigNoLimite`, que leem `destinoDropComObrig`/`moverDiretoPermitido`/
 * `limiteDoModelo` da Task 7) e das pendências do envio com `obrigKey`; viram item "Preencher: <campo>" com a MESMA permissão, "quem pode" e trava de um item do catálogo.
 *
 * TRÊS chaves por item, que NÃO são a mesma coisa (um item de pendência as separa):
 *   • `perm`  — a chave da PERMISSÃO local (`usuarioPodeItem`);
 *   • `rpc`   — a chave que se pergunta à RPC `corvo_quem_pode` (a RPC só responde condição do catálogo AINDA pendente no servidor e as 3 pseudo-chaves
 *               `__sheet_*`: pendência calculada no rascunho (tecido, grade, REF…) vai pela pseudo-chave);
 *   • `trava` — a chave das TRAVAS do momento (`itemEditavelAgora`: `ref` e `grade_preenchida` têm trava própria);
 * e a `ItemFala.key` (única no bloco) é só a chave do React.
 *
 * QUANDO fala (D3): só em 2 momentos, nunca num re-render comum — (1) a 1ª vez que o card está pronto depois de abrir e (2) depois de um Salvar,
 * quando as condições do card terminaram de ser relidas (`plan-kanban-cond`: o Salvar a invalida ANTES de chamar `onSaved`, então o contador sobe
 * enquanto `cond` ainda é o velho — falar nessa hora diria o que já mudou). Mais a TRANSIÇÃO da REF (`refNaEtapa` false→true). A janela nunca abre sozinha.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useIsFetching, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserPref } from "@/hooks/useUiPrefs";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { normalizarOrigem } from "@/lib/origem";
import { alvoDaCondicao, type AlvoCorvo } from "@/lib/corvo/alvos";
import { destinosDoCorvo, type DestinoCorvo, type DestinosCorvo } from "@/lib/corvo/destinos";
import { PREFIXO_OBRIGATORIO, TEXTO_SEM_PERMISSAO_LACRADO, falaDoCorvo, type Conferencia, type EstadoCorvo, type FalaCorvo, type ItemFala } from "@/lib/corvo/fala";
import {
  MOTIVO_NADA_A_PREENCHER, MOTIVO_SO_VER_AQUI, SECOES_DA_FICHA, itemEditavelAgora, itemSemBypassAdmin, usuarioPodeItem, type CtxItem, type TravasSheet,
} from "@/lib/corvo/permissao";
import { MOTIVO_LACRADO_SO_LE } from "@/lib/lacrado";
import { OBRIG_ROTULO, rotuloObrigComOrigem } from "@/lib/obrigatorios/catalogo";
import { obrigDecidivel } from "@/lib/obrigatorios/gate";
import { podeFecharLacrado } from "@/lib/preco-permissao";
import { PREF_DESTINOS, PREF_SILENCIO, gravarDestinoLembrado, lerDestinoLembrado } from "@/lib/corvo/prefs";
import { TEXTO_LANCAR_CQ, TEXTO_LANCAR_DATA, TEXTO_LANCAR_MO, TEXTO_LANCAR_MO_REABRE } from "@/lib/lancar";
import type { FichaKanban } from "../ficha/useFichaKanban";
import type { PendenciaEnvio } from "../ficha/envio-explosao";
import type { SecaoSheetKey } from "../ficha/selos-secoes";

// ───────────────────────────────────────────── estado (PURO) ─────────────────────────────────────────────

export type EntradaEstadoCorvo = {
  isEdit: boolean;
  enviada: boolean;
  lancado: boolean;
  /** `regrasComErro` (a config da loja OU as condições do card falharam ao carregar): omitido = sem erro. */
  kanban: Pick<FichaKanban, "kanbanCfg" | "cond" | "condProntas" | "modeloKanban" | "statusEfetivo" | "derivacao" | "refNaEtapa" | "transicoes">
    // Campos obrigatórios (Task 10C): obrigatórios no tipo, para quem monta a entrada não esquecer (sem eles o corvo não sabe se pode dizer "Pronto!")
    & Pick<FichaKanban, "statusPlanejamento" | "obrig" | "obrigPronto" | "obrigErro">
    & Partial<Pick<FichaKanban, "regrasComErro">>;
  isComprado: boolean;
  /** O destino lembrado (já lido das prefs); só vale se ainda for um destino da lista (`destinos.seguir` ∪ `destinos.manuais`). */
  destinoLembrado: string | null;
  pendenciasEnvio: PendenciaEnvio[];
  enviarBloqueios: string[];
  lancarBloqueios: string[];
  mostraEnviarExplosao: boolean;
  canEdit: (pagina: string) => boolean;
  /** O `canView` REAL do `useAuth` (a "porta" do Sheet e o Lançar têm perna de VER). */
  canView: (pagina: string) => boolean;
  /** A loja tem o módulo OTB (a Coleção sem OTB é texto livre, só do Planejamento). */
  otb: boolean;
  travas: TravasSheet;
  /** Resposta da RPC `corvo_quem_pode`: chave → nomes (≤ 3). Chave ausente = 0 nomes. */
  quemPode: Record<string, string[]>;
  /**
   * As chaves da RPC que a consulta JÁ respondeu (a lista vazia de uma delas é vazio de verdade). Item sem permissão cuja chave NÃO está aqui ainda não sabe quem pode
   * (a consulta carrega, é nova, ou falhou): sai marcado `quemPodeIncerto` e a frase não manda pedir a um administrador. Omitido = todas respondidas.
   */
  quemPodeRespondidas?: readonly string[];
  silenciado: boolean;
  refJaGravada: boolean;
  contadorAnterior: number | null;
  /** A seção existe NESTE card (`vis` do Sheet)? Alvo numa seção escondida vira texto (nada para voar). Omitido = todas visíveis. */
  secaoVisivel?: (secao: SecaoSheetKey) => boolean;
  /** O produto está lacrado: a pendência da Ordem aponta para a célula do Lacrado (o Status vira uma caixa de leitura, sem controle). */
  lacrado?: boolean;
  /** `refNaEtapa` foi de false para true NESTE render (a transição é do hook, não do estado). */
  refNaHora?: boolean;
  /** A pessoa VÊ o Desenvolvimento (a ficha existe para ela)? Omitido = vê. Sem a ficha, os itens que moram nela saem "sem permissão" e a lista da Explosão não é conhecida. */
  fichaVisivel?: boolean;
  /** De onde vem a lista do "Para enviar à Explosão" e se ela é confiável (`fonteExplosaoDe`). Omitido = `pronta`. */
  fonteExplosao?: FonteExplosao;
  /** O texto da pendência "Grade cor × tamanho indisponível" (módulo da loja desligado): a tela só INFORMA, não há o que preencher. */
  gradeIndisponivel?: string;
};

// ───────────────────────────────────────────── o que o corvo sabe (PURO) ─────────────────────────────────────────────

/** De onde vem a lista do "Para enviar à Explosão" (a lista vazia só vale como "nada falta" quando a fonte chegou). */
export type FonteExplosao = "nao_se_aplica" | "pronta" | "conferindo" | "falhou" | "sem_acesso";

/**
 * A fonte da lista da Explosão. `nao_se_aplica` = o passo não existe agora (sem Ordem enviada, já enviado, ou a etapa do card ainda não libera o envio): lista
 * vazia é a verdade. `sem_acesso` = a etapa libera o envio mas a pessoa NÃO vê o Desenvolvimento: a lista nunca existe para ela (nada se deduz de lista vazia).
 * `conferindo`/`falhou` = a ficha, a grade do comprado ou os requisitos ainda carregam / deram erro.
 */
export function fonteExplosaoDe(i: {
  enviada: boolean; enviadoCad: boolean; fichaVisivel: boolean; gateOk: boolean; gateCarregando: boolean; listaCalculada: boolean; falhou: boolean;
}): FonteExplosao {
  if (!i.enviada || i.enviadoCad) return "nao_se_aplica";
  if (i.gateCarregando) return "conferindo";
  if (!i.gateOk) return "nao_se_aplica";
  if (!i.fichaVisivel) return "sem_acesso";
  if (i.falhou) return "falhou";
  return i.listaCalculada ? "pronta" : "conferindo";
}

/**
 * O corvo sabe o que diz? Só no QUADRO as condições do card existem (a consulta é desligada antes da Ordem e depois do Lançar: `condProntas` é falso por
 * desenho, não é "carregando"). Erro vence carregando; carregando vence "sem acesso".
 */
export function conferenciaDoCorvo(i: {
  fase: EstadoCorvo["fase"]; condProntas: boolean; regrasComErro: boolean; fonteExplosao: FonteExplosao;
  /** Campos obrigatórios (Task 10C): a config da loja chegou (`useFichaKanban.obrigPronto`) / deu erro (`obrigErro`). */
  obrigPronto: boolean; obrigErro: boolean;
}): Conferencia {
  if (i.fase !== "kanban") return "ok";
  // É o CONTRÁRIO da regra das outras telas (que não bloqueiam sem a config e deixam o banco decidir): o corvo não decide nada, então sem saber ele DIZ que está
  // conferindo (ou que não conseguiu), nunca "Pronto!" nem "nada falta".
  if (i.regrasComErro || i.obrigErro || i.fonteExplosao === "falhou") return "falhou";
  if (!i.condProntas || !i.obrigPronto || i.fonteExplosao === "conferindo") return "conferindo";
  if (i.fonteExplosao === "sem_acesso") return "parcial";
  return "ok";
}

/**
 * O corvo está na tela? Card existente e semeado (§5.5: a permissão é por ITEM, não pelo card). Quem VÊ o Desenvolvimento espera a ficha carregar — ou falhar
 * (aí o corvo fica e diz que não conseguiu conferir); quem NÃO vê não espera: a ficha nunca carrega para essa pessoa.
 */
export function corvoAtivoDe(i: { isEdit: boolean; modeloId: string | null; semeado: boolean; fichaVisivel: boolean; fichaCarregada: boolean; fichaFalhou: boolean }): boolean {
  if (!i.isEdit || !i.modeloId || !i.semeado) return false;
  return !i.fichaVisivel || i.fichaCarregada || i.fichaFalhou;
}

export function faseDoCard(i: Pick<EntradaEstadoCorvo, "enviada" | "lancado">): EstadoCorvo["fase"] {
  return !i.enviada ? "fora_kanban" : i.lancado ? "lancado" : "kanban";
}

/** Os destinos do card (a mesma conta do quadro, T1). Só com o card NO kanban e as condições carregadas; senão `null`. */
export function destinosDoCard(i: Pick<EntradaEstadoCorvo, "enviada" | "lancado" | "kanban">): DestinosCorvo | null {
  if (faseDoCard(i) !== "kanban" || !i.kanban.condProntas) return null;
  const k = i.kanban;
  // a MESMA leitura do "Mover para…" do Sheet (`modeloMover`/`obrigMover`): o card com o status do Planejamento e a config só quando pronta e sem erro (senão vazia = a lista de hoje, e o corvo diz "conferindo")
  const modelo = { ...k.modeloKanban, status_planejamento: k.statusPlanejamento };
  const obrig = obrigDecidivel({ cfg: k.obrig, pronto: k.obrigPronto, erro: k.obrigErro });
  return destinosDoCorvo({ modelo, cfg: k.kanbanCfg, cond: k.cond, statusEfetivo: k.statusEfetivo, transicoes: k.transicoes, obrig });
}

/** As chaves de destino que valem hoje (para validar o que foi lembrado). */
export function chavesDeDestino(d: DestinosCorvo | null): string[] {
  return d ? [...d.seguir, ...d.manuais].map((x) => x.key) : [];
}

/** O destino em jogo: o lembrado (se ainda vale) ou o único de `seguir`; senão `null` (o corvo pergunta). */
export function destinoEscolhidoDe(d: DestinosCorvo | null, lembrado: string | null): string | null {
  if (!d) return null;
  if (lembrado && chavesDeDestino(d).includes(lembrado)) return lembrado;
  return d.seguir.length === 1 ? d.seguir[0].key : null;
}

type ChavesItem = {
  perm: string; rpc: string; trava: string; unica: string;
  /** A pendência da Ordem com o produto LACRADO: a permissão é a do botão Reabrir (`podeFecharLacrado`), fora do mapa de condições e da RPC. */
  lacrado?: boolean;
  /** Pendência só informativa (a tela não deixa preencher nada): nunca "você pode preencher". */
  informativa?: boolean;
};

/** Pendência do Enviar à Explosão → as chaves do item (pseudo-chaves da T0; tecido/grade usam a chave do catálogo na PERMISSÃO/TRAVA para valer o custo fechado e o lacre). */
function chavesDaPendencia(p: PendenciaEnvio, indice: number, gradeCompartilhada: boolean): ChavesItem {
  const unica = (k: string) => `explosao:${indice}:${k}`;
  switch (p.secao) {
    case "codigos": // a REF: permissão do Desenvolvimento, trava própria (`ref`: Reprovado/Integração)
      return { perm: "__sheet_dev", rpc: "__sheet_dev", trava: "ref", unica: unica("ref") };
    case "info": // Nome / Estilista / Categoria: campos compartilhados (Planejamento OU Desenvolvimento)
      return { perm: "__sheet_compartilhado", rpc: "__sheet_compartilhado", trava: "__sheet_compartilhado", unica: unica("__sheet_compartilhado") };
    case "tecidos":
      return { perm: "tecido_com_variante", rpc: "__sheet_dev", trava: "tecido_com_variante", unica: unica("tecido_com_variante") };
    case "grade":
    case "grade_revenda": // a grade do comprado-revenda é compartilhada; interno e importado, só do Desenvolvimento
      return { perm: "grade_preenchida", rpc: gradeCompartilhada ? "__sheet_compartilhado" : "__sheet_dev", trava: "grade_preenchida", unica: unica("grade_preenchida") };
    default: // `desenvolvimento` (Data Desenho Técnico, piloteiro) e o que não tem seção
      return { perm: "__sheet_dev", rpc: "__sheet_dev", trava: "__sheet_dev", unica: unica("__sheet_dev") };
  }
}

/** Texto do bloqueio do Lançar → a chave do catálogo (T0). Texto que não conhece cai em `lancado` (o botão). */
function chaveDoLancar(texto: string): string {
  switch (texto) {
    case TEXTO_LANCAR_CQ: return "cq_liberado";
    case TEXTO_LANCAR_MO:
    case TEXTO_LANCAR_MO_REABRE: return "servico_aprovado";
    case TEXTO_LANCAR_DATA: return "data_lancamento_real_preenchida";
    default: return "lancado";
  }
}

/** Condição do catálogo cujo RÓTULO é este texto (os requisitos que a loja soma ao Enviar à Explosão chegam só com o rótulo, sem seção). */
function chaveDoRotulo(rotulo: string): string | null {
  for (const c of CONDICAO_BY_KEY.values()) if (c.label === rotulo) return c.key;
  return null;
}

type Montado = { estado: EstadoCorvo; chavesRpc: string[] };

/** Alvo numa seção que NÃO existe neste card vira texto: não há para onde voar (a janela mostra só o nome e a frase). */
function degradar(alvo: AlvoCorvo, secaoVisivel: ((s: SecaoSheetKey) => boolean) | undefined): AlvoCorvo {
  if (alvo.tipo === "campo" || alvo.tipo === "secao" || alvo.tipo === "botao") {
    if (alvo.secao != null && secaoVisivel && !secaoVisivel(alvo.secao)) return { tipo: "texto" };
  }
  return alvo;
}

function construir(i: EntradaEstadoCorvo): Montado {
  const fase = faseDoCard(i);
  const ctx: CtxItem = { origem: i.kanban.modeloKanban.origem, otb: i.otb };
  const gradeCompartilhada = normalizarOrigem(i.kanban.modeloKanban.origem) === "revenda";
  const chavesRpc: string[] = [];

  const semFicha = i.fichaVisivel === false;
  const item = (c: ChavesItem, label: string, alvoBruto: AlvoCorvo): ItemFala => {
    const alvo = degradar(alvoBruto, i.secaoVisivel);
    // a tela só informa: não há campo para preencher (nem quem pergunte à RPC)
    if (c.informativa) return { key: c.unica, label, alvo, situacao: "travado", motivo: MOTIVO_NADA_A_PREENCHER, quemPode: [] };
    // Reabrir o lacrado: a regra do botão (a chave `fechar_lacrado`, que o administrador da loja NÃO tem sozinho; depois, poder editar o Planejamento).
    // Fora do mapa de condições e da RPC (a consulta de "quem pode" não conhece essa chave): a frase fala em administrador do sistema, nunca em nomes.
    if (c.lacrado) {
      if (!podeFecharLacrado(i.canEdit)) return { key: c.unica, label, alvo, situacao: "sem_permissao", motivo: null, quemPode: [], frasePermissao: TEXTO_SEM_PERMISSAO_LACRADO };
      if (!usuarioPodeItem(c.perm, i.canEdit, i.canView, ctx)) return { key: c.unica, label, alvo, situacao: "travado", motivo: MOTIVO_LACRADO_SO_LE, quemPode: [] };
    }
    // Sem a ficha (quem não vê o Desenvolvimento) o item que MORA nela não é dessa pessoa, mesmo que a permissão diga que sim.
    const moraNaFicha = semFicha && (alvoBruto.tipo === "campo" || alvoBruto.tipo === "secao" || alvoBruto.tipo === "botao") && alvoBruto.secao != null && SECOES_DA_FICHA.has(alvoBruto.secao);
    const pode = !moraNaFicha && (c.lacrado || usuarioPodeItem(c.perm, i.canEdit, i.canView, ctx));
    if (!pode) {
      if (!chavesRpc.includes(c.rpc)) chavesRpc.push(c.rpc);
      const semResposta = i.quemPodeRespondidas !== undefined && !i.quemPodeRespondidas.includes(c.rpc);
      return {
        key: c.unica, label, alvo, situacao: "sem_permissao", motivo: null, quemPode: i.quemPode[c.rpc] ?? [], semAdminDaLoja: itemSemBypassAdmin(c.perm, ctx),
        ...(semResposta ? { quemPodeIncerto: true } : {}),
      };
    }
    const ed = itemEditavelAgora(c.trava, i.travas, ctx);
    if (ed.editavel) return { key: c.unica, label, alvo, situacao: "pode", motivo: null, quemPode: [] };
    // travado: a trava com motivo da tela; sem motivo (Sheet só-leitura para quem tem a permissão da chave) a frase própria, nunca "sem permissão"
    return { key: c.unica, label, alvo, situacao: "travado", motivo: ed.motivo ?? MOTIVO_SO_VER_AQUI, quemPode: [] };
  };
  const doCatalogo = (bloco: string, indice: number, key: string): ItemFala =>
    item({ perm: key, rpc: key, trava: key, unica: `${bloco}:${indice}:${key}` }, CONDICAO_BY_KEY.get(key)?.label ?? key, alvoDaCondicao(key, { comprado: i.isComprado }));

  const destinos = destinosDoCard(i);
  const destinoEscolhido = destinoEscolhidoDe(destinos, i.destinoLembrado);
  const emJogo: DestinoCorvo | null = destinos
    ? [...destinos.seguir, ...destinos.manuais].find((d) => d.key === destinoEscolhido) ?? destinos.seguir[0] ?? null
    : null;

  // Campo obrigatório da loja (Task 10C): "Preencher: <campo>", com a MESMA permissão, "quem pode" e trava de um item do catálogo (o campo travado — custo fechado, Lacrado,
  // Integração — mostra o motivo que já existe). `fornecedor_definido` tem alvo `texto` (o fornecedor do produto interno vem do cadastro do Tecido 1): item sem voo.
  const doObrigatorio = (bloco: string, indice: number, key: string): ItemFala => ({
    ...item(
      { perm: key, rpc: key, trava: key, unica: `${bloco}:${indice}:${key}` },
      PREFIXO_OBRIGATORIO + (OBRIG_ROTULO.has(key) ? rotuloObrigComOrigem(key, i.isComprado) : (CONDICAO_BY_KEY.get(key)?.label ?? key)),
      alvoDaCondicao(key, { comprado: i.isComprado }),
    ),
    obrigatorio: true,
  });
  // os obrigatórios primeiro; os requisitos do kanban que faltam depois, e uma chave nunca aparece duas vezes
  const obrigDoDestino = emJogo?.obrigFaltando ?? [];
  const itensDestino = emJogo
    ? [
      ...obrigDoDestino.map((k, n) => doObrigatorio("destino", n, k)),
      ...emJogo.faltando.filter((k) => !obrigDoDestino.includes(k)).map((k, n) => doCatalogo("destino", obrigDoDestino.length + n, k)),
    ]
    : [];
  // R4(b): o card parado onde um campo obrigatório o segura e SEM destino em jogo (o teto é a última coluna, ou adiante só há colunas manuais) — o bloco "Para sair desta etapa"
  const sairDaEtapa = fase === "kanban" && destinos && !emJogo ? destinos.obrigNoLimite.map((k, n) => doObrigatorio("sair", n, k)) : [];
  // pendências do envio que são campo obrigatório (`obrigKey`, Task 9): viram item de obrigatório; outra pendência da MESMA chave (pelo rótulo da condição) sai do bloco
  const chavesObrigEnvio = new Set(i.pendenciasEnvio.flatMap((p) => (p.obrigKey !== undefined ? [p.obrigKey] : [])));
  const explosao = fase === "kanban" && i.mostraEnviarExplosao
    ? i.pendenciasEnvio.flatMap((p, n): ItemFala[] => {
      if (p.obrigKey !== undefined) return [doObrigatorio("explosao", n, p.obrigKey)];
      const doRotulo = p.secao == null ? chaveDoRotulo(p.label) : null; // requisito que a loja somou: a PERMISSÃO é a da própria condição
      const informativa = i.gradeIndisponivel !== undefined && p.label === i.gradeIndisponivel;
      const c: ChavesItem = informativa
        ? { perm: "__sheet_dev", rpc: "__sheet_dev", trava: "__sheet_dev", unica: `explosao:${n}:informativa`, informativa: true }
        : doRotulo
          ? { perm: doRotulo, rpc: doRotulo, trava: doRotulo, unica: `explosao:${n}:${doRotulo}` }
          : chavesDaPendencia(p, n, gradeCompartilhada);
      // a MESMA chave já está no bloco como campo obrigatório (a pendência de tecido/grade tem seção e rótulo próprio, o requisito somado só o rótulo da condição): fica só o item de obrigatório
      if (!informativa && chavesObrigEnvio.has(c.perm)) return [];
      // A REF tem o PRÓPRIO campo marcado (`data-corvo-alvo="ref"`); as demais pendências levam à SEÇÃO (o voo vai ao título dela); sem seção = só texto.
      const alvo: AlvoCorvo = p.secao === "codigos" ? { tipo: "campo", secao: "codigos", alvo: "ref" }
        : p.secao != null ? { tipo: "secao", secao: p.secao, alvo: "" } : { tipo: "texto" };
      return [item(c, p.label, alvo)];
    })
    : [];
  const alvoOrdem: AlvoCorvo = i.lacrado
    ? { tipo: "campo", secao: "info", alvo: "lacrado" } // o Status é uma caixa de leitura: quem destrava é o botão Reabrir da célula do Lacrado
    : { tipo: "campo", secao: "info", alvo: "status_planejamento" };
  const ordem = fase === "fora_kanban"
    ? i.enviarBloqueios.map((texto, n) => item({ perm: "__sheet_plan", rpc: "__sheet_plan", trava: "__sheet_plan", unica: `ordem:${n}`, lacrado: !!i.lacrado }, texto, alvoOrdem))
    : [];
  const lancar = fase !== "lancado"
    ? i.lancarBloqueios.map((texto, n) => {
      const k = chaveDoLancar(texto);
      return item({ perm: k, rpc: k, trava: k, unica: `lancar:${n}:${k}` }, texto, alvoDaCondicao(k, { comprado: i.isComprado }));
    })
    : [];

  const estado: EstadoCorvo = {
    fase,
    destinos,
    destinoEscolhido,
    itensDestino,
    acaoDestino: emJogo?.acao ?? null,
    explosao,
    ordem,
    lancar,
    sairDaEtapa,
    silenciado: i.silenciado,
    refNaHora: !!i.refNaHora && !i.refJaGravada,
    contadorAnterior: i.contadorAnterior,
    conferencia: conferenciaDoCorvo({
      fase, condProntas: i.kanban.condProntas, regrasComErro: !!i.kanban.regrasComErro, fonteExplosao: i.fonteExplosao ?? "pronta",
      obrigPronto: i.kanban.obrigPronto, obrigErro: i.kanban.obrigErro,
    }),
  };
  return { estado, chavesRpc };
}

/** O estado do corvo para este card (PURO: testável sem o hook). */
export function montarEstadoCorvo(i: EntradaEstadoCorvo): EstadoCorvo {
  return construir(i).estado;
}

/** As chaves que valem uma pergunta à RPC `corvo_quem_pode`: só as dos itens SEM permissão (sem nenhum, a RPC nem é chamada). */
export function chavesQuemPode(i: EntradaEstadoCorvo): string[] {
  return construir({ ...i, quemPode: {} }).chavesRpc;
}

/** A transição da REF: `refNaEtapa` foi de false para true e a REF ainda não foi escrita. Abrir um card que JÁ está na etapa da REF não avisa (`anterior` = null/true). */
export function refChegouAgora(anterior: boolean | null, atual: boolean, refJaGravada: boolean): boolean {
  return anterior === false && atual && !refJaGravada;
}

// ───────────────────────────────────────────── quando fala (PURO) ─────────────────────────────────────────────

/** Sem ver a releitura depois de um Salvar, espera isto antes de falar (a releitura pode ter acabado antes do render que viu o Salvar). */
export const ASSENTAR_MS = 1000;
/** Vendo a releitura terminar, espera isto SEM nova leitura antes de falar (o card, a ficha e as condições são relidos em sequência, não juntos). */
export const ASSENTAR_APOS_LEITURA_MS = 400;

export type EstadoGatilho = {
  modeloId: string | null;
  /** Já falou ao abrir (1ª vez pronto). */
  abriu: boolean;
  /** O último `salvouEm` visto. */
  salvouVisto: number;
  /** Um Salvar espera a releitura terminar e assentar. */
  pendente: boolean;
  /** Durante essa espera a releitura apareceu (`buscando` ou `relendo`). */
  viuBusca: boolean;
};
export type EntradaGatilho = {
  modeloId: string | null;
  /** O card está pronto para falar: semeado, ficha carregada e (no kanban) as condições e a lista da Explosão resolvidas. */
  pronto: boolean;
  salvouEm: number;
  /** As condições do card estão sendo (re)lidas. */
  buscando: boolean;
  /** O card ou a ficha (tecidos, aviamentos, grade) estão sendo (re)lidos. Só segura a fala de DEPOIS do Salvar; ao abrir não conta. */
  relendo?: boolean;
  /** O relógio de espera (`esperarMs` do passo anterior) disparou. */
  assentou: boolean;
};
export type SaidaGatilho = { prox: EstadoGatilho; falar: boolean; esperarMs: number | null };

export const GATILHO_INICIAL: EstadoGatilho = { modeloId: null, abriu: false, salvouVisto: 0, pendente: false, viuBusca: false };

/**
 * Decide, a cada passo, se o corvo fala AGORA. Fala (1) na 1ª vez em que o card está pronto e as condições não estão sendo relidas (abrir) e (2) quando um
 * Salvar (`salvouEm` mudou) teve TUDO relido (condições, card e ficha) e assentou: depois de `ASSENTAR_APOS_LEITURA_MS` sem nova leitura — ou, sem ter
 * visto leitura nenhuma, depois de `ASSENTAR_MS`. Uma leitura nova no meio da espera a reinicia (o hook troca o relógio). Re-render comum = não fala.
 */
export function avancarGatilho(anterior: EstadoGatilho, i: EntradaGatilho): SaidaGatilho {
  const s: EstadoGatilho = anterior.modeloId !== i.modeloId ? { ...GATILHO_INICIAL, modeloId: i.modeloId, salvouVisto: i.salvouEm } : anterior;
  let { abriu, pendente, viuBusca } = s;
  const lendo = i.buscando || !!i.relendo;
  if (i.salvouEm !== s.salvouVisto) { pendente = true; viuBusca = lendo; }
  else if (pendente && lendo) viuBusca = true;

  let falar = false;
  let esperarMs: number | null = null;
  if (!abriu && i.pronto && !i.buscando) { abriu = true; falar = true; }
  if (pendente && i.pronto && !lendo) {
    if (i.assentou) { pendente = false; viuBusca = false; falar = true; }
    else esperarMs = viuBusca ? ASSENTAR_APOS_LEITURA_MS : ASSENTAR_MS;
  }
  return { prox: { modeloId: i.modeloId, abriu, salvouVisto: i.salvouEm, pendente, viuBusca }, falar, esperarMs };
}

// ───────────────────────────────────────────── o hook ─────────────────────────────────────────────

export type EntradaCorvo = Omit<EntradaEstadoCorvo, "quemPode" | "silenciado" | "contadorAnterior" | "destinoLembrado" | "refNaHora"> & {
  modeloId: string | null;
  /** O campo em foco no Sheet (o `campoFocado` do `onFocusCapture`): com a pessoa digitando o balão espera. */
  campoFocado: string | null;
  /** Sobe a cada Salvar (o `aoSalvar` do Sheet). */
  salvouEm: number;
  /** O corvo está na tela (`corvoAtivoDe`): card existente, semeado e, para quem vê o Desenvolvimento, a ficha carregada (ou falhou). */
  ativo: boolean;
  /** O card (`modelos`) ou a ficha (BOM) estão sendo relidos. Depois de um Salvar a fala espera isso terminar, junto com as condições. */
  relendo?: boolean;
};

export type CorvoApi = {
  fala: FalaCorvo;
  estado: EstadoCorvo;
  destinos: DestinosCorvo | null;
  janelaAberta: boolean;
  abrirJanela: () => void;
  fecharJanela: () => void;
  escolherDestino: (key: string | null) => void;
  silenciado: boolean;
  setSilenciado: (v: boolean) => void;
  balaoVisivel: string | null;
  fecharBalao: () => void;
  segurarBalao: boolean;
};

const SEM_NOMES: Record<string, string[]> = {};

export function useCorvo(i: EntradaCorvo): CorvoApi {
  const { modeloId } = i;
  const [silencioPref, setSilencioPref] = useUserPref("ui", PREF_SILENCIO.screen, PREF_SILENCIO.key, []);
  const [destinosPref, setDestinosPref] = useUserPref("ui", PREF_DESTINOS.screen, PREF_DESTINOS.key, []);
  const silenciado = silencioPref.includes("1");

  const [janelaAberta, setJanelaAberta] = useState(false);
  const [balao, setBalao] = useState<string | null>(null);
  const balaoRef = useRef(balao);
  balaoRef.current = balao;
  const segurar = i.campoFocado !== null;
  const segurarRef = useRef(segurar);
  segurarRef.current = segurar;

  // A escolha vale NA HORA (S-3): o aviso de "a preferência mudou" chega num render depois do que fecha o passo "escolher destino" (o cache do React Query avisa adiante),
  // e a janela mostrava o destino de antes por ~0,1 a 0,2 s. `aoEscolher` guarda a lista que acabou de ir para a preferência e ela vale SÓ enquanto a preferência ainda
  // é a mesma de antes do clique (`base`); no instante em que a preferência muda (volta a gravação, ou chega outro valor de fora) quem vale é ela, como sempre foi.
  const [aoEscolher, setAoEscolher] = useState<{ base: string[]; lista: string[] } | null>(null);
  const destinosEmUso = aoEscolher && aoEscolher.base === destinosPref ? aoEscolher.lista : destinosPref;

  // destino lembrado: só vale com o card na MESMA coluna da escolha e se ainda for um destino da lista [RF-4]
  const destinosDoMomento = destinosDoCard(i);
  const destinoLembrado = modeloId ? lerDestinoLembrado(destinosEmUso, modeloId, i.kanban.statusEfetivo, chavesDeDestino(destinosDoMomento)) : null;

  // a REF acabou de ficar escrevível: a TRANSIÇÃO (só vale depois de o card estar pronto; abrir já na etapa da REF não avisa)
  const refAnterior = useRef<boolean | null>(null);
  const refNaHora = i.ativo && refChegouAgora(refAnterior.current, i.kanban.refNaEtapa, i.refJaGravada);

  // o contador da última fala, por card; `contadorAntes` guarda o de ANTES da fala que ainda está no balão (para refazer a conta se ele não chegar a ser lido)
  const contadores = useRef<Record<string, number>>({});
  const contadorAntes = useRef<Record<string, number | null>>({});
  const contadorAnterior = modeloId != null && Object.hasOwn(contadores.current, modeloId) ? contadores.current[modeloId] : null;

  const entrada: EntradaEstadoCorvo = { ...i, destinoLembrado, silenciado, contadorAnterior, refNaHora, quemPode: SEM_NOMES };

  // quem pode no lugar do usuário: a RPC só com as chaves SEM permissão. A cópia local pode não ter a migration (380000): erro = ninguém citado, sem quebrar.
  // Os nomes de antes ficam enquanto a pergunta nova não chega (não piscam) — mas só os do MESMO card: outro card começa sem nomes.
  // A resposta traz TODAS as chaves perguntadas (as sem nome com lista vazia): chave que não está nela ainda não foi respondida (S-1) — o item não diz "peça a um
  // administrador" enquanto a consulta carrega ou se ela falhou; só uma resposta vazia de verdade diz isso.
  const chaves = chavesQuemPode(entrada); // pura e barata; a chave da query já carrega a lista
  const { data: quemPode, isError: consultaFalhou } = useQuery({
    queryKey: ["corvo-quem-pode", modeloId, chaves.join(",")],
    enabled: i.ativo && !!modeloId && chaves.length > 0,
    staleTime: 60_000,
    retry: false,
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[1] === modeloId ? anterior : undefined),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("corvo_quem_pode" as any, { _modelo_id: modeloId, _condicoes: chaves });
      if (error) throw error;
      const nomes = (data ?? {}) as Record<string, string[]>;
      return { ...Object.fromEntries(chaves.map((k) => [k, [] as string[]])), ...nomes };
    },
  });
  const respondidas = consultaFalhou ? [] : Object.keys(quemPode ?? SEM_NOMES);

  const estado = montarEstadoCorvo({ ...entrada, quemPode: quemPode ?? SEM_NOMES, quemPodeRespondidas: respondidas });
  const fala = falaDoCorvo(estado);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const refJaGravadaRef = useRef(i.refJaGravada);
  refJaGravadaRef.current = i.refJaGravada;
  const refPendente = useRef(false); // a REF ficou escrevível com o campo em foco: o aviso sai ao soltar

  // ── quando fala ──
  const buscando = useIsFetching({ queryKey: ["plan-kanban-cond", modeloId] }) > 0;
  // sabe o que diz: as condições do quadro e a lista da Explosão já chegaram (com erro ou carregando o corvo fica calado: ver `conferenciaDoCorvo`)
  const conferencia = estado.conferencia ?? "ok";
  const pronto = i.ativo && !!modeloId && (conferencia === "ok" || conferencia === "parcial");
  const gatilho = useRef<EstadoGatilho>(GATILHO_INICIAL);
  const pendente = useRef(false); // uma fala esperando a pessoa sair do campo
  const falarAgora = useCallback(() => {
    if (!modeloId) return;
    if (segurarRef.current) { pendente.current = true; return; } // digitando: o balão espera e, ao soltar, é calculado de novo com o que estiver na tela
    // a conta é feita AGORA, contra o contador guardado agora (não o do último render): o contador pode ter voltado atrás ao soltar o campo
    const base = Object.hasOwn(contadores.current, modeloId) ? contadores.current[modeloId] : null;
    const refNaHora = (estadoRef.current.refNaHora || refPendente.current) && !refJaGravadaRef.current;
    refPendente.current = false;
    const f = falaDoCorvo({ ...estadoRef.current, refNaHora, contadorAnterior: base });
    if (f.conferencia === "conferindo" || f.conferencia === "falhou") return; // sem saber, nada se registra: quando souber, fala
    contadores.current[modeloId] = f.contador;
    if (f.balao) {
      contadorAntes.current[modeloId] = base;
      setBalao(f.balao);
    } else if (f.contador !== base) {
      setBalao(null); // o número mudou e não há o que dizer (ex.: tudo resolvido): o balão antigo, ainda à vista, não vale mais
    }
  }, [modeloId]);

  /** O balão à vista não foi lido por inteiro: desfaz o registro da fala (o contador volta ao de antes), para a próxima conta poder falar de novo. */
  const desfazerFala = useCallback(() => {
    if (!modeloId || !Object.hasOwn(contadorAntes.current, modeloId)) return;
    const antes = contadorAntes.current[modeloId];
    if (antes == null) delete contadores.current[modeloId];
    else contadores.current[modeloId] = antes;
    delete contadorAntes.current[modeloId];
  }, [modeloId]);

  const passo = useCallback((assentou: boolean): number | null => {
    const r = avancarGatilho(gatilho.current, { modeloId, pronto, salvouEm: i.salvouEm, buscando, relendo: i.relendo, assentou });
    gatilho.current = r.prox;
    if (r.falar) falarAgora();
    return r.esperarMs;
  }, [modeloId, pronto, i.salvouEm, buscando, i.relendo, falarAgora]);

  useEffect(() => {
    const ms = passo(false);
    if (ms == null) return;
    const t = setTimeout(() => { passo(true); }, ms);
    return () => clearTimeout(t);
  }, [passo]);

  // a pessoa foi digitar com um balão no ar: ele some sem ter sido lido (o relógio só roda à vista) e, ao soltar, o corvo refaz a conta
  useEffect(() => {
    if (!segurar || balaoRef.current === null) return;
    setBalao(null);
    desfazerFala();
    pendente.current = true;
  }, [segurar, desfazerFala]);
  // ao soltar: fala o que estava esperando, com o texto de AGORA (nunca o de antes de digitar)
  useEffect(() => {
    if (segurar || !pendente.current || !pronto) return;
    pendente.current = false;
    falarAgora();
  }, [segurar, pronto, falarAgora]);
  // outro card: nada esperando do anterior
  useEffect(() => { pendente.current = false; refPendente.current = false; }, [modeloId]);

  // a transição da REF fala por conta própria (o contador pode nem ter mudado) e só então guarda o valor de agora
  useEffect(() => {
    if (!i.ativo || !pronto) return;
    if (refNaHora) {
      if (segurarRef.current) refPendente.current = true; // `falarAgora` espera o campo soltar; o aviso da REF não se perde
      falarAgora();
    }
    refAnterior.current = i.kanban.refNaEtapa;
  }, [i.ativo, pronto, refNaHora, i.kanban.refNaEtapa, falarAgora]);

  const abrirJanela = useCallback(() => { setBalao(null); pendente.current = false; setJanelaAberta(true); }, []);
  const fecharJanela = useCallback(() => setJanelaAberta(false), []);
  const fecharBalao = useCallback(() => {
    setBalao(null);
    if (modeloId) delete contadorAntes.current[modeloId]; // o balão foi lido (ou dispensado): a fala vale
  }, [modeloId]);
  const setSilenciado = useCallback((v: boolean) => {
    setSilencioPref(v ? ["1"] : []);
    if (v) { setBalao(null); pendente.current = false; }
  }, [setSilencioPref]);
  const escolherDestino = useCallback((key: string | null) => {
    if (!modeloId) return;
    const lista = gravarDestinoLembrado(destinosEmUso, modeloId, key, i.kanban.statusEfetivo);
    setAoEscolher({ base: destinosPref, lista });
    setDestinosPref(lista);
  }, [modeloId, destinosEmUso, destinosPref, setDestinosPref, i.kanban.statusEfetivo]);

  return {
    fala, estado, destinos: estado.destinos, janelaAberta, abrirJanela, fecharJanela, escolherDestino,
    silenciado, setSilenciado, balaoVisivel: silenciado ? null : balao, fecharBalao, segurarBalao: segurar,
  };
}
