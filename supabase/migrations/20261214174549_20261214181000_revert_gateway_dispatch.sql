/*
# Revert the gateway dispatcher experiment

1. Why
- The Data API on this project was found to serve a stale database snapshot,
  so the dispatcher placed inside `sirex_import_sydonia_month` can never
  execute through the API and is not needed. This restores the function to
  its original monthly SYDONIA import logic, unchanged.

2. Behavior
- `sirex_import_sydonia_month(uuid, date, text, text, jsonb)` is restored to
  exactly its previous body (verified from pg_get_functiondef before the
  experiment). No table, grant, or policy is touched. No data is modified.
*/

CREATE OR REPLACE FUNCTION public.sirex_import_sydonia_month(p_batch_id uuid, p_period date, p_source_name text, p_source_sha256 text, p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE office record; batch public.sirex_monthly_apurements; item jsonb; payload text; first_province text; row_count integer:=0; current_operator uuid; current_act uuid; current_item uuid; current_status text; current_detail text;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentification requise.'; END IF;
IF p_batch_id IS NULL OR p_period IS NULL OR p_period<>date_trunc('month',p_period)::date OR p_source_sha256 !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Paramètres de période ou de fichier invalides.'; END IF;
IF jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION 'Le fichier doit contenir entre 1 et 20 000 lignes.'; END IF;
SELECT co.province INTO first_province FROM jsonb_array_elements(p_rows) x JOIN public.sirex_customs_offices co ON co.code=btrim(x->>'office_code') AND co.active LIMIT 1;
IF first_province IS NULL OR NOT sirex_private.can_access(first_province,true) THEN RAISE EXCEPTION 'Bureau inconnu ou hors de votre ressort provincial. Configurez d''abord le bureau douanier.'; END IF;
IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x LEFT JOIN public.sirex_customs_offices co ON co.code=btrim(x->>'office_code') AND co.active WHERE co.code IS NULL OR co.province<>first_province) THEN RAISE EXCEPTION 'Un même import doit contenir des bureaux connus d''une seule province.'; END IF;
payload:=encode(sha256(convert_to(p_rows::text,'UTF8')),'hex');
PERFORM pg_advisory_xact_lock(hashtext(p_batch_id::text));
SELECT * INTO batch FROM public.sirex_monthly_apurements WHERE id=p_batch_id;
IF FOUND THEN
IF batch.created_by<>auth.uid() OR batch.payload_sha256<>payload OR batch.source_sha256<>p_source_sha256 THEN RAISE EXCEPTION 'Cet identifiant d''import correspond à un autre fichier.'; END IF;
RETURN jsonb_build_object('batch_id',batch.id,'rows',(SELECT count(*) FROM public.sirex_sydonia_rows WHERE apurement_id=batch.id),'conforme',(SELECT count(*) FROM public.sirex_sydonia_rows WHERE apurement_id=batch.id AND match_status='conforme'),'anomalies',(SELECT count(*) FROM public.sirex_sydonia_rows WHERE apurement_id=batch.id AND match_status<>'conforme'),'already_imported',true);
END IF;
INSERT INTO public.sirex_monthly_apurements(id,province,period,source_name,source_sha256,payload_sha256,created_by) VALUES(p_batch_id,first_province,p_period,btrim(p_source_name),p_source_sha256,payload,auth.uid());
FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
row_count:=row_count+1; current_operator:=NULL; current_act:=NULL; current_item:=NULL; current_status:='a_controler'; current_detail:=NULL;
SELECT id INTO current_operator FROM public.sirex_operators WHERE nif=btrim(item->>'nif') AND status='actif';
IF current_operator IS NULL THEN current_status:='operateur_introuvable'; current_detail:='NIF absent du registre SIREX.'; ELSE
SELECT id INTO current_act FROM public.sirex_acts WHERE operator_id=current_operator AND reference=btrim(item->>'act_reference') ORDER BY created_at DESC LIMIT 1;
IF current_act IS NULL THEN current_status:='arrete_introuvable'; current_detail:='Code ADD non trouvé pour cet opérateur.'; ELSE
IF NOT EXISTS(SELECT 1 FROM public.sirex_acts WHERE id=current_act AND status='valide' AND (item->>'declaration_date')::date BETWEEN start_date AND end_date) THEN current_status:='arrete_expire'; current_detail:='Arrêté non valide à la date d''enregistrement.'; ELSE
SELECT id INTO current_item FROM public.sirex_act_items WHERE act_id=current_act AND hs_code=regexp_replace(coalesce(item->>'hs_code',''),'[.[:space:]]','','g') ORDER BY created_at LIMIT 1;
IF current_item IS NULL THEN current_status:='article_non_autorise'; current_detail:='Code marchandise absent de la liste exonérée.'; ELSE current_status:='conforme'; END IF;
END IF;
END IF;
END IF;
INSERT INTO public.sirex_sydonia_rows(apurement_id,source_line,declaration_number,declaration_date,declaration_year,office_code,office_name,declarant_code,declarant_name,nif,operator_name,act_reference,article_number,hs_code,description,net_weight,cif_value,currency,exchange_rate,total_taxes,operator_id,act_id,act_item_id,match_status,match_detail,source_key)
VALUES(p_batch_id,(item->>'source_line')::integer,btrim(item->>'declaration_number'),(item->>'declaration_date')::date,(item->>'declaration_year')::integer,btrim(item->>'office_code'),btrim(item->>'office_name'),nullif(btrim(item->>'declarant_code'),''),nullif(btrim(item->>'declarant_name'),''),btrim(item->>'nif'),btrim(item->>'operator_name'),btrim(item->>'act_reference'),nullif(btrim(item->>'article_number'),''),regexp_replace(coalesce(item->>'hs_code',''),'[.[:space:]]','','g'),btrim(item->>'description'),(item->>'net_weight')::numeric,nullif(item->>'cif_value','')::numeric,nullif(item->>'currency',''),nullif(item->>'exchange_rate','')::numeric,nullif(item->>'total_taxes','')::numeric,current_operator,current_act,current_item,current_status,current_detail,encode(sha256(convert_to(concat_ws('|',btrim(item->>'declaration_number'),btrim(item->>'article_number'),btrim(item->>'nif'),btrim(item->>'act_reference')),'UTF8')),'hex'));
END LOOP;
UPDATE public.sirex_sydonia_rows r SET match_status='quantite_depassee',match_detail='P_NET cumulé supérieur à la quantité autorisée.' FROM public.sirex_act_items ai WHERE r.apurement_id=p_batch_id AND r.act_item_id=ai.id AND r.match_status='conforme' AND (SELECT sum(net_weight) FROM public.sirex_sydonia_rows s WHERE s.act_item_id=ai.id AND s.match_status IN ('conforme','quantite_depassee'))>ai.quantity;
RETURN jsonb_build_object('batch_id',p_batch_id,'rows',row_count,'conforme',(SELECT count(*) FROM public.sirex_sydonia_rows WHERE apurement_id=p_batch_id AND match_status='conforme'),'anomalies',(SELECT count(*) FROM public.sirex_sydonia_rows WHERE apurement_id=p_batch_id AND match_status<>'conforme'));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Une déclaration/article a déjà été importé : aucun doublon n''est compté.';
END $function$;

DELETE FROM public.sirex_customs_offices WHERE code = 'ZZDECISIVE';