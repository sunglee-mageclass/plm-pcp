// Hook da co-edição ao vivo (Onda 3). NÃO abre canal — usa o canal que o useColabRegistro já abriu
// (tópico `t:<loja>:<chave>`, o MESMO que o `useColabRegistro` monta por `@/lib/realtime/topico`; a `chave` é o canal lógico), garantindo "nenhum canal novo". Degrada gracioso sem canal (no-op).
// O hook só TRANSPORTA o `path` que recebe de quem chama (id:/name:/lbl:) — não deriva nem assume prefixo.
// Spec: docs/superpowers/specs/2026-11-18-coedicao-onda3-lock-overlay-design.md
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { resolverTopico } from "@/lib/realtime/topico";
import { enviarSeEntrado } from "@/hooks/enviarSeEntrado";
import { criarThrottle, HEARTBEAT_MS, lockVivo, THROTTLE_MS, type LockInfo } from "@/lib/colab/coedicao";

type MsgLock = { key?: string; path?: string | null; ts?: number };
type MsgValor = { key?: string; path?: string; valor?: string };
type Canal = NonNullable<ReturnType<typeof supabase.getChannels>[number]>;

const LIMPEZA_MS = 2_000;

/** O canal aberto no tópico real (`t:<loja>:<canal>`), ou null (sem tópico / canal ainda não aberto). */
function canalDoTopico(topico: string | null): Canal | null {
  if (!topico) return null;
  return supabase.getChannels().find((c) => c.topic === `realtime:${topico}`) ?? null;
}

export function useCoedicaoAoVivo(o: { chave: string | null; meuKey: string }) {
  const [locks, setLocks] = useState<LockInfo[]>([]);
  const [valorAoVivoPorPath, setValor] = useState<Record<string, string>>({});
  const meuPathRef = useRef<string | null>(null);
  const throttlesRef = useRef<Map<string, ReturnType<typeof criarThrottle<string>>>>(new Map());
  // Canal ao qual JÁ anexei os handlers (o useColabRegistro pode abrir/recriar o canal depois do 1º render).
  const anexadoRef = useRef<Canal | null>(null);

  // O tópico real do canal de presença (o do `useColabRegistro`); vai por ref para o `canal()` seguir estável e os efeitos abaixo não rodarem de novo quando a loja resolve
  // (o `anexar` repete a busca a cada ciclo da limpeza).
  const tenantId = useActiveTenantId();
  const topico = resolverTopico({ canal: o.chave, tenantId });
  const topicoRef = useRef<string | null>(null);
  topicoRef.current = topico;
  // O tópico em que eu ESTAVA no último commit (M-2): o aviso "soltei o campo" ao trocar de chave/desmontar tem de ir ao canal ANTIGO, e a ref acima já aponta para o novo quando a limpeza roda.
  // Atualizar num efeito de `[topico]` serve aos dois casos: as limpezas de um commit rodam TODAS antes dos efeitos novos (a limpeza ainda lê o tópico antigo), e a loja que resolve depois do
  // 1º render também entra aqui, sem refazer a limpeza (que zera o lock em andamento).
  const topicoSaidaRef = useRef<string | null>(null);
  useEffect(() => { topicoSaidaRef.current = topico; }, [topico]);
  const canal = useCallback((): Canal | null => canalDoTopico(topicoRef.current), []);

  // Assina os eventos do par no canal já aberto (re-tenta a cada ciclo se o canal ainda não existe / foi recriado)
  // + limpa locks expirados periodicamente.
  useEffect(() => {
    if (!o.chave) return;
    anexadoRef.current = null;
    // Handlers de broadcast não são removíveis do canal: depois do cleanup (unmount/StrictMode/troca de chave) viram no-op.
    let ativo = true;
    const anexar = () => {
      const ch = canal();
      if (!ch || ch === anexadoRef.current) return;
      anexadoRef.current = ch;
      ch.on("broadcast", { event: "campoLock" }, (msg: { payload: MsgLock }) => {
        if (!ativo) return;
        const p = msg.payload;
        if (!p?.key || p.key === o.meuKey) return;
        setLocks((prev) => {
          const semEle = prev.filter((l) => l.key !== p.key);
          // ts = relógio LOCAL de quem recebe (o `p.ts` do remetente é ignorado: clock skew entre máquinas).
          return p.path ? [...semEle, { key: p.key!, path: p.path, ts: Date.now() }] : semEle;
        });
      });
      ch.on("broadcast", { event: "valorAoVivo" }, (msg: { payload: MsgValor }) => {
        if (!ativo) return;
        const p = msg.payload;
        if (!p?.key || p.key === o.meuKey || !p.path) return;
        setValor((prev) => ({ ...prev, [p.path!]: p.valor ?? "" }));
      });
    };
    anexar();
    const limpeza = setInterval(() => {
      anexar();
      const agora = Date.now();
      setLocks((prev) => {
        // Predicado único com a lib (`lockVivo`). O estado devolve `prev` quando nada expirou = sem re-render.
        const vivos = prev.filter((l) => lockVivo(l, agora));
        return vivos.length === prev.length ? prev : vivos;
      });
    }, LIMPEZA_MS);
    return () => { ativo = false; clearInterval(limpeza); anexadoRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.chave, o.meuKey]);

  // Heartbeat: re-anuncia meu lock enquanto houver path ativo.
  useEffect(() => {
    if (!o.chave) return;
    const hb = setInterval(() => {
      const path = meuPathRef.current;
      // só com o canal entrado (M-1): o heartbeat re-anuncia o lock que ficou assim que ele entra
      if (path) enviarSeEntrado(canal(), { type: "broadcast", event: "campoLock", payload: { key: o.meuKey, path, ts: Date.now() } });
    }, HEARTBEAT_MS);
    return () => clearInterval(hb);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.chave, o.meuKey]);

  // Ao desmontar/trocar de chave: solta throttles pendentes, AVISA os pares que soltei o campo (senão ficaria travado
  // para eles por até ~10 s) e zera o lock local. O aviso vai ao canal do tópico em que eu ESTAVA (`topicoSaidaRef`, M-2) e fica cru de propósito (sem `enviarSeEntrado`):
  // ao desmontar, o `useColabRegistro` pode já ter chamado `removeChannel` (estado `leaving`, ainda na lista) e o aviso sai por REST — 1 mensagem, o que garante o destravamento dos pares.
  useEffect(() => () => {
    for (const t of throttlesRef.current.values()) t.soltar();
    throttlesRef.current.clear();
    if (meuPathRef.current) {
      const ch = canalDoTopico(topicoSaidaRef.current);
      if (ch) void ch.send({ type: "broadcast", event: "campoLock", payload: { key: o.meuKey, path: null, ts: Date.now() } });
    }
    meuPathRef.current = null;
  }, [o.chave, o.meuKey]);

  const anunciarLock = useCallback((path: string | null) => {
    meuPathRef.current = path;
    enviarSeEntrado(canal(), { type: "broadcast", event: "campoLock", payload: { key: o.meuKey, path, ts: Date.now() } });
  }, [canal, o.meuKey]);

  const emitirValor = useCallback((path: string, valor: string) => {
    if (!o.chave) return;
    let t = throttlesRef.current.get(path);
    if (!t) {
      t = criarThrottle<string>((v) => {
        enviarSeEntrado(canal(), { type: "broadcast", event: "valorAoVivo", payload: { key: o.meuKey, path, valor: v } });   // só com o canal entrado (M-1): o valor ao vivo é efêmero
      }, THROTTLE_MS);
      throttlesRef.current.set(path, t);
    }
    t.enviar(valor);
  }, [canal, o.chave, o.meuKey]);

  if (!o.chave) return { locks: [] as LockInfo[], valorAoVivoPorPath: {} as Record<string, string>, anunciarLock, emitirValor };
  return { locks, valorAoVivoPorPath, anunciarLock, emitirValor };
}
