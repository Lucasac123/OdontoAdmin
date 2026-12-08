export type UserGender = 'masculino' | 'feminino' | 'outros' | 'prefiro_nao_dizer';

export const USER_GENDER_OPTIONS: ReadonlyArray<{ value: UserGender; label: string }> = [
  { value: 'masculino', label: 'Masculino' },
  { value: 'feminino', label: 'Feminino' },
  { value: 'outros', label: 'Outros' },
  { value: 'prefiro_nao_dizer', label: 'Prefiro não dizer' },
];

const VALID_USER_GENDERS = new Set<UserGender>([
  'masculino',
  'feminino',
  'outros',
  'prefiro_nao_dizer',
]);

export function normalizeUserGender(value: unknown): UserGender | '' {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toLowerCase() as UserGender;
  return VALID_USER_GENDERS.has(normalized) ? normalized : '';
}

export function getDentistTitlePrefix(gender?: UserGender | string): 'Dr.' | 'Dra.' | 'Dr(a).' {
  const normalized = normalizeUserGender(gender);
  if (normalized === 'masculino') return 'Dr.';
  if (normalized === 'feminino') return 'Dra.';
  return 'Dr(a).';
}

export function formatDentistGreetingName(
  dentistName: string,
  gender?: UserGender | string
): string {
  const normalizedGender = normalizeUserGender(gender);
  const rawName = (dentistName || '').trim();

  if (!rawName || rawName === 'Cirurgião(ã)-Dentista') {
    if (normalizedGender === 'masculino') return 'Doutor';
    if (normalizedGender === 'feminino') return 'Doutora';
    return 'Doutor(a)';
  }

  const tokens = rawName.split(/\s+/);
  if (/^(dr\.?|dra\.?|dr\(a\)\.?)$/i.test(tokens[0]) && tokens[1]) {
    if (normalizedGender) {
      return `${getDentistTitlePrefix(normalizedGender)} ${tokens[1]}`;
    }
    return `${tokens[0]} ${tokens[1]}`;
  }

  return `${getDentistTitlePrefix(normalizedGender)} ${tokens[0]}`;
}
