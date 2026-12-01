export function parseSafeDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    const secs = obj.seconds ?? obj._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Pure YYYY-MM-DD must be parsed in local timezone to avoid -1 day UTC shift
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (ymd) {
      const y = Number(ymd[1]);
      const m = Number(ymd[2]);
      const day = Number(ymd[3]);
      const d = new Date(y, m - 1, day);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    // Pure DD/MM/YYYY
    const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
    if (dmy) {
      const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatDateBR(value: unknown, fallback = '—'): string {
  const d = parseSafeDate(value);
  if (!d) return fallback;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateLongBR(value?: unknown): string {
  const d = value === undefined ? new Date() : parseSafeDate(value);
  if (!d) {
    return new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  }
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function formatDateTimeBR(value: unknown, fallback = '—'): string {
  const d = parseSafeDate(value);
  if (!d) return fallback;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function calculateAge(dob: unknown): number | null {
  const birth = parseSafeDate(dob);
  if (!birth) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export function formatCurrencyBRL(value: number | undefined | null): string {
  const num = typeof value === 'number' && !Number.isNaN(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
}

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEENS = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function groupToWords(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (c > 0) parts.push(HUNDREDS[c]);
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    if (t > 0) parts.push(TENS[t]);
    if (u > 0) parts.push(UNITS[u]);
  }
  return parts.join(' e ');
}

function integerToWordsPT(num: number): string {
  if (num === 0) return 'zero';
  const scales: Array<[number, string, string]> = [
    [1_000_000_000, 'bilhão', 'bilhões'],
    [1_000_000, 'milhão', 'milhões'],
    [1_000, 'mil', 'mil'],
    [1, '', ''],
  ];

  let remainder = Math.floor(num);
  const chunks: Array<{ val: number; text: string }> = [];

  for (const [divisor, singular, plural] of scales) {
    const q = Math.floor(remainder / divisor);
    remainder %= divisor;
    if (q > 0) {
      if (divisor === 1000 && q === 1) {
        chunks.push({ val: q * divisor, text: 'mil' });
      } else {
        const w = groupToWords(q);
        const label = singular ? ` ${q === 1 ? singular : plural}` : '';
        chunks.push({ val: q * divisor, text: `${w}${label}` });
      }
    }
  }

  if (chunks.length === 1) return chunks[0].text;
  const last = chunks[chunks.length - 1];
  const prev = chunks.slice(0, -1).map((c) => c.text).join(', ');
  const useConnectorE = last.val < 100 || last.val % 100 === 0;
  return `${prev}${useConnectorE ? ' e ' : ', '}${last.text}`;
}

export function numberToBRLWords(value: number): string {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const totalCents = Math.round(safe * 100);
  const reais = Math.floor(totalCents / 100);
  const cents = totalCents % 100;

  const parts: string[] = [];
  if (reais > 0) {
    const reaisWord = integerToWordsPT(reais);
    const endsInMillion = reais >= 1_000_000 && reais % 1_000_000 === 0;
    const unit = reais === 1 ? 'real' : endsInMillion ? 'de reais' : 'reais';
    parts.push(`${reaisWord} ${unit}`);
  }
  if (cents > 0) {
    const centsWord = integerToWordsPT(cents);
    parts.push(`${centsWord} ${cents === 1 ? 'centavo' : 'centavos'}`);
  }
  if (parts.length === 0) return 'zero reais';
  return parts.join(' e ');
}

export function cleanDentistName(name?: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'Cirurgião(ã)-Dentista Responsável';
  return trimmed;
}

export function withDentistPrefix(name?: string): string {
  const cleaned = cleanDentistName(name);
  if (/^(dr|dra|dr\(a\))\.?\s/i.test(cleaned)) {
    return cleaned;
  }
  return `Dr(a). ${cleaned}`;
}

export function formatCroDisplay(cro?: string): string {
  const trimmed = (cro || '').trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper === 'CRO XXXXX' || upper === 'CRO-XXXXX' || upper === 'CRO-UF 00000') {
    return '';
  }
  if (upper.startsWith('CRO')) return trimmed;
  return `CRO ${trimmed}`;
}

export function translatePaymentMethod(method?: string): string {
  switch (method) {
    case 'pix':
      return 'PIX';
    case 'card':
      return 'Cartão';
    case 'credit_card':
      return 'Cartão de Crédito';
    case 'debit_card':
      return 'Cartão de Débito';
    case 'money':
      return 'Dinheiro';
    case 'boleto':
      return 'Boleto';
    case 'transfer':
      return 'Transferência';
    case 'insurance':
      return 'Convênio';
    case 'other':
      return 'Outro';
    default:
      return 'Não informado';
  }
}

export function stripDuplicateLeadingHeader(content: string, docTitle?: string): string {
  if (!content) return '';
  const lines = content.split(/\r?\n/);
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

  const normalizedTitle = docTitle ? norm(docTitle) : '';
  const knownTitles = [
    'RECEITUARIO',
    'RECEITUARIO MEDICO ODONTOLOGICO',
    'ATESTADO ODONTOLOGICO',
    'DECLARACAO DE COMPARECIMENTO',
    'CARTA DE ENCAMINHAMENTO',
    'CARTA DE ENCAMINHAMENTO AVALIACAO MEDICA',
    'ENCAMINHAMENTO MEDICO',
    'ENCAMINHAMENTO ODONTOLOGICO',
    'RECOMENDACOES POS OPERATORIAS',
    'LAUDO ODONTOLOGICO',
    'SOLICITACAO DE EXAMES',
    'PEDIDO DE EXAMES',
  ];

  let idx = 0;
  // Drop leading blank lines
  while (idx < lines.length && !lines[idx].trim()) idx++;

  if (idx < lines.length) {
    const firstNorm = norm(lines[idx]);
    const matchesTitle =
      (normalizedTitle && (firstNorm === normalizedTitle || firstNorm.startsWith(normalizedTitle))) ||
      knownTitles.includes(firstNorm) ||
      firstNorm.startsWith('TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO') ||
      firstNorm.startsWith('AUTORIZACAO DE USO DE IMAGEM');
    if (matchesTitle) {
      idx++;
      while (idx < lines.length && !lines[idx].trim()) idx++;
    }
  }

  // Drop redundant "Para: ..." / "Paciente: ..." / "Data: ..." lines right at top
  while (idx < lines.length) {
    const line = lines[idx].trim();
    if (!line) {
      idx++;
      continue;
    }
    if (/^(para|paciente|data)\s*:/i.test(line)) {
      idx++;
      continue;
    }
    break;
  }

  return lines.slice(idx).join('\n').trim();
}

export async function waitForPrintResources(rootEl: HTMLElement | null, timeoutMs = 3000): Promise<void> {
  const tasks: Promise<unknown>[] = [];

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    tasks.push(document.fonts.ready.catch(() => undefined));
  }

  if (rootEl) {
    const images = Array.from(rootEl.querySelectorAll('img'));
    for (const img of images) {
      if (!img.complete) {
        tasks.push(
          new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          })
        );
      } else if (typeof img.decode === 'function') {
        tasks.push(img.decode().catch(() => undefined));
      }
    }
  }

  if (tasks.length === 0) return;

  await Promise.race([
    Promise.all(tasks),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
