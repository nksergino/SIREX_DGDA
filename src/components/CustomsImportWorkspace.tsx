import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, History, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Member, money } from '@/lib/domain';
import { customsTypeLabels, CustomsDataType, CustomsPreview, parseCustomsWorkbook } from '@/lib/customsDataImport';

type ImportHistoryRow = { id: string; data_type: string; file_name: string; rows_read: number; rows_added: number; rows_duplicate: number; rows_rejected: number; agent: string; created_at: string };
type ImportResult = { rows_read: number; rows_added: number; rows_duplicate: number; rows_rejected: number; errors: Array<{ line: number; message: string }> };
type Overview = {
  kpis: { rows: number; total: number; declarations: number };
  by_type: Array<{ data_type: string; rows: number; total: number }>;
  by_office: Array<{ office_code: string; office_name: string | null; rows: number; total: number }>;
  by_importer: Array<{ nif: string | null; importer_name: string | null; rows: number; total: number }>;
  by_period: Array<{ period: string; rows: number; total: number }>;
};

const typeKeys: Record<CustomsDataType, (row: { reference: string; nif: string; code_add: string; hs_code: string; tax_type: string; record_date: string }) => string> = {
  dcl: r => `${r.reference}|${r.nif}|${r.code_add}|${r.hs_code}`,
  recettes: r => `${r.reference}|${r.tax_type}`,
  prise_en_charge: r => r.reference,
  accises_locales: r => `${r.reference}|${r.hs_code}|${r.record_date}`,
};

const fieldLabels: Record<string, string> = {
  record_date: 'Date', office_code: 'Code bureau', office_name: 'Nom bureau', nif: 'NIF',
  importer_name: 'Importateur', reference: 'Référence', code_add: 'Code ADD',
  hs_code: 'Position tarifaire', description: 'Désignation', amount: 'Montant', currency: 'Devise', tax_type: 'Type de recette',
};

export default function CustomsImportWorkspace({ member }: { member: Member }) {
  const [type, setType] = useState<CustomsDataType>('dcl');
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [hash, setHash] = useState('');
  const [preview, setPreview] = useState<CustomsPreview | null>(null);
  const [duplicates, setDuplicates] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [history, setHistory] = useState<ImportHistoryRow[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [filters, setFilters] = useState({ p_type: 'tous', p_from: '', p_to: '', p_office: '', p_nif: '', p_importer: '', p_code_add: '', p_hs_code: '' });
  const inputRef = useRef<HTMLInputElement>(null);

  const loadHistory = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('sirex_customs_import_history');
    if (!rpcError) setHistory((data ?? []) as ImportHistoryRow[]);
  }, []);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const loadOverview = useCallback(async () => {
    const f = filters;
    const { data, error: rpcError } = await supabase.rpc('sirex_customs_overview', {
      p_type: f.p_type === 'tous' ? null : f.p_type,
      p_from: f.p_from || null, p_to: f.p_to || null,
      p_office: f.p_office || null, p_nif: f.p_nif || null, p_importer: f.p_importer || null,
      p_code_add: f.p_code_add || null, p_hs_code: f.p_hs_code || null,
    });
    if (!rpcError) setOverview(data as Overview);
  }, [filters]);
  useEffect(() => { void loadOverview(); }, [loadOverview]);

  function reset() {
    setFile(null); setPreview(null); setHash(''); setResult(null); setDuplicates(0); setError('');
    if (inputRef.current) inputRef.current.value = '';
  }

  async function handleFile(next: File | null) {
    setResult(null); setError('');
    if (!next) return;
    setFile(next);
    setParsing(true);
    try {
      const parsed = await parseCustomsWorkbook(next, type);
      const seen = new Set<string>();
      const keyOf = typeKeys[parsed.preview.type];
      let dup = 0;
      for (const row of parsed.preview.rows) { const key = keyOf(row); if (seen.has(key)) dup += 1; else seen.add(key); }
      setDuplicates(dup);
      setHash(parsed.hash);
      setPreview(parsed.preview);
    } catch (parseError) {
      setFile(null); setPreview(null);
      setError(parseError instanceof Error ? parseError.message : 'Fichier illisible.');
    } finally { setParsing(false); }
  }

  async function runImport() {
    if (!preview || !file || !hash) return;
    setImporting(true); setError('');
    try {
      const payload = preview.rows.map(row => ({
        record_date: row.record_date, office_code: row.office_code, office_name: row.office_name,
        nif: row.nif, importer_name: row.importer_name, reference: row.reference,
        code_add: row.code_add, hs_code: row.hs_code, description: row.description,
        amount: row.amount === null ? '' : String(row.amount), currency: row.currency, tax_type: row.tax_type, extra: row.extra,
      }));
      const { data, error: rpcError } = await supabase.rpc('sirex_import_customs_data', {
        p_type: preview.type, p_batch_id: crypto.randomUUID(), p_source_name: file.name, p_source_sha256: hash, p_rows: payload,
      });
      if (rpcError) throw rpcError;
      const res = data as unknown as ImportResult;
      setResult({ rows_read: res.rows_read, rows_added: res.rows_added, rows_duplicate: res.rows_duplicate, rows_rejected: res.rows_rejected, errors: (res.errors ?? []) as Array<{ line: number; message: string }> });
      reset(); void loadHistory(); void loadOverview();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Import refusé par le serveur.');
    } finally { setImporting(false); }
  }

  const typeEntries = Object.entries(customsTypeLabels) as Array<[CustomsDataType, string]>;

  return <section className="workspace-page">
    <div className="workspace-title">
      <div>
        <p className="eyebrow">Données SYDONIA · Super-administrateur</p>
        <h1>Importation des données douanières</h1>
        <p className="page-subtitle">Chargez un fichier Excel (.xls / .xlsx) par catégorie : chaque type est enregistré dans sa table dédiée, jamais mélangé.</p>
      </div>
      <button className="secondary-button" onClick={() => { void loadHistory(); void loadOverview(); }}><RefreshCw size={16} /> Actualiser</button>
    </div>

    <div className="panel" style={{ padding: 20 }}>
      <p className="eyebrow">Étape 1 · Type de données</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {typeEntries.map(([value, label]) => (
          <button key={value} type="button" onClick={() => { setType(value); reset(); }}
            style={{ padding: '8px 16px', borderRadius: 999, border: `1px solid ${type === value ? 'var(--accent, #0e7490)' : '#d5dde5'}`, background: type === value ? 'var(--accent, #0e7490)' : '#fff', color: type === value ? '#fff' : '#334155', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
            {label}
          </button>
        ))}
      </div>
      <p className="eyebrow" style={{ marginTop: 18 }}>Étape 2 · Fichier Excel</p>
      <div className="import-dropzone" onClick={() => inputRef.current?.click()} role="button" tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click(); }}>
        <FileSpreadsheet size={26} />
        <div>
          <strong>{file ? file.name : 'Choisir un fichier .xls ou .xlsx'}</strong>
          <span>{file ? `${Math.round(file.size / 1024)} Ko · cliquez pour changer` : 'Le fichier est analysé sur votre poste avant tout envoi : colonnes reconnues, dates, montants et doublons sont vérifiés.'}</span>
        </div>
        {parsing && <Loader2 size={18} className="spin" />}
        <input ref={inputRef} type="file" accept=".xls,.xlsx" hidden onChange={e => void handleFile(e.target.files?.[0] ?? null)} />
      </div>

      {error && <div className="form-error" style={{ marginTop: 14 }}><AlertCircle size={16} />{error}</div>}

      {preview && <div style={{ marginTop: 20 }}>
        <p className="eyebrow">Étape 3 · Vérification avant import — {customsTypeLabels[preview.type]}</p>
        <div className="operator-summary" style={{ margin: '10px 0 16px' }}>
          <div><span>Colonnes reconnues</span><strong>{preview.recognized.length}</strong></div>
          <div><span>Lignes exploitables</span><strong>{preview.rows.length}</strong></div>
          <div><span>Doublons (dans le fichier)</span><strong>{duplicates}</strong></div>
          <div><span>Lignes rejetées</span><strong>{preview.issues.length}</strong></div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          {preview.recognized.map(item => (
            <span key={item.field} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '4px 10px', borderRadius: 999, background: '#e7f5f1', color: '#0d5c4d' }}>
              <CheckCircle2 size={12} /> {fieldLabels[item.field] ?? item.field} ← {item.column}
            </span>
          ))}
        </div>
        {preview.issues.length > 0 && <div className="form-error" style={{ marginBottom: 14 }}>
          <AlertCircle size={16} />
          <span>{preview.issues.length} ligne(s) seront rejetées, par exemple : ligne {preview.issues[0].line} — {preview.issues[0].message}</span>
        </div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Ligne</th><th>Date</th><th>Bureau</th><th>NIF</th><th>Importateur</th><th>Référence</th><th>Pos. tarifaire</th><th>Montant</th></tr></thead>
            <tbody>{preview.rows.slice(0, 10).map(row => <tr key={row.source_line}>
              <td>{row.source_line}</td><td>{row.record_date}</td><td>{row.office_code}</td><td>{row.nif || '—'}</td>
              <td>{row.importer_name || '—'}</td><td>{row.reference}</td><td>{row.hs_code || '—'}</td>
              <td>{row.amount === null ? '—' : money(row.amount, row.currency || 'USD')}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: '#64748b', margin: '8px 0 14px' }}>Aperçu des 10 premières lignes sur {preview.rows.length}.</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="primary-button" onClick={() => void runImport()} disabled={importing}>
            {importing ? 'Import en cours…' : `Importer ${preview.rows.length} ligne(s) dans « ${customsTypeLabels[preview.type]} »`}
          </button>
          <button className="secondary-button" onClick={reset} disabled={importing}><Trash2 size={16} /> Annuler</button>
        </div>
      </div>}

      {result && <div className="panel" style={{ marginTop: 16, padding: 16, background: '#f0fdf4' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}><CheckCircle2 size={18} color="#15803d" /><strong>Import terminé — {customsTypeLabels[type]}</strong></div>
        <div className="operator-summary">
          <div><span>Lignes lues</span><strong>{result.rows_read}</strong></div>
          <div><span>Ajoutées</span><strong>{result.rows_added}</strong></div>
          <div><span>Doublons ignorés</span><strong>{result.rows_duplicate}</strong></div>
          <div><span>Rejetées</span><strong>{result.rows_rejected}</strong></div>
        </div>
        {result.errors.length > 0 && <div className="form-error" style={{ marginTop: 8 }}><AlertCircle size={16} /><span>{result.errors.slice(0, 5).map(e => `ligne ${e.line} : ${e.message}`).join(' · ')}{result.errors.length > 5 ? ' …' : ''}</span></div>}
      </div>}
    </div>

    <div className="panel" style={{ marginTop: 20, padding: 20 }}>
      <div className="panel-head"><div><p className="eyebrow">Traçabilité</p><h2>Historique des imports</h2></div><History size={18} /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Fichier</th><th>Agent</th><th>Lues</th><th>Ajoutées</th><th>Doublons</th><th>Rejetées</th></tr></thead>
          <tbody>{history.length ? history.map(item => <tr key={item.id}>
            <td>{new Date(item.created_at).toLocaleString('fr-FR')}</td>
            <td>{customsTypeLabels[item.data_type as CustomsDataType] ?? item.data_type}</td>
            <td>{item.file_name}</td><td>{item.agent}</td>
            <td>{item.rows_read}</td><td>{item.rows_added}</td><td>{item.rows_duplicate}</td><td>{item.rows_rejected}</td>
          </tr>) : <tr><td colSpan={8}><div className="empty-state"><History size={17} /> Aucun import enregistré pour le moment</div></td></tr>}</tbody>
        </table>
      </div>
    </div>

    <div className="panel" style={{ marginTop: 20, padding: 20 }}>
      <div className="panel-head"><div><p className="eyebrow">Données importées</p><h2>Vue consolidée — filtres</h2></div></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        <select value={filters.p_type} onChange={e => setFilters(f => ({ ...f, p_type: e.target.value }))}>
          <option value="tous">Tous les types</option>
          {typeEntries.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>Du <input type="date" value={filters.p_from} onChange={e => setFilters(f => ({ ...f, p_from: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} /></label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>Au <input type="date" value={filters.p_to} onChange={e => setFilters(f => ({ ...f, p_to: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} /></label>
        <input placeholder="Bureau (ex. CDKIN)" value={filters.p_office} onChange={e => setFilters(f => ({ ...f, p_office: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} />
        <input placeholder="NIF" value={filters.p_nif} onChange={e => setFilters(f => ({ ...f, p_nif: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} />
        <input placeholder="Importateur" value={filters.p_importer} onChange={e => setFilters(f => ({ ...f, p_importer: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} />
        <input placeholder="Code ADD" value={filters.p_code_add} onChange={e => setFilters(f => ({ ...f, p_code_add: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} />
        <input placeholder="Position tarifaire" value={filters.p_hs_code} onChange={e => setFilters(f => ({ ...f, p_hs_code: e.target.value }))} style={{ padding: '5px 8px', border: '1px solid #d5dde5', borderRadius: 6 }} />
        <button className="secondary-button" onClick={() => setFilters({ p_type: 'tous', p_from: '', p_to: '', p_office: '', p_nif: '', p_importer: '', p_code_add: '', p_hs_code: '' })}>Réinitialiser</button>
      </div>
      {overview && <>
        <div className="operator-summary" style={{ marginBottom: 14 }}>
          <div><span>Lignes importées</span><strong>{overview.kpis.rows}</strong></div>
          <div><span>Références distinctes</span><strong>{overview.kpis.declarations}</strong></div>
          <div><span>Montant cumulé</span><strong>{money(overview.kpis.total, 'USD')}</strong></div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Période réelle</th><th>Lignes</th><th>Montant</th></tr></thead>
            <tbody>{overview.by_period.length ? overview.by_period.map(p => <tr key={p.period}>
              <td>{new Date(p.period).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</td>
              <td>{p.rows}</td><td>{money(p.total, 'USD')}</td>
            </tr>) : <tr><td colSpan={3}><div className="empty-state">Aucune donnée importée pour ces filtres</div></td></tr>}</tbody>
          </table>
        </div>
      </>}
    </div>
    <p style={{ fontSize: 12, color: '#64748b', marginTop: 12 }}>Session de {member.full_name} — module réservé au super-administrateur.</p>
  </section>;
}
