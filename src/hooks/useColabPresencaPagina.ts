// Presença colaborativa NO NÍVEL DA PÁGINA/CANVAS (set/2026) — versão enxuta do `useColabRegistro`
// para superfícies de LISTA (canvas de cards) onde não há um "registro" único aberto: 1 canal por
// página (canal lógico ex.: `colab-canvas:planejamento:<colecao>`), presença de quem está na tela + qual campo cada
// aba foca. NÃO tem `postgres_changes` (o "realtime leve" já invalida as listas — ver
// `useRealtimeInvalidation`); é SÓ presença/foco para o ring por campo dos cards.
//
// Reusa o MESMO padrão comprovado do `useColabRegistro`:
//   - presença carrega só QUEM está (payload `{}` + a chave `userId::abaId`), propaga bem; o NOME exibido vem do BANCO pelo id (`useNomesColab`), nunca do canal;
//   - o canal é PRIVADO: tópico `t:<loja ativa>:<canal>` (ou `t:global:<canal>`), montado só por `@/lib/realtime/topico`; a policy de `realtime.messages` (999805) decide quem entra;
//   - o `campoFocado` (efêmero) trafega por BROADCAST (`self:false`) — o re-track de presença do
//     realtime-js 2.108 não propaga meta editada aos pares (ver cabeçalho do useColabRegistro);
//   - presença POR ABA (`userId::abaId`) p/ 2 abas do mesmo user se verem;
//   - late-joiner re-emite o foco no presence sync; `pedirEco` + visibilitychange cobrem a aba que
//     ficou em background (WS estrangulado perde broadcasts).
// O `campoFocado` aqui codifica o CARD + o campo, ex.: `card-preco:<modeloId>` — o
// `<ColabPresenceOverlay>` acha o elemento por `[data-colab-path]` e desenha o anel.
//
// Retorna o MESMO shape `PresencaColab[]` do useColabRegistro, então o ColabBanner e o overlay
// funcionam sem mudança.
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useNomesColab } from "@/hooks/useNomesColab";
import { enviarSeEntrado } from "@/hooks/enviarSeEntrado";
import type { PresencaColab } from "@/hooks/useColabRegistro";
import { campoFocadoRecebido } from "@/lib/colab/colab-field-path";
import { chavePresencaValida, userIdDaChave } from "@/lib/mural/cursor";
import { opcoesCanalPresenca, resolverTopico, type EscopoCanal } from "@/lib/realtime/topico";

/** Teto de focos guardados de chaves que ainda não apareceram na presença (a chave vem da rede: não pode encher a memória). */
const MAX_FOCOS = 200;

export function useColabPresencaPagina(o: {
  canal: string | null;          // null = desliga (ex.: enquanto a coleção não resolveu)
  campoFocado?: string | null;   // `<campo>:<id>` do card focado nesta aba (ou null)
  escopo?: EscopoCanal;          // "loja" (padrão): `t:<loja ativa>:<canal>`; "global": `t:global:<canal>` (telas só do super admin)
}): { presentes: PresencaColab[] } {
  const { user } = useAuth();
  const tenantId = useActiveTenantId();
  const [base, setBase] = useState<Array<{ userId: string; campoFocado: string | null }>>([]);

  // Chave de presença ÚNICA POR ABA (idêntico ao useColabRegistro) — 2 abas do mesmo user se veem.
  const abaIdRef = useRef<string>("");
  if (!abaIdRef.current) {
    abaIdRef.current = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
  const presenceKey = user ? `${user.id}::${abaIdRef.current}` : "";

  const logado = !!user;
  const chave = useMemo(() => (o.canal && logado ? o.canal : null), [o.canal, logado]);
  // Sem loja resolvida (escopo "loja") ou com canal inválido = null = nenhum canal abre.
  const topico = useMemo(() => resolverTopico({ canal: chave, escopo: o.escopo, tenantId }), [chave, o.escopo, tenantId]);

  const focosRef = useRef<Map<string, string | null>>(new Map());
  const chavesRef = useRef<Set<string>>(new Set());
  const meuFocoRef = useRef<string | null>(o.campoFocado ?? null);

  const rebuildRef = useRef<() => void>(() => {});
  rebuildRef.current = () => {
    setBase(
      [...chavesRef.current]
        .filter((key) => key !== presenceKey)
        .map((key) => ({
          userId: userIdDaChave(key),
          campoFocado: focosRef.current.get(key) ?? null,
        })),
    );
  };
  const nomes = useNomesColab(base.map((b) => b.userId));
  const presentes = useMemo<PresencaColab[]>(
    () => base.map((b) => ({ userId: b.userId, nome: nomes.get(b.userId) ?? "Alguém", campoFocado: b.campoFocado })),
    [base, nomes],
  );

  useEffect(() => {
    if (!topico) return;
    const remanescente = supabase.getChannels().find((c) => c.topic === `realtime:${topico}`);
    if (remanescente) void supabase.removeChannel(remanescente);
    focosRef.current = new Map();
    chavesRef.current = new Set();
    const ch = supabase.channel(topico, opcoesCanalPresenca(presenceKey));
    ch.on("broadcast", { event: "campoFocado" }, (msg) => {
      const p = msg.payload as { key?: unknown; campoFocado?: string | null; pedirEco?: boolean } | undefined;
      if (!p || !chavePresencaValida(p.key) || p.key === presenceKey) return;   // chave fora do formato `userId::abaId` é ignorada
      if (p.pedirEco && meuFocoRef.current) {
        enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      }
      if (p.pedirEco && p.campoFocado == null) return;
      if (!focosRef.current.has(p.key) && focosRef.current.size >= MAX_FOCOS) return;   // a chave vem da rede: o mapa tem teto
      focosRef.current.set(p.key, campoFocadoRecebido(p.campoFocado));   // o foco vem da rede: texto de até 200 caracteres sem controle, senão null (nunca chega ao seletor do anel)
      rebuildRef.current();
    });
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState();
      // só chaves no formato esperado entram; o NOME não vem do payload (vem do banco, pelo id da chave)
      chavesRef.current = new Set(Object.keys(state).filter(chavePresencaValida));
      for (const k of [...focosRef.current.keys()]) if (!chavesRef.current.has(k)) focosRef.current.delete(k);
      rebuildRef.current();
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
  }, [topico, presenceKey]);

  // Emite o foco quando muda (sem recriar o canal). Só com o canal entrado (`enviarSeEntrado`, M-1): antes disso (ou depois de uma queda) o foco fica em `meuFocoRef` e o aviso de SUBSCRIBED o anuncia ao entrar.
  useEffect(() => {
    meuFocoRef.current = o.campoFocado ?? null;
    if (!topico) return;
    const ch = supabase.getChannels().find((c) => c.topic === `realtime:${topico}`);
    enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: o.campoFocado ?? null } });
  }, [o.campoFocado, topico, presenceKey]);

  // Aba que volta do background re-anuncia o foco + pede eco (perdeu broadcasts em bg).
  useEffect(() => {
    if (!topico) return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      const ch = supabase.getChannels().find((c) => c.topic === `realtime:${topico}`);
      enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: meuFocoRef.current } });
      enviarSeEntrado(ch, { type: "broadcast", event: "campoFocado", payload: { key: presenceKey, campoFocado: null, pedirEco: true } });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [topico, presenceKey]);

  return { presentes };
}
