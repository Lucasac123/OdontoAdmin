import { collection, addDoc, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { Patient, ProcedureTemplate, TreatmentProposal, TreatmentProcedure } from '../types';

export interface ClinicalFindingItem {
  id: string;
  source: 'odontogram' | 'periogram';
  tooth?: number | string;
  condition: string;
  suggestedProcedure: string;
  defaultPrice: number;
  selected: boolean;
}

export interface PeriodontalToothRisk {
  hasDeepPocket: boolean;
  maxDepth: number;
  hasBleeding: boolean;
  mobility?: string;
  furcation?: string;
}

/**
 * Analyzes Odontogram JSON data and generates clinical procedure recommendations
 */
export function extractFindingsFromOdontogram(odontogramJson?: string): ClinicalFindingItem[] {
  if (!odontogramJson) return [];

  const findings: ClinicalFindingItem[] = [];

  try {
    const parsed = typeof odontogramJson === 'string' ? JSON.parse(odontogramJson) : odontogramJson;

    Object.entries(parsed).forEach(([key, value]: [string, any]) => {
      const toothId = value?.id !== undefined ? Number(value.id) : Number(key);
      if (isNaN(toothId)) return;

      const status = typeof value === 'string' ? value : (value?.status || 'healthy');
      const statuses: string[] = value?.statuses || [];
      const surfaces: string[] = value?.surfaces || (value?.faces ? Object.keys(value.faces).filter(f => value.faces[f]) : []);

      // 1. Cavity / Decay (Cárie)
      if (status === 'caries' || status === 'cavity' || status === 'decay' || statuses.includes('caries') || statuses.includes('cavity') || statuses.includes('decay')) {
        const numSurfaces = surfaces.length > 0 ? surfaces.length : 1;
        findings.push({
          id: `odo-carie-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: `Cárie dentária (${surfaces.join(', ') || 'oclusal'})`,
          suggestedProcedure: `Restauração em Resina Composta (${numSurfaces} face${numSurfaces > 1 ? 's' : ''})`,
          defaultPrice: numSurfaces === 1 ? 180 : numSurfaces === 2 ? 240 : 300,
          selected: true
        });
      }

      // 2. Root Canal / Endodontics (Tratamento de Canal)
      if (status === 'endo' || status === 'endodontic' || status === 'root_canal' || statuses.includes('endo') || statuses.includes('endodontic')) {
        findings.push({
          id: `odo-endo-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Indicação endodôntica (necrose / pulpite / retratamento)',
          suggestedProcedure: 'Tratamento Endodôntico Unirradicular/Multirradicular',
          defaultPrice: toothId % 10 <= 3 ? 550 : 750, // anterior vs molar
          selected: true
        });
      }

      // 3. Periodontal involvement (Periodontia)
      if (status === 'periodontia' || statuses.includes('periodontia')) {
        findings.push({
          id: `odo-perio-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Comprometimento periodontal localizado',
          suggestedProcedure: 'Raspagem e Alisamento Subgengival Localizado',
          defaultPrice: 150,
          selected: true
        });
      }

      // 4. Extraction (Exodontia indicada)
      if (status === 'extraction' || status === 'extracted' || statuses.includes('extraction') || statuses.includes('extracted')) {
        findings.push({
          id: `odo-exo-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Resto radicular ou elemento com indicação de exodontia',
          suggestedProcedure: 'Exodontia Simples',
          defaultPrice: 200,
          selected: true
        });
      }

      // 5. Missing tooth (Dente ausente -> Implante ou Prótese)
      if (status === 'missing' || statuses.includes('missing')) {
        findings.push({
          id: `odo-imp-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Elemento ausente (espaço protético edêntulo)',
          suggestedProcedure: 'Instalação de Implante Dentário Osseointegrável',
          defaultPrice: 1800,
          selected: false
        });
      }

      // 6. Crown / Prosthetic needed (Prótese / Coroa)
      if (status === 'protese' || status === 'crown' || status === 'prosthesis' || statuses.includes('protese') || statuses.includes('crown')) {
        const pType = value?.proteseType;
        const procLabel = pType === 'sobre_implante' 
          ? 'Coroa Total Parafusada sobre Implante'
          : pType === 'ponte' 
          ? 'Ponte Fixa Metalocerâmica/Zircônia'
          : 'Coroa Total em Zircônia / Cerâmica Pura';
        findings.push({
          id: `odo-coroa-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: `Indicação protética (${pType || 'coroa unitária'})`,
          suggestedProcedure: procLabel,
          defaultPrice: pType === 'sobre_implante' ? 1600 : 1200,
          selected: true
        });
      }

      // 7. Facet / Veneer (Faceta estética)
      if (status === 'faceta' || statuses.includes('faceta')) {
        findings.push({
          id: `odo-faceta-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Planejamento estético de faceta / lente de contato',
          suggestedProcedure: 'Faceta Laminada em Porcelana / Cerâmica',
          defaultPrice: 1400,
          selected: true
        });
      }

      // 8. Onlay / Inlay
      if (status === 'onlay' || status === 'inlay' || statuses.includes('onlay') || statuses.includes('inlay')) {
        const isO = status === 'onlay' || statuses.includes('onlay');
        findings.push({
          id: `odo-${isO ? 'onlay' : 'inlay'}-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: `Indicação de restauração indireta (${isO ? 'Onlay' : 'Inlay'})`,
          suggestedProcedure: `Restauração Indireta Cerâmica (${isO ? 'Onlay' : 'Inlay'})`,
          defaultPrice: 850,
          selected: true
        });
      }

      // 9. Post / Pino intra-radicular
      if (status === 'pino' || statuses.includes('pino')) {
        findings.push({
          id: `odo-pino-${toothId}`,
          source: 'odontogram',
          tooth: toothId,
          condition: 'Necessidade de retenção intra-radicular',
          suggestedProcedure: 'Pino de Fibra de Vidro e Núcleo de Preenchimento',
          defaultPrice: 380,
          selected: true
        });
      }
    });
  } catch (e) {
    console.error('Error parsing odontogram for findings:', e);
  }

  return findings;
}

/**
 * Analyzes Periodontogram data and generates periodontal procedure recommendations
 */
export function extractFindingsFromPeriogram(periogramData: Record<number, any>): ClinicalFindingItem[] {
  if (!periogramData || Object.keys(periogramData).length === 0) return [];

  const findings: ClinicalFindingItem[] = [];
  const teethWithDeepPockets: number[] = [];
  const teethWithSeverePockets: number[] = [];
  let bleedingCount = 0;

  Object.entries(periogramData).forEach(([toothKey, tooth]: [string, any]) => {
    const toothNum = Number(toothKey);
    let maxDepth = 0;
    let hasBleeding = false;

    // Check Vestibular sites
    tooth?.v?.forEach((site: any) => {
      const ps = Number(site?.ps || 0);
      if (ps > maxDepth) maxDepth = ps;
      if (site?.ss) {
        hasBleeding = true;
        bleedingCount++;
      }
    });

    // Check Palatina/Lingual sites
    tooth?.p?.forEach((site: any) => {
      const ps = Number(site?.ps || 0);
      if (ps > maxDepth) maxDepth = ps;
      if (site?.ss) {
        hasBleeding = true;
        bleedingCount++;
      }
    });

    if (maxDepth >= 5) {
      teethWithSeverePockets.push(toothNum);
    } else if (maxDepth >= 4) {
      teethWithDeepPockets.push(toothNum);
    }

    // Tooth mobility
    if (tooth?.mob && tooth.mob !== '0' && tooth.mob !== '') {
      findings.push({
        id: `perio-mob-${toothNum}`,
        source: 'periogram',
        tooth: toothNum,
        condition: `Mobilidade dentária Grau ${tooth.mob}`,
        suggestedProcedure: 'Ajuste Oclusal e Imobilização Periodontal',
        defaultPrice: 250,
        selected: true
      });
    }

    // Furcation
    if (tooth?.furc && tooth.furc !== '0' && tooth.furc !== '') {
      findings.push({
        id: `perio-furc-${toothNum}`,
        source: 'periogram',
        tooth: toothNum,
        condition: `Envolvimento de furca Grau ${tooth.furc}`,
        suggestedProcedure: 'Terapia Periodontal e Plastia de Furca',
        defaultPrice: 350,
        selected: true
      });
    }
  });

  // Grouped Periodontal Scaling Procedures (RAR)
  if (teethWithSeverePockets.length > 0 || teethWithDeepPockets.length > 0) {
    const allAffected = [...teethWithSeverePockets, ...teethWithDeepPockets];
    findings.push({
      id: 'perio-rar-full',
      source: 'periogram',
      tooth: allAffected.slice(0, 5).join(', ') + (allAffected.length > 5 ? ` (+${allAffected.length - 5} dentes)` : ''),
      condition: `Bolsas periodontais ativas detectadas em ${allAffected.length} elemento(s)`,
      suggestedProcedure: 'Raspagem e Alisamento Radicular (RAR) Subgengival',
      defaultPrice: Math.min(allAffected.length * 90, 800),
      selected: true
    });
  }

  // Generalized or localized gingivitis / maintenance
  if (bleedingCount >= 4) {
    findings.push({
      id: 'perio-profi-tps',
      source: 'periogram',
      tooth: 'Geral',
      condition: `Índice de sangramento gengival ativo (${bleedingCount} sítios sangrantes)`,
      suggestedProcedure: 'Profilaxia e Terapia Periodontal de Suporte (TPS)',
      defaultPrice: 180,
      selected: true
    });
  }

  return findings;
}

/**
 * Returns periodontal risk map for cross-referencing on the Odontogram
 */
export function getPeriodontalRiskMap(periogramData: Record<number, any>): Record<number, PeriodontalToothRisk> {
  const riskMap: Record<number, PeriodontalToothRisk> = {};
  if (!periogramData) return riskMap;

  Object.entries(periogramData).forEach(([toothKey, tooth]: [string, any]) => {
    const toothNum = Number(toothKey);
    let maxDepth = 0;
    let hasBleeding = false;

    tooth?.v?.forEach((s: any) => {
      const ps = Number(s?.ps || 0);
      if (ps > maxDepth) maxDepth = ps;
      if (s?.ss) hasBleeding = true;
    });

    tooth?.p?.forEach((s: any) => {
      const ps = Number(s?.ps || 0);
      if (ps > maxDepth) maxDepth = ps;
      if (s?.ss) hasBleeding = true;
    });

    if (maxDepth >= 4 || hasBleeding || (tooth?.mob && tooth.mob !== '0')) {
      riskMap[toothNum] = {
        hasDeepPocket: maxDepth >= 4,
        maxDepth,
        hasBleeding,
        mobility: tooth?.mob || undefined,
        furcation: tooth?.furc || undefined
      };
    }
  });

  return riskMap;
}

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const FINDING_KEYWORDS: Array<{ test: RegExp; keywords: string[] }> = [
  { test: /restaurac|resina/i, keywords: ['restaurac', 'resina'] },
  { test: /endodont|canal/i, keywords: ['endodont', 'canal'] },
  { test: /raspagem|subgengival|periodont/i, keywords: ['raspagem', 'periodont', 'rar'] },
  { test: /exodont|extrac/i, keywords: ['exodont', 'extrac'] },
  { test: /implante/i, keywords: ['implante'] },
  { test: /coroa|protese|ponte/i, keywords: ['coroa', 'protese', 'zirconia', 'ceramica'] },
  { test: /faceta|lente/i, keywords: ['faceta', 'lente'] },
  { test: /onlay|inlay/i, keywords: ['onlay', 'inlay'] },
  { test: /pino|nucleo/i, keywords: ['pino', 'nucleo'] },
  { test: /profilaxia|suporte|limpeza/i, keywords: ['profilaxia', 'limpeza', 'tps'] },
];

export function matchFindingWithTemplates(
  finding: ClinicalFindingItem,
  templates: ProcedureTemplate[]
): { unitPrice: number; templateId?: string } {
  if (!templates || templates.length === 0) {
    return { unitPrice: finding.defaultPrice };
  }

  const target = normalizeForMatch(finding.suggestedProcedure);
  const exact = templates.find(t => normalizeForMatch(t.name) === target);
  if (exact) {
    return {
      unitPrice: Number(exact.chargedPrice ?? exact.finalPrice) || finding.defaultPrice,
      templateId: exact.id,
    };
  }

  const partial = templates.find(t => {
    const tNorm = normalizeForMatch(t.name);
    return target.includes(tNorm) || tNorm.includes(target);
  });
  if (partial) {
    return {
      unitPrice: Number(partial.chargedPrice ?? partial.finalPrice) || finding.defaultPrice,
      templateId: partial.id,
    };
  }

  const rule = FINDING_KEYWORDS.find(r => r.test.test(target));
  if (rule) {
    const byKeyword = templates.find(t => {
      const tNorm = normalizeForMatch(t.name);
      return rule.keywords.some(kw => tNorm.includes(kw));
    });
    if (byKeyword) {
      return {
        unitPrice: Number(byKeyword.chargedPrice ?? byKeyword.finalPrice) || finding.defaultPrice,
        templateId: byKeyword.id,
      };
    }
  }

  return { unitPrice: finding.defaultPrice };
}

/**
 * Persists selected findings directly into the Patient's Treatment Proposals
 */
export async function addFindingsToTreatmentProposals(
  patient: Patient,
  selectedFindings: ClinicalFindingItem[],
  customTitle?: string,
  templates: ProcedureTemplate[] = []
): Promise<void> {
  if (selectedFindings.length === 0) return;

  const now = new Date().toISOString();
  let proposals: TreatmentProposal[] = [];

  if (patient.treatmentProposals) {
    try {
      proposals = JSON.parse(patient.treatmentProposals);
    } catch (e) {
      proposals = [];
    }
  }

  const procedures: TreatmentProcedure[] = selectedFindings.map(f => {
    const matched = matchFindingWithTemplates(f, templates);
    return {
      id: `proc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: f.suggestedProcedure,
      tooth: f.tooth ? String(f.tooth) : undefined,
      quantity: 1,
      unitPrice: matched.unitPrice,
      totalPrice: matched.unitPrice,
      status: 'não_realizado',
      paymentStatus: 'pendente',
      templateId: matched.templateId || '',
    };
  });

  const totalValue = procedures.reduce((acc, p) => acc + p.totalPrice, 0);

  const newProposal: TreatmentProposal = {
    id: `prop-${Date.now()}`,
    title: customTitle || `Plano Clínico Gerado (${new Date().toLocaleDateString('pt-BR')})`,
    category: selectedFindings.some(f => f.source === 'periogram') ? 'Periodontia' : 'Clínica Geral',
    procedures,
    totalValue,
    status: 'proposed',
    createdAt: now
  };

  const updatedProposals = [newProposal, ...proposals];

  const patientRef = doc(db, 'patients', patient.id);
  await updateDoc(patientRef, {
    treatmentProposals: JSON.stringify(updatedProposals),
    updatedAt: now
  });
}

/**
 * Creates an entry in the Patient's Clinical Evolution collection
 */
export async function recordClinicalEvolutionEntry(
  patientId: string,
  summaryText: string,
  procedureTitle: string,
  toothRef?: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Dentista não autenticado.');

  await addDoc(collection(db, 'clinical_evolutions'), {
    patientId,
    dentistId: currentUser.uid,
    content: summaryText,
    procedure: procedureTitle,
    tooth: toothRef || '',
    status: 'realizado',
    executionDate: new Date().toISOString(),
    createdAt: serverTimestamp(),
    authorName: currentUser.displayName || 'Cirurgião-Dentista'
  });
}
