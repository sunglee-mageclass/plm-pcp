// Aviso Global — leitura dos avisos ATIVOS + entrega AO VIVO (spec docs/superpowers/specs/2026-09-24-aviso-global-design.md §4).
//
// Entrega: BROADCAST no canal GLOBAL "avisos-globais" (evento "mudou", SEM conteúdo — só um "toque"). Quem recebe
// REFAZ a busca, e a busca passa pela RLS: cada um só lê os ativos da própria loja (o super admin lê todos e filtra pela
// loja em visualização em avisosVisiveis). Por que não postgres_changes: o "Encerrar agora" deixa a linha INVISÍVEL
// para o usuário comum (a policy só mostra ativos) e o Realtime não entrega mudança de linha que o assinante não pode
// ler — o aviso encerrado ficaria na tela até recarregar. O toque não carrega dado nenhum, então o canal público não
// vaza nada; toques (forjados ou em rajada) viram NO MÁXIMO 1 busca a cada 5 s, e o último sempre gera uma (R6).
// Rede de segurança: refaz a busca ao entrar (e REENTRAR, após reconexão) no canal (SUBSCRIBED), quando a aba volta a
// ficar visível e quando o navegador volta a ficar online; o TanStack também refaz ao focar a janela.
// Montado UMA vez (layout _authenticated, via <AvisosGlobais/>).
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import {
  AVISOS_CANAL, AVISOS_EVENTO, chaveDispensa, esperaParaBuscar, type AvisoGlobal, type Dispensa,
} from "@/lib/aviso-global";

/** Prefixo da queryKey da faixa — a tela Avisos invalida por ele depois de criar/encerrar. */
export const AVISOS_ATIVOS_KEY = ["avisos-globais-ativos"] as const;
const COLUNAS = "id,mensagem,nivel,todas_lojas,lojas,inicio_em,expira_em,encerrado_em,created_at";

export function useAvisosGlobais(): { avisos: AvisoGlobal[]; tenantId: string } {
  const { user } = useAuth();
  const tenantId = useActiveTenantId();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: [...AVISOS_ATIVOS_KEY, tenantId],
    enabled: !!user && !!tenantId,
    retry: false,
    queryFn: async () => {
      const { data: linhas, error } = await supabase
        .from("avisos_globais" as never)
        .select(COLUNAS)
        .is("encerrado_em", null)
        .gt("expira_em", new Date().toISOString())
        .order("inicio_em", { ascending: true })
        .limit(20);
      // Falha passageira (rede, 5xx, timeout) NÃO pode apagar a faixa que já está no ar: lança em vez de devolver []
      // (que gravaria uma lista vazia no cache). Com `retry: false` e sem `onError` global no QueryClient
      // (src/router.tsx), o TanStack v5 mantém o último `data` bom em vez de zerá-lo — a faixa continua visível, sem
      // toast e sem loop de retry.
      if (error) {
        if (import.meta.env.DEV) console.warn("[aviso-global] leitura falhou", error);
        throw error;
      }
      return (linhas ?? []) as unknown as AvisoGlobal[];
    },
  });

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Começa em "agora", não em 0: o próprio useQuery já busca ao montar — sem isso, o SUBSCRIBED inicial (e um
  // aoVoltar colado nele) veria "esperaParaBuscar(0, agora)" = 0 e disparariam uma 2ª busca colada na primeira.
  const ultimaBusca = useRef(Date.now());
  useEffect(() => {
    if (!user) return;
    // Limite com trailing: no máximo 1 busca a cada 5 s. Evento que chega com uma busca JÁ agendada é coberto por ela
    // (que roda depois dele); senão agenda para quando o intervalo vencer (0 se já venceu).
    const recarregar = () => {
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        ultimaBusca.current = Date.now();
        void qc.invalidateQueries({ queryKey: AVISOS_ATIVOS_KEY });
      }, esperaParaBuscar(ultimaBusca.current, Date.now()));
    };
    // Re-mount rápido: supabase.channel() reusa a instância por topic — tira a remanescente antes (useRealtimeInvalidation).
    const remanescente = supabase.getChannels().find((c) => c.topic === `realtime:${AVISOS_CANAL}`);
    if (remanescente) void supabase.removeChannel(remanescente);
    const ch = supabase.channel(AVISOS_CANAL);
    ch.on("broadcast", { event: AVISOS_EVENTO }, () => recarregar());
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") recarregar();
    });
    const aoVoltar = () => {
      if (document.visibilityState === "visible") recarregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("online", recarregar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("online", recarregar);
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      void supabase.removeChannel(ch);
    };
    // qc é estável (mesma instância do QueryClientProvider); recria só ao trocar de usuário.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  return { avisos: data ?? [], tenantId };
}

/** "Toque" no canal global depois de CRIAR ou ENCERRAR um aviso: quem está com o sistema aberto refaz a busca na hora.
 *  Usa o canal que o layout já assinou (é o mesmo navegador); sem ele, os outros pegam na próxima busca
 *  (foco/visibilidade/reconexão). Nunca lança. */
export async function sinalizarAvisosGlobais(): Promise<void> {
  const ch = supabase.getChannels().find((c) => c.topic === `realtime:${AVISOS_CANAL}`);
  if (!ch) return;
  try {
    await ch.send({ type: "broadcast", event: AVISOS_EVENTO, payload: { em: Date.now() } });
  } catch {
    /* sem rede: segue — o aviso já está gravado */
  }
}

/** Relógio da contagem: 1 tique por segundo SÓ enquanto houver aviso na lista (sem aviso, nada re-renderiza). */
export function useAgora(ligado: boolean, passoMs = 1000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ligado) return;
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), passoMs);
    return () => clearInterval(t);
  }, [ligado, passoMs]);
  return agora;
}

// "Fechei a faixa" / "Entendi": por usuário e por aviso, no localStorage (conveniência de UM navegador — pode sumir em
// modo privado; aí vale só na memória da aba). Nunca é regra de acesso.
const memoria = new Set<string>();
function lerDispensa(chave: string): boolean {
  if (memoria.has(chave)) return true;
  try {
    return window.localStorage.getItem(chave) === "1";
  } catch {
    return false;
  }
}
function gravarDispensa(chave: string): void {
  memoria.add(chave);
  try {
    window.localStorage.setItem(chave, "1");
  } catch {
    /* modo privado / storage bloqueado: fica só na memória da aba */
  }
}

export function useDispensaAvisos(userId: string | undefined): {
  dispensado: (tipo: Dispensa, avisoId: string) => boolean;
  dispensar: (tipo: Dispensa, avisoId: string) => void;
} {
  const [, setVersao] = useState(0);
  const dispensado = useCallback(
    (tipo: Dispensa, avisoId: string) => !!userId && lerDispensa(chaveDispensa(userId, tipo, avisoId)),
    [userId],
  );
  const dispensar = useCallback(
    (tipo: Dispensa, avisoId: string) => {
      if (!userId) return;
      gravarDispensa(chaveDispensa(userId, tipo, avisoId));
      setVersao((v) => v + 1);
    },
    [userId],
  );
  return { dispensado, dispensar };
}
