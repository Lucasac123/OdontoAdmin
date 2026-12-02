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
  'EPI',
  'Periodontia',
  'Dentística',
  'Endodontia',
  'Cirurgia',
  'Prótese',
  'Implantodontia',
  'Ortodontia',
  'Instrumental',
  'Maquinário',
  'Medicamentos',
  'Outros',
] as const;

export type InventoryCategoryId = (typeof INVENTORY_CATEGORY_IDS)[number];

/** Normalizes legacy "Patrimônio" / "Patrimonio" category names to "Maquinário". */
export function normalizeLegacyInventoryCategory(category: string): string {
  const trimmed = String(category || '').trim();
  if (/^patrim[oô]nio$/i.test(trimmed)) {
    return 'Maquinário';
  }
  return category;
}

/** Toggles a category ID in a multi-select category filter list. */
export function toggleInventoryCategory(selected: string[], categoryId: string): string[] {
  return selected.includes(categoryId)
    ? selected.filter((c) => c !== categoryId)
    : [...selected, categoryId];
}

/** Filters inventory items by selected categories, kit folder, and search term. */
export function filterInventoryItems<
  T extends { category: string; kitId?: string; name: string; brand?: string; reference?: string }
>(
  items: T[],
  activeCategories: string[],
  selectedKitId: string | null,
  searchTerm: string
): T[] {
  const query = searchTerm.toLowerCase();
  return items
    .filter((i) => (activeCategories.length === 0 ? true : activeCategories.includes(i.category)))
    .filter((i) => (selectedKitId ? i.kitId === selectedKitId : true))
    .filter(
      (i) =>
        i.name.toLowerCase().includes(query) ||
        (i.brand && i.brand.toLowerCase().includes(query)) ||
        (i.reference && i.reference.toLowerCase().includes(query))
    );
}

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
