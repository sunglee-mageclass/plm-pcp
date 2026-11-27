-- Opcional, DEPOIS do _down e com o SITE ja voltado: apaga a COLUNA modelos.keywords (PERDE o que foi digitado por produto).
-- Exige: SET app.confirmo_apagar_keywords_produto = 'sim' (na mesma sessao) E as 3 funcoes ja com o texto de ANTES
-- (o _down aplicado). LIFO: a leitura (20261217110000) tem de ter sido desfeita antes (ela le modelos.keywords).
-- AccessExclusive em `modelos` por ms (lock_timeout 1500ms; 55P03 = nada mudou, rodar de novo; horario calmo).
-- Uso: psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_keywords_produto='sim'" -f este_arquivo (ou SET na sessao do -f).
BEGIN;
SET LOCAL lock_timeout = '1500ms';
DO $guard$
DECLARE v_md5 text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_keywords_produto', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'keywords_produto_down_drop: confirme com SET app.confirmo_apagar_keywords_produto = ''sim'' (apaga modelos.keywords e o que foi digitado)' USING ERRCODE = 'P0001';
  END IF;
  -- LIFO: a LEITURA (20261217110000) le modelos.keywords; com ela viva o DROP quebraria o retrato da Integracao e o Export.
  v_md5 := md5(pg_get_functiondef('public._integracao_retrato_core(uuid,text[],jsonb)'::regprocedure));
  IF v_md5 <> '2635e1833654111858a301f7ef06ccf1' THEN
    RAISE EXCEPTION 'kw_down_drop: desfaca antes a leitura (20261217110000_down) - _integracao_retrato_core ainda le keywords (md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'::regprocedure));
  IF v_md5 <> 'b91b4316e3242459b0eff955c248ed93' THEN
    RAISE EXCEPTION 'kw_down_drop: desfaca antes a leitura (20261217110000_down) - _exportar_produtos_core ainda le keywords (md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure));
  IF v_md5 <> '5e076ef39182f7740c622c159f01b31c' THEN
    RAISE EXCEPTION 'keywords_produto_down_drop: salvar_card_planejamento ainda nao voltou ao texto de antes (aplique o _down primeiro; md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure));
  IF v_md5 <> '72a6945a510e13e11d9b64fe5a42c66a' THEN
    RAISE EXCEPTION 'keywords_produto_down_drop: exportar_salvar_produtos ainda nao voltou ao texto de antes (aplique o _down primeiro; md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef('public.fn_integracao_trava_modelos()'::regprocedure));
  IF v_md5 <> '6e98c10d13c469a910c778f66354aac3' THEN
    RAISE EXCEPTION 'keywords_produto_down_drop: fn_integracao_trava_modelos ainda nao voltou ao texto de antes (aplique o _down primeiro; md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guard$;

ALTER TABLE public.modelos DROP COLUMN IF EXISTS keywords;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'keywords') THEN
    RAISE EXCEPTION 'keywords_produto_down_drop: coluna ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$post$;

NOTIFY pgrst, 'reload schema';
COMMIT;
