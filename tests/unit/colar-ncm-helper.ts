// Ajudante de teste: Ctrl+V num <input>. Dispara `paste` com `clipboardData`; se NINGUÉM cancelou (preventDefault), faz o que o navegador faz — insere o
// texto colado junto ao que já está no campo (cursor no fim, ou no início) e dispara `input` (o que o `onChange` do React recebe). Devolve se o colar foi
// CANCELADO (o campo de NCM cancela quando o colado traz um NCM de 8 números e aplica o NCM inteiro).
import { act } from "react";

export async function colar(
  el: HTMLInputElement | HTMLTextAreaElement,
  texto: string,
  o?: { cursor?: "fim" | "inicio" },
): Promise<boolean> {
  const ev = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clipboardData", {
    value: { getData: (tipo: string) => (tipo === "text/plain" || tipo === "text" ? texto : "") },
  });
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  let prevenido = false;
  await act(async () => {
    el.dispatchEvent(ev);
    prevenido = ev.defaultPrevented;
    if (!prevenido) {
      setter.call(el, o?.cursor === "inicio" ? texto + el.value : el.value + texto);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  return prevenido;
}
