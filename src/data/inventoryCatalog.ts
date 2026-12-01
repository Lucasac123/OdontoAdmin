export const DENTAL_BRANDS = [
  'Neodent',
  'Straumann',
  'Nobel Biocare',
  'SIN Implantes',
  'Implacil De Bortoli',
  'Intraoss',
  '3M ESPE',
  'Ivoclar Vivadent',
  'Coltene',
  'Tokuyama Dental',
  'GC Corporation',
  'Dentsply Sirona',
  'FGM',
  'Kulzer',
  'Kerr',
  'Ultradent',
  'Zimmer Biomet',
  'Osstem',
  'Maquira',
  'DFL',
  'Supermax',
  'Biodinâmica',
  'SSPlus',
  'Golgran',
  'Ethicon',
  'Geistlich',
  'Hu-Friedy',
] as const;

export const INVENTORY_CATEGORY_IDS = [
  'Implantodontia',
  'Dentística',
  'Endodontia',
  'Periodontia',
  'Prótese',
  'Cirurgia',
  'EPI',
  'Medicamentos',
  'Instrumental',
  'Patrimônio',
  'Outros',
] as const;

export type InventoryCategoryId = (typeof INVENTORY_CATEGORY_IDS)[number];

export const INVENTORY_UNITS = [
  { value: 'unidade', label: 'Unidade' },
  { value: 'caixa', label: 'Caixa' },
  { value: 'pacote', label: 'Pacote' },
  { value: 'seringa', label: 'Seringa' },
  { value: 'tubete', label: 'Tubete' },
  { value: 'frasco', label: 'Frasco' },
  { value: 'par', label: 'Par' },
  { value: 'rolo', label: 'Rolo' },
  { value: 'envelope', label: 'Envelope' },
  { value: 'kit', label: 'Kit' },
  { value: 'pote', label: 'Pote' },
] as const;

export type InventoryUnitValue = (typeof INVENTORY_UNITS)[number]['value'];

export const INVENTORY_UNIT_VALUES: readonly InventoryUnitValue[] = INVENTORY_UNITS.map(
  (u) => u.value
);

export const QUICK_PROCEDURE_SUGGESTIONS = [
  'Restauração em Resina Composta',
  'Implante Carga Imediata',
  'Exodontia de 3º Molar',
  'Endodontia de Molar',
  'Profilaxia e Raspagem',
  'Clareamento de Consultório',
  'Moldagem para Prótese Fixa',
] as const;
