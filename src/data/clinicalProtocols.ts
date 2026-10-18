export interface ClinicalDrug {
  name: string;
  form: string; // Comprimido, Cápsula, Solução Oral, etc.
  concentration: string;
  instruction: string;
  duration: string;
  isControlled?: boolean;
}

export interface ClinicalProtocol {
  id: string;
  specialty: 'cirurgia' | 'endodontia' | 'periodontia' | 'pediatria' | 'profilaxia' | 'dtm' | 'urgencia' | 'estomatologia';
  specialtyName: string;
  title: string;
  indication: string;
  isTwoCopies: boolean;
  drugs: ClinicalDrug[];
  notes?: string;
  contraindications?: string;
}

export const CLINICAL_PROTOCOLS: ClinicalProtocol[] = [
  // ── 1. PROFILAXIA ANTIBIÓTICA DE ENDOCARDITE INFECCIOSA (AHA / SBC) ──
  {
    id: 'profilaxia-endocardite-padrao',
    specialty: 'profilaxia',
    specialtyName: 'Profilaxia Antibiótica',
    title: 'Profilaxia Endocardite - Paciente Padrão (Sem Alergia)',
    indication: 'Próteses valvares, histórico de endocardite infecciosa, cardiopatia congênita cianótica não reparada antes de procedimentos com sangramento gengival.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina',
        form: 'Cápsula',
        concentration: '500 mg',
        instruction: 'Tomar 4 cápsulas (2 g no total) em dose única, por via oral, 1 hora antes do procedimento cirúrgico.',
        duration: 'Dose única prévia',
        isControlled: false
      }
    ],
    notes: 'Apenas para pacientes de alto risco cardíaco. Não repetir a dose no pós-operatório a menos que indicado pelo cardiologista.',
    contraindications: 'Pacientes alérgicos a penicilinas e derivados betalactâmicos.'
  },
  {
    id: 'profilaxia-endocardite-alergico',
    specialty: 'profilaxia',
    specialtyName: 'Profilaxia Antibiótica',
    title: 'Profilaxia Endocardite - Alérgico a Penicilina (Azitromicina)',
    indication: 'Pacientes de alto risco com histórico de hipersensibilidade grave a penicilinas.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Azitromicina',
        form: 'Comprimido revestido',
        concentration: '500 mg',
        instruction: 'Tomar 1 comprimido (500 mg) em dose única, por via oral, 1 hora antes do início do procedimento.',
        duration: 'Dose única prévia',
        isControlled: false
      }
    ],
    notes: 'Alternativa aceita conforme guideline da AHA para adultos.',
    contraindications: 'Hepatopatia grave, arritmias ventriculares conhecidas (prolongamento do intervalo QT).'
  },
  {
    id: 'profilaxia-endocardite-pediatrica',
    specialty: 'pediatria',
    specialtyName: 'Odontopediatria',
    title: 'Profilaxia Endocardite Pediátrica (50 mg/kg)',
    indication: 'Crianças cardiopatas de alto risco antes de manipulação gengival ou periapical.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina Suspensão Oral',
        form: 'Suspensão oral',
        concentration: '250 mg / 5 mL',
        instruction: 'Administrar dose calculada com base em 50 mg/kg (dose máxima 2 g), via oral, 1 hora antes do procedimento.',
        duration: 'Dose única prévia',
        isControlled: false
      }
    ],
    notes: 'Calcular a dose exata pelo peso em kg da criança. Se alérgico a penicilina, usar Azitromicina 15 mg/kg.',
    contraindications: 'Alergia a penicilinas.'
  },

  // ── 2. CIRURGIA ORAL MENOR E EXODONTIAS ──
  {
    id: 'cirurgia-pre-op-anti-edema',
    specialty: 'cirurgia',
    specialtyName: 'Cirurgia Oral',
    title: 'Pré-operatório Anti-Edema (Exodontia de Terceiros Molares)',
    indication: 'Cirurgia de sisos inclusos, osteotomias extensas e implantes múltiplos.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Dexametasona',
        form: 'Comprimido',
        concentration: '4 mg',
        instruction: 'Tomar 2 comprimidos (8 mg no total) em dose única, 1 a 2 horas antes do procedimento cirúrgico.',
        duration: 'Dose única prévia',
        isControlled: false
      }
    ],
    notes: 'A dexametasona pré-operatória reduz significativamente trismo, edema e a necessidade de analgésicos de resgate.',
    contraindications: 'Úlcera péptica ativa, diabetes não controlado, infecção fúngica sistêmica.'
  },
  {
    id: 'cirurgia-pos-op-padrao',
    specialty: 'cirurgia',
    specialtyName: 'Cirurgia Oral',
    title: 'Pós-operatório Cirúrgico Padrão (Analgesia + AINE + Antisséptico)',
    indication: 'Pós-operatório de exodontias simples ou complexas sem evidência de infecção bacteriana ativa.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Dipirona Monoidratada',
        form: 'Comprimido',
        concentration: '1 g',
        instruction: 'Tomar 1 comprimido a cada 6 ou 8 horas se houver dor, durante 3 dias.',
        duration: '3 dias ou se necessário',
        isControlled: false
      },
      {
        name: 'Ibuprofeno',
        form: 'Comprimido revestido',
        concentration: '600 mg',
        instruction: 'Tomar 1 comprimido de 8 em 8 horas após as refeições, por 3 dias.',
        duration: '3 dias',
        isControlled: false
      },
      {
        name: 'Digliconato de Clorexidina 0,12%',
        form: 'Solução bucal sem álcool',
        concentration: '0,12%',
        instruction: 'Bochechar suavemente 15 mL por 1 minuto, 2 vezes ao dia (a cada 12 horas), iniciando 24h após o procedimento.',
        duration: '7 dias',
        isControlled: false
      }
    ],
    notes: 'Recomendar aplicação de compressas frias nas primeiras 24 horas e repouso.',
    contraindications: 'Dipirona contraindicada em alergia a pirazolonas. Ibuprofeno contraindicado em úlcera ativa e DRC.'
  },
  {
    id: 'cirurgia-infeccao-amox-clav',
    specialty: 'cirurgia',
    specialtyName: 'Cirurgia Oral',
    title: 'Infecção Cirúrgica / Pericoronarite Severa (Amoxicilina + Clavulanato)',
    indication: 'Pericoronarite aguda com trismo, febre ou disseminação submucosa, infecções odontogênicas.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina + Clavulanato de Potássio',
        form: 'Comprimido revestido',
        concentration: '875 mg + 125 mg',
        instruction: 'Tomar 1 comprimido a cada 12 horas (no início de uma refeição leve), por 7 dias ininterruptos.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Dipirona Monoidratada',
        form: 'Comprimido',
        concentration: '1 g',
        instruction: 'Tomar 1 comprimido a cada 6 ou 8 horas se dor.',
        duration: '3 a 5 dias se dor',
        isControlled: false
      }
    ],
    notes: 'Se houver abscesso flutuante, drenagem cirúrgica e irrigação são mandatórias associadas à medicação.',
    contraindications: 'Hipersensibilidade a penicilinas, histórico de icterícia associada a amox+clav.'
  },
  {
    id: 'cirurgia-dor-intensa-tramadol',
    specialty: 'urgencia',
    specialtyName: 'Dor & Urgência',
    title: 'Dor Cirúrgica Refratária / Intensa (Tramadol + Dipirona)',
    indication: 'Dor intensa não responsiva a analgésicos e AINEs comuns após cirurgias ósseas extensas.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Cloridrato de Tramadol',
        form: 'Cápsula',
        concentration: '50 mg',
        instruction: 'Tomar 1 cápsula a cada 8 horas apenas em caso de dor moderada a intensa não controlada pela dipirona.',
        duration: 'Máximo 3 dias',
        isControlled: true
      },
      {
        name: 'Dipirona Monoidratada',
        form: 'Comprimido',
        concentration: '1 g',
        instruction: 'Tomar 1 comprimido fixo de 8 em 8 horas.',
        duration: '3 dias',
        isControlled: false
      }
    ],
    notes: 'Exige Receituário de Controle Especial (2 Vias). Pode causar sonolência, vertigem e constipação.',
    contraindications: 'Uso de IMAO, depressão respiratória, intoxicação por álcool.'
  },

  // ── 3. ENDODONTIA ──
  {
    id: 'endo-pulpite-aguda',
    specialty: 'endodontia',
    specialtyName: 'Endodontia',
    title: 'Pulpite Infecciosa/Irreversível Aguda (Dor Inflamatória)',
    indication: 'Dor espontânea, pulsátil e noturna em fase de biopulpectomia/abertura coronária.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Ibuprofeno',
        form: 'Comprimido revestido',
        concentration: '600 mg',
        instruction: 'Tomar 1 comprimido a cada 8 horas, logo após as refeições, durante 3 dias.',
        duration: '3 dias',
        isControlled: false
      },
      {
        name: 'Paracetamol',
        form: 'Comprimido',
        concentration: '750 mg',
        instruction: 'Tomar 1 comprimido a cada 6 ou 8 horas nos intervalos se persistir dor.',
        duration: 'Até 3 dias',
        isControlled: false
      }
    ],
    notes: 'A intervenção endodôntica local (abertura, desbridamento pulpar e curativo) é o tratamento definitivo.',
    contraindications: 'Úlcera péptica, insuficiência renal severa, hipersensibilidade a AINEs.'
  },
  {
    id: 'endo-abscesso-agudo-sistemico',
    specialty: 'endodontia',
    specialtyName: 'Endodontia',
    title: 'Abscesso Periapical Agudo c/ Repercussão Sistêmica',
    indication: 'Edema facial difuso, linfoadenopatia regional, febre, mal-estar associado a necrose pulpar.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina',
        form: 'Cápsula',
        concentration: '500 mg',
        instruction: 'Tomar 1 cápsula a cada 8 horas por 7 dias ininterruptos.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Metronidazol',
        form: 'Comprimido',
        concentration: '400 mg',
        instruction: 'Tomar 1 comprimido a cada 8 horas associado à Amoxicilina, por 7 dias.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Dipirona Monoidratada',
        form: 'Comprimido',
        concentration: '1 g',
        instruction: 'Tomar 1 comprimido a cada 6 horas se dor e febre.',
        duration: '3 a 5 dias',
        isControlled: false
      }
    ],
    notes: 'A associação de Amoxicilina + Metronidazol garante ampla cobertura contra microrganismos anaeróbios estritos.',
    contraindications: 'Efeito dissulfiram: PROIBIDO ingestão de álcool durante e até 48h após o uso de Metronidazol.'
  },

  // ── 4. PERIODONTIA ──
  {
    id: 'perio-agressiva-adjuvante',
    specialty: 'periodontia',
    specialtyName: 'Periodontia',
    title: 'Terapia Adjuvante Periodontite Estágio III/IV (Amox + Metronidazol)',
    indication: 'Bolsas profundas ativas, perda rápida de inserção, associado à raspagem e alisamento radicular (RAR).',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina',
        form: 'Cápsula',
        concentration: '500 mg',
        instruction: 'Tomar 1 cápsula de 8 em 8 horas durante 7 dias.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Metronidazol',
        form: 'Comprimido',
        concentration: '400 mg',
        instruction: 'Tomar 1 comprimido de 8 em 8 horas durante 7 dias.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Digliconato de Clorexidina 0,12%',
        form: 'Solução bucal sem álcool',
        concentration: '0,12%',
        instruction: 'Bochechar 15 mL por 1 minuto a cada 12 horas.',
        duration: '14 dias',
        isControlled: false
      }
    ],
    notes: 'Iniciar a antibioticoterapia imediatamente após a sessão de desbridamento/raspagem periodontal.',
    contraindications: 'Absolutamente proibido o consumo de bebidas alcoólicas (efeito antabuse).'
  },
  {
    id: 'perio-guna-aguda',
    specialty: 'periodontia',
    specialtyName: 'Periodontia',
    title: 'Gengivite Ulcerativa Necrosante Aguda (GUNA)',
    indication: 'Dor gengival intensa, sangramento espontâneo, odor fétido e papilas interdentais crateriformes.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Metronidazol',
        form: 'Comprimido',
        concentration: '400 mg',
        instruction: 'Tomar 1 comprimido a cada 8 horas durante 7 dias.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Digliconato de Clorexidina 0,12%',
        form: 'Solução bucal',
        concentration: '0,12%',
        instruction: 'Bochechar 15 mL a cada 12 horas por 14 dias.',
        duration: '14 dias',
        isControlled: false
      },
      {
        name: 'Dipirona Monoidratada',
        form: 'Comprimido',
        concentration: '1 g',
        instruction: 'Tomar 1 comprimido de 8 em 8 horas enquanto persistir dor.',
        duration: '3 a 4 dias',
        isControlled: false
      }
    ],
    notes: 'Realizar desbridamento mecânico ultrassônico suave e irrigação com água oxigenada 10 volumes diluída.',
    contraindications: 'Gravidez no primeiro trimestre (avaliar risco/benefício) e ingestão de etanol.'
  },

  // ── 5. ODONTOPEDIATRIA ──
  {
    id: 'pediatria-analgesia-dipirona',
    specialty: 'pediatria',
    specialtyName: 'Odontopediatria',
    title: 'Analgesia Pediátrica Simples (Dipirona Gotas - 15 mg/kg/dose)',
    indication: 'Dor leve a moderada e febre pós-procedimento em crianças (exodontia decídua, restaurações).',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Dipirona Solução Oral (Gotas)',
        form: 'Frasco conta-gotas',
        concentration: '500 mg / mL (20 gotas/mL)',
        instruction: 'Administrar 1 gota por kg de peso corporal (dose máxima de 40 gotas) a cada 6 ou 8 horas se dor ou febre.',
        duration: '2 a 3 dias se dor',
        isControlled: false
      }
    ],
    notes: 'Regra prática odontopediátrica: 1 gota/kg por dose (1 gota = 25 mg de dipirona). Máximo 4 doses ao dia.',
    contraindications: 'Crianças menores de 3 meses ou peso inferior a 5 kg; alergia a pirazolonas.'
  },
  {
    id: 'pediatria-analgesia-ibuprofeno',
    specialty: 'pediatria',
    specialtyName: 'Odontopediatria',
    title: 'Anti-inflamatório Pediátrico (Ibuprofeno Gotas - 10 mg/kg/dose)',
    indication: 'Dor inflamatória e edema após procedimentos invasivos em crianças.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Ibuprofeno Suspensão Oral (Gotas)',
        form: 'Frasco conta-gotas',
        concentration: '50 mg / mL (1 gota ≈ 2,5 mg)',
        instruction: 'Administrar 4 gotas por kg de peso corporal a cada 8 horas, após alimentação.',
        duration: '2 a 3 dias',
        isControlled: false
      }
    ],
    notes: 'Ou se concentração 100 mg/mL: 2 gotas por kg por dose. Respeitar o limite máximo de 400 mg/dose.',
    contraindications: 'Crianças com histórico de asma induzida por AINEs, desidratação ou insuficiência renal.'
  },
  {
    id: 'pediatria-infeccao-amoxicilina',
    specialty: 'pediatria',
    specialtyName: 'Odontopediatria',
    title: 'Infecção Odontogênica Pediátrica (Amoxicilina 50 mg/kg/dia)',
    indication: 'Infecções bacterianas agudas com celulite ou envolvimento do dente decíduo/germe permanente.',
    isTwoCopies: true,
    drugs: [
      {
        name: 'Amoxicilina Suspensão Oral',
        form: 'Frasco reconstituído com seringa dosadora',
        concentration: '250 mg / 5 mL (50 mg/mL)',
        instruction: 'Administrar volume correspondente a 16,6 mg/kg por dose, a cada 8 horas, por 7 dias ininterruptos.',
        duration: '7 dias',
        isControlled: false
      }
    ],
    notes: 'Fórmula diária: Peso (kg) x 50 mg / 3 tomadas ao dia. Exemplo: criança de 15 kg = 250 mg (5 mL) de 8/8h.',
    contraindications: 'Hipersensibilidade a penicilinas.'
  },

  // ── 6. DISFUNÇÃO TEMPOROMANDIBULAR (DTM) & DOR OROFACIAL ──
  {
    id: 'dtm-crise-aguda-miorrelaxante',
    specialty: 'dtm',
    specialtyName: 'DTM & Dor Orofacial',
    title: 'Crise Aguda de Espasmo Muscular Masticatório / Bruxismo',
    indication: 'Dor miofascial aguda nos músculos masseter e temporal, trismo de origem muscular.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Cloridrato de Ciclobenzaprina',
        form: 'Comprimido',
        concentration: '5 mg',
        instruction: 'Tomar 1 comprimido à noite, antes de deitar, por 7 noites seguidas.',
        duration: '7 dias',
        isControlled: false
      },
      {
        name: 'Naproxeno',
        form: 'Comprimido revestido',
        concentration: '500 mg',
        instruction: 'Tomar 1 comprimido a cada 12 horas, após as refeições, durante 5 dias.',
        duration: '5 dias',
        isControlled: false
      }
    ],
    notes: 'A ciclobenzaprina pode causar sonolência matinal. Evitar conduzir veículos se houver sedação.',
    contraindications: 'Glaucoma de ângulo fechado, arritmias cardíacas graves, hipertireoidismo.'
  },

  // ── 7. ESTOMATOLOGIA & LESÕES ORAIS ──
  {
    id: 'estomatologia-aftas-triancinolona',
    specialty: 'estomatologia',
    specialtyName: 'Estomatologia',
    title: 'Estomatite Aftosa Recorrente (Triancinolona em Orabase)',
    indication: 'Aftas solitárias ou múltiplas com dor à deglutição e mastigação.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Triancinolona Acetonida em Orabase',
        form: 'Pomada oral',
        concentration: '1 mg / g (0,1%)',
        instruction: 'Secar suavemente a lesão com gaze e aplicar uma pequena película sem friccionar, à noite e após as principais refeições.',
        duration: 'Até cicatrização (máximo 7 dias)',
        isControlled: false
      }
    ],
    notes: 'Não esfregar a pasta; a umidade da boca forma uma película protetora aderente.',
    contraindications: 'Lesões ulceradas de etiologia fúngica (candidíase), viral (herpes simples) ou tuberculosa.'
  },
  {
    id: 'estomatologia-candidíase-nistatina',
    specialty: 'estomatologia',
    specialtyName: 'Estomatologia',
    title: 'Candidíase Eritematosa / Pseudomembranosa (Nistatina)',
    indication: 'Estomatite por prótese, candidíase por imunossupressão ou após uso prolongado de antibióticos.',
    isTwoCopies: false,
    drugs: [
      {
        name: 'Nistatina Suspensão Oral',
        form: 'Frasco',
        concentration: '100.000 UI / mL',
        instruction: 'Bochechar 5 mL e reter na boca por vários minutos antes de engolir, 4 vezes ao dia (após as refeições e ao deitar).',
        duration: '14 dias (manter por 48h após sumiço dos sintomas)',
        isControlled: false
      }
    ],
    notes: 'Em usuários de prótese total removível: remover a prótese para higienização e escovar a prótese com sabão neutro + imersão.',
    contraindications: 'Hipersensibilidade conhecida à nistatina.'
  }
];

export const SPECIALTIES_LIST = [
  { id: 'all', name: 'Todas as Especialidades' },
  { id: 'profilaxia', name: 'Profilaxia Antibiótica' },
  { id: 'cirurgia', name: 'Cirurgia & Exodontia' },
  { id: 'endodontia', name: 'Endodontia' },
  { id: 'periodontia', name: 'Periodontia' },
  { id: 'pediatria', name: 'Odontopediatria' },
  { id: 'dtm', name: 'DTM & Miorrelaxantes' },
  { id: 'urgencia', name: 'Urgência & Dor' },
  { id: 'estomatologia', name: 'Estomatologia' },
];
