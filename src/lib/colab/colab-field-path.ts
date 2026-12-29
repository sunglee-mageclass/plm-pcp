// Auto-instrumentação do ring de presença por campo (set/2026): em vez de exigir que CADA campo
// seja marcado à mão com `data-colab-path` + envolvido num `<FieldPresence>`, derivamos um IDENTI-
// FICADOR ESTÁVEL do próprio elemento focado. Esse identificador (o "path") viaja no broadcast do
// `useColabRegistro` como `campoFocado`; o `<ColabPresenceOverlay>` usa o MESMO path para reencontrar
// o elemento no DOM e desenhar o anel por cima. Assim qualquer input/textarea/select dentro de um
// sheet colaborativo ganha o ring sem marcação manual.
//
// Requisito central: o path tem que ser (a) DERIVÁVEL do elemento no foco e (b) capaz de REENCONTRAR
// o MESMO elemento na OUTRA aba — que pode ter accordions abertos/fechados diferentes, Tecido 2
// aberto/fechado, etc. Por isso o path NÃO pode ser posicional (índice do campo): a lista de campos
// difere entre as abas e um índice apontaria pro campo errado (falso-positivo). Ele é SEMÂNTICO:
// derivado do RÓTULO (label) do campo, que é o mesmo texto nos dois lados (mesma tela, mesmo idioma).
//
// Ordem de prioridade (primeiro que casar vence):
//   1. `data-colab-path="X"`  → path = X               (marcação manual explícita; retrocompatível)
//   2. `name` / `id`          → path = "name:X"/"id:X"  (identidade estável de HTML, quando existe)
//   3. rótulo (label)         → path = "lbl:<texto>[#k]" (o comum no projeto; k desambigua repetidos
//                                                          sob o MESMO rótulo, ex.: linhas de grade)
// Sem rótulo, sem name/id e sem data-colab-path → não participa (retorna null): sem identidade
// estável não dá pra reencontrar com segurança, e um anel no campo errado é pior que nenhum anel.

/** Seletor dos elementos "focáveis de campo" que participam da presença (mesma classe do teclado
 *  mobile no SheetContent). Exclui botões/checkbox/radio (não são "campos de texto" com ring útil). */
export const COLAB_FIELD_SELECTOR =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable="true"]';

/** Um elemento é um campo participante? (usado pelo onFocusCapture p/ ignorar foco em botões etc.) */
export function ehCampoColab(el: Element | null | undefined): el is HTMLElement {
  return !!el && el.matches?.(COLAB_FIELD_SELECTOR);
}

/** Escapa um valor para uso dentro de um seletor de atributo CSS. ⚠️ NÃO basta para texto que vem da REDE: não cobre quebra de linha nem caractere de controle (o seletor vira inválido e o `querySelector` LANÇA).
 *  Por isso só é usado com o que sai do PRÓPRIO DOM (o `id` do campo em `label[for]`, sempre dentro de `try/catch`); valor da rede é achado por IGUALDADE de atributo (`porAtributo`), nunca num seletor. */
function cssAttrEscape(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Teto de caracteres de um `campoFocado` recebido (o mesmo teto da chave de âncora das setas). */
export const MAX_CAMPO_FOCADO = 200;
const RE_CONTROLE = /[\u0000-\u001f\u007f]/;

/**
 * O `campoFocado` que OUTRA pessoa mandou (broadcast: vem da rede, nunca é confiável): só passa texto com até `MAX_CAMPO_FOCADO` caracteres e sem caractere de controle; o resto (e o vazio) vira `null`
 * ("ninguém está focando campo nenhum"). Quem RECEBE a presença (`useColabRegistro`, `useColabPresencaPagina`) o aplica antes de guardar; o que é ENVIADO não muda.
 */
export function campoFocadoRecebido(valor: unknown): string | null {
  if (typeof valor !== "string" || valor === "" || valor.length > MAX_CAMPO_FOCADO || RE_CONTROLE.test(valor)) return null;
  return valor;
}

/** O 1º elemento do `scope` cujo atributo `atributo` é IGUAL a `valor`. O valor (da rede) NUNCA entra num seletor: a varredura usa só o seletor fixo `[atributo]` e compara com `===`. */
function porAtributo(scope: HTMLElement, atributo: "name" | "id" | "data-colab-path", valor: string): HTMLElement | null {
  for (const el of Array.from(scope.querySelectorAll<HTMLElement>(`[${atributo}]`))) {
    if (el.getAttribute(atributo) === valor) return el;
  }
  return null;
}

/** Normaliza texto de rótulo: colapsa espaços, tira `*`/`:` decorativos, minúsculas. Determinístico
 *  e igual nos dois lados. */
function normLabel(s: string): string {
  return s.replace(/\s+/g, " ").replace(/[*:]/g, "").trim().toLowerCase();
}

/** Texto do rótulo associado a um campo, ou "" se não achar. Estratégias, em ordem:
 *  1. `aria-label` no próprio campo;
 *  2. `<label for=id>` quando o campo tem id;
 *  3. o `<label>` mais próximo subindo a árvore (o padrão do projeto: `<div class="grid gap-1">
 *     <Label/> <Input/></div>` — label e campo são irmãos sob um wrapper). */
function labelDoCampo(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label");
  if (aria && aria.trim()) return aria.trim();

  const id = el.getAttribute("id");
  if (id) {
    try {
      const forLbl = el.ownerDocument?.querySelector<HTMLElement>(`label[for="${cssAttrEscape(id)}"]`);
      if (forLbl?.textContent?.trim()) return forLbl.textContent.trim();
    } catch {
      // id que o seletor não aceita (quebra de linha, controle): segue para o rótulo do ancestral — a busca por rótulo nunca derruba a tela
    }
  }

  // Sobe até um ancestral que contenha um <label> e retorna o texto do 1º label dele. Limita a
  // profundidade p/ não pegar um label distante de outra seção.
  let cur: HTMLElement | null = el.parentElement;
  for (let depth = 0; cur && depth < 4; depth++, cur = cur.parentElement) {
    const lbl = cur.querySelector("label");
    if (lbl?.textContent?.trim()) return lbl.textContent.trim();
  }
  return "";
}

/** Ordinal do campo entre os campos que compartilham o MESMO rótulo dentro do scope (0-based).
 *  Só relevante quando 2+ campos têm o mesmo rótulo (ex.: grade com "Qtd" repetido). A ordem é a do
 *  DOM (estável entre abas com o mesmo markup). */
function ordinalPorRotulo(el: HTMLElement, scope: HTMLElement, rotuloNorm: string): number {
  const campos = Array.from(scope.querySelectorAll<HTMLElement>(COLAB_FIELD_SELECTOR));
  let k = 0;
  for (const c of campos) {
    if (c === el) return k;
    if (normLabel(labelDoCampo(c)) === rotuloNorm) k++;
  }
  return 0;
}

/**
 * Deriva o path SEMÂNTICO e estável de um elemento focado, dentro de um scope (o container do sheet).
 * Retorna null se o elemento não for um campo participante ou não tiver identidade estável.
 */
export function pathDoElemento(el: HTMLElement, scope: HTMLElement): string | null {
  // Marcação EXPLÍCITA vale para QUALQUER elemento — inclusive botão/checkbox (ex.: o "atende a" do Plan. Tecido,
  // Distribuição por produto R20). Sem marcação, só campo de texto participa (regra de sempre).
  const explicit = el?.getAttribute?.("data-colab-path");
  if (explicit) return explicit;
  // Fix round pós-QA (F2) — rádio dentro de um `role="radiogroup"` MARCADO (ex.: `TamanhoEmToggle`/`CodigosSecao`):
  // o `data-colab-path` mora no CONTAINER (o grupo), não no `<input type="radio">` que de fato recebe o foco —
  // `ehCampoColab` exclui radio de propósito (não é um "campo de texto" com ring útil), então sem este passo o
  // path do próprio radio nunca era achado e o anel de presença nunca aparecia no toggle. Sobe até o ancestral
  // `[role="radiogroup"][data-colab-path]` mais próximo e publica O PATH DO GRUPO — só quando o alvo É um radio
  // (checkbox/botão soltos continuam excluídos como sempre; um radio SOLTO, sem grupo marcado, `closest` não
  // acha nada e cai no `ehCampoColab` de baixo → null, como antes — comportamento intacto).
  if (el?.getAttribute?.("type") === "radio") {
    const grupo = el.closest?.('[role="radiogroup"][data-colab-path]');
    const pathGrupo = grupo?.getAttribute("data-colab-path");
    if (pathGrupo) return pathGrupo;
  }
  if (!ehCampoColab(el)) return null;

  const name = el.getAttribute("name");
  if (name) return `name:${name}`;

  const id = el.getAttribute("id");
  if (id) return `id:${id}`;

  const rotulo = normLabel(labelDoCampo(el));
  if (!rotulo) return null; // sem rótulo estável → não participa (melhor sem anel que anel errado)

  const k = ordinalPorRotulo(el, scope, rotulo);
  return k > 0 ? `lbl:${rotulo}#${k}` : `lbl:${rotulo}`;
}

/**
 * Reencontra, dentro do scope, o elemento correspondente a um path (o inverso de `pathDoElemento`).
 * Retorna null se não achar (campo saiu do DOM/accordion fechado na outra aba, etc.) — o overlay
 * simplesmente não desenha o anel nesse caso (nunca desenha no campo errado).
 */
export function elementoDoPath(path: string, scope: HTMLElement): HTMLElement | null {
  // O `path` é o `campoFocado` de OUTRA pessoa (rede): NUNCA lança e nunca entra em seletor CSS (achado por igualdade, `porAtributo`). Quem chama é o efeito de layout do `ColabPresenceOverlay`: uma exceção ali derrubaria a
  // tela de quem recebe, com o que ele digitou e ainda não salvou.
  try {
    if (typeof path !== "string") return null;
    if (path.startsWith("name:")) return porAtributo(scope, "name", path.slice(5));
    if (path.startsWith("id:")) return porAtributo(scope, "id", path.slice(3));
    if (path.startsWith("lbl:")) {
      const rest = path.slice(4);
      const hash = rest.lastIndexOf("#");
      const rotulo = hash >= 0 ? rest.slice(0, hash) : rest;
      const alvoK = hash >= 0 ? Number(rest.slice(hash + 1)) : 0;
      if (!Number.isInteger(alvoK) || alvoK < 0) return null;
      const campos = Array.from(scope.querySelectorAll<HTMLElement>(COLAB_FIELD_SELECTOR));
      let k = 0;
      for (const c of campos) {
        if (normLabel(labelDoCampo(c)) === rotulo) {
          if (k === alvoK) return c;
          k++;
        }
      }
      return null;
    }
    // path explícito (data-colab-path).
    return porAtributo(scope, "data-colab-path", path);
  } catch {
    return null;
  }
}
