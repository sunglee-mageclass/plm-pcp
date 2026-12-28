// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e) — liga o hook (`useCursoresAoVivo`), a ÂNCORA DE DOM (`@/lib/colab/ancora-dom`) e o desenho (`CursoresAoVivo`) a UM registro aberto (card, plano de tecido, explosão, OC).
// Quem usa só monta `<CursoresDoRegistro tela registroId scopeRef />` e diz qual é o `scope` (o contêiner que rola da tela). Pode ficar DENTRO do scope (como filho: é assim nos Sheets) ou fora dele.
//  · Um canal por REGISTRO (`colab-cursor:<tela>:<id>`, `canalDoRegistro`): outro registro, outra conversa. Sem `registroId` (registro novo, ainda sem id) ou no celular (`useEhCelular`) o canal é `null`: nada abre, escuta nem desenha.
//  · O MEU ponteiro: `pointermove` (passivo) e `pointerleave` no `scope`, só com companhia (`outros > 0`; sozinho nada é medido). O ouvinte só guarda o último `{ alvo: event.target, x, y }` e pede 1 `requestAnimationFrame`; no quadro
//    calcula a âncora UMA vez, com o DOM de agora (nunca guarda x/y para calcular depois: a rolagem no meio deslocaria a seta) e chama `mover`. O limite de 8 por segundo é do emissor do hook (`criarEmissorCursor`), não daqui.
//    Âncora `null` (barra sticky, área rolada, fora do scope) = `mover(null)`: a seta some nos outros, nunca fica parada num lugar velho. Dedo (`pointerType` "touch") não conta. Nunca `preventDefault`, `stopPropagation` nem `setPointerCapture`.
//    Rolar SEM mexer o mouse (roda do mouse; Firefox/Safari não mandam `pointermove`): `scroll` em captura no scope; com o ponteiro dentro e uma âncora já enviada, avisa `mover(null)` UMA vez ("na dúvida, não desenhar").
//    Mexer o mouse E rolar ao mesmo tempo: toda rolagem com o ponteiro dentro abre uma PAUSA de 125 ms (`PAUSA_APOS_ROLAR_MS`); nela a conta do quadro é descartada (nada enviado, `enviouAncora` não rearma). A seta NÃO volta sozinha: volta no próximo movimento do mouse depois da pausa (um movimento dentro da pausa é descartado).
//    Sem a pausa o "saí" sairia a cada 2 quadros (~30 por segundo, fora do limite de 8 do emissor) e a seta piscaria nos outros. Ao desfazer o efeito (companhia foi a 0, o scope trocou de elemento, a tela fechou) com âncora enviada, avisa `mover(null)`.
//    ÍNDICE de quem envia: cada efeito cria UM `CacheEnvio` (`criarCacheEnvio`) e o passa a `ancoraDoPonteiro` em todo quadro, que guarda por 250 ms um índice dos campos do scope (path → elemento único ou repetido, montado numa só
//    varredura e válido para qualquer campo): a conferência de "campo único" deixa de varrer o scope a cada movimento. Ele é zerado no `pointerleave`, em TODA rolagem (mesmo com o ponteiro fora) e na limpeza do efeito; nunca fica
//    em estado de módulo. Garantia REAL: quem envia só ancora em elemento único no índice, e essa unicidade tem no máximo 250 ms de idade. Quem recebe não guarda índice entre renders e confere a unicidade de cada seta que CALCULA (a cada render em que a âncora dela mudou e a cada tique): barra o duplicado que ELE vê (a seta some). Se cada lado mostra seções diferentes com o mesmo path, a seta cai no elemento de mesmo path que quem recebe tem, que aponta o mesmo dado (regra do anel de presença): aceito.
//  · A seta dos outros: `pontoDaAncora` com o scope de AGORA (`scopeRef.current`, lido na hora de usar: o Sheet troca a árvore "carregando" pela carregada), desenhada num PORTAL `fixed` no `body` (o recorte e a rolagem do Sheet não a cortam),
//    em coordenadas da JANELA. Como a janela não anda junto com a tela, a seta é REPOSICIONADA: `scroll` (em captura: pega qualquer área), `resize`, `ResizeObserver` no scope e um relógio de 250 ms (seção que abre acima com o cursor
//    parado não dispara nenhum dos outros). Todos passam por UM pedido de `requestAnimationFrame` (se já há um pendente não pede outro: no máximo 1 redesenho por quadro) e só ficam ligados enquanto há seta na tela.
//    Sem transição (`transition-none` na camada das setas): com a janela fixa, o deslize de 150 ms ficaria para trás da rolagem.
//    ÍNDICE de quem RECEBE: o `resolver` monta (`indiceDosCampos`) o índice dos campos do scope NA 1ª seta de campo de cada passada de render e o divide pelas outras setas da MESMA passada (N setas = 1 varredura, não N); âncora de contêiner não o monta.
//    Ele NUNCA sobrevive entre renders: fica num `ref` do componente junto do scope de que saiu (outro scope = índice novo), é zerado a CADA commit (efeito sem lista de dependências: a mesma passada síncrona de um render seguinte, que nenhuma
//    microtarefa separa, não o herda) e também por uma microtarefa agendada ao montar (render que não chegou a commitar). Se montar falha (`null`), `pontoDaAncora` roda sem índice, como antes.
//    PONTO por âncora dentro de UM tique (tentativa 3): o `resolver` e um `Map` (`chave|dx|dy` → ponto ou `null`) nascem juntos e morrem juntos, a cada reposição, troca de scope, seta que (re)aparece ou troca de canal. A mensagem de B refaz só a seta de B;
//    a de C (mesma âncora no mesmo tique) devolve o ponto que já tem. Tique novo = tudo de novo. É a mudança DELIBERADA de "nada de um render anterior decide onde a seta aparece": o dado pode vir de um render anterior do MESMO tique, nunca de um tique
//    anterior; a garantia (refeito em no máximo 250 ms, na hora em rolagem, `resize` e mudança de tamanho do scope) é a de antes. Teto `MAX_PONTOS_DO_TIQUE`; entrada malformada não é guardada. Detalhe e motivo: comentário do `resolver`.
//  · O elemento do scope é conferido a cada render (o ref não avisa quando muda): se mudar, os ouvintes e o `ResizeObserver` são refeitos. Os ouvintes ligam em `useEffect` comum, NÃO em `useLayoutEffect`: montado como
//    filho do scope, o efeito de layout do filho roda antes de o `ref` do pai existir.
//  · Não é `memo` (a troca do elemento do scope só é percebida num re-render do pai). Nada aqui grava no banco nem entra na Auditoria; o arquivo não importa o cliente do Supabase (o canal é do hook).
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from "react";
import { CursoresAoVivo } from "@/components/shared/CursoresAoVivo";
import { useCursoresAoVivo } from "@/hooks/useCursoresAoVivo";
import { useEhCelular } from "@/hooks/useEhCelular";
import {
  ancoraDoPonteiro, canalDoRegistro, criarCacheEnvio, indiceDosCampos, MAX_CHAVE, MAX_PONTOS_DO_TIQUE, pontoDaAncora, PREFIXO_CAMPO, zerarCacheEnvio, type IndiceCampos, type TelaCursor,
} from "@/lib/colab/ancora-dom";
import type { Ancora, Ponto } from "@/lib/mural/ancora";

export type CursoresDoRegistroProps = {
  tela: TelaCursor;
  /** O id do registro aberto; `null`/`undefined` (registro novo) = sem canal. */
  registroId: string | null | undefined;
  /** O contêiner que rola da tela (o `scope` da âncora). Lido na hora de usar: pode apontar outro elemento depois. */
  scopeRef: RefObject<HTMLElement | null>;
};

/** De quanto em quanto tempo a seta é conferida de novo, com o cursor parado: pega a seção que abre acima e empurra o campo. */
const RELOGIO_REPOSICAO_MS = 250;
/** Depois de uma rolagem com o ponteiro dentro, o envio fica em pausa por 125 ms a partir da última rolagem: um movimento do mouse dentro da pausa é descartado, e a seta volta no próximo movimento depois dela (rolar e mexer ao mesmo tempo não manda uma mensagem por quadro). */
const PAUSA_APOS_ROLAR_MS = 125;
/** A transição da seta não vale na camada fixa (ficaria atrás da rolagem). O `>` só casa na CAMADA das setas, que é a mãe direta de cada seta. */
const SEM_TRANSICAO = "[&>[data-cursor-ao-vivo]]:transition-none";

export function CursoresDoRegistro({ tela, registroId, scopeRef }: CursoresDoRegistroProps): ReactElement | null {
  const celular = useEhCelular();
  const canal = celular ? null : canalDoRegistro(tela, registroId);
  const { cursores, mover, outros } = useCursoresAoVivo({ canal });
  const aberto = canal !== null;
  const escutaPonteiro = aberto && outros > 0;
  const temCursores = aberto && cursores.length > 0;

  // O elemento do scope de AGORA: conferido a cada render (efeito sem lista de dependências); o mesmo elemento = nada acontece
  const [scopeEl, setScopeEl] = useState<HTMLElement | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito sem lista: o `ref` não avisa quando muda; o mesmo valor não re-renderiza (o React descarta o `setState` igual), então não há laço
  useEffect(() => { setScopeEl(scopeRef.current); });

  // ── o meu ponteiro ──
  useEffect(() => {
    if (!scopeEl || !escutaPonteiro) return;
    let ultimo: { alvo: EventTarget | null; x: number; y: number } | null = null;
    let quadro: number | null = null;
    // `dentro`: o ponteiro está sobre o scope (último `pointermove` de mouse/caneta, sem `pointerleave` depois). `enviouAncora`: a última coisa que os outros receberam de mim foi uma âncora (não um "saí").
    let dentro = false;
    let enviouAncora = false;
    // `pausaAte`: até esse `performance.now()` o ponteiro não envia (acabou de rolar com o ponteiro dentro)
    let pausaAte = 0;
    // o índice dos campos do scope de quem envia (montado e guardado por 250 ms em `ancoraDoPonteiro`); é deste efeito e some com ele
    const cache = criarCacheEnvio();
    const calcular = () => {
      quadro = null;
      const e = ultimo;
      ultimo = null;
      if (!e) return;
      if (performance.now() < pausaAte) return;   // acabou de rolar: descarta (não envia e não arma `enviouAncora`); o próximo `pointermove` depois da pausa volta a ancorar
      const scope = scopeRef.current;
      const alvo = e.alvo instanceof Element ? e.alvo : null;
      // alvo de fora do scope de agora (o scope trocou entre o evento e o quadro) não vale: a seta some (mover(null))
      const ancora = scope && alvo && scope.contains(alvo) ? ancoraDoPonteiro(scope, alvo, e.x, e.y, cache) : null;
      enviouAncora = ancora !== null;
      mover(ancora);
    };
    const aoMover = (ev: PointerEvent) => {
      if (ev.pointerType === "touch") return;   // o dedo arrasta a tela, não aponta
      dentro = true;
      ultimo = { alvo: ev.target, x: ev.clientX, y: ev.clientY };
      if (quadro === null) quadro = requestAnimationFrame(calcular);
    };
    const aoSair = () => {
      zerarCacheEnvio(cache);
      dentro = false;
      enviouAncora = false;
      ultimo = null;
      if (quadro !== null) { cancelAnimationFrame(quadro); quadro = null; }   // a conta pendente nunca sai depois do "saí"
      mover(null);
    };
    // Rolar com a roda SEM mexer o mouse: Firefox e Safari não mandam `pointermove`, e os outros veriam a seta no campo antigo por até 5 s. Na dúvida, não desenhar: se o ponteiro está dentro e a última coisa
    // enviada foi uma âncora, avisa "saí" UMA vez (o próximo `pointermove` volta a ancorar). `capture` pega a rolagem do próprio scope e a de áreas internas (o `scroll` não borbulha). Não mexe na reposição de quem RECEBE.
    const aoRolar = () => {
      zerarCacheEnvio(cache);   // rolar pode abrir ou fechar campos: a conferência de antes não vale, esteja o ponteiro dentro ou fora
      if (!dentro) return;   // ponteiro fora do scope: rolar não cria pausa
      pausaAte = performance.now() + PAUSA_APOS_ROLAR_MS;   // TODA rolagem com o ponteiro dentro estende a pausa; o "saí" abaixo sai só 1 vez
      if (!enviouAncora) return;
      ultimo = null;
      if (quadro !== null) { cancelAnimationFrame(quadro); quadro = null; }
      enviouAncora = false;
      mover(null);
    };
    scopeEl.addEventListener("pointermove", aoMover, { passive: true });
    scopeEl.addEventListener("pointerleave", aoSair);
    scopeEl.addEventListener("scroll", aoRolar, { capture: true, passive: true });
    return () => {
      scopeEl.removeEventListener("pointermove", aoMover);
      scopeEl.removeEventListener("pointerleave", aoSair);
      scopeEl.removeEventListener("scroll", aoRolar, { capture: true });
      if (quadro !== null) cancelAnimationFrame(quadro);
      zerarCacheEnvio(cache);
      // a companhia foi a 0, o scope trocou de elemento ou a tela fechou: a seta velha não fica até expirar (5 s). `mover(null)` é seguro depois da limpeza do hook (sem canal ou fora da presença não envia nada)
      if (enviouAncora) mover(null);
    };
  }, [scopeEl, escutaPonteiro, mover, scopeRef]);

  // ── a seta dos outros: reposição ──
  const [reposicao, setReposicao] = useState(0);
  useEffect(() => {
    if (!temCursores) return;
    let quadro: number | null = null;
    const pedir = () => {
      if (quadro !== null) return;   // já há um redesenho a caminho neste quadro
      quadro = requestAnimationFrame(() => { quadro = null; setReposicao((n) => n + 1); });
    };
    window.addEventListener("scroll", pedir, { capture: true, passive: true });   // `scroll` não borbulha: só a captura pega a rolagem de qualquer área
    window.addEventListener("resize", pedir, { passive: true });
    const relogio = setInterval(pedir, RELOGIO_REPOSICAO_MS);
    const observador = scopeEl && typeof ResizeObserver === "function" ? new ResizeObserver(pedir) : null;
    if (scopeEl) observador?.observe(scopeEl);
    return () => {
      window.removeEventListener("scroll", pedir, { capture: true });
      window.removeEventListener("resize", pedir);
      clearInterval(relogio);
      observador?.disconnect();
      if (quadro !== null) cancelAnimationFrame(quadro);
    };
  }, [temCursores, scopeEl]);

  // O índice dos campos de quem RECEBE: 1 por passada de render, dividido pelas setas dela (ver o cabeçalho). Guarda também o scope de que saiu; zerado a cada commit e por uma microtarefa
  const indiceRef = useRef<{ scope: HTMLElement; indice: IndiceCampos } | null>(null);
  useEffect(() => { indiceRef.current = null; });   // sem lista de dependências, de propósito: roda depois de TODO commit, antes de qualquer render seguinte (o React descarrega os efeitos pendentes antes de renderizar de novo)

  // O `resolver` (e o `Map` de pontos dele) NASCE DE NOVO a cada TIQUE: reposição (relógio de 250 ms, `scroll`, `resize`, `ResizeObserver`), scope que troca de elemento, seta que (re)aparece (`temCursores`: sem seta o relógio está parado e o
  // `Map` ficaria velho) e canal que troca. Dentro do tique, a mesma âncora (`chave` + `dx` + `dy`) devolve o MESMO ponto, ou o mesmo `null`: a mensagem de B muda os `cursores` e o `CursoresAoVivo` (memo) chama o `resolver` para TODAS as setas,
  // mas a de C (nada dela mudou) só repete o que já tem. Âncora nova, ou tique novo, calcula tudo de novo (índice, faixas, caixa, recorte e `elementFromPoint`): o que se guarda é o PONTO já conferido, nunca só a resposta de `elementFromPoint`.
  // POR QUE NÃO PIORA A GARANTIA: o ponto de C já podia ficar parado até o próximo tique quando ninguém manda mensagem; a garantia de hoje é "refeito em no máximo 250 ms, e na hora na rolagem, no `resize` e na mudança de tamanho do scope", e
  // continua a mesma. Só se perde a revisão de CARONA que a mensagem de B dava à seta de C, que nunca foi garantida. É uma mudança DELIBERADA da regra "nenhum dado de render anterior decide onde a seta aparece": o dado pode vir de um render
  // anterior DO MESMO tique, nunca de um tique anterior. Um duplicado ou um modal que aparece no meio do tique só some/esconde a seta de C no tique seguinte (até 250 ms); a de B, que mudou, é conferida na hora.
  // O `Map` vive junto do `resolver` (dentro do `useMemo`; nunca em estado de módulo) e tem teto (`MAX_PONTOS_DO_TIQUE`): as âncoras vêm da rede, então ao passar do teto ele é LIMPO. Entrada malformada (chave que não é texto, `dx`/`dy` que não são
  // número, chave maior que o teto da chave) não entra nele: passa pelo `pontoDaAncora` a cada render, como antes. Em dev, o StrictMode renderiza 2 vezes e a 2ª passada acha o `Map` já cheio (o React 19 reaproveita o `useMemo` da 1ª): o ganho
  // medido em dev exagera o de produção.
  const resolver = useMemo(() => {
    void reposicao;
    void scopeEl;
    void temCursores;
    void canal;
    const pontos = new Map<string, Ponto | null>();
    let doScope: HTMLElement | null = null;   // o scope de que saíram os pontos do `Map`
    // o cálculo de verdade de UMA seta: o índice dos campos (tentativa 2) e `pontoDaAncora`
    const calcular = (scope: HTMLElement, a: Ancora): Ponto | null => {
      // o `resolver` roda no render (fora do `try/catch` do `pontoDaAncora`): `a` vem da rede, então só se confere o tipo antes de olhar a chave; qualquer outra coisa segue para o `pontoDaAncora`, que nunca lança
      if (typeof a?.chave !== "string" || !a.chave.startsWith(PREFIXO_CAMPO)) return pontoDaAncora(scope, a);   // contêiner não precisa de índice: nenhuma varredura
      let guardado = indiceRef.current;
      if (!guardado || guardado.scope !== scope) {
        const indice = indiceDosCampos(scope);
        if (!indice) return pontoDaAncora(scope, a);   // montar falhou: o comportamento de antes (sem índice)
        guardado = { scope, indice };
        indiceRef.current = guardado;
        // a passada de render é síncrona: quando ela acaba, o índice morre (render que não chega a commitar não o deixa para o próximo); só zera se ainda é ESTE índice
        const este = guardado;
        const zerar = () => { if (indiceRef.current === este) indiceRef.current = null; };
        if (typeof queueMicrotask === "function") queueMicrotask(zerar); else void Promise.resolve().then(zerar);
      }
      return pontoDaAncora(scope, a, guardado.indice);
    };
    return (a: Ancora): Ponto | null => {
      const scope = scopeRef.current;
      if (!scope) return null;
      if (typeof a?.chave !== "string" || typeof a.dx !== "number" || typeof a.dy !== "number" || a.chave.length > MAX_CHAVE) return calcular(scope, a);   // malformada: como antes, sem guardar
      if (doScope !== scope) { pontos.clear(); doScope = scope; }   // o `scopeRef` pode apontar outro elemento antes de o efeito do `scopeEl` trocar o `resolver`: nada do scope velho vale
      const chave = `${a.chave}|${a.dx}|${a.dy}`;   // `dx` e `dy` são números (sem `|`): a chave não confunde `chave`, `dx` e `dy` entre si
      const visto = pontos.get(chave);
      if (visto !== undefined) return visto;   // `null` também é um resultado guardado
      const ponto = calcular(scope, a);
      if (pontos.size >= MAX_PONTOS_DO_TIQUE) pontos.clear();
      pontos.set(chave, ponto);
      return ponto;
    };
  }, [reposicao, scopeEl, temCursores, canal, scopeRef]);

  if (!temCursores || typeof document === "undefined") return null;
  return createPortal(
    <div data-cursores-do-registro className={`pointer-events-none fixed inset-0 z-[60] ${SEM_TRANSICAO}`}>
      <CursoresAoVivo cursores={cursores} resolver={resolver} className={SEM_TRANSICAO} />
    </div>,
    document.body,
  );
}
