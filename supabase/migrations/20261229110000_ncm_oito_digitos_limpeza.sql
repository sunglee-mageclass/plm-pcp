-- NCM so com 8 numeros (T1, parte 2/3) - CORRECAO UNICA do que ja esta gravado, com backup.
-- Pedido do dono (11/dez): "no banco deve ter varios com pontuacao, se puder remova-os para os manter padronizado so com numero".
-- Inverso: supabase/rollback/20261229110000_ncm_oito_digitos_limpeza_down.sql (devolve so quem ainda esta igual ao "depois"; o backup FICA).
--
-- O QUE FAZ (modelos, artigos, aviamentos; TODAS as lojas; sem JWT, entao os gatilhos de pagina nao mordem e o autor da auditoria sai
-- "Sistema"): para cada linha cujo NCM tem algum nao-numero (ncm ~ '[^0-9]') E que, sem os nao-numeros, fecha EXATAMENTE 8 numeros, grava o
-- valor de antes em public._bkp_ncm_digitos (tabela, registro_id, tenant_id, antes, depois, em) e troca o NCM pelos 8 numeros. Nada mais
-- muda na linha (o gatilho de colaboracao sobe o rev: o Sheet aberto desse card leva P0409 "outra pessoa salvou" uma vez).
--   * FICAM DE FORA (nao e erro; relatado por NOTICE, por tabela e por motivo):
--       - travados: produto (modelos) Integravel/Integrado com 'ncm' nos campos da Integracao. A trava impede mexer e o retrato ja entregue
--         ao ERP tem aquele valor - NAO ha bypass da trava (Review Focus 1). Corrigir = Voltar o produto na Integracao, editar, marcar de novo;
--       - nao fecha 8: o valor, sem os nao-numeros, nao tem 8 numeros ("111111", "5806200", "abc", "6109.10"): corrigido a mao quando alguem
--         editar (o gatilho nao bloqueia o resto do registro enquanto o NCM nao mudar).
--   * NOTICE: "ncm_limpeza: <tabela> limpos=N travados=N nao_fecha_8=N vazios=N" (3 linhas) + "ncm_limpeza: total limpos=N". `vazios` =
--     NCM '' ou so espaco (nao e erro e nao entra em nao_fecha_8; a limpeza nao os mexe: so converte o que fecha 8). Os travados/curtos
--     sao LISTADOS pelo Passo 0 do kit (so leitura) - aqui so a contagem.
--   * Liga a porta de sistema app.ncm_sistema='on' (so nesta transacao, restaurada no fim) nos 3 UPDATEs: o gatilho trata "mesmo numero em
--     outra grafia" como "nao mudou" e, sem a porta, deixaria tudo pontuado.
--   * Idempotente: a 2a aplicacao acha 0 candidatos (limpos=0), nao grava backup e nao sobe o rev.
--
-- PRE-CONDICAO: a 20261229100000 aplicada (a funcao do gatilho existe) - a limpeza e a parte 2 da MESMA entrega; sem o gatilho sujeira nova
-- entraria depois dela. TRAVA: so linha (RowExclusive nas 3 tabelas) + cria a tabela de backup (objeto novo, ninguem a le); nada de
-- ShareRowExclusive/AccessExclusive em tabela existente, nada em auth/storage/realtime (CREATE TABLE sem CREATE POLICY). lock_timeout 1500ms
-- vale tambem para travas de LINHA: se alguem estiver editando um desses registros, 55P03 = NADA mudou (txn unica) - rode de novo.
-- _bkp_ncm_digitos: RLS ligada SEM policy + REVOKE ALL de PUBLIC/anon/authenticated (so o dono/RPC DEFINER le). Fica depois da volta.
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>. Banco ANTES do site.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF to_regprocedure('public.fn_ncm_oito_digitos()') IS NULL THEN
    RAISE EXCEPTION 'ncm_limpeza: fn_ncm_oito_digitos ausente - aplique a 20261229100000 antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.integracao_produtos') IS NULL THEN
    RAISE EXCEPTION 'ncm_limpeza: public.integracao_produtos ausente' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE TABLE IF NOT EXISTS public._bkp_ncm_digitos (
  tabela      text        NOT NULL,
  registro_id uuid        NOT NULL,
  tenant_id   uuid,
  antes       text,
  depois      text,
  em          timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public._bkp_ncm_digitos IS
  'Backup da correcao unica 20261229110000 (NCM so numeros): valor de antes/depois por registro. So o inverso le. Nao apagar.';
ALTER TABLE public._bkp_ncm_digitos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bkp_ncm_digitos FROM PUBLIC, anon, authenticated;

DO $limpeza$
DECLARE
  v_limpos int;
  v_travados int;
  v_nao int;
  v_vazios int;
  v_total int := 0;
  v_gate text := current_setting('app.ncm_sistema', true);
BEGIN
  -- Porta de sistema do gatilho trg_ncm_digitos (20261229100000), ligada SO nesta transacao e restaurada no fim: o WHERE de cada UPDATE ja
  -- provou que o valor fecha 8 numeros, e o gatilho, que trata "mesmo numero em outra grafia" como "nao mudou", deixaria o valor PONTUADO
  -- como estava (a limpeza viraria no-op calado: backup gravado, rev subindo, nada limpo).
  PERFORM set_config('app.ncm_sistema', 'on', true);

  -- modelos (exclui os travados: Integravel/Integrado com 'ncm' nos campos)
  WITH alvo AS MATERIALIZED (
    SELECT m.id, m.tenant_id, m.ncm AS antes, regexp_replace(m.ncm, '[^0-9]', '', 'g') AS depois
      FROM public.modelos m
     WHERE m.ncm ~ '[^0-9]'
       AND regexp_replace(m.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
       AND NOT EXISTS (SELECT 1 FROM public.integracao_produtos ip
                        WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos))
       FOR UPDATE OF m
  ), bkp AS (
    INSERT INTO public._bkp_ncm_digitos (tabela, registro_id, tenant_id, antes, depois)
    SELECT 'modelos', id, tenant_id, antes, depois FROM alvo
    RETURNING 1
  )
  UPDATE public.modelos t SET ncm = alvo.depois FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_limpos = ROW_COUNT;
  SELECT count(*) FILTER (WHERE ncm ~ '[^0-9]' AND regexp_replace(ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm !~ '^[0-9]{8}$' AND regexp_replace(ncm, '[^0-9]', '', 'g') !~ '^[0-9]{8}$'
                            AND ncm !~ '^[[:space:]\u00a0]*$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm ~ '^[[:space:]\u00a0]*$')
    INTO v_travados, v_nao, v_vazios FROM public.modelos;
  RAISE NOTICE 'ncm_limpeza: modelos limpos=% travados=% nao_fecha_8=% vazios=%', v_limpos, v_travados, v_nao, v_vazios;
  v_total := v_total + v_limpos;

  -- artigos
  WITH alvo AS MATERIALIZED (
    SELECT a.id, a.tenant_id, a.ncm AS antes, regexp_replace(a.ncm, '[^0-9]', '', 'g') AS depois
      FROM public.artigos a
     WHERE a.ncm ~ '[^0-9]'
       AND regexp_replace(a.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
       FOR UPDATE OF a
  ), bkp AS (
    INSERT INTO public._bkp_ncm_digitos (tabela, registro_id, tenant_id, antes, depois)
    SELECT 'artigos', id, tenant_id, antes, depois FROM alvo
    RETURNING 1
  )
  UPDATE public.artigos t SET ncm = alvo.depois FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_limpos = ROW_COUNT;
  SELECT count(*) FILTER (WHERE ncm ~ '[^0-9]' AND regexp_replace(ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm !~ '^[0-9]{8}$' AND regexp_replace(ncm, '[^0-9]', '', 'g') !~ '^[0-9]{8}$'
                            AND ncm !~ '^[[:space:]\u00a0]*$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm ~ '^[[:space:]\u00a0]*$')
    INTO v_travados, v_nao, v_vazios FROM public.artigos;
  RAISE NOTICE 'ncm_limpeza: artigos limpos=% travados=% nao_fecha_8=% vazios=%', v_limpos, v_travados, v_nao, v_vazios;
  v_total := v_total + v_limpos;

  -- aviamentos
  WITH alvo AS MATERIALIZED (
    SELECT a.id, a.tenant_id, a.ncm AS antes, regexp_replace(a.ncm, '[^0-9]', '', 'g') AS depois
      FROM public.aviamentos a
     WHERE a.ncm ~ '[^0-9]'
       AND regexp_replace(a.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
       FOR UPDATE OF a
  ), bkp AS (
    INSERT INTO public._bkp_ncm_digitos (tabela, registro_id, tenant_id, antes, depois)
    SELECT 'aviamentos', id, tenant_id, antes, depois FROM alvo
    RETURNING 1
  )
  UPDATE public.aviamentos t SET ncm = alvo.depois FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_limpos = ROW_COUNT;
  SELECT count(*) FILTER (WHERE ncm ~ '[^0-9]' AND regexp_replace(ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm !~ '^[0-9]{8}$' AND regexp_replace(ncm, '[^0-9]', '', 'g') !~ '^[0-9]{8}$'
                            AND ncm !~ '^[[:space:]\u00a0]*$'),
         count(*) FILTER (WHERE ncm IS NOT NULL AND ncm ~ '^[[:space:]\u00a0]*$')
    INTO v_travados, v_nao, v_vazios FROM public.aviamentos;
  RAISE NOTICE 'ncm_limpeza: aviamentos limpos=% travados=% nao_fecha_8=% vazios=%', v_limpos, v_travados, v_nao, v_vazios;
  v_total := v_total + v_limpos;

  RAISE NOTICE 'ncm_limpeza: total limpos=% (backup em public._bkp_ncm_digitos)', v_total;
  PERFORM set_config('app.ncm_sistema', coalesce(v_gate, ''), true);
END
$limpeza$;

COMMIT;
