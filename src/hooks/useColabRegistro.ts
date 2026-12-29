// Canal colaborativo por registro-agregado (spec 2026-08-03):
// 1) postgres_changes (UPDATE na linha-RAIZ — os bumps de filha garantem o evento)
//    → onMudancaServidor() (a tela re-busca e faz o merge; o próprio eco do meu save
//    é inofensivo: o merge vira no-op).
// 2) presence: quem está na tela — SEM conteúdo do rascunho e SEM nome: o payload é `{}`; o NOME exibido vem do BANCO pelo id da chave (`useNomesColab`).
//    O canal de presença é PRIVADO (tópico `t:<loja>:<canal>`, policy de `realtime.messages`) e é OUTRO canal, separado do de dados (`t:<loja>:dados:<canal>`, `postgres_changes`).
//    O canal de dados é PÚBLICO de propósito (`CANAL_DADOS_PRIVADO = false` em `@/lib/realtime/topico`; a RLS da tabela filtra os eventos): se a presença for recusada
//    (CHANNEL_ERROR: a policy nega a entrada), o aviso de mudança alheia do canal de dados segue funcionando (Deploy E (b), R-5).
// 3) broadcast "campoFocado": qual campo cada aba está focando. Vive FORA da presença de
//    propósito — o re-`track()` do @supabase/realtime-js 2.108 não propaga uma mudança de meta
//    para os OUTROS assinantes de forma confiável (o track até retorna "ok", mas o presence_diff
//    resultante é coalescido/descartado no receptor — comprovado com 2 abas: quem re-trackava via
//    a própria mudança, o par nunca recebia). Broadcast é o canal certo p/ sinal efêmero e de alta
//    frequência como foco de campo/cursor; presença fica só com QUEM está (a chave `userId::abaId`; o nome sai do banco), que propaga
//    bem no join. Late-joiner: ao ver um novo par no presence sync, cada aba re-emite seu foco atual.
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useNomesColab } from "@/hooks/useNomesColab";
import { enviarSeEntrado } from "@/hooks/enviarSeEntrado";
import { campoFocadoRecebido } from "@/lib/colab/colab-field-path";
import { chavePresencaValida, userIdDaChave } from "@/lib/mural/cursor";
import { opcoesCanalDados, opcoesCanalPresenca, resolverTopico, type EscopoCanal } from "@/lib/realtime/topico";

export type PresencaColab = { userId: string; nome: string; campoFocado: string | null };

export type ColabTabela = "ocs_tecido" | "ocs_aviamento" | "ocs_etiqueta" | "ocs_p_acabado" | "ocs_importado" | "modelos" | "colecoes" | "producao_terceirizados" | "controle_qualidade" | "direcionamento_controle" | "produtos_acabados" | "produtos_importados" | "mix_padroes" | "cad" | "producao_oficina" | "artigos" | "linhas" | "producao_cq_pcp";
export type ColabListener = { tabela: ColabTabela; filtroColuna: string; valor: string };

/** Teto de focos guardados de chaves que ainda não apareceram na presença (a chave vem da rede: não pode encher a memória). */
const MAX_FOCOS = 200;

export function useColabRegistro(o: {
  canal: string | null;
  tabela: ColabTabela;
  registroId: string | null;
  onMudancaServidor: () => void;
  campoFocado?: string | null;
  // NOVO: coluna do filtro do postgres_changes (default "id"). PCP/CQ filtram por "cad_id"
  // (há N linhas por cad, sem id de raiz única).
  filtroColuna?: string;
  // NOVO: listeners extra no MESMO canal (ex.: CQ escuta controle_qualidade E o bloco-fonte
  // em producao_terceirizados). Sem presença própria — só reagem com onMudancaServidor.
  tabelasExtra?: ColabListener[];
  // "loja" (padrão): o tópico leva a loja ativa (`t:<loja>:<canal>`); "global": `t:global:<canal>`, só o super admin entra (telas de gestão global).
  escopo?: EscopoCanal;
}): { presentes: PresencaColab[]; presenceKey: string } {
  const { user } = useAuth();
  const tenantId = useActiveTenantId();
  const [base, setBase] = useState<Array<{ userId: string; campoFocado: string | null }>>([]);
  const onMudancaRef = useRef(o.onMudancaServidor);
  onMudancaRef.current = o.onMudancaServidor;

  // Chave de presença ÚNICA POR ABA (não por usuário): assim 2 abas do MESMO usuário se veem
  // (útil no uso real de 2 telas abertas e p/ testar sozinho). O filtro abaixo exclui só a PRÓPRIA
  // aba (`presenceKey`), não o usuário — então você vê as OUTRAS abas suas, mas não a si mesmo na
  // aba atual. Formato `userId::abaId` p/ derivar o userId de volta (a cor de presença é por user).
  const abaIdRef = useRef<string>("");
  if (!abaIdRef.current) {
    abaIdRef.current = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
  const presenceKey = user ? `${user.id}::${abaIdRef.current}` : "";

  const logado = !!user;
  const chave = useMemo(() => (o.canal && o.registroId && logado ? o.canal : null), [o.canal, o.registroId, logado]);
  // Os DOIS tópicos saem do montador único (`@/lib/realtime/topico`); sem loja resolvida (escopo "loja") = null = nenhum canal abre.
  const topicoPresenca = useMemo(() => resolverTopico({ canal: chave, escopo: o.escopo, tenantId }), [chave, o.escopo, tenantId]);
  const topicoDados = useMemo(() => resolverTopico({ canal: chave ? `dados:${chave}` : null, escopo: o.escopo, tenantId }), [chave, o.escopo, tenantId]);

  // Foco por aba, alimentado por broadcast (não por presença). Chave = presenceKey do par.
  // `focosRef` é a fonte da verdade; `chavesRef` guarda QUEM está na presença (só chaves no formato `userId::abaId`).
  const focosRef = useRef<Map<string, string | null>>(new Map());
  const chavesRef = useRef<Set<string>>(new Set());
  // último foco EMITIDO por esta aba (p/ re-emitir a um par que acabou de entrar).
  const meuFocoRef = useRef<string | null>(o.campoFocado ?? null);

  // recompõe `base` (quem está + foco) a partir das duas fontes (presença = quem está; broadcast = foco). O NOME entra no render, pelo banco.
  const rebuildRef = useRef<() => void>(() => {});
  rebuildRef.current = () => {
    setBase(
      [...chavesRef.current]
        .filter((key) => key !== presenceKey) // exclui só a PRÓPRIA aba, não o usuário inteiro.
        .map((key) => ({
          userId: userIdDaChave(key), // a cor de presença é por USUÁRIO, não por aba.
          campoFocado: focosRef.current.get(key) ?? null,
        })),
    );
  };
  const nomes = useNomesColab(base.map((b) => b.userId));
  const presentes = useMemo<PresencaColab[]>(
    () => base.map((b) => ({ userId: b.userId, nome: nomes.get(b.userId) ?? "Alguém", campoFocado: b.campoFocado })),
    [base, nomes],
  );

  // CANAL DE DADOS (`postgres_changes`): separado da presença — se a presença falhar, este continua avisando a mudança alheia.
  useEffect(() => {
    if (!topicoDados) return;
    // Re-mount rápido do MESMO registro: o leave do canal anterior é assíncrono e
    // supabase.channel() reusa instância por topic — remove o remanescente antes de criar.
    const remanescente = supabase.getChannels().find((c) => c.topic === `realtime:${topicoDados}`);
    if (remanescente) void supabase.removeChannel(remanescente);
    const ch = supabase.channel(topicoDados, opcoesCanalDados());
    const col = o.filtroColuna ?? "id";
    ch.on("postgres_changes",
      { event: "*", schema: "public", table: o.tabela, filter: `${col}=eq.${o.registroId}` },
      () => onMudancaRef.current());
    for (const ex of o.tabelasExtra ?? []) {
      ch.on("postgres_changes",
        { event: "*", schema: "public", table: ex.tabela, filter: `${ex.filtroColuna}=eq.${ex.valor}` },
        () => onMudancaRef.current());
    }
    ch.subscribe();
    return () => { void supabase.removeChannel(ch); };
    // `tabelasExtra` entra por JSON (a lista nova a cada render não recria o canal); o `registroId` também vai no `canal`, mas entra aqui por garantia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicoDados, o.tabela, o.registroId, o.filtroColuna, JSON.stringify(o.tabelasExtra ?? [])]);

  // CANAL DE PRESENÇA (PRIVADO): quem está na tela + foco por broadcast. Sem nome no payload.
  useEffect(() => {
    if (!topicoPresenca) return;
    const remanescente = supabase.getChannels().find((c) => c.topic === `realtime:${topicoPresenca}`);
    if (remanescente) void supabase.removeChannel(remanescente);
    focosRef.current = new Map();
    chavesRef.current = new Set();
    const ch = supabase.channel(topicoPresenca, opcoesCanalPresenca(presenceKey));
    // Foco de campo dos pares chega por broadcast (ver cabeçalho: presença não propaga meta editada).
    ch.on("broadcast", { event: "campoFocado" }, (msg) => {
      const p = msg.payload as { key?: unknown; campoFocado?: string | null; pedirEco?: boolean } | undefined;
      if (!p || !chavePresencaValida(p.key) || p.key === presenceKey) return;   // chave fora do formato `userId::abaId` é ignorada
      // `pedirEco`: um par que acabou de "acordar" (ficou visível) pede que os outros re-anunciem
      // seu foco — respondo com o meu (sem pedirEco, p/ não criar laço). Cobre a perda de broadcast
      // enquanto ESTA aba estava em background.
      if (p.pedirEco && meuFocoRef.current) {
        enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      }
      // pedirEco sem payload de foco real não altera o mapa (é só um pedido).
      if (p.pedirEco && p.campoFocado == null) return;
      if (!focosRef.current.has(p.key) && focosRef.current.size >= MAX_FOCOS) return;   // a chave vem da rede: o mapa tem teto
      focosRef.current.set(p.key, campoFocadoRecebido(p.campoFocado));   // o foco vem da rede: texto de até 200 caracteres sem controle, senão null (nunca chega ao seletor do anel)
      rebuildRef.current();
    });
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState();
      // só chaves no formato esperado entram (a chave vem da rede); o NOME não vem do payload: sai do banco, pelo id da chave.
      chavesRef.current = new Set(Object.keys(state).filter(chavePresencaValida));
      // limpa focos de quem já não está presente.
      for (const k of [...focosRef.current.keys()]) if (!chavesRef.current.has(k)) focosRef.current.delete(k);
      rebuildRef.current();
      // Late-joiner: um par que entrou AGORA não recebeu o broadcast do meu foco atual — re-emito.
      // (broadcast.self=false, então não volta pra mim.) Só quando há foco não-nulo a comunicar.
      if (meuFocoRef.current) {
        enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      }
    });
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void ch.track({});   // payload vazio: nada de nome nem e-mail no canal
        // envio cru de propósito: o status SUBSCRIBED já é a prova de que o canal entrou (a cada entrada, também depois de uma queda: anuncia o foco que está valendo)
        void ch.send({ type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      }
    });
    return () => { void supabase.removeChannel(ch); focosRef.current = new Map(); chavesRef.current = new Set(); setBase([]); };
  }, [topicoPresenca, presenceKey]);

  // Emite o campo focado por BROADCAST sem recriar o canal (presença não propaga meta editada — ver
  // cabeçalho). No 1º render em que o tópico fica truthy, o SUBSCRIBED já emitiu; este effect
  // re-emite só quando `campoFocado` muda de fato. (Inline e direto — comprovado no QA.)
  // Só com o canal entrado (`enviarSeEntrado`, M-1): antes disso (ou depois de uma queda) o foco fica em `meuFocoRef` e o aviso de SUBSCRIBED o anuncia ao entrar.
  useEffect(() => {
    meuFocoRef.current = o.campoFocado ?? null;
    if (!topicoPresenca) return;
    const ch = supabase.getChannels().find((c) => c.topic === `realtime:${topicoPresenca}`);
    enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: o.campoFocado ?? null } });
  }, [o.campoFocado, topicoPresenca, presenceKey]);

  // Aba/janela que estava em BACKGROUND (você olhava o OUTRO dispositivo) tem WebSocket/timers
  // estrangulados e pode ter PERDIDO broadcasts. Ao voltar a ficar visível: (1) re-anuncio meu foco
  // (p/ quem não recebeu) e (2) PEÇO que os pares re-anunciem os deles (`pedirEco`) — perdi enquanto
  // estive em bg. Cobre o cenário real de 2 telas/2 dispositivos alternando o olhar.
  useEffect(() => {
    if (!topicoPresenca) return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      const ch = supabase.getChannels().find((c) => c.topic === `realtime:${topicoPresenca}`);
      enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: null, pedirEco: true } });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [topicoPresenca, presenceKey]);

  return { presentes, presenceKey };
}
