/**
 * Anatomia Técnica Odontológica de Alta Precisão (Baseada no padrão clássico da Universidade de Berna - zmk bern)
 * Elementos dentais FDI: 11-18, 21-28, 31-38, 41-48
 * Coordenadas normalizadas em viewBox 0 0 44 110 para renderização nítida em qualquer resolução.
 */

export interface ToothTechnicalMorphology {
  id: number;
  toothClass: 'molar' | 'premolar' | 'canine' | 'incisor';
  isUpper: boolean;
  // Vista Vestibular (Coroa + Raízes com curvatura anatômica real)
  rootPath: string;
  crownPath: string;
  // Canais radiculares anatômicos para endodontia
  canalPaths: string[];
  // Contornos anatômicos da face Oclusal/Incisal (sulcos principais, fossas e cúspides)
  occlusalGrooves: string[];
  // Rostos e faces interativas para marcação de procedimentos
  faces: {
    center: string; // Oclusal / Incisal
    vestibular: string; // Vestibular
    palatalOrLingual: string; // Palatina (sup) ou Lingual (inf)
    mesial: string; // Mesial
    distal: string; // Distal
  };
}

export const TECHNICAL_TEETH_DATA: Record<number, ToothTechnicalMorphology> = {
  // ==========================================
  // QUADRANTE 1: SUPERIOR DIREITO (18 a 11)
  // ==========================================
  18: {
    id: 18,
    toothClass: 'molar',
    isUpper: true,
    // 3 raízes convergentes com leve fusão apical típica do terceiro molar
    rootPath: 'M 7 46 C 4 32, 2 16, 9 10 C 12 14, 14 30, 16 38 C 17 28, 18 14, 21 11 C 24 14, 25 28, 26 38 C 28 28, 30 16, 33 11 C 38 14, 37 32, 35 46 Z',
    crownPath: 'M 7 46 C 4 50, 4 64, 8 71 C 10 74, 14 77, 16 77 C 18 77, 20 73, 22 73 C 24 73, 26 77, 28 77 C 30 77, 34 74, 36 71 C 40 64, 38 50, 35 46 Z',
    canalPaths: ['M 16 46 Q 13 32 9 13', 'M 22 46 L 21 13', 'M 28 46 Q 31 32 34 14'],
    occlusalGrooves: [
      'M 12 58 Q 22 62 30 58',
      'M 21 54 L 21 68',
      'M 14 65 Q 22 63 28 65'
    ],
    faces: {
      center: 'M 14 62 L 21 56 L 28 62 L 21 68 Z',
      vestibular: 'M 14 68 L 28 68 L 35 77 L 7 77 Z',
      palatalOrLingual: 'M 7 46 L 35 46 L 28 56 L 14 56 Z',
      mesial: 'M 7 46 L 14 56 L 14 68 L 7 77 Z',
      distal: 'M 35 46 L 35 77 L 28 68 L 28 56 Z'
    }
  },
  17: {
    id: 17,
    toothClass: 'molar',
    isUpper: true,
    // Segundo Molar Superior: raízes paralelas e curvadas distalmente
    rootPath: 'M 7 46 C 4 30, 3 13, 10 7 C 13 12, 15 28, 17 38 C 18 27, 20 12, 22 8 C 24 11, 26 27, 27 38 C 29 27, 31 14, 34 8 C 39 12, 38 30, 35 46 Z',
    crownPath: 'M 7 46 C 4 50, 3 66, 7 73 C 10 76, 14 78, 16 78 C 18 78, 20 73, 22 73 C 24 73, 26 78, 28 78 C 30 78, 34 76, 37 73 C 41 66, 38 50, 35 46 Z',
    canalPaths: ['M 16 46 Q 13 30 10 10', 'M 22 46 L 22 10', 'M 28 46 Q 32 30 35 11'],
    occlusalGrooves: [
      'M 11 59 Q 22 63 31 59',
      'M 22 53 L 22 69',
      'M 16 67 L 28 55'
    ],
    faces: {
      center: 'M 14 62 L 22 55 L 29 62 L 22 69 Z',
      vestibular: 'M 14 69 L 29 69 L 37 78 L 7 78 Z',
      palatalOrLingual: 'M 7 46 L 35 46 L 29 55 L 14 55 Z',
      mesial: 'M 7 46 L 14 55 L 14 69 L 7 78 Z',
      distal: 'M 35 46 L 37 78 L 29 69 L 29 55 Z'
    }
  },
  16: {
    id: 16,
    toothClass: 'molar',
    isUpper: true,
    // Primeiro Molar Superior: raízes amplamente divergentes e tubérculo de Carabelli
    rootPath: 'M 6 46 C 3 28, 1 10, 8 5 C 12 10, 14 26, 17 38 C 18 26, 20 9, 23 5 C 26 9, 27 26, 28 38 C 30 26, 33 11, 36 5 C 41 9, 40 28, 36 46 Z',
    crownPath: 'M 6 46 C 3 50, 2 67, 7 74 C 10 77, 14 80, 16 80 C 18 80, 20 74, 23 74 C 25 74, 27 80, 29 80 C 31 80, 35 77, 38 74 C 42 67, 39 50, 36 46 Z',
    canalPaths: ['M 16 46 Q 12 28 8 7', 'M 23 46 L 23 7', 'M 29 46 Q 34 28 37 8'],
    occlusalGrooves: [
      'M 10 60 Q 23 64 32 60',
      'M 23 52 L 23 71',
      'M 14 68 Q 23 65 30 55'
    ],
    faces: {
      center: 'M 14 62 L 23 54 L 30 62 L 23 70 Z',
      vestibular: 'M 14 70 L 30 70 L 38 80 L 6 80 Z',
      palatalOrLingual: 'M 6 46 L 36 46 L 30 54 L 14 54 Z',
      mesial: 'M 6 46 L 14 54 L 14 70 L 6 80 Z',
      distal: 'M 36 46 L 38 80 L 30 70 L 30 54 Z'
    }
  },
  15: {
    id: 15,
    toothClass: 'premolar',
    isUpper: true,
    // Segundo Pré-Molar Superior: raiz única volumosa com ápice levemente distalizado
    rootPath: 'M 10 46 C 8 28, 6 12, 17 7 C 22 7, 24 28, 25 38 C 26 28, 29 12, 33 9 C 36 14, 33 28, 31 46 Z',
    crownPath: 'M 10 46 C 8 50, 7 66, 11 72 C 14 76, 18 78, 21 78 C 24 78, 28 76, 31 72 C 34 66, 33 50, 31 46 Z',
    canalPaths: ['M 19 46 Q 16 28 17 9', 'M 23 46 Q 26 28 31 11'],
    occlusalGrooves: [
      'M 14 62 L 28 62',
      'M 16 57 L 26 57',
      'M 21 54 L 21 70'
    ],
    faces: {
      center: 'M 15 62 L 21 55 L 27 62 L 21 69 Z',
      vestibular: 'M 15 69 L 27 69 L 31 78 L 10 78 Z',
      palatalOrLingual: 'M 10 46 L 31 46 L 27 55 L 15 55 Z',
      mesial: 'M 10 46 L 15 55 L 15 69 L 10 78 Z',
      distal: 'M 31 46 L 31 78 L 27 69 L 27 55 Z'
    }
  },
  14: {
    id: 14,
    toothClass: 'premolar',
    isUpper: true,
    // Primeiro Pré-Molar Superior: bifurcação apical característica (raiz V e P)
    rootPath: 'M 10 46 C 8 28, 5 15, 14 10 C 16 15, 18 28, 20 38 C 22 28, 24 15, 27 10 C 35 14, 33 28, 31 46 Z',
    crownPath: 'M 10 46 C 8 50, 6 66, 11 73 C 14 77, 18 79, 21 79 C 24 79, 28 77, 31 73 C 35 66, 33 50, 31 46 Z',
    canalPaths: ['M 18 46 Q 14 29 14 12', 'M 23 46 Q 27 29 27 12'],
    occlusalGrooves: [
      'M 14 62 L 28 62',
      'M 21 53 L 21 71'
    ],
    faces: {
      center: 'M 15 62 L 21 55 L 27 62 L 21 69 Z',
      vestibular: 'M 15 69 L 27 69 L 31 79 L 10 79 Z',
      palatalOrLingual: 'M 10 46 L 31 46 L 27 55 L 15 55 Z',
      mesial: 'M 10 46 L 15 55 L 15 69 L 10 79 Z',
      distal: 'M 31 46 L 31 79 L 27 69 L 27 55 Z'
    }
  },
  13: {
    id: 13,
    toothClass: 'canine',
    isUpper: true,
    // Canino Superior: raiz mais longa da arcada e coroa com cúspide marcante
    rootPath: 'M 12 46 C 10 32, 13 6, 21 3 C 28 6, 31 32, 29 46 Z',
    crownPath: 'M 12 46 C 10 52, 9 70, 21 83 C 32 70, 31 52, 29 46 Z',
    canalPaths: ['M 21 46 L 21 5'],
    occlusalGrooves: [
      'M 14 55 Q 21 65 28 55',
      'M 21 55 L 21 75'
    ],
    faces: {
      center: 'M 16 63 L 21 55 L 26 63 L 21 71 Z',
      vestibular: 'M 16 71 L 26 71 L 29 83 L 12 83 Z',
      palatalOrLingual: 'M 12 46 L 29 46 L 26 55 L 16 55 Z',
      mesial: 'M 12 46 L 16 55 L 16 71 L 12 83 Z',
      distal: 'M 29 46 L 29 83 L 26 71 L 26 55 Z'
    }
  },
  12: {
    id: 12,
    toothClass: 'incisor',
    isUpper: true,
    // Incisivo Lateral Superior: delicado, ângulo disto-incisal arredondado
    rootPath: 'M 13 46 C 11 30, 15 10, 21 8 C 26 10, 30 30, 28 46 Z',
    crownPath: 'M 13 46 C 11 51, 10 75, 12 80 Q 21 83 29 79 C 31 75, 30 51, 28 46 Z',
    canalPaths: ['M 21 46 L 21 10'],
    occlusalGrooves: [
      'M 15 78 L 27 78'
    ],
    faces: {
      center: 'M 15 63 L 21 56 L 26 63 L 21 70 Z',
      vestibular: 'M 15 70 L 26 70 L 29 80 L 12 80 Z',
      palatalOrLingual: 'M 13 46 L 28 46 L 26 56 L 15 56 Z',
      mesial: 'M 13 46 L 15 56 L 15 70 L 12 80 Z',
      distal: 'M 28 46 L 29 80 L 26 70 L 26 56 Z'
    }
  },
  11: {
    id: 11,
    toothClass: 'incisor',
    isUpper: true,
    // Incisivo Central Superior: coroa imponente retangular/trapezoidal e raiz cônica
    rootPath: 'M 13 46 C 11 30, 14 9, 21 7 C 27 9, 30 30, 28 46 Z',
    crownPath: 'M 13 46 C 10 52, 9 76, 10 81 Q 21 84 31 81 C 32 76, 31 52, 28 46 Z',
    canalPaths: ['M 21 46 L 21 9'],
    occlusalGrooves: [
      'M 12 80 L 29 80'
    ],
    faces: {
      center: 'M 15 63 L 21 55 L 27 63 L 21 71 Z',
      vestibular: 'M 15 71 L 27 71 L 31 82 L 10 82 Z',
      palatalOrLingual: 'M 13 46 L 28 46 L 27 55 L 15 55 Z',
      mesial: 'M 28 46 L 27 55 L 27 71 L 31 82 Z',
      distal: 'M 13 46 L 15 55 L 15 71 L 10 82 Z'
    }
  },

  // ==========================================
  // QUADRANTE 2: SUPERIOR ESQUERDO (21 a 28)
  // ==========================================
  21: {
    id: 21,
    toothClass: 'incisor',
    isUpper: true,
    rootPath: 'M 15 46 C 13 30, 16 9, 23 7 C 29 9, 32 30, 30 46 Z',
    crownPath: 'M 15 46 C 12 52, 11 76, 12 81 Q 23 84 33 81 C 34 76, 33 52, 30 46 Z',
    canalPaths: ['M 23 46 L 23 9'],
    occlusalGrooves: ['M 14 80 L 31 80'],
    faces: {
      center: 'M 17 63 L 23 55 L 29 63 L 23 71 Z',
      vestibular: 'M 17 71 L 29 71 L 33 82 L 12 82 Z',
      palatalOrLingual: 'M 15 46 L 30 46 L 29 55 L 17 55 Z',
      mesial: 'M 15 46 L 17 55 L 17 71 L 12 82 Z',
      distal: 'M 30 46 L 29 55 L 29 71 L 33 82 Z'
    }
  },
  22: {
    id: 22,
    toothClass: 'incisor',
    isUpper: true,
    rootPath: 'M 14 46 C 12 30, 16 10, 22 8 C 27 10, 31 30, 29 46 Z',
    crownPath: 'M 14 46 C 12 51, 11 75, 13 80 Q 22 83 30 79 C 32 75, 31 51, 29 46 Z',
    canalPaths: ['M 22 46 L 22 10'],
    occlusalGrooves: ['M 16 78 L 28 78'],
    faces: {
      center: 'M 16 63 L 22 56 L 27 63 L 22 70 Z',
      vestibular: 'M 16 70 L 27 70 L 30 80 L 13 80 Z',
      palatalOrLingual: 'M 14 46 L 29 46 L 27 56 L 16 56 Z',
      mesial: 'M 14 46 L 16 56 L 16 70 L 13 80 Z',
      distal: 'M 29 46 L 30 80 L 27 70 L 27 56 Z'
    }
  },
  23: {
    id: 23,
    toothClass: 'canine',
    isUpper: true,
    rootPath: 'M 13 46 C 11 32, 14 6, 22 3 C 29 6, 32 32, 30 46 Z',
    crownPath: 'M 13 46 C 11 52, 10 70, 22 83 C 33 70, 32 52, 30 46 Z',
    canalPaths: ['M 22 46 L 22 5'],
    occlusalGrooves: ['M 15 55 Q 22 65 29 55', 'M 22 55 L 22 75'],
    faces: {
      center: 'M 17 63 L 22 55 L 27 63 L 22 71 Z',
      vestibular: 'M 17 71 L 27 71 L 30 83 L 13 83 Z',
      palatalOrLingual: 'M 13 46 L 30 46 L 27 55 L 17 55 Z',
      mesial: 'M 13 46 L 17 55 L 17 71 L 13 83 Z',
      distal: 'M 30 46 L 30 83 L 27 71 L 27 55 Z'
    }
  },
  24: {
    id: 24,
    toothClass: 'premolar',
    isUpper: true,
    rootPath: 'M 11 46 C 9 28, 6 15, 15 10 C 17 15, 19 28, 21 38 C 23 28, 25 15, 28 10 C 36 14, 34 28, 32 46 Z',
    crownPath: 'M 11 46 C 9 50, 7 66, 12 73 C 15 77, 19 79, 22 79 C 25 79, 29 77, 32 73 C 36 66, 34 50, 32 46 Z',
    canalPaths: ['M 19 46 Q 15 29 15 12', 'M 24 46 Q 28 29 28 12'],
    occlusalGrooves: ['M 15 62 L 29 62', 'M 22 53 L 22 71'],
    faces: {
      center: 'M 16 62 L 22 55 L 28 62 L 22 69 Z',
      vestibular: 'M 16 69 L 28 69 L 32 79 L 11 79 Z',
      palatalOrLingual: 'M 11 46 L 32 46 L 28 55 L 16 55 Z',
      mesial: 'M 11 46 L 16 55 L 16 69 L 11 79 Z',
      distal: 'M 32 46 L 32 79 L 28 69 L 28 55 Z'
    }
  },
  25: {
    id: 25,
    toothClass: 'premolar',
    isUpper: true,
    rootPath: 'M 11 46 C 9 28, 7 12, 18 7 C 23 7, 25 28, 26 38 C 27 28, 30 12, 34 9 C 37 14, 34 28, 32 46 Z',
    crownPath: 'M 11 46 C 9 50, 8 66, 12 72 C 15 76, 19 78, 22 78 C 25 78, 29 76, 32 72 C 35 66, 34 50, 32 46 Z',
    canalPaths: ['M 20 46 Q 17 28 18 9', 'M 24 46 Q 27 28 32 11'],
    occlusalGrooves: ['M 15 62 L 29 62', 'M 22 54 L 22 70'],
    faces: {
      center: 'M 16 62 L 22 55 L 28 62 L 22 69 Z',
      vestibular: 'M 16 69 L 28 69 L 32 78 L 11 78 Z',
      palatalOrLingual: 'M 11 46 L 32 46 L 28 55 L 16 55 Z',
      mesial: 'M 11 46 L 16 55 L 16 69 L 11 78 Z',
      distal: 'M 32 46 L 32 78 L 28 69 L 28 55 Z'
    }
  },
  26: {
    id: 26,
    toothClass: 'molar',
    isUpper: true,
    rootPath: 'M 6 46 C 2 28, 1 9, 6 5 C 9 11, 12 26, 14 38 C 15 26, 18 9, 21 5 C 24 9, 26 26, 27 38 C 29 26, 32 10, 36 5 C 41 9, 39 28, 36 46 Z',
    crownPath: 'M 6 46 C 3 50, 2 67, 7 74 C 10 77, 14 80, 16 80 C 18 80, 20 74, 23 74 C 25 74, 27 80, 29 80 C 31 80, 35 77, 38 74 C 42 67, 39 50, 36 46 Z',
    canalPaths: ['M 15 46 Q 11 28 7 7', 'M 22 46 L 22 7', 'M 28 46 Q 33 28 36 8'],
    occlusalGrooves: ['M 10 60 Q 23 64 32 60', 'M 23 52 L 23 71', 'M 14 68 Q 23 65 30 55'],
    faces: {
      center: 'M 14 62 L 23 54 L 30 62 L 23 70 Z',
      vestibular: 'M 14 70 L 30 70 L 38 80 L 6 80 Z',
      palatalOrLingual: 'M 6 46 L 36 46 L 30 54 L 14 54 Z',
      mesial: 'M 6 46 L 14 54 L 14 70 L 6 80 Z',
      distal: 'M 36 46 L 38 80 L 30 70 L 30 54 Z'
    }
  },
  27: {
    id: 27,
    toothClass: 'molar',
    isUpper: true,
    rootPath: 'M 7 46 C 4 30, 3 13, 10 7 C 13 12, 15 28, 17 38 C 18 27, 20 12, 22 8 C 24 11, 26 27, 27 38 C 29 27, 31 14, 34 8 C 39 12, 38 30, 35 46 Z',
    crownPath: 'M 7 46 C 4 50, 3 66, 7 73 C 10 76, 14 78, 16 78 C 18 78, 20 73, 22 73 C 24 73, 26 78, 28 78 C 30 78, 34 76, 37 73 C 41 66, 38 50, 35 46 Z',
    canalPaths: ['M 16 46 Q 13 30 10 10', 'M 22 46 L 22 10', 'M 28 46 Q 32 30 35 11'],
    occlusalGrooves: ['M 11 59 Q 22 63 31 59', 'M 22 53 L 22 69'],
    faces: {
      center: 'M 14 62 L 22 55 L 29 62 L 22 69 Z',
      vestibular: 'M 14 69 L 29 69 L 37 78 L 7 78 Z',
      palatalOrLingual: 'M 7 46 L 35 46 L 29 55 L 14 55 Z',
      mesial: 'M 7 46 L 14 55 L 14 69 L 7 78 Z',
      distal: 'M 35 46 L 37 78 L 29 69 L 29 55 Z'
    }
  },
  28: {
    id: 28,
    toothClass: 'molar',
    isUpper: true,
    rootPath: 'M 7 46 C 4 32, 2 16, 9 10 C 12 14, 14 30, 16 38 C 17 28, 18 14, 21 11 C 24 14, 25 28, 26 38 C 28 28, 30 16, 33 11 C 38 14, 37 32, 35 46 Z',
    crownPath: 'M 7 46 C 4 50, 4 64, 8 71 C 10 74, 14 77, 16 77 C 18 77, 20 73, 22 73 C 24 73, 26 77, 28 77 C 30 77, 34 74, 36 71 C 40 64, 38 50, 35 46 Z',
    canalPaths: ['M 16 46 Q 13 32 9 13', 'M 22 46 L 21 13', 'M 28 46 Q 31 32 34 14'],
    occlusalGrooves: ['M 12 58 Q 22 62 30 58', 'M 21 54 L 21 68'],
    faces: {
      center: 'M 14 62 L 21 56 L 28 62 L 21 68 Z',
      vestibular: 'M 14 68 L 28 68 L 35 77 L 7 77 Z',
      palatalOrLingual: 'M 7 46 L 35 46 L 28 56 L 14 56 Z',
      mesial: 'M 7 46 L 14 56 L 14 68 L 7 77 Z',
      distal: 'M 35 46 L 35 77 L 28 68 L 28 56 Z'
    }
  },

  // ==========================================
  // QUADRANTE 4: INFERIOR DIREITO (48 a 41)
  // ==========================================
  48: {
    id: 48,
    toothClass: 'molar',
    isUpper: false,
    // Terceiro Molar Inferior: 2 raízes curvadas e fundidas para distal
    crownPath: 'M 8 52 C 6 49, 4 33, 8 26 C 10 23, 13 20, 15 20 C 17 20, 19 25, 21 25 C 23 25, 25 20, 27 20 C 28 20, 31 23, 33 26 C 37 33, 35 49, 33 52 Z',
    rootPath: 'M 8 52 C 8 65, 5 88, 12 95 C 15 95, 17 79, 19 66 C 20 66, 21 79, 23 95 C 30 95, 27 65, 33 52 Z',
    canalPaths: ['M 18 52 Q 13 69 12 92', 'M 23 52 Q 28 69 30 92'],
    occlusalGrooves: ['M 12 36 L 29 36', 'M 21 25 L 21 47'],
    faces: {
      center: 'M 15 36 L 21 30 L 27 36 L 21 42 Z',
      vestibular: 'M 8 52 L 33 52 L 27 42 L 15 42 Z',
      palatalOrLingual: 'M 15 30 L 27 30 L 33 20 L 8 20 Z',
      mesial: 'M 8 20 L 15 30 L 15 42 L 8 52 Z',
      distal: 'M 33 20 L 33 52 L 27 42 L 27 30 Z'
    }
  },
  47: {
    id: 47,
    toothClass: 'molar',
    isUpper: false,
    // Segundo Molar Inferior: 4 cúspides bem definidas e sulco oclusal em cruz perfeita (+)
    crownPath: 'M 7 52 C 5 49, 3 32, 7 25 C 9 22, 13 19, 15 19 C 17 19, 19 24, 21 24 C 23 24, 25 19, 27 19 C 29 19, 32 22, 34 25 C 38 32, 36 49, 34 52 Z',
    rootPath: 'M 7 52 C 7 66, 3 89, 11 97 C 14 97, 16 80, 19 66 C 20 66, 22 80, 24 97 C 32 97, 28 66, 34 52 Z',
    canalPaths: ['M 18 52 Q 12 70 11 94', 'M 24 52 Q 29 70 31 94'],
    occlusalGrooves: ['M 10 35 L 31 35', 'M 21 23 L 21 47'],
    faces: {
      center: 'M 15 35 L 21 29 L 27 35 L 21 41 Z',
      vestibular: 'M 7 52 L 34 52 L 27 41 L 15 41 Z',
      palatalOrLingual: 'M 15 29 L 27 29 L 34 19 L 7 19 Z',
      mesial: 'M 7 19 L 15 29 L 15 41 L 7 52 Z',
      distal: 'M 34 19 L 34 52 L 27 41 L 27 29 Z'
    }
  },
  46: {
    id: 46,
    toothClass: 'molar',
    isUpper: false,
    // Primeiro Molar Inferior: 5 cúspides (3 V e 2 L), raízes largas e separadas
    crownPath: 'M 6 52 C 4 49, 2 31, 6 24 C 9 21, 13 18, 15 18 C 17 18, 19 23, 21 23 C 23 23, 25 18, 27 18 C 29 18, 33 21, 35 24 C 39 31, 37 49, 35 52 Z',
    rootPath: 'M 6 52 C 6 67, 2 91, 10 99 C 14 99, 16 81, 19 66 C 20 66, 22 81, 25 99 C 33 99, 29 67, 35 52 Z',
    canalPaths: ['M 17 52 Q 11 71 10 96', 'M 25 52 Q 30 71 32 96'],
    occlusalGrooves: ['M 9 35 L 32 35', 'M 21 22 L 21 48', 'M 27 35 L 33 44'],
    faces: {
      center: 'M 15 35 L 21 28 L 27 35 L 21 42 Z',
      vestibular: 'M 6 52 L 35 52 L 27 42 L 15 42 Z',
      palatalOrLingual: 'M 15 28 L 27 28 L 35 18 L 6 18 Z',
      mesial: 'M 6 18 L 15 28 L 15 42 L 6 52 Z',
      distal: 'M 35 18 L 35 52 L 27 42 L 27 28 Z'
    }
  },
  45: {
    id: 45,
    toothClass: 'premolar',
    isUpper: false,
    // Segundo Pré-Molar Inferior: coroa arredondada com cúspides lingual e vestibular
    crownPath: 'M 10 52 C 8 49, 7 34, 11 27 C 14 23, 18 19, 21 19 C 24 19, 28 23, 31 27 C 35 34, 34 49, 32 52 Z',
    rootPath: 'M 10 52 C 10 67, 14 90, 21 95 C 28 90, 32 67, 32 52 Z',
    canalPaths: ['M 21 52 L 21 92'],
    occlusalGrooves: ['M 15 35 L 27 35', 'M 21 27 L 21 43'],
    faces: {
      center: 'M 16 35 L 21 29 L 26 35 L 21 41 Z',
      vestibular: 'M 10 52 L 32 52 L 26 41 L 16 41 Z',
      palatalOrLingual: 'M 16 29 L 26 29 L 32 19 L 10 19 Z',
      mesial: 'M 10 19 L 16 29 L 16 41 L 10 52 Z',
      distal: 'M 32 19 L 32 52 L 26 41 L 26 29 Z'
    }
  },
  44: {
    id: 44,
    toothClass: 'premolar',
    isUpper: false,
    // Primeiro Pré-Molar Inferior: cúspide vestibular bem dominante, ponte de esmalte
    crownPath: 'M 10 52 C 8 49, 6 34, 11 27 C 14 23, 18 19, 21 19 C 24 19, 28 23, 31 27 C 35 34, 34 49, 32 52 Z',
    rootPath: 'M 10 52 C 10 67, 14 90, 21 95 C 28 90, 32 67, 32 52 Z',
    canalPaths: ['M 21 52 L 21 92'],
    occlusalGrooves: ['M 15 35 L 27 35', 'M 21 27 L 21 43'],
    faces: {
      center: 'M 16 35 L 21 29 L 26 35 L 21 41 Z',
      vestibular: 'M 10 52 L 32 52 L 26 41 L 16 41 Z',
      palatalOrLingual: 'M 16 29 L 26 29 L 32 19 L 10 19 Z',
      mesial: 'M 10 19 L 16 29 L 16 41 L 10 52 Z',
      distal: 'M 32 19 L 32 52 L 26 41 L 26 29 Z'
    }
  },
  43: {
    id: 43,
    toothClass: 'canine',
    isUpper: false,
    // Canino Inferior: raiz robusta e longa com inclinação distal
    crownPath: 'M 12 52 C 10 45, 9 29, 21 17 C 33 29, 32 45, 30 52 Z',
    rootPath: 'M 12 52 C 10 66, 14 91, 21 97 C 28 91, 32 66, 30 52 Z',
    canalPaths: ['M 21 52 L 21 94'],
    occlusalGrooves: ['M 16 27 L 26 27'],
    faces: {
      center: 'M 16 35 L 21 27 L 26 35 L 21 43 Z',
      vestibular: 'M 12 52 L 30 52 L 26 43 L 16 43 Z',
      palatalOrLingual: 'M 16 27 L 26 27 L 30 17 L 12 17 Z',
      mesial: 'M 12 17 L 16 27 L 16 43 L 12 52 Z',
      distal: 'M 30 17 L 30 52 L 26 43 L 26 27 Z'
    }
  },
  42: {
    id: 42,
    toothClass: 'incisor',
    isUpper: false,
    // Incisivo Lateral Inferior: coroa um pouco maior que a do central
    crownPath: 'M 13.5 52 C 12 47, 11 25, 12.5 21 Q 21 19, 28.5 21 C 30 25, 29 47, 27.5 52 Z',
    rootPath: 'M 13.5 52 C 12.5 64, 15 86, 21 92 C 26 86, 28.5 64, 27.5 52 Z',
    canalPaths: ['M 21 52 L 21 89'],
    occlusalGrooves: ['M 14 22 L 27 22'],
    faces: {
      center: 'M 16 36 L 21 30 L 26 36 L 21 42 Z',
      vestibular: 'M 13.5 52 L 27.5 52 L 26 42 L 16 42 Z',
      palatalOrLingual: 'M 16 30 L 26 30 L 28.5 21 L 12.5 21 Z',
      mesial: 'M 12.5 21 L 16 30 L 16 42 L 13.5 52 Z',
      distal: 'M 28.5 21 L 27.5 52 L 26 42 L 26 30 Z'
    }
  },
  41: {
    id: 41,
    toothClass: 'incisor',
    isUpper: false,
    // Incisivo Central Inferior: o menor dente da arcada, altamente simétrico
    crownPath: 'M 14 52 C 13 47, 11 25, 12.5 21 Q 21 19, 28.5 21 C 30 25, 28 47, 27 52 Z',
    rootPath: 'M 14 52 C 13 64, 16 86, 21 92 C 25.5 86, 28 64, 27 52 Z',
    canalPaths: ['M 21 52 L 21 89'],
    occlusalGrooves: ['M 14 22 L 27 22'],
    faces: {
      center: 'M 16 36 L 21 30 L 26 36 L 21 42 Z',
      vestibular: 'M 14 52 L 27 52 L 26 42 L 16 42 Z',
      palatalOrLingual: 'M 16 30 L 26 30 L 28.5 21 L 12.5 21 Z',
      mesial: 'M 28.5 21 L 27 52 L 26 42 L 26 30 Z',
      distal: 'M 12.5 21 L 16 30 L 16 42 L 14 52 Z'
    }
  },

  // ==========================================
  // QUADRANTE 3: INFERIOR ESQUERDO (31 a 38)
  // ==========================================
  31: {
    id: 31,
    toothClass: 'incisor',
    isUpper: false,
    crownPath: 'M 15 52 C 14 47, 12 25, 13.5 21 Q 22 19, 29.5 21 C 31 25, 29 47, 28 52 Z',
    rootPath: 'M 15 52 C 14 64, 17 86, 22 92 C 26.5 86, 29 64, 28 52 Z',
    canalPaths: ['M 22 52 L 22 89'],
    occlusalGrooves: ['M 15 22 L 28 22'],
    faces: {
      center: 'M 17 36 L 22 30 L 27 36 L 22 42 Z',
      vestibular: 'M 15 52 L 28 52 L 27 42 L 17 42 Z',
      palatalOrLingual: 'M 17 30 L 27 30 L 29.5 21 L 13.5 21 Z',
      mesial: 'M 13.5 21 L 17 30 L 17 42 L 15 52 Z',
      distal: 'M 29.5 21 L 28 52 L 27 42 L 27 30 Z'
    }
  },
  32: {
    id: 32,
    toothClass: 'incisor',
    isUpper: false,
    crownPath: 'M 14.5 52 C 13 47, 12 25, 13.5 21 Q 22 19, 29.5 21 C 31 25, 30 47, 28.5 52 Z',
    rootPath: 'M 14.5 52 C 13.5 64, 16 86, 22 92 C 27 86, 29.5 64, 28.5 52 Z',
    canalPaths: ['M 22 52 L 22 89'],
    occlusalGrooves: ['M 15 22 L 28 22'],
    faces: {
      center: 'M 17 36 L 22 30 L 27 36 L 22 42 Z',
      vestibular: 'M 14.5 52 L 28.5 52 L 27 42 L 17 42 Z',
      palatalOrLingual: 'M 17 30 L 27 30 L 29.5 21 L 13.5 21 Z',
      mesial: 'M 13.5 21 L 17 30 L 17 42 L 14.5 52 Z',
      distal: 'M 29.5 21 L 28.5 52 L 27 42 L 27 30 Z'
    }
  },
  33: {
    id: 33,
    toothClass: 'canine',
    isUpper: false,
    crownPath: 'M 12 52 C 10 45, 9 29, 21 17 C 33 29, 32 45, 30 52 Z',
    rootPath: 'M 12 52 C 10 66, 14 91, 21 97 C 28 91, 32 66, 30 52 Z',
    canalPaths: ['M 21 52 L 21 94'],
    occlusalGrooves: ['M 16 27 L 26 27'],
    faces: {
      center: 'M 16 35 L 21 27 L 26 35 L 21 43 Z',
      vestibular: 'M 12 52 L 30 52 L 26 43 L 16 43 Z',
      palatalOrLingual: 'M 16 27 L 26 27 L 30 17 L 12 17 Z',
      mesial: 'M 12 17 L 16 27 L 16 43 L 12 52 Z',
      distal: 'M 30 17 L 30 52 L 26 43 L 26 27 Z'
    }
  },
  34: {
    id: 34,
    toothClass: 'premolar',
    isUpper: false,
    crownPath: 'M 10 52 C 8 49, 6 34, 11 27 C 14 23, 18 19, 21 19 C 24 19, 28 23, 31 27 C 35 34, 34 49, 32 52 Z',
    rootPath: 'M 10 52 C 10 67, 14 90, 21 95 C 28 90, 32 67, 32 52 Z',
    canalPaths: ['M 21 52 L 21 92'],
    occlusalGrooves: ['M 15 35 L 27 35', 'M 21 27 L 21 43'],
    faces: {
      center: 'M 16 35 L 21 29 L 26 35 L 21 41 Z',
      vestibular: 'M 10 52 L 32 52 L 26 41 L 16 41 Z',
      palatalOrLingual: 'M 16 29 L 26 29 L 32 19 L 10 19 Z',
      mesial: 'M 10 19 L 16 29 L 16 41 L 10 52 Z',
      distal: 'M 32 19 L 32 52 L 26 41 L 26 29 Z'
    }
  },
  35: {
    id: 35,
    toothClass: 'premolar',
    isUpper: false,
    crownPath: 'M 10 52 C 8 49, 7 34, 11 27 C 14 23, 18 19, 21 19 C 24 19, 28 23, 31 27 C 35 34, 34 49, 32 52 Z',
    rootPath: 'M 10 52 C 10 67, 14 90, 21 95 C 28 90, 32 67, 32 52 Z',
    canalPaths: ['M 21 52 L 21 92'],
    occlusalGrooves: ['M 15 35 L 27 35', 'M 21 27 L 21 43'],
    faces: {
      center: 'M 16 35 L 21 29 L 26 35 L 21 41 Z',
      vestibular: 'M 10 52 L 32 52 L 26 41 L 16 41 Z',
      palatalOrLingual: 'M 16 29 L 26 29 L 32 19 L 10 19 Z',
      mesial: 'M 10 19 L 16 29 L 16 41 L 10 52 Z',
      distal: 'M 32 19 L 32 52 L 26 41 L 26 29 Z'
    }
  },
  36: {
    id: 36,
    toothClass: 'molar',
    isUpper: false,
    crownPath: 'M 6 52 C 4 49, 2 31, 6 24 C 9 21, 13 18, 15 18 C 17 18, 19 23, 21 23 C 23 23, 25 18, 27 18 C 29 18, 33 21, 35 24 C 39 31, 37 49, 35 52 Z',
    rootPath: 'M 6 52 C 6 67, 2 91, 10 99 C 14 99, 16 81, 19 66 C 20 66, 22 81, 25 99 C 33 99, 29 67, 35 52 Z',
    canalPaths: ['M 17 52 Q 11 71 10 96', 'M 25 52 Q 30 71 32 96'],
    occlusalGrooves: ['M 9 35 L 32 35', 'M 21 22 L 21 48'],
    faces: {
      center: 'M 15 35 L 21 28 L 27 35 L 21 42 Z',
      vestibular: 'M 6 52 L 35 52 L 27 42 L 15 42 Z',
      palatalOrLingual: 'M 15 28 L 27 28 L 35 18 L 6 18 Z',
      mesial: 'M 6 18 L 15 28 L 15 42 L 6 52 Z',
      distal: 'M 35 18 L 35 52 L 27 42 L 27 28 Z'
    }
  },
  37: {
    id: 37,
    toothClass: 'molar',
    isUpper: false,
    crownPath: 'M 7 52 C 5 49, 3 32, 7 25 C 9 22, 13 19, 15 19 C 17 19, 19 24, 21 24 C 23 24, 25 19, 27 19 C 29 19, 32 22, 34 25 C 38 32, 36 49, 34 52 Z',
    rootPath: 'M 7 52 C 7 66, 3 89, 11 97 C 14 97, 16 80, 19 66 C 20 66, 22 80, 24 97 C 32 97, 28 66, 34 52 Z',
    canalPaths: ['M 18 52 Q 12 70 11 94', 'M 24 52 Q 29 70 31 94'],
    occlusalGrooves: ['M 10 35 L 31 35', 'M 21 23 L 21 47'],
    faces: {
      center: 'M 15 35 L 21 29 L 27 35 L 21 41 Z',
      vestibular: 'M 7 52 L 34 52 L 27 41 L 15 41 Z',
      palatalOrLingual: 'M 15 29 L 27 29 L 34 19 L 7 19 Z',
      mesial: 'M 7 19 L 15 29 L 15 41 L 7 52 Z',
      distal: 'M 34 19 L 34 52 L 27 41 L 27 29 Z'
    }
  },
  38: {
    id: 38,
    toothClass: 'molar',
    isUpper: false,
    crownPath: 'M 8 52 C 6 49, 4 33, 8 26 C 10 23, 13 20, 15 20 C 17 20, 19 25, 21 25 C 23 25, 25 20, 27 20 C 28 20, 31 23, 33 26 C 37 33, 35 49, 33 52 Z',
    rootPath: 'M 8 52 C 8 65, 5 88, 12 95 C 15 95, 17 79, 19 66 C 20 66, 21 79, 23 95 C 30 95, 27 65, 33 52 Z',
    canalPaths: ['M 18 52 Q 13 69 12 92', 'M 23 52 Q 28 69 30 92'],
    occlusalGrooves: ['M 12 36 L 29 36', 'M 21 25 L 21 47'],
    faces: {
      center: 'M 15 36 L 21 30 L 27 36 L 21 42 Z',
      vestibular: 'M 8 52 L 33 52 L 27 42 L 15 42 Z',
      palatalOrLingual: 'M 15 30 L 27 30 L 33 20 L 8 20 Z',
      mesial: 'M 8 20 L 15 30 L 15 42 L 8 52 Z',
      distal: 'M 33 20 L 33 52 L 27 42 L 27 30 Z'
    }
  }
};
