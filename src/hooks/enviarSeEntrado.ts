// Envio por broadcast só com o canal ENTRADO (`joined`) — M-1 da revisão da Tarefa 10 (Deploy E (b)).
// Fora de `joined` o `send()` do realtime-js não usa o websocket: cai num POST REST por mensagem (`RealtimeChannel.js`, `canPush()` falso). Com o canal privado de presença que nunca entra
// (sem permissão, CHANNEL_ERROR, token que ainda não chegou) isso viraria até 10 POST/s enquanto a pessoa digita (valor ao vivo), mais o heartbeat do lock, todos recusados e ignorados em silêncio.
// O estado vem do PRÓPRIO canal (`state`, o mesmo que o `canPush()` da biblioteca consulta), então vale para quem não abriu o canal (`useCoedicaoAoVivo` usa o do `useColabRegistro`) e acompanha
// sozinho as quedas e as reentradas, sem bandeira para manter em dia. Descartar não perde o último estado: o aviso de SUBSCRIBED (a cada entrada) e o heartbeat do lock reanunciam o que está valendo.
// Fica de fora (envio cru, de propósito): o aviso do próprio SUBSCRIBED (o status já é a prova) e o "soltei o campo" ao sair (o canal pode já estar `leaving`; é 1 mensagem, e sai por REST).
import type { RealtimeChannel } from "@supabase/supabase-js";

type CanalEnviavel = Pick<RealtimeChannel, "state" | "send">;

/** Envia `msg` só se o canal existe e está `joined`. Devolve `true` se enviou. */
export function enviarSeEntrado(ch: CanalEnviavel | null | undefined, msg: Parameters<RealtimeChannel["send"]>[0]): boolean {
  if (!ch || ch.state !== "joined") return false;
  void ch.send(msg);
  return true;
}
