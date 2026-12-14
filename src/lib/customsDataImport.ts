import * as XLSX from 'xlsx';

export type CustomsDataType = 'dcl' | 'recettes' | 'prise_en_charge' | 'accises_locales';

export const customsTypeLabels: Record<CustomsDataType, string> = {
  dcl: 'Déclarations DCL',
  recettes: 'Recettes',
  prise_en_charge: 'Prise en charge',
  accises_locales: 'Accises locales',
};

type FieldSpec = { aliases: string[]; required: boolean };

const fields: Record<'record_date' | 'office_code' | 'office_name' | 'nif' | 'importer_name' | 'reference' | 'code_add' | 'hs_code' | 'description' | 'amount' | 'currency' | 'tax_type', FieldSpec> = {
  record_date: { aliases: ['DATE', 'DATE_ENREG', 'DATE_DECLARATION', 'DATE_QUITTANCE', 'DATE_PEC', 'DATE_FACTURE', 'DATE_OPERATION'], required: true },
  office_code: { aliases: ['CODE_BUREAU', 'BUREAU', 'BUREAU_CODE', 'CODE_BUREAU_DOUANIER'], required: true },
  office_name: { aliases: ['NOM_BUREAU', 'LIBELLE_BUREAU', 'BUREAU_NOM'], required: false },
  nif: { aliases: ['NIF', 'NIF_IMPORTATEUR', 'NIF_ASSUJETTI', 'ID_NATIONAL'], required: false },
  importer_name: { aliases: ['IMPORTATEUR', 'NOM_IMPORTATEUR', 'ASSUJETTI', 'RAISON_SOCIALE', 'DECLARANT'], required: false },
  reference: { aliases: ['NUM_DECLARATION', 'NUMERO_DECLARATION', 'REPERTOIRE_DEC', 'NUM_QUITTANCE', 'QUITTANCE', 'NUM_PEC', 'PRISE_EN_CHARGE', 'NUM_FACTURE', 'REFERENCE', 'NUM_SERIE'], required: true },
  code_add: { aliases: ['CODE_ADD', 'CODD_ADD', 'ADD', 'CODE_ARRETE', 'NUM_ADD'], required: false },
  hs_code: { aliases: ['POS_TARIF', 'POSITION_TARIFAIRE', 'CODE_SH', 'HS_CODE', 'CODE_MARCHANDISE', 'TARIF'], required: false },
  description: { aliases: ['DESIGNATION', 'DESIGNATION_MSE', 'DESCRIPTION', 'LIBELLE', 'MARCHANDISE'], required: false },
  amount: { aliases: ['MONTANT', 'MONTANT_TOTAL', 'TOTAL_TAXE', 'TOTAL_TAXES', 'TOTAL_TAXE_GLOBAL', 'VALEUR_CIF', 'CIF', 'MONTANT_PAYE', 'MONTANT_TOT_A_PAYE_OU_PAYE'], required: true },
  currency: { aliases: ['DEVISE', 'MONNAIE', 'CURRENCY'], required: false },
  tax_type: { aliases: ['TYPE_RECIETTE', 'TYPE_IMPOT', 'NATURE_RECIETTE', 'CODE_TAXE', 'TYPE'], required: false },
};

const typeColumnAliases: Record<CustomsDataType, string[]> = {
  dcl: ['DCL', 'DECLARATION', 'DECLARATIONS', 'TYPE_DCL'],
  recettes: ['RECETTES', 'RECETTE', 'QUITTANCE', 'TYPE_RECETTES'],
  prise_en_charge: ['PRISE_EN_CHARGE', 'PEC', 'PRISEENCHARGE', 'TYPE_PEC'],
  accises_locales: ['ACCISES_LOCALES', 'ACCISES', 'ACCISE_LOCAL', 'TYPE_ACCISES'],
};

function normalizeKey(value: unknown) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function text(value: unknown) { return String(value ?? '').trim(); }

function toIsoDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const raw = text(value);
  if (!raw) return null;
  const fr = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
  const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  return null;
}

function toAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = text(value).replace(/[\s\u00a0\u202f]/g, '');
  if (!raw) return null;
  const normalized = raw.includes(',') && raw.includes('.')
    ? (raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''))
    : raw.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : null;
}

export type CustomsRow = {
  source_line: number; record_date: string; office_code: string; office_name: string;
  nif: string; importer_name: string; reference: string; code_add: string;
  hs_code: string; description: string; amount: number | null; currency: string;
  tax_type: string; extra: Record<string, unknown>;
};

export type CustomsPreview = {
  type: CustomsDataType; headers: string[]; rows: CustomsRow[];
  issues: Array<{ line: number; message: string }>;
  recognized: Array<{ field: string; column: string }>; missing: string[];
};

function detectType(sheetName: string, headers: string[], fallback: CustomsDataType | null): CustomsDataType | null {
  const hay = normalizeKey(sheetName);
  for (const [type, aliases] of Object.entries(typeColumnAliases) as Array<[CustomsDataType, string[]]>) {
    if (aliases.some(a => hay.includes(a))) return type;
  }
  if (!headers.length) return fallback;
  for (const [type, aliases] of Object.entries(typeColumnAliases) as Array<[CustomsDataType, string[]]>) {
    if (aliases.some(a => headers.some(h => normalizeKey(h).includes(a)))) return type;
  }
  return fallback;
}

export async function parseCustomsWorkbook(file: File, chosenType: CustomsDataType): Promise<{ hash: string; preview: CustomsPreview }> {
  if (file.size > 25 * 1024 * 1024) throw new Error('Le fichier dépasse 25 Mo.');
  if (!/\.(xls|xlsx)$/i.test(file.name)) throw new Error('Choisissez un fichier Excel (.xls ou .xlsx).');
  const bytes = await file.arrayBuffer();
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error('Le classeur ne contient aucune feuille exploitable.');
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false });
  if (matrix.length < 2) throw new Error('Le fichier ne contient pas de lignes de données.');

  const headers = matrix[0].map(text);
  const type = detectType(sheetName, headers, chosenType) ?? chosenType;

  const indices: Record<string, number> = {};
  headers.forEach((h, i) => { const k = normalizeKey(h); if (k && indices[k] === undefined) indices[k] = i; });
  const findByAliases = (aliases: string[]) => {
    for (const alias of aliases) {
      if (indices[alias] !== undefined) return indices[alias];
    }
    for (const alias of aliases) {
      const partial = Object.keys(indices).find(k => k.includes(alias) || alias.includes(k));
      if (partial !== undefined) return indices[partial];
    }
    return undefined;
  };
  const map: Record<string, number | undefined> = {};
  (Object.keys(fields) as Array<keyof typeof fields>).forEach(name => { map[name] = findByAliases(fields[name].aliases); });

  const requiredFields: Array<keyof typeof fields> = ['record_date', 'office_code', 'reference', 'amount'];
  const missing = requiredFields.filter(name => map[name] === undefined).map(name => fields[name].aliases[0]);
  if (missing.length) throw new Error('Colonnes obligatoires absentes : ' + missing.join(', ') + '.');

  const recognized = (Object.keys(fields) as Array<keyof typeof fields>)
    .filter(name => map[name] !== undefined)
    .map(name => ({ field: name, column: headers[map[name]!] }));

  const rows: CustomsRow[] = [];
  const issues: Array<{ line: number; message: string }> = [];
  matrix.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const get = (name: string) => map[name] === undefined ? '' : text(cells[map[name]!]);
    if (!cells.some(v => text(v))) return;
    const record_date = toIsoDate(cells[map.record_date!]);
    const amount = toAmount(cells[map.amount!]);
    const reference = get('reference');
    const office_code = get('office_code');
    let message = '';
    if (!record_date) message = 'Date invalide ou manquante.';
    else if (!reference) message = 'Numéro principal manquant (déclaration, quittance ou référence).';
    else if (!office_code) message = 'Code bureau manquant.';
    else if (amount === null || amount < 0) message = 'Montant invalide.';
    if (message) { issues.push({ line, message }); return; }
    const extra: Record<string, unknown> = {};
    cells.forEach((cell, i) => {
      const header = normalizeKey(headers[i]);
      if (header && !(Object.values(fields).some(f => f.aliases.includes(header))) && text(cell)) extra[header] = text(cell);
    });
    rows.push({
      source_line: line, record_date: record_date!, office_code, office_name: get('office_name'),
      nif: get('nif'), importer_name: get('importer_name'), reference,
      code_add: get('code_add'), hs_code: get('hs_code').replace(/[.\s]/g, ''),
      description: get('description'), amount, currency: get('currency').toUpperCase(),
      tax_type: get('tax_type').toUpperCase(), extra,
    });
  });

  if (!rows.length) throw new Error('Aucune ligne exploitable trouvée dans le fichier.');
  if (rows.length > 20000) throw new Error('Le fichier dépasse 20 000 lignes. Scindez-le par période ou bureau.');

  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return {
    hash: Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, '0')).join(''),
    preview: { type, headers, rows, issues, recognized, missing: [] },
  };
}
