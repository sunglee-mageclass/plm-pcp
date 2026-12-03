-- Inverso de 20261221100000_fechamento_colunas_permissoes: tira os 3 CHECKs e as 6 colunas *_fechado_* de public.modelos, devolve o texto de antes de
-- _exige_delegacao_preco (so as 2 chaves de preco; md5 409b4cf8b14718504215e13e1c0d1e28) e apaga as linhas das 2 permissoes
-- (criacao_planejamento:fechar_custo / :fechar_preco) em user_permissions e papel_permissoes.
-- Rodar ANTES do _down de 20261211100000 (LIFO): aquele DROPA _exige_delegacao_preco.
-- DESTRUTIVO (perde quem fechou/quando): RECUSA (P0001 fechamento_down) enquanto houver algum card fechado (qualquer *_fechado_por_nome/_em
-- nao nulo) ou se qualquer outra coisa referenciar as colunas; so roda com a confirmacao do dono: SET LOCAL app.confirmo_apagar_fechamento='sim'.
-- Desfazer ANTES as tasks seguintes da frente (RPCs/gatilho de fechamento citam as colunas).
-- DROP COLUMN pega ACCESS EXCLUSIVE em public.modelos ate o COMMIT: HORARIO CALMO; lock_timeout 500ms + 3 tentativas (55P03 = nada mudou).
-- As linhas de permissao apagadas incluem as que a pessoa ajustou depois do deploy (nao ha como distinguir do backfill).
-- Idempotente (IF EXISTS). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '500ms';

DO $down$
DECLARE
  i int;
  v_fechados bigint := 0;
  v_col text;
BEGIN
  -- dados gravados? (so conta as colunas que existem)
  FOREACH v_col IN ARRAY ARRAY['custo_fechado_por_nome','custo_fechado_em','preco_varejo_fechado_por_nome','preco_varejo_fechado_em','preco_atacado_fechado_por_nome','preco_atacado_fechado_em'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = v_col) THEN
      EXECUTE format('SELECT count(*) FROM public.modelos WHERE %I IS NOT NULL', v_col) INTO i;
      v_fechados := v_fechados + i;
    END IF;
  END LOOP;
  IF v_fechados > 0 AND coalesce(current_setting('app.confirmo_apagar_fechamento', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'fechamento_down: ha % valor(es) de fechamento gravado(s) em modelos - apagar perde quem fechou/quando; confirme com SET LOCAL app.confirmo_apagar_fechamento=''sim''', v_fechados USING ERRCODE = 'P0001';
  END IF;
  -- funcao que cita as colunas = a frente seguinte ainda esta no banco
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.prokind = 'f'
                AND p.prosrc ~ '(custo|preco_varejo|preco_atacado)_fechado_(por_nome|em)') THEN
    RAISE EXCEPTION 'fechamento_down: ha funcao em public que cita as colunas *_fechado_* - desfaca antes as tasks seguintes do fechamento' USING ERRCODE = 'P0001';
  END IF;

  FOR i IN 1..3 LOOP
    BEGIN
      ALTER TABLE public.modelos
        DROP CONSTRAINT IF EXISTS modelos_custo_fechado_par_chk,
        DROP CONSTRAINT IF EXISTS modelos_preco_varejo_fechado_par_chk,
        DROP CONSTRAINT IF EXISTS modelos_preco_atacado_fechado_par_chk,
        DROP COLUMN IF EXISTS custo_fechado_por_nome,
        DROP COLUMN IF EXISTS custo_fechado_em,
        DROP COLUMN IF EXISTS preco_varejo_fechado_por_nome,
        DROP COLUMN IF EXISTS preco_varejo_fechado_em,
        DROP COLUMN IF EXISTS preco_atacado_fechado_por_nome,
        DROP COLUMN IF EXISTS preco_atacado_fechado_em;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'fechamento_down: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $down$;

-- _exige_delegacao_preco volta ao texto da 20261211100000 (so preco_venda/preco_atacado). Guarda: aceita o texto desta frente ou ja o de antes.
DO $g$
DECLARE v text;
BEGIN
  IF to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure));
    IF v NOT IN ('fd8ea531be3a4a7d18ac8323885f3c66', '409b4cf8b14718504215e13e1c0d1e28') THEN
      RAISE EXCEPTION 'fechamento_down: _exige_delegacao_preco com texto inesperado (md5 %) - outra frente mexeu', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END $g$;
CREATE OR REPLACE FUNCTION public._exige_delegacao_preco(_atual jsonb, _novo jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k text;
  v_ver_atual boolean; v_edt_atual boolean; v_ver_novo boolean; v_edt_novo boolean;
BEGIN
  IF public.is_super_admin() THEN RETURN; END IF;
  FOREACH k IN ARRAY ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado'] LOOP
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_atual, v_edt_atual
      FROM jsonb_array_elements(coalesce(_atual, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_novo, v_edt_novo
      FROM jsonb_array_elements(coalesce(_novo, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    IF (v_ver_novo IS DISTINCT FROM v_ver_atual OR v_edt_novo IS DISTINCT FROM v_edt_atual)
       AND NOT public._pode_editar_preco(k) THEN
      RAISE EXCEPTION 'preco_sem_delegacao: %', k USING ERRCODE = '42501';
    END IF;
  END LOOP;
END
$function$;
REVOKE EXECUTE ON FUNCTION public._exige_delegacao_preco(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

DELETE FROM public.user_permissions WHERE pagina IN ('criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco');
DELETE FROM public.papel_permissoes WHERE pagina IN ('criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco');
COMMIT;
