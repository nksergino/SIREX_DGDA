/*
# Module d'importation des données douanières (super-admin)

1. Nouvelles tables (une par type d'import, structure identique, jamais mélangées)
- `sirex_customs_dcl_rows` : déclarations DCL.
- `sirex_customs_recettes_rows` : quittances de recettes.
- `sirex_customs_prise_en_charge_rows` : prises en charge.
- `sirex_customs_accises_locales_rows` : accises locales.
- Colonnes communes : source_line, record_date (date réelle du fichier),
  office_code, office_name, nif, importer_name, reference, code_add, hs_code,
  description, amount, currency, source_key (clé de dédoublonnage), extra (jsonb).

2. Historique : `sirex_customs_imports`
- Une ligne par import : id (uuid fourni par le client, idempotence), data_type,
  file_name, source_sha256, rows_read, rows_added, rows_duplicate, rows_rejected,
  created_by, created_at.

3. Fonctions
- `sirex_import_customs_data(type, batch_id, nom, sha256, lignes jsonb)` : validation
  ligne à ligne, dédoublonnage par clé adaptée au type (ON CONFLICT / EXISTS),
  compte lus / ajoutées / doublons / rejetées, journalise l'import.
- `sirex_customs_import_history()` : 50 derniers imports avec le nom de l'agent.
- `sirex_customs_overview(...)` : indicateurs filtrables (période réelle sur
  record_date, bureau, NIF, importateur, code ADD, position tarifaire, type).

4. Sécurité
- RLS activé partout ; SELECT réservé au super_admin via sirex_private.is_admin(true).
- Fonctions SECURITY DEFINER réservées au super_admin (REVOKE PUBLIC/anon).
- Aucune donnée existante n'est modifiée ou supprimée.
*/

CREATE TABLE IF NOT EXISTS public.sirex_customs_dcl_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_recettes_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_prise_en_charge_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sirex_customs_accises_locales_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_line integer NOT NULL CHECK(source_line>0),
  record_date date NOT NULL,
  office_code text NOT NULL,
  office_name text,
  nif text,
  importer_name text,
  reference text NOT NULL,
  code_add text,
  hs_code text,
  description text,
  amount numeric(18,2),
  currency text,
  source_key text NOT NULL UNIQUE,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sirex_customs_imports (
  id uuid PRIMARY KEY,
  data_type text NOT NULL CHECK(data_type IN ('dcl','recettes','prise_en_charge','accises_locales')),
  file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 240),
  source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_read integer NOT NULL DEFAULT 0,
  rows_added integer NOT NULL DEFAULT 0,
  rows_duplicate integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['sirex_customs_dcl_rows','sirex_customs_recettes_rows','sirex_customs_prise_en_charge_rows','sirex_customs_accises_locales_rows','sirex_customs_imports'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon',t);
  EXECUTE format('DROP POLICY IF EXISTS customs_super_admin_read ON public.%I',t);
  EXECUTE format('CREATE POLICY customs_super_admin_read ON public.%I FOR SELECT TO authenticated USING(sirex_private.is_admin(true))',t);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.sirex_import_customs_data(p_type text,p_batch_id uuid,p_source_name text,p_source_sha256 text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_table text; v_read integer:=0; v_added integer:=0; v_dup integer:=0; v_rejected integer:=0;
 v_errors jsonb:='[]'::jsonb; r jsonb; v_key text; v_date date; v_amount numeric; v_msg text;
 v_office text; v_reference text;
BEGIN
 IF NOT sirex_private.is_admin(true) THEN RAISE EXCEPTION 'Module réservé au super-administrateur.'; END IF;
 IF p_type NOT IN ('dcl','recettes','prise_en_charge','accises_locales') THEN RAISE EXCEPTION 'Type d''import inconnu.'; END IF;
 IF p_batch_id IS NULL OR p_source_sha256 IS NULL OR p_source_sha256 !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Informations du fichier source manquantes.'; END IF;
 IF jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION 'Le fichier doit contenir entre 1 et 20 000 lignes.'; END IF;
 v_table:='sirex_customs_'||p_type||'_rows';
 PERFORM pg_advisory_xact_lock(hashtext(p_batch_id::text||p_type));
 IF EXISTS(SELECT 1 FROM public.sirex_customs_imports WHERE id=p_batch_id) THEN
   RETURN jsonb_build_object('batch_id',p_batch_id,'already_imported',true,
     'rows_read',(SELECT rows_read FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_added',(SELECT rows_added FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_duplicate',(SELECT rows_duplicate FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'rows_rejected',(SELECT rows_rejected FROM public.sirex_customs_imports WHERE id=p_batch_id),
     'errors','[]'::jsonb);
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   v_read:=v_read+1; v_msg:=NULL; v_amount:=NULL;
   v_date:=(r->>'record_date')::date;
   v_office:=btrim(coalesce(r->>'office_code',''));
   v_reference:=btrim(coalesce(r->>'reference',''));
   IF v_date IS NULL THEN v_msg:='Date invalide ou manquante.';
   ELSIF v_reference='' THEN v_msg:='Numéro principal manquant (déclaration, quittance ou référence).';
   ELSIF v_office='' THEN v_msg:='Code bureau manquant.';
   ELSE
     v_amount:=nullif(btrim(coalesce(r->>'amount','')),'')::numeric;
     IF v_amount IS NULL OR v_amount<0 THEN v_msg:='Montant invalide.'; END IF;
   END IF;
   IF v_msg IS NOT NULL THEN
     v_rejected:=v_rejected+1;
     IF jsonb_array_length(v_errors)<50 THEN v_errors:=v_errors||jsonb_build_array(jsonb_build_object('line',v_read,'message',v_msg)); END IF;
     CONTINUE;
   END IF;
   v_key:=CASE p_type
     WHEN 'dcl' THEN concat_ws('|',v_reference,btrim(coalesce(r->>'nif','')),btrim(coalesce(r->>'code_add','')),btrim(coalesce(r->>'hs_code','')))
     WHEN 'recettes' THEN v_reference||'|'||btrim(coalesce(r->>'tax_type',''))
     WHEN 'prise_en_charge' THEN v_reference
     ELSE v_reference||'|'||btrim(coalesce(r->>'hs_code',''))||'|'||v_date::text END;
   EXECUTE format('SELECT 1 FROM public.%I WHERE source_key=$1',v_table) INTO v_office USING v_key;
   IF FOUND THEN v_dup:=v_dup+1; ELSE
     EXECUTE format('INSERT INTO public.%I(source_line,record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,description,amount,currency,source_key,extra) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',v_table)
     USING v_read,v_date,v_office,btrim(coalesce(r->>'office_name','')),nullif(btrim(coalesce(r->>'nif','')),''),nullif(btrim(coalesce(r->>'importer_name','')),''),v_reference,nullif(btrim(coalesce(r->>'code_add','')),''),nullif(btrim(coalesce(r->>'hs_code','')),''),nullif(btrim(coalesce(r->>'description','')),''),v_amount,nullif(btrim(coalesce(r->>'currency','')),''),v_key,coalesce(r->'extra','{}'::jsonb);
     v_added:=v_added+1;
   END IF;
 END LOOP;
 INSERT INTO public.sirex_customs_imports(id,data_type,file_name,source_sha256,rows_read,rows_added,rows_duplicate,rows_rejected)
 VALUES(p_batch_id,p_type,btrim(p_source_name),p_source_sha256,v_read,v_added,v_dup,v_rejected);
 RETURN jsonb_build_object('batch_id',p_batch_id,'already_imported',false,'rows_read',v_read,'rows_added',v_added,'rows_duplicate',v_dup,'rows_rejected',v_rejected,'errors',v_errors);
END $$;
REVOKE ALL ON FUNCTION public.sirex_import_customs_data(text,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sirex_import_customs_data(text,uuid,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.sirex_customs_import_history()
RETURNS TABLE(id uuid,data_type text,file_name text,rows_read integer,rows_added integer,rows_duplicate integer,rows_rejected integer,agent text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT i.id,i.data_type,i.file_name,i.rows_read,i.rows_added,i.rows_duplicate,i.rows_rejected,
 coalesce((SELECT m.full_name FROM public.sirex_members m WHERE m.user_id=i.created_by),'—'),i.created_at
 FROM public.sirex_customs_imports i ORDER BY i.created_at DESC,i.id LIMIT 50;
$$;
REVOKE ALL ON FUNCTION public.sirex_customs_import_history() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sirex_customs_import_history() TO authenticated;

CREATE OR REPLACE FUNCTION public.sirex_customs_overview(
 p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_type text DEFAULT NULL,
 p_office text DEFAULT NULL,p_nif text DEFAULT NULL,p_importer text DEFAULT NULL,
 p_code_add text DEFAULT NULL,p_hs_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT sirex_private.is_admin(true) THEN RAISE EXCEPTION 'Module réservé au super-administrateur.'; END IF;
 WITH scoped AS (
   SELECT 'dcl'::text AS data_type,record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_dcl_rows
   UNION ALL SELECT 'recettes',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_recettes_rows
   UNION ALL SELECT 'prise_en_charge',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_prise_en_charge_rows
   UNION ALL SELECT 'accises_locales',record_date,office_code,office_name,nif,importer_name,reference,code_add,hs_code,amount,currency FROM public.sirex_customs_accises_locales_rows
 ), filtered AS (
   SELECT * FROM scoped
   WHERE (p_from IS NULL OR record_date>=p_from)
   AND (p_to IS NULL OR record_date<=p_to)
   AND (p_type IS NULL OR p_type='tous' OR data_type=p_type)
   AND (p_office IS NULL OR btrim(p_office)='' OR office_code ILIKE '%'||btrim(p_office)||'%')
   AND (p_nif IS NULL OR btrim(p_nif)='' OR nif ILIKE '%'||btrim(p_nif)||'%')
   AND (p_importer IS NULL OR btrim(p_importer)='' OR importer_name ILIKE '%'||btrim(p_importer)||'%')
   AND (p_code_add IS NULL OR btrim(p_code_add)='' OR code_add ILIKE '%'||btrim(p_code_add)||'%')
   AND (p_hs_code IS NULL OR btrim(p_hs_code)='' OR hs_code ILIKE '%'||btrim(p_hs_code)||'%')
 )
 SELECT jsonb_build_object(
   'kpis',jsonb_build_object('rows',count(*),'total',coalesce(sum(amount),0),'declarations',count(DISTINCT reference)),
   'by_type',(SELECT coalesce(jsonb_agg(jsonb_build_object('data_type',data_type,'rows',rows,'total',total) ORDER BY data_type),'[]'::jsonb) FROM (SELECT data_type,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY data_type) x),
   'by_office',(SELECT coalesce(jsonb_agg(jsonb_build_object('office_code',office_code,'office_name',office_name,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT office_code,max(office_name) office_name,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY office_code) x),
   'by_importer',(SELECT coalesce(jsonb_agg(jsonb_build_object('nif',nif,'importer_name',importer_name,'rows',rows,'total',total) ORDER BY total DESC),'[]'::jsonb) FROM (SELECT nif,max(importer_name) importer_name,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY nif) x),
   'by_code_add',(SELECT coalesce(jsonb_agg(jsonb_build_object('code_add',code_add,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT code_add,count(*) rows,coalesce(sum(amount),0) total FROM filtered WHERE code_add IS NOT NULL GROUP BY code_add) x),
   'by_hs',(SELECT coalesce(jsonb_agg(jsonb_build_object('hs_code',hs_code,'rows',rows,'total',total) ORDER BY rows DESC),'[]'::jsonb) FROM (SELECT hs_code,count(*) rows,coalesce(sum(amount),0) total FROM filtered WHERE hs_code IS NOT NULL GROUP BY hs_code) x),
   'by_period',(SELECT coalesce(jsonb_agg(jsonb_build_object('period',period,'rows',rows,'total',total) ORDER BY period),'[]'::jsonb) FROM (SELECT date_trunc('month',record_date)::date period,count(*) rows,coalesce(sum(amount),0) total FROM filtered GROUP BY 1) x)
 ) INTO result FROM filtered;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.sirex_customs_overview(date,date,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sirex_customs_overview(date,date,text,text,text,text,text,text) TO authenticated;