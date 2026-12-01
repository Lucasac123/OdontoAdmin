import { generateContent } from '../services/gemini';
import { compressImageForAI } from './aiFileUtils';
import {
  FINANCE_EXPENSE_CATEGORIES,
  FINANCE_INCOME_CATEGORIES,
  toLocalDateString,
} from './financeUtils';

export interface ScannedInvoiceData {
  description: string;
  amount: number;
  dueDate: string;
  type: 'income' | 'expense';
  category: string;
  costType: 'fixed' | 'variable';
}

export async function scanInvoiceWithAI(file: File): Promise<ScannedInvoiceData> {
  if (!file.type.startsWith('image/')) {
    throw new Error(
      'Para leitura automática via IA, envie uma foto ou captura de tela (JPG/PNG/WEBP) da nota, boleto ou fatura.'
    );
  }

  const compressed = await compressImageForAI(file, 1600, 0.88);
  const prompt = `Você é um assistente financeiro odontológico. Analise a imagem desta fatura, boleto, nota fiscal ou recibo e extraia APENAS um objeto JSON válido (sem markdown, sem texto extra) no seguinte formato exato:
{
  "description": "Nome curto do fornecedor ou serviço",
  "amount": 0.00,
  "dueDate": "YYYY-MM-DD",
  "type": "expense",
  "category": "Uma das categorias: ${FINANCE_EXPENSE_CATEGORIES.join(', ')} ou ${FINANCE_INCOME_CATEGORIES.join(', ')}",
  "costType": "fixed ou variable"
}
Regras:
- "amount" deve ser número positivo (use ponto decimal).
- Se não houver data visível, use "${toLocalDateString()}".
- "costType" deve ser "fixed" (aluguel, internet, mensalidade, software) ou "variable" (energia, água, dental, laboratório, manutenção).`;

  const response = await generateContent(
    'gemini-2.5-flash',
    [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: compressed.mimeType,
              data: compressed.base64,
            },
          },
        ],
      },
    ],
    {
      temperature: 0.1,
      responseMimeType: 'application/json',
    }
  );

  const rawText = (response.text || '').trim();
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const jsonMatch = /\{[\s\S]*\}/.exec(cleaned);
    if (!jsonMatch) {
      throw new Error('Não foi possível interpretar os dados da imagem. Tente uma foto mais nítida.');
    }
    parsed = JSON.parse(jsonMatch[0]);
  }

  const amountNum = Number(String(parsed.amount ?? 0).replace(',', '.'));
  const safeType = parsed.type === 'income' ? 'income' : 'expense';
  const defaultCategory =
    safeType === 'income' ? FINANCE_INCOME_CATEGORIES[0] : FINANCE_EXPENSE_CATEGORIES[0];

  return {
    description: String(parsed.description || 'Conta / Fatura').trim(),
    amount: Number.isFinite(amountNum) && amountNum > 0 ? amountNum : 0,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.dueDate || ''))
      ? String(parsed.dueDate)
      : toLocalDateString(),
    type: safeType,
    category: String(parsed.category || defaultCategory),
    costType: parsed.costType === 'fixed' ? 'fixed' : 'variable',
  };
}
