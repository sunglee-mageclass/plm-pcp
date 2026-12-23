// Presença AO VIVO por posição (a seta e o nome de quem está na mesma tela; nasceu no Mural, Task 13) — hook reutilizável: 1 canal por tela (`colab-cursor:<tela>:<loja>`, o Mural usa
// `colab-cursor:mural:<tenantId>`; NUNCA o nome de canal do `useColabPresencaPagina`), sem `postgres_changes` e sem tocar no banco.
// Mesmo padrão comprovado do `useColabPresencaPagina`:
//   - a presença é POR ABA (`userId::abaId`; 2 abas da mesma pessoa se veem) e carrega só o dado estável `{nome}`; SAIR (fechar a aba, trocar de tela, perder a rede) = `presence leave` e a seta some NA HORA;
//   - a POSIÇÃO (efêmera, 8 por segundo) trafega por BROADCAST `self: false`: o re-track de presença não propaga bem dado que muda toda hora;
//   - canal remanescente do mesmo tópico é removido antes de criar (StrictMode, troca rápida de tela).
// Regras próprias da posição:
//   - só envia com o canal em `SUBSCRIBED`, e só ENQUANTO ele estiver nesse estado (`CLOSED`/`CHANNEL_ERROR`/`TIMED_OUT` = para de enviar; o realtime-js chama de novo com `SUBSCRIBED` ao reentrar e a presença é refeita):
//     fora disso o `send()` do realtime-js cairia num POST REST, e a 8 por segundo seriam 8 POSTs por segundo;
//   - só envia se há OUTRA aba na presença (`outros > 0`): sozinho, 8 mensagens por segundo iriam para ninguém e gastariam a cota de mensagens do Realtime da loja toda; quem entra na presença faz o envio começar no próximo movimento;
//   - o emissor limita o ritmo (`criarEmissorCursor`: o 1º na hora, depois ≤ 8 por segundo, sempre com a última posição);
//   - `mover(null)` (o ponteiro saiu do quadro) cancela o envio pendente e avisa os outros NA HORA (um envio atrasado nunca redesenha a seta depois da saída);
//   - aba em segundo plano para de enviar (e avisa que saiu): o navegador estrangula o que roda nela, e a seta ficaria parada onde o ponteiro estava;
//   - quem recebe guarda `visto` com o PRÓPRIO relógio e tira quem passou de 5 s sem posição nova: TODA posição guardada expira (`podarPosicoes`, com ou sem nome na presença), há um teto duro de posições (`guardarPosicao`:
//     atualiza NO LUGAR, então a ordem de `cursores` é a de 1ª aparição e a seta desliza em vez de pular; acima de `MAX_POSICOES` sai a de menor `visto`) e quem sai da presença perde a seta e a posição guardada (o `sync` poda por `posicoes.keys()`, o que pega também a posição de quem nunca esteve na presença);
//   - o que chega pela rede é validado: a âncora por `lerAncora`, a chave (de presença e de broadcast) por `chavePresencaValida` (`userId::abaId`); o que não casa é ignorado;
//   - o nome anunciado nunca é o e-mail da pessoa nem texto com "@" (`nomeParaPublicar`): vira "Alguém".
// A posição é uma ÂNCORA (`@/lib/mural/ancora`), não pixel. Quem usa decide como transformar o ponteiro em âncora e a âncora em ponto (ver o cabeçalho de `CursoresAoVivo`).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { Ancora } from "@/lib/mural/ancora";
import {
  chavePresencaValida, criarEmissorCursor, guardarPosicao, lerAncora, nomeParaPublicar, podarPosicoes, userIdDaChave, type CursorRemoto,
} from "@/lib/mural/cursor";

const EVENTO = "cursor";
/** De quanto em quanto tempo quem tem seta na tela confere se alguém parou há mais de 5 s. */
const VARREDURA_MS = 1000;
/** O nome vem da rede: um nome gigante não entra na tela. */
const MAX_NOME = 80;

type Saida = { emissor: ReturnType<typeof criarEmissorCursor>; fora: boolean; sair: () => void };

export function useCursoresAoVivo(o: {
  canal: string | null;   // null = desliga (ex.: enquanto a loja não resolveu)
}): { cursores: CursorRemoto[]; mover(a: Ancora | null): void; outros: number } {
  const { user } = useAuth();
  const [cursores, setCursores] = useState<CursorRemoto[]>([]);
  /** Quantas OUTRAS abas estão na presença agora (a minha não conta): quem usa liga o que só serve com companhia (ex.: medir o quadro) por `outros > 0`. */
  const [outros, setOutros] = useState(0);

  // Chave de presença ÚNICA POR ABA (idêntico ao useColabPresencaPagina).
  const abaIdRef = useRef<string>("");
  if (!abaIdRef.current) {
    abaIdRef.current = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
  const presenceKey = user ? `${user.id}::${abaIdRef.current}` : "";

  // Mesma queryKey e mesmo queryFn do `useColabPresencaPagina`: o cache do nome é um só.
  const { data: meuNome } = useQuery({
    queryKey: ["colab-meu-nome", user?.id],
    enabled: !!user,
    staleTime: Infinity,
    queryFn: async () =>
      (await supabase.from("users").select("nome").eq("id", user!.id).maybeSingle()).data?.nome
      ?? user!.email ?? "Alguém",
  });

  // o que esta aba anuncia aos outros: nunca o e-mail (a reserva do nome acima) nem texto com "@".
  // Nome literalmente "" (`meuNome` falsy): o hook nem entra no canal (`!nomePublico` no efeito); só o nome só-espaço vira "Alguém" aqui (comportamento de sempre, de propósito).
  const emailMeu = user?.email;
  const nomePublico = useMemo(() => (meuNome ? nomeParaPublicar(meuNome, emailMeu) : undefined), [meuNome, emailMeu]);

  // depende de "tem usuário", não do objeto `user` (que pode ser refeito a cada renovação da sessão): o canal não é recriado à toa
  const logado = !!user;
  const chave = useMemo(() => (o.canal && logado ? o.canal : null), [o.canal, logado]);

  const saidaRef = useRef<Saida | null>(null);
  const listaRef = useRef<CursorRemoto[]>([]);
  /** Confere quem parou (a varredura de 1 s) sem redesenhar quando ninguém saiu. */
  const varrerRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!chave || !nomePublico) return;
    const remanescente = supabase.getChannels().find((c) => c.topic === `realtime:${chave}`);
    if (remanescente) void supabase.removeChannel(remanescente);

    // posição (com o `visto` desta aba) por chave de presença, e quem está na presença agora (chave → nome)
    const posicoes = new Map<string, { ancora: Ancora; visto: number }>();
    let nomes = new Map<string, string>();
    let pronto = false;   // o canal está em `SUBSCRIBED` AGORA (antes da 1ª vez e depois de uma queda nada é enviado)
    let companhia = false;   // há outra aba na presença: sozinho nada é enviado

    const publicar = (lista: CursorRemoto[]) => { listaRef.current = lista; setCursores(lista); };
    /** Refaz a lista a partir do que se sabe; `soSeMudouQuem` = a varredura de 1 s, que só redesenha se alguém sumiu. */
    const reconstruir = (soSeMudouQuem = false) => {
      podarPosicoes(posicoes, Date.now());   // TODA posição expira em 5 s, tenha nome na presença ou não
      const lista: CursorRemoto[] = [];
      for (const [key, p] of posicoes) {
        const nome = nomes.get(key);
        if (nome === undefined) continue;   // ainda não apareceu na presença (o broadcast chegou antes do sync): espera (e expira se nunca aparecer)
        lista.push({ chave: key, userId: userIdDaChave(key), nome, ancora: p.ancora, visto: p.visto });
      }
      if (soSeMudouQuem && lista.length === listaRef.current.length) return;
      publicar(lista);
    };
    varrerRef.current = () => reconstruir(true);

    const ch = supabase.channel(chave, {
      config: { presence: { key: presenceKey }, broadcast: { self: false } },
    });
    ch.on("broadcast", { event: EVENTO }, (msg) => {
      const p = msg.payload as { key?: unknown; ancora?: unknown } | undefined;
      if (!p || !chavePresencaValida(p.key) || p.key === presenceKey) return;   // chave fora do formato `userId::abaId` é ignorada
      if (p.ancora === null) {                       // "saí do quadro": some na hora
        if (posicoes.delete(p.key)) reconstruir();
        return;
      }
      const ancora = lerAncora(p.ancora);
      if (!ancora) return;
      guardarPosicao(posicoes, p.key, { ancora, visto: Date.now() });   // atualiza no lugar (ordem de 1ª aparição); teto duro: acima de MAX_POSICOES sai a de menor `visto`
      reconstruir();
    });
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState<{ nome?: string }>();
      const novos = new Map<string, string>();
      for (const [k, metas] of Object.entries(state)) {
        if (!chavePresencaValida(k)) continue;   // chave fora do formato: nem entra na lista nem conta como companhia
        novos.set(k, String(metas[0]?.nome ?? "Alguém").slice(0, MAX_NOME));
      }
      // quem não está na presença perde a posição guardada: percorre as POSIÇÕES (e não os nomes), senão a de quem nunca esteve na presença nunca sairia
      for (const k of [...posicoes.keys()]) if (!novos.has(k)) posicoes.delete(k);
      nomes = novos;
      const quantos = [...novos.keys()].filter((k) => k !== presenceKey).length;
      companhia = quantos > 0;
      setOutros(quantos);
      reconstruir();
    });

    const enviar = (ancora: Ancora | null) => {
      if (!pronto || !companhia) return;
      void ch.send({ type: "broadcast", event: EVENTO, payload: { key: presenceKey, ancora } });
    };
    const emissor = criarEmissorCursor((a) => enviar(a));
    const saida: Saida = {
      emissor,
      fora: true,
      sair: () => {
        emissor.cancelar();                          // o pendente NUNCA sai depois do "saí"
        if (saida.fora) return;                      // já estava fora: não repete o aviso
        saida.fora = true;
        enviar(null);
      },
    };
    saidaRef.current = saida;

    const aoMudarVisibilidade = () => { if (document.visibilityState === "hidden") saida.sair(); };
    document.addEventListener("visibilitychange", aoMudarVisibilidade);

    ch.subscribe((status) => {
      // `pronto` acompanha o canal: cai com CLOSED / CHANNEL_ERROR / TIMED_OUT (senão o `send()` viraria 8 POST REST por segundo) e volta quando o realtime-js chama de novo com SUBSCRIBED
      pronto = status === "SUBSCRIBED";
      if (pronto) void ch.track({ nome: nomePublico });
    });

    return () => {
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      emissor.cancelar();
      pronto = false;
      if (saidaRef.current === saida) saidaRef.current = null;
      varrerRef.current = () => {};
      void supabase.removeChannel(ch);               // sair do canal = `presence leave`: a seta some para os outros
      posicoes.clear();
      listaRef.current = [];
      setCursores([]);
      setOutros(0);
    };
  }, [chave, nomePublico, presenceKey]);

  // Quem tem seta na tela confere a cada 1 s se alguém parou há mais de 5 s (sem seta na tela, nenhum timer).
  const temCursores = cursores.length > 0;
  useEffect(() => {
    if (!temCursores) return;
    const id = setInterval(() => varrerRef.current(), VARREDURA_MS);
    return () => clearInterval(id);
  }, [temCursores]);

  // Identidade ESTÁVEL (vai direto num ouvinte de `pointermove`): lê o estado por ref.
  const mover = useCallback((a: Ancora | null) => {
    const s = saidaRef.current;
    if (!s) return;
    if (a === null) { s.sair(); return; }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;   // aba em segundo plano não envia
    s.fora = false;
    s.emissor.mover(a);
  }, []);

  return { cursores, mover, outros };
}
