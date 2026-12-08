/**
 * Anatomia Dental Realista (FDI 11-48 Permanente e 51-85 Decídua)
 * Baseada nas proporções anatômicas clássicas (Padrão Berna / Atlas Anatômico).
 *
 * Sistema de coordenadas canônico (quadrantes direitos: Q1, Q4, Q5, Q8):
 * - Vista Frontal (Vestibular / Palatina-Lingual): viewBox 0 0 48 110
 *   - Distal à esquerda (x -> 0), Mesial à direita (x -> 48)
 *   - Superior: raízes y=4..54, JCE y=54, coroa y=54..100
 *   - Inferior: coroa y=10..56, JCE y=56, raízes y=56..106
 * - Vista Oclusal / Incisal: viewBox 0 0 48 40
 *   - Distal à esquerda, Mesial à direita
 *   - Superior: Vestibular em cima (y -> 0), Palatina embaixo (y -> 40)
 *   - Inferior: Lingual em cima (y -> 0), Vestibular embaixo (y -> 40)
 *
 * Quadrantes esquerdos (Q2, Q3, Q6, Q7) são espelhados horizontalmente via transform="translate(48, 0) scale(-1, 1)".
 */

export type ToothClass = 'molar' | 'premolar' | 'canine' | 'incisor';
export type FaceKey = 'V' | 'M' | 'D' | 'O' | 'P' | 'L';

export interface FrontalViewGeometry {
  /** Raízes em segundo plano (ex: raiz palatina vista pela vestibular) */
  backRoots: string[];
  /** Raízes em primeiro plano (ex: raízes vestibulares ou raiz única) */
  frontRoots: string[];
  /** Linhas sutis de contorno/sulco radicular */
  rootContours: string[];
  /** Silhueta da coroa anatômica */
  crown: string;
  /** Área de sombra cervical/proximal interna da coroa */
  crownShade: string;
  /** Brilho especular suave do esmalte */
  enamelHighlight: string;
  /** Detalhes anatômicos da coroa (lóbulos, sulcos, cíngulo, cristas marginais) */
  crownDetails: string[];
  /** Linha sinuosa da Junção Cemento-Esmalte (JCE) */
  cejLine: string;
  /** Trajetos anatômicos dos canais radiculares (endodontia / pino) */
  canalPaths: string[];
  /** Pontos de furca anatômicos para marcadores periodontais (○ ◐ ●) */
  furcationPoints?: Array<{ x: number; y: number }>;
  /** Limites para posicionamento realista de implante */
  implantBounds: {
    neckY: number;
    apexY: number;
    neckWidth: number;
    apexWidth: number;
  };
}

export interface OcclusalViewGeometry {
  /** Contorno oclusal/incisal anatômico em viewBox 0 0 48 40 */
  outline: string;
  /** Sulcos principais, fossas e cristas oclusais */
  grooves: string[];
  /** Contorno orgânico para restauração Inlay */
  inlayPath: string;
  /** Contorno orgânico para restauração Onlay */
  onlayPath: string;
  /** Regiões interativas das 5 faces (recortadas pelo outline) */
  faces: {
    center: string;
    top: string;
    bottom: string;
    left: string;
    right: string;
  };
}

export interface ToothAnatomyTemplate {
  baseId: number;
  toothClass: ToothClass;
  isUpper: boolean;
  isDeciduous: boolean;
  widthWeight: number;
  vestibular: FrontalViewGeometry;
  palatalLingual: FrontalViewGeometry;
  occlusal: OcclusalViewGeometry;
}

export const isUpperArch = (id: number): boolean =>
  (id >= 11 && id <= 28) || (id >= 51 && id <= 65);

export const isDeciduousTooth = (id: number): boolean => id >= 51 && id <= 85;

export const isLeftQuadrant = (id: number): boolean =>
  (id >= 21 && id <= 38) || (id >= 61 && id <= 75);

/** Dentes unirradiculares sem área de furca clínica */
export const NON_FURCATED_TEETH = new Set<number>([
  13, 12, 11, 21, 22, 23,
  31, 32, 33, 34, 35,
  41, 42, 43, 44, 45,
  51, 52, 53,
  61, 62, 63,
  71, 72, 73,
  81, 82, 83,
]);

export const hasToothFurcation = (id: number): boolean => !NON_FURCATED_TEETH.has(id);

export const getToothFacesMapping = (id: number) => {
  const isUpper = isUpperArch(id);
  const isRight = !isLeftQuadrant(id);

  return {
    center: 'O' as FaceKey,
    top: (isUpper ? 'V' : 'L') as FaceKey,
    bottom: (isUpper ? 'P' : 'V') as FaceKey,
    left: (isRight ? 'D' : 'M') as FaceKey,
    right: (isRight ? 'M' : 'D') as FaceKey,
  };
};

// ============================================================================
// GERADORES PARAMETRIZADOS DE FACES OCLUSAIS ORGÂNICAS (0 0 48 40)
// ============================================================================
const buildOcclusalFaces = (
  cx: number,
  cy: number,
  rx: number,
  ry: number
): OcclusalViewGeometry['faces'] => {
  const x1 = cx - rx;
  const x2 = cx + rx;
  const y1 = cy - ry;
  const y2 = cy + ry;
  return {
    center: `M ${x1} ${y1} Q ${cx} ${y1 - 1.5} ${x2} ${y1} Q ${x2 + 1.5} ${cy} ${x2} ${y2} Q ${cx} ${y2 + 1.5} ${x1} ${y2} Q ${x1 - 1.5} ${cy} ${x1} ${y1} Z`,
    top: `M -4 -4 L 52 -4 L ${x2} ${y1} Q ${cx} ${y1 - 1.5} ${x1} ${y1} Z`,
    bottom: `M ${x1} ${y2} Q ${cx} ${y2 + 1.5} ${x2} ${y2} L 52 44 L -4 44 Z`,
    left: `M -4 -4 L ${x1} ${y1} Q ${x1 - 1.5} ${cy} ${x1} ${y2} L -4 44 Z`,
    right: `M ${x2} ${y1} L 52 -4 L 52 44 L ${x2} ${y2} Q ${x2 + 1.5} ${cy} ${x2} ${y1} Z`,
  };
};

// ============================================================================
// BASE ANATÔMICA PERMANENTE (QUADRANTES DIREITOS: 18-11, 48-41)
// ============================================================================
const ANATOMY_TEMPLATES: Record<number, ToothAnatomyTemplate> = {
  // --------------------------------------------------------------------------
  // 18: 3º Molar Superior (coroa menor, raízes fusionadas/convergentes)
  // --------------------------------------------------------------------------
  18: {
    baseId: 18,
    toothClass: 'molar',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 0.96,
    vestibular: {
      backRoots: [
        'M 18 52 C 16 36, 17 20, 22 14 C 26 14, 29 30, 30 52 Z',
      ],
      frontRoots: [
        'M 10 53 C 8 38, 6 23, 12 16 C 15 17, 19 32, 22 44 C 24 33, 27 18, 31 15 C 36 19, 36 36, 36 53 Z',
      ],
      rootContours: [
        'M 15 51 C 14 39, 13 28, 13 21',
        'M 32 51 C 32 39, 32 28, 31 20',
      ],
      crown:
        'M 9 54 C 6 60, 6 75, 9 84 C 11 89, 15 92, 18 92 C 21 92, 22 87, 24 87 C 26 87, 28 91, 31 91 C 35 91, 38 87, 40 81 C 42 73, 41 59, 37 54 C 29 51, 18 51, 9 54 Z',
      crownShade:
        'M 9 54 C 18 51, 29 51, 37 54 C 39 59, 40 68, 37 76 C 32 64, 15 64, 9 76 C 7 68, 7 59, 9 54 Z',
      enamelHighlight:
        'M 13 62 Q 21 57 31 61 Q 22 65 13 62 Z',
      crownDetails: [
        'M 24 62 C 24 71, 24 80, 24 86',
        'M 14 77 Q 18 82 22 79',
      ],
      cejLine: 'M 9 54 Q 23 50 37 54',
      canalPaths: [
        'M 21 56 Q 15 38 13 19',
        'M 24 55 L 23 17',
        'M 27 56 Q 31 38 31 18',
      ],
      furcationPoints: [{ x: 22, y: 45 }],
      implantBounds: { neckY: 54, apexY: 16, neckWidth: 15, apexWidth: 10 },
    },
    palatalLingual: {
      backRoots: [
        'M 10 53 C 8 38, 7 23, 12 16 C 16 17, 19 32, 21 44 L 25 44 C 27 32, 29 17, 33 16 C 37 21, 37 37, 36 53 Z',
      ],
      frontRoots: [
        'M 14 53 C 12 37, 14 19, 22 13 C 30 14, 34 34, 32 53 Z',
      ],
      rootContours: ['M 23 50 L 22 18'],
      crown:
        'M 9 54 C 6 60, 6 75, 10 84 C 13 90, 17 92, 21 92 C 25 92, 28 89, 31 90 C 35 90, 39 85, 40 78 C 42 70, 40 59, 37 54 C 29 51, 18 51, 9 54 Z',
      crownShade:
        'M 9 54 C 18 51, 29 51, 37 54 C 39 60, 39 67, 37 73 C 29 62, 16 62, 10 73 C 8 66, 8 60, 9 54 Z',
      enamelHighlight: 'M 15 62 Q 24 58 32 62 Q 24 65 15 62 Z',
      crownDetails: ['M 26 62 C 26 70, 26 80, 27 87'],
      cejLine: 'M 9 54 Q 23 50 37 54',
      canalPaths: ['M 23 56 L 22 16'],
      furcationPoints: [{ x: 23, y: 45 }],
      implantBounds: { neckY: 54, apexY: 16, neckWidth: 15, apexWidth: 10 },
    },
    occlusal: {
      outline:
        'M 8 15 C 8 7, 16 4, 25 4 C 35 4, 41 8, 41 19 C 41 30, 34 36, 24 36 C 14 36, 7 30, 8 15 Z',
      grooves: [
        'M 13 20 Q 24 22 35 19',
        'M 23 10 Q 24 20 24 31',
        'M 15 14 L 21 19 M 33 14 L 27 19',
        'M 16 27 L 22 21 M 32 26 L 26 21',
      ],
      inlayPath: 'M 15 17 Q 24 14 33 17 Q 31 24 24 25 Q 17 24 15 17 Z',
      onlayPath:
        'M 10 12 C 14 7, 34 7, 38 13 C 39 20, 35 28, 25 28 C 14 28, 10 21, 10 12 Z',
      faces: buildOcclusalFaces(24, 20, 9, 7.5),
    },
  },

  // --------------------------------------------------------------------------
  // 17: 2º Molar Superior (coroa romboidal, 3 raízes paralelas inclinação distal)
  // --------------------------------------------------------------------------
  17: {
    baseId: 17,
    toothClass: 'molar',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 1.05,
    vestibular: {
      backRoots: [
        'M 16 53 C 15 34, 17 14, 24 8 C 29 10, 31 32, 30 53 Z',
      ],
      frontRoots: [
        'M 8 54 C 6 38, 4 19, 10 9 C 14 11, 17 30, 21 43 C 23 32, 26 14, 31 9 C 37 12, 38 34, 39 54 Z',
      ],
      rootContours: [
        'M 13 51 C 12 36, 11 24, 11 15',
        'M 33 51 C 34 36, 34 24, 32 15',
      ],
      crown:
        'M 7 54 C 4 60, 4 77, 8 86 C 10 91, 14 94, 17 94 C 20 94, 22 89, 24 89 C 26 89, 29 94, 33 94 C 37 94, 41 90, 42 82 C 44 72, 42 59, 39 54 C 31 50, 16 50, 7 54 Z',
      crownShade:
        'M 7 54 C 16 50, 31 50, 39 54 C 41 61, 41 69, 39 75 C 32 63, 14 63, 7 75 C 5 68, 5 60, 7 54 Z',
      enamelHighlight: 'M 11 63 Q 20 58 31 62 Q 21 66 11 63 Z',
      crownDetails: [
        'M 24 60 C 24 70, 24 80, 24 88',
        'M 12 79 Q 17 84 21 80',
        'M 27 80 Q 32 84 36 79',
      ],
      cejLine: 'M 7 54 Q 23 49 39 54',
      canalPaths: [
        'M 19 56 Q 13 36 10 12',
        'M 24 55 L 24 11',
        'M 28 56 Q 32 36 32 12',
      ],
      furcationPoints: [{ x: 22, y: 44 }],
      implantBounds: { neckY: 54, apexY: 12, neckWidth: 16, apexWidth: 10 },
    },
    palatalLingual: {
      backRoots: [
        'M 8 54 C 6 38, 5 20, 11 10 C 15 13, 18 30, 21 43 L 26 43 C 28 30, 30 14, 34 10 C 39 14, 39 36, 39 54 Z',
      ],
      frontRoots: [
        'M 13 54 C 12 36, 14 14, 23 7 C 32 9, 35 34, 33 54 Z',
      ],
      rootContours: ['M 23 51 L 23 13'],
      crown:
        'M 7 54 C 4 60, 5 77, 9 87 C 12 92, 16 94, 21 94 C 25 94, 28 90, 31 92 C 36 92, 40 87, 42 79 C 43 70, 42 59, 39 54 C 31 50, 16 50, 7 54 Z',
      crownShade:
        'M 7 54 C 16 50, 31 50, 39 54 C 41 61, 41 68, 39 74 C 31 62, 15 62, 7 74 C 6 67, 6 60, 7 54 Z',
      enamelHighlight: 'M 14 63 Q 24 58 34 62 Q 24 66 14 63 Z',
      crownDetails: [
        'M 27 60 C 27 71, 27 81, 29 89',
        'M 13 78 Q 18 83 24 79',
      ],
      cejLine: 'M 7 54 Q 23 49 39 54',
      canalPaths: ['M 23 56 L 23 10'],
      furcationPoints: [{ x: 23, y: 44 }],
      implantBounds: { neckY: 54, apexY: 12, neckWidth: 16, apexWidth: 10 },
    },
    occlusal: {
      outline:
        'M 6 16 C 6 6, 14 3, 25 3 C 36 3, 43 8, 42 20 C 42 31, 35 37, 24 37 C 13 37, 6 31, 6 16 Z',
      grooves: [
        'M 11 20 Q 24 22 37 19',
        'M 23 8 L 24 33',
        'M 14 14 L 22 20 M 34 13 L 26 20',
        'M 14 27 L 22 21 M 34 27 L 26 21',
      ],
      inlayPath: 'M 14 16 Q 24 13 34 16 Q 33 25 24 26 Q 15 25 14 16 Z',
      onlayPath:
        'M 9 11 C 14 6, 35 6, 39 13 C 40 21, 36 29, 25 29 C 13 29, 9 21, 9 11 Z',
      faces: buildOcclusalFaces(24, 20, 9.5, 8),
    },
  },

  // --------------------------------------------------------------------------
  // 16: 1º Molar Superior (maior molar, 3 raízes amplamente divergentes, Carabelli)
  // --------------------------------------------------------------------------
  16: {
    baseId: 16,
    toothClass: 'molar',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 1.12,
    vestibular: {
      backRoots: [
        'M 16 53 C 15 33, 17 11, 24 4 C 30 7, 32 31, 32 53 Z',
      ],
      frontRoots: [
        'M 7 54 C 4 36, 1 16, 7 6 C 11 8, 15 29, 20 43 C 23 31, 27 12, 34 6 C 40 9, 41 33, 40 54 Z',
      ],
      rootContours: [
        'M 12 51 C 10 35, 9 22, 8 11',
        'M 35 51 C 36 35, 36 22, 35 11',
      ],
      crown:
        'M 6 54 C 3 60, 3 79, 7 88 C 9 93, 13 96, 17 96 C 20 96, 22 90, 24 90 C 26 90, 29 96, 33 96 C 37 96, 41 92, 43 84 C 45 73, 44 59, 40 54 C 32 49, 14 49, 6 54 Z',
      crownShade:
        'M 6 54 C 14 49, 32 49, 40 54 C 42 61, 42 69, 40 75 C 32 62, 13 62, 6 75 C 4 68, 4 60, 6 54 Z',
      enamelHighlight: 'M 10 63 Q 20 57 32 62 Q 21 66 10 63 Z',
      crownDetails: [
        'M 24 58 C 24 70, 24 81, 24 89',
        'M 11 80 Q 16 86 21 81',
        'M 27 81 Q 32 86 38 80',
      ],
      cejLine: 'M 6 54 Q 23 48 40 54',
      canalPaths: [
        'M 18 56 Q 11 35 8 9',
        'M 24 55 L 24 7',
        'M 29 56 Q 34 35 35 9',
      ],
      furcationPoints: [{ x: 22, y: 44 }],
      implantBounds: { neckY: 54, apexY: 8, neckWidth: 17, apexWidth: 11 },
    },
    palatalLingual: {
      backRoots: [
        'M 7 54 C 4 36, 2 17, 8 7 C 13 10, 16 29, 20 42 L 27 42 C 30 29, 32 11, 36 7 C 41 11, 41 34, 40 54 Z',
      ],
      frontRoots: [
        'M 12 54 C 11 35, 14 11, 23 4 C 33 6, 36 33, 35 54 Z',
      ],
      rootContours: ['M 23 51 L 23 9'],
      crown:
        'M 6 54 C 3 60, 4 79, 8 88 C 11 94, 16 96, 21 96 C 25 96, 28 91, 31 94 C 36 94, 41 88, 43 80 C 45 71, 44 59, 40 54 C 32 49, 14 49, 6 54 Z',
      crownShade:
        'M 6 54 C 14 49, 32 49, 40 54 C 42 61, 42 69, 40 75 C 32 62, 13 62, 6 75 C 4 68, 4 60, 6 54 Z',
      enamelHighlight: 'M 14 63 Q 24 57 35 62 Q 24 66 14 63 Z',
      crownDetails: [
        'M 28 58 C 28 70, 28 81, 30 91',
        // Tubérculo de Carabelli na cúspide mesiopalatina
        'M 32 67 Q 36 73 31 78',
      ],
      cejLine: 'M 6 54 Q 23 48 40 54',
      canalPaths: ['M 23 56 L 23 7'],
      furcationPoints: [{ x: 23, y: 44 }],
      implantBounds: { neckY: 54, apexY: 8, neckWidth: 17, apexWidth: 11 },
    },
    occlusal: {
      outline:
        'M 5 16 C 5 6, 13 3, 25 3 C 37 3, 44 7, 43 20 C 43 32, 36 37, 24 37 C 12 37, 5 31, 5 16 Z',
      grooves: [
        'M 10 20 Q 24 22 38 19',
        'M 23 7 Q 24 19 26 33',
        // Crista oblíqua característica do 1º Molar Superior
        'M 15 28 Q 25 22 33 12',
        'M 13 13 L 22 19 M 34 27 L 26 21',
      ],
      inlayPath: 'M 13 16 Q 24 12 35 16 Q 34 26 24 27 Q 14 26 13 16 Z',
      onlayPath:
        'M 8 11 C 13 5, 36 5, 40 12 C 41 21, 37 30, 25 30 C 12 30, 8 21, 8 11 Z',
      faces: buildOcclusalFaces(24, 20, 10, 8),
    },
  },

  // --------------------------------------------------------------------------
  // 15: 2º Pré-Molar Superior (raiz única achatada, coroa oval simétrica)
  // --------------------------------------------------------------------------
  15: {
    baseId: 15,
    toothClass: 'premolar',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 0.85,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 15 54 C 13 36, 11 16, 19 6 C 24 6, 31 20, 33 54 Z',
      ],
      rootContours: ['M 23 51 C 22 36, 21 22, 21 12'],
      crown:
        'M 12 54 C 9 60, 8 76, 12 85 C 15 90, 20 94, 24 95 C 28 94, 33 90, 36 85 C 40 76, 39 60, 36 54 C 29 50, 19 50, 12 54 Z',
      crownShade:
        'M 12 54 C 19 50, 29 50, 36 54 C 38 61, 38 68, 36 74 C 29 63, 19 63, 12 74 C 10 68, 10 61, 12 54 Z',
      enamelHighlight: 'M 17 62 Q 24 58 31 62 Q 24 66 17 62 Z',
      crownDetails: [
        'M 24 64 L 24 91',
        'M 16 74 Q 20 79 23 76',
      ],
      cejLine: 'M 12 54 Q 24 49 36 54',
      canalPaths: ['M 24 56 Q 21 32 20 9'],
      furcationPoints: [{ x: 24, y: 39 }],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 15 54 C 14 36, 13 15, 20 6 C 26 6, 31 22, 33 54 Z',
      ],
      rootContours: ['M 23 51 L 21 13'],
      crown:
        'M 12 54 C 9 60, 9 76, 13 85 C 16 90, 20 93, 24 94 C 28 93, 32 90, 35 85 C 39 76, 39 60, 36 54 C 29 50, 19 50, 12 54 Z',
      crownShade:
        'M 12 54 C 19 50, 29 50, 36 54 C 38 61, 38 68, 36 74 C 29 63, 19 63, 12 74 C 10 68, 10 61, 12 54 Z',
      enamelHighlight: 'M 18 62 Q 24 58 30 62 Q 24 65 18 62 Z',
      crownDetails: ['M 24 65 Q 24 78 24 89'],
      cejLine: 'M 12 54 Q 24 49 36 54',
      canalPaths: ['M 24 56 L 21 9'],
      furcationPoints: [{ x: 24, y: 39 }],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 10 19 C 10 9, 16 4, 24 4 C 32 4, 38 9, 38 19 C 38 30, 32 36, 24 36 C 16 36, 10 30, 10 19 Z',
      grooves: [
        'M 17 20 L 31 20',
        'M 14 16 L 18 20 L 14 24',
        'M 34 16 L 30 20 L 34 24',
      ],
      inlayPath: 'M 16 16 Q 24 14 32 16 Q 32 24 24 25 Q 16 24 16 16 Z',
      onlayPath: 'M 12 12 C 16 7, 32 7, 36 12 C 37 22, 32 28, 24 28 C 16 28, 11 22, 12 12 Z',
      faces: buildOcclusalFaces(24, 20, 7.5, 7),
    },
  },

  // --------------------------------------------------------------------------
  // 14: 1º Pré-Molar Superior (2 raízes V e P com bifurcação apical típica)
  // --------------------------------------------------------------------------
  14: {
    baseId: 14,
    toothClass: 'premolar',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 0.87,
    vestibular: {
      backRoots: [
        'M 20 53 C 20 34, 22 15, 28 8 C 32 11, 33 34, 32 53 Z',
      ],
      frontRoots: [
        'M 14 54 C 12 36, 10 16, 16 7 C 21 8, 24 25, 25 38 C 28 34, 32 34, 33 54 Z',
      ],
      rootContours: ['M 20 50 C 19 36, 18 23, 17 13'],
      crown:
        'M 12 54 C 9 60, 8 76, 12 85 C 15 91, 20 95, 24 97 C 28 95, 33 91, 36 85 C 40 76, 39 60, 36 54 C 29 50, 19 50, 12 54 Z',
      crownShade:
        'M 12 54 C 19 50, 29 50, 36 54 C 38 61, 38 68, 36 74 C 29 63, 19 63, 12 74 C 10 68, 10 61, 12 54 Z',
      enamelHighlight: 'M 16 62 Q 24 58 32 62 Q 24 66 16 62 Z',
      crownDetails: [
        'M 24 63 L 24 93',
        'M 15 73 Q 19 78 23 75',
      ],
      cejLine: 'M 12 54 Q 24 49 36 54',
      canalPaths: [
        'M 22 56 Q 17 32 17 10',
        'M 25 56 Q 27 32 28 11',
      ],
      furcationPoints: [{ x: 24, y: 39 }],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [
        'M 14 54 C 12 36, 10 16, 16 8 C 20 10, 22 28, 23 40 L 32 54 Z',
      ],
      frontRoots: [
        'M 17 54 C 17 35, 19 13, 26 7 C 32 10, 34 34, 34 54 Z',
      ],
      rootContours: ['M 25 50 L 26 13'],
      crown:
        'M 12 54 C 9 60, 9 76, 13 85 C 16 90, 20 93, 24 94 C 28 93, 32 90, 35 85 C 39 76, 39 60, 36 54 C 29 50, 19 50, 12 54 Z',
      crownShade:
        'M 12 54 C 19 50, 29 50, 36 54 C 38 61, 38 68, 36 74 C 29 63, 19 63, 12 74 C 10 68, 10 61, 12 54 Z',
      enamelHighlight: 'M 18 62 Q 24 58 30 62 Q 24 65 18 62 Z',
      crownDetails: ['M 25 65 L 25 90'],
      cejLine: 'M 12 54 Q 24 49 36 54',
      canalPaths: ['M 25 56 L 26 10'],
      furcationPoints: [{ x: 24, y: 39 }],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 9 19 C 9 9, 15 4, 24 4 C 33 4, 39 9, 39 19 C 39 30, 33 36, 24 36 C 15 36, 9 30, 9 19 Z',
      grooves: [
        'M 14 20 L 34 20',
        'M 13 15 L 17 20 L 13 25',
        'M 35 15 L 31 20 L 35 25',
        // Sulco marginal mesial típico do 14
        'M 33 20 Q 37 22 37 26',
      ],
      inlayPath: 'M 15 16 Q 24 14 33 16 Q 33 24 24 25 Q 15 24 15 16 Z',
      onlayPath: 'M 11 12 C 15 7, 33 7, 37 12 C 38 22, 33 28, 24 28 C 15 28, 10 22, 11 12 Z',
      faces: buildOcclusalFaces(24, 20, 8, 7),
    },
  },

  // --------------------------------------------------------------------------
  // 13: Canino Superior (raiz mais longa, cúspide aguda, cíngulo palatino forte)
  // --------------------------------------------------------------------------
  13: {
    baseId: 13,
    toothClass: 'canine',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 0.9,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 14 54 C 12 34, 13 9, 21 2 C 27 4, 32 30, 34 54 Z',
      ],
      rootContours: ['M 23 51 C 22 33, 21 18, 21 7'],
      crown:
        'M 13 54 C 9 61, 8 76, 13 86 C 17 93, 22 98, 25 100 C 29 97, 34 91, 36 84 C 39 74, 38 60, 35 54 C 29 49, 19 49, 13 54 Z',
      crownShade:
        'M 13 54 C 19 49, 29 49, 35 54 C 37 61, 37 69, 35 75 C 28 63, 19 63, 13 75 C 11 69, 11 61, 13 54 Z',
      enamelHighlight: 'M 18 63 Q 24 58 31 63 Q 25 69 18 63 Z',
      crownDetails: [
        'M 24 62 Q 25 79 25 96',
      ],
      cejLine: 'M 13 54 Q 24 48 35 54',
      canalPaths: ['M 24 56 Q 22 30 21 5'],
      implantBounds: { neckY: 54, apexY: 6, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 15 54 C 13 34, 14 9, 21 2 C 27 4, 31 30, 33 54 Z',
      ],
      rootContours: ['M 23 51 L 21 8'],
      crown:
        'M 13 54 C 9 61, 9 76, 14 86 C 18 93, 22 98, 25 100 C 29 97, 34 91, 36 84 C 39 74, 38 60, 35 54 C 29 49, 19 49, 13 54 Z',
      crownShade:
        'M 13 54 C 19 49, 29 49, 35 54 C 37 61, 37 69, 35 75 C 28 63, 19 63, 13 75 C 11 69, 11 61, 13 54 Z',
      enamelHighlight: 'M 18 62 Q 24 59 30 62 Q 24 66 18 62 Z',
      crownDetails: [
        // Cíngulo proeminente + crista lingual mediana + fossas M/D
        'M 17 61 Q 24 72 31 61',
        'M 24 70 L 25 93',
        'M 15 65 Q 16 78 20 88',
        'M 33 65 Q 32 78 29 88',
      ],
      cejLine: 'M 13 54 Q 24 48 35 54',
      canalPaths: ['M 24 56 Q 22 30 21 5'],
      implantBounds: { neckY: 54, apexY: 6, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 10 21 C 10 10, 17 5, 24 5 C 32 5, 38 10, 38 21 C 38 30, 32 36, 24 36 C 16 36, 10 30, 10 21 Z',
      grooves: [
        'M 14 19 Q 24 14 34 19',
        'M 24 16 L 24 30',
        'M 16 26 Q 24 31 32 26',
      ],
      inlayPath: 'M 17 18 Q 24 15 31 18 Q 30 26 24 27 Q 18 26 17 18 Z',
      onlayPath: 'M 12 13 C 16 8, 32 8, 36 13 C 36 22, 32 28, 24 28 C 16 28, 12 22, 12 13 Z',
      faces: buildOcclusalFaces(24, 20, 7, 6),
    },
  },

  // --------------------------------------------------------------------------
  // 12: Incisivo Lateral Superior (coroa menor e ângulo disto-incisal arredondado)
  // --------------------------------------------------------------------------
  12: {
    baseId: 12,
    toothClass: 'incisor',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 0.82,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 16 54 C 14 36, 12 15, 19 7 C 24 7, 30 22, 32 54 Z',
      ],
      rootContours: ['M 23 51 C 22 35, 21 21, 20 12'],
      crown:
        'M 15 54 C 11 61, 10 79, 13 92 C 15 97, 20 98, 26 98 C 32 98, 35 96, 36 90 C 37 78, 36 61, 33 54 C 27 50, 21 50, 15 54 Z',
      crownShade:
        'M 15 54 C 21 50, 27 50, 33 54 C 35 61, 35 69, 33 76 C 27 65, 21 65, 15 76 C 13 69, 13 61, 15 54 Z',
      enamelHighlight: 'M 19 64 Q 24 60 30 64 Q 25 78 19 64 Z',
      crownDetails: [
        'M 20 75 Q 20 86 21 94',
        'M 28 75 Q 28 86 28 94',
      ],
      cejLine: 'M 15 54 Q 24 48 33 54',
      canalPaths: ['M 24 56 Q 21 32 20 10'],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 12, apexWidth: 8 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 16 54 C 14 36, 13 15, 19 7 C 25 7, 30 22, 32 54 Z',
      ],
      rootContours: ['M 23 51 L 20 12'],
      crown:
        'M 15 54 C 11 61, 10 79, 13 92 C 15 97, 20 98, 26 98 C 32 98, 35 96, 36 90 C 37 78, 36 61, 33 54 C 27 50, 21 50, 15 54 Z',
      crownShade:
        'M 15 54 C 21 50, 27 50, 33 54 C 35 61, 35 69, 33 76 C 27 65, 21 65, 15 76 C 13 69, 13 61, 15 54 Z',
      enamelHighlight: 'M 19 62 Q 24 59 29 62 Q 24 66 19 62 Z',
      crownDetails: [
        // Cíngulo + fossa palatina + cristas marginais
        'M 17 61 Q 24 72 31 61',
        'M 16 64 Q 15 80 18 93',
        'M 32 64 Q 33 80 30 93',
      ],
      cejLine: 'M 15 54 Q 24 48 33 54',
      canalPaths: ['M 24 56 Q 21 32 20 10'],
      implantBounds: { neckY: 54, apexY: 10, neckWidth: 12, apexWidth: 8 },
    },
    occlusal: {
      outline:
        'M 12 21 C 12 12, 17 8, 24 8 C 31 8, 36 12, 36 21 C 36 29, 31 33, 24 33 C 17 33, 12 29, 12 21 Z',
      grooves: [
        'M 15 20 Q 24 18 33 20',
        'M 18 27 Q 24 30 30 27',
      ],
      inlayPath: 'M 18 17 Q 24 15 30 17 Q 30 23 24 24 Q 18 23 18 17 Z',
      onlayPath: 'M 14 14 C 17 10, 31 10, 34 14 C 34 22, 30 26, 24 26 C 18 26, 14 22, 14 14 Z',
      faces: buildOcclusalFaces(24, 20, 6.5, 5),
    },
  },

  // --------------------------------------------------------------------------
  // 11: Incisivo Central Superior (coroa larga retangular, raiz cônica reta)
  // --------------------------------------------------------------------------
  11: {
    baseId: 11,
    toothClass: 'incisor',
    isUpper: true,
    isDeciduous: false,
    widthWeight: 1.0,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 14 54 C 12 35, 13 13, 21 6 C 27 6, 33 22, 34 54 Z',
      ],
      rootContours: ['M 24 51 L 22 11'],
      crown:
        'M 13 54 C 9 61, 8 81, 10 95 C 12 99, 18 100, 25 100 C 33 100, 37 99, 38 95 C 40 81, 39 61, 35 54 C 28 49, 20 49, 13 54 Z',
      crownShade:
        'M 13 54 C 20 49, 28 49, 35 54 C 37 61, 37 69, 35 76 C 28 65, 20 65, 13 76 C 11 69, 11 61, 13 54 Z',
      enamelHighlight: 'M 17 64 Q 24 59 32 64 Q 25 80 17 64 Z',
      crownDetails: [
        'M 19 74 Q 19 86 19 95',
        'M 30 74 Q 30 86 30 95',
      ],
      cejLine: 'M 13 54 Q 24 47 35 54',
      canalPaths: ['M 24 56 Q 23 32 22 9'],
      implantBounds: { neckY: 54, apexY: 9, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 14 54 C 13 35, 14 13, 22 6 C 28 6, 32 22, 34 54 Z',
      ],
      rootContours: ['M 24 51 L 22 11'],
      crown:
        'M 13 54 C 9 61, 8 81, 10 95 C 12 99, 18 100, 25 100 C 33 100, 37 99, 38 95 C 40 81, 39 61, 35 54 C 28 49, 20 49, 13 54 Z',
      crownShade:
        'M 13 54 C 20 49, 28 49, 35 54 C 37 61, 37 69, 35 76 C 28 65, 20 65, 13 76 C 11 69, 11 61, 13 54 Z',
      enamelHighlight: 'M 18 62 Q 24 59 30 62 Q 24 66 18 62 Z',
      crownDetails: [
        // Cíngulo marcado + cristas marginais M/D + fossa palatina
        'M 16 61 Q 24 74 32 61',
        'M 14 63 Q 13 80 16 95',
        'M 34 63 Q 35 80 33 95',
      ],
      cejLine: 'M 13 54 Q 24 47 35 54',
      canalPaths: ['M 24 56 Q 23 32 22 9'],
      implantBounds: { neckY: 54, apexY: 9, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 9 20 C 9 11, 16 8, 24 8 C 33 8, 39 11, 39 20 C 39 29, 33 33, 24 33 C 16 33, 9 29, 9 20 Z',
      grooves: [
        'M 13 19 Q 24 17 35 19',
        'M 16 26 Q 24 30 32 26',
      ],
      inlayPath: 'M 16 16 Q 24 14 32 16 Q 32 23 24 24 Q 16 23 16 16 Z',
      onlayPath: 'M 12 13 C 16 9, 32 9, 36 13 C 36 22, 31 26, 24 26 C 17 26, 12 22, 12 13 Z',
      faces: buildOcclusalFaces(24, 20, 8, 5),
    },
  },

  // --------------------------------------------------------------------------
  // 48: 3º Molar Inferior (2 raízes menores/convergentes com inclinação distal)
  // --------------------------------------------------------------------------
  48: {
    baseId: 48,
    toothClass: 'molar',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.98,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 9 56 C 7 72, 5 89, 10 99 C 14 100, 18 85, 22 71 C 25 84, 28 98, 33 99 C 38 94, 38 74, 38 56 Z',
      ],
      rootContours: [
        'M 15 60 C 14 74, 12 85, 11 94',
        'M 32 60 C 32 74, 32 85, 32 94',
      ],
      crown:
        'M 8 56 C 6 48, 6 32, 9 23 C 11 18, 15 16, 18 16 C 21 16, 22 20, 24 20 C 26 20, 28 16, 32 16 C 36 16, 39 20, 40 28 C 42 38, 41 50, 38 56 C 30 59, 17 59, 8 56 Z',
      crownShade:
        'M 8 56 C 17 59, 30 59, 38 56 C 40 49, 40 41, 38 35 C 31 46, 15 46, 8 35 C 6 42, 6 49, 8 56 Z',
      enamelHighlight: 'M 12 45 Q 21 50 32 45 Q 22 41 12 45 Z',
      crownDetails: [
        'M 24 46 L 24 22',
        'M 13 30 Q 17 25 22 28',
      ],
      cejLine: 'M 8 56 Q 23 60 38 56',
      canalPaths: [
        'M 21 54 Q 14 74 11 96',
        'M 27 54 Q 31 74 32 96',
      ],
      furcationPoints: [{ x: 22, y: 69 }],
      implantBounds: { neckY: 56, apexY: 96, neckWidth: 15, apexWidth: 10 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 9 56 C 7 72, 6 89, 10 99 C 15 100, 18 85, 22 71 C 25 84, 28 98, 33 99 C 38 94, 38 74, 38 56 Z',
      ],
      rootContours: ['M 15 60 L 12 93', 'M 32 60 L 32 93'],
      crown:
        'M 8 56 C 6 48, 7 32, 10 23 C 12 18, 16 17, 19 17 C 22 17, 23 21, 25 21 C 27 21, 29 17, 33 17 C 37 17, 39 22, 40 29 C 41 39, 40 50, 38 56 C 30 59, 17 59, 8 56 Z',
      crownShade:
        'M 8 56 C 17 59, 30 59, 38 56 C 39 49, 39 41, 38 35 C 31 46, 15 46, 8 35 C 7 42, 7 49, 8 56 Z',
      enamelHighlight: 'M 14 45 Q 23 49 32 45 Q 23 41 14 45 Z',
      crownDetails: ['M 25 46 L 25 23'],
      cejLine: 'M 8 56 Q 23 60 38 56',
      canalPaths: [
        'M 21 54 Q 14 74 11 96',
        'M 27 54 Q 31 74 32 96',
      ],
      furcationPoints: [{ x: 22, y: 69 }],
      implantBounds: { neckY: 56, apexY: 96, neckWidth: 15, apexWidth: 10 },
    },
    occlusal: {
      outline:
        'M 8 20 C 8 9, 14 5, 24 5 C 34 5, 40 9, 40 20 C 40 31, 34 35, 24 35 C 14 35, 8 31, 8 20 Z',
      grooves: [
        'M 12 20 Q 24 19 36 20',
        'M 24 9 L 24 31',
        'M 15 13 L 21 19 M 33 13 L 27 19',
        'M 15 27 L 21 21 M 33 27 L 27 21',
      ],
      inlayPath: 'M 14 16 Q 24 14 34 16 Q 33 24 24 25 Q 15 24 14 16 Z',
      onlayPath: 'M 10 11 C 14 7, 34 7, 38 11 C 38 22, 34 29, 24 29 C 14 29, 10 22, 10 11 Z',
      faces: buildOcclusalFaces(24, 20, 9, 7.5),
    },
  },

  // --------------------------------------------------------------------------
  // 47: 2º Molar Inferior (4 cúspides em cruz, 2 raízes curvas distalmente)
  // --------------------------------------------------------------------------
  47: {
    baseId: 47,
    toothClass: 'molar',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 1.07,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 7 56 C 6 74, 4 92, 10 103 C 14 103, 18 87, 22 71 C 25 87, 29 102, 34 102 C 39 95, 40 75, 40 56 Z',
      ],
      rootContours: [
        'M 13 60 C 12 75, 11 88, 10 98',
        'M 34 60 C 34 75, 34 88, 33 98',
      ],
      crown:
        'M 7 56 C 4 48, 4 31, 8 21 C 10 16, 14 14, 18 14 C 21 14, 22 19, 24 19 C 26 19, 28 14, 32 14 C 36 14, 40 17, 42 25 C 44 36, 43 49, 40 56 C 31 60, 16 60, 7 56 Z',
      crownShade:
        'M 7 56 C 16 60, 31 60, 40 56 C 41 49, 41 41, 40 35 C 32 47, 14 47, 7 35 C 5 42, 5 49, 7 56 Z',
      enamelHighlight: 'M 11 45 Q 21 50 33 45 Q 22 41 11 45 Z',
      crownDetails: [
        'M 24 47 L 24 21',
        'M 11 28 Q 16 23 21 26',
        'M 27 26 Q 32 23 37 28',
      ],
      cejLine: 'M 7 56 Q 23 61 40 56',
      canalPaths: [
        'M 20 54 Q 13 76 10 100',
        'M 28 54 Q 32 76 33 99',
      ],
      furcationPoints: [{ x: 22, y: 69 }],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 16, apexWidth: 10 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 7 56 C 6 74, 5 92, 10 103 C 14 103, 18 87, 22 71 C 25 87, 29 102, 34 102 C 39 95, 40 75, 40 56 Z',
      ],
      rootContours: ['M 13 60 L 11 97', 'M 34 60 L 33 97'],
      crown:
        'M 7 56 C 4 48, 5 31, 9 22 C 11 17, 15 15, 19 15 C 22 15, 23 20, 25 20 C 27 20, 29 15, 33 15 C 37 15, 40 19, 42 26 C 43 37, 42 49, 40 56 C 31 60, 16 60, 7 56 Z',
      crownShade:
        'M 7 56 C 16 60, 31 60, 40 56 C 41 49, 41 41, 40 35 C 32 47, 14 47, 7 35 C 5 42, 5 49, 7 56 Z',
      enamelHighlight: 'M 12 45 Q 22 49 34 45 Q 23 41 12 45 Z',
      crownDetails: ['M 25 47 L 25 22'],
      cejLine: 'M 7 56 Q 23 61 40 56',
      canalPaths: [
        'M 20 54 Q 13 76 10 100',
        'M 28 54 Q 32 76 33 99',
      ],
      furcationPoints: [{ x: 22, y: 69 }],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 16, apexWidth: 10 },
    },
    occlusal: {
      outline:
        'M 6 20 C 6 8, 12 4, 24 4 C 36 4, 42 8, 42 20 C 42 32, 36 36, 24 36 C 12 36, 6 32, 6 20 Z',
      grooves: [
        'M 10 20 L 38 20',
        'M 24 8 L 24 32',
        'M 13 12 L 20 18 M 35 12 L 28 18',
        'M 13 28 L 20 22 M 35 28 L 28 22',
      ],
      inlayPath: 'M 14 15 Q 24 13 34 15 Q 34 25 24 26 Q 14 25 14 15 Z',
      onlayPath: 'M 9 11 C 13 6, 35 6, 39 11 C 40 21, 36 29, 24 29 C 12 29, 8 21, 9 11 Z',
      faces: buildOcclusalFaces(24, 20, 9.5, 8),
    },
  },

  // --------------------------------------------------------------------------
  // 46: 1º Molar Inferior (maior dente inferior, 3 cúspides V, 2 raízes bem separadas)
  // --------------------------------------------------------------------------
  46: {
    baseId: 46,
    toothClass: 'molar',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 1.15,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 6 56 C 4 75, 2 95, 8 106 C 13 106, 17 89, 22 70 C 26 89, 31 106, 37 105 C 42 97, 42 75, 42 56 Z',
      ],
      rootContours: [
        'M 12 60 C 10 77, 9 91, 9 101',
        'M 36 60 C 37 77, 36 91, 35 101',
      ],
      crown:
        'M 6 56 C 3 48, 3 30, 6 20 C 8 15, 11 14, 14 14 C 17 14, 18 18, 20 18 C 22 18, 24 13, 27 13 C 30 13, 32 18, 34 18 C 36 18, 38 14, 41 15 C 44 18, 45 34, 42 56 C 32 60, 15 60, 6 56 Z',
      crownShade:
        'M 6 56 C 15 60, 32 60, 42 56 C 43 49, 43 41, 41 34 C 33 47, 14 47, 6 34 C 4 41, 4 49, 6 56 Z',
      enamelHighlight: 'M 10 45 Q 22 50 35 45 Q 23 41 10 45 Z',
      crownDetails: [
        // Dois sulcos vestibulares separando as 3 cúspides vestibulares
        'M 20 46 L 20 20',
        'M 34 45 L 34 20',
      ],
      cejLine: 'M 6 56 Q 24 61 42 56',
      canalPaths: [
        'M 18 54 Q 10 77 9 103',
        'M 30 54 Q 35 77 35 102',
      ],
      furcationPoints: [{ x: 22, y: 68 }],
      implantBounds: { neckY: 56, apexY: 102, neckWidth: 17, apexWidth: 11 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 6 56 C 4 75, 3 95, 9 106 C 14 106, 17 89, 22 70 C 26 89, 31 106, 37 105 C 42 97, 42 75, 42 56 Z',
      ],
      rootContours: ['M 12 60 L 10 100', 'M 36 60 L 35 100'],
      crown:
        'M 6 56 C 3 48, 4 30, 8 20 C 10 15, 14 13, 18 13 C 22 13, 23 19, 25 19 C 27 19, 30 13, 34 13 C 38 13, 41 17, 43 26 C 44 37, 43 49, 42 56 C 32 60, 15 60, 6 56 Z',
      crownShade:
        'M 6 56 C 15 60, 32 60, 42 56 C 43 49, 43 41, 41 34 C 33 47, 14 47, 6 34 C 4 41, 4 49, 6 56 Z',
      enamelHighlight: 'M 12 45 Q 23 49 35 45 Q 24 41 12 45 Z',
      crownDetails: ['M 25 46 L 25 21'],
      cejLine: 'M 6 56 Q 24 61 42 56',
      canalPaths: [
        'M 18 54 Q 10 77 9 103',
        'M 30 54 Q 35 77 35 102',
      ],
      furcationPoints: [{ x: 22, y: 68 }],
      implantBounds: { neckY: 56, apexY: 102, neckWidth: 17, apexWidth: 11 },
    },
    occlusal: {
      outline:
        'M 5 20 C 5 8, 11 4, 24 4 C 37 4, 43 8, 43 20 C 43 32, 37 36, 24 36 C 11 36, 5 32, 5 20 Z',
      grooves: [
        'M 9 20 Q 24 22 39 20',
        'M 24 8 L 24 32',
        'M 17 21 L 15 32',
        'M 32 21 L 34 31',
        'M 12 12 L 19 18 M 36 12 L 29 18',
      ],
      inlayPath: 'M 13 15 Q 24 12 35 15 Q 35 25 24 26 Q 13 25 13 15 Z',
      onlayPath: 'M 8 11 C 12 5, 36 5, 40 11 C 41 21, 37 30, 24 30 C 11 30, 7 21, 8 11 Z',
      faces: buildOcclusalFaces(24, 20, 10, 8),
    },
  },

  // --------------------------------------------------------------------------
  // 45: 2º Pré-Molar Inferior (raiz única robusta, coroa arredondada)
  // --------------------------------------------------------------------------
  45: {
    baseId: 45,
    toothClass: 'premolar',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.88,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 13 74, 12 93, 19 103 C 25 103, 30 88, 33 56 Z',
      ],
      rootContours: ['M 23 60 C 22 74, 21 86, 20 97'],
      crown:
        'M 12 56 C 9 48, 9 32, 13 23 C 16 17, 20 14, 24 14 C 28 14, 33 17, 36 23 C 39 32, 39 48, 36 56 C 29 60, 19 60, 12 56 Z',
      crownShade:
        'M 12 56 C 19 60, 29 60, 36 56 C 38 49, 38 41, 36 35 C 29 46, 19 46, 12 35 C 10 41, 10 49, 12 56 Z',
      enamelHighlight: 'M 17 45 Q 24 49 31 45 Q 24 41 17 45 Z',
      crownDetails: ['M 24 42 L 24 18'],
      cejLine: 'M 12 56 Q 24 61 36 56',
      canalPaths: ['M 24 54 Q 21 76 20 100'],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 14 74, 13 93, 20 103 C 26 103, 30 88, 33 56 Z',
      ],
      rootContours: ['M 23 60 L 21 97'],
      crown:
        'M 12 56 C 9 48, 10 34, 14 25 C 17 20, 20 17, 24 17 C 28 17, 32 20, 35 25 C 38 34, 39 48, 36 56 C 29 60, 19 60, 12 56 Z',
      crownShade:
        'M 12 56 C 19 60, 29 60, 36 56 C 38 49, 38 41, 36 35 C 29 46, 19 46, 12 35 C 10 41, 10 49, 12 56 Z',
      enamelHighlight: 'M 18 45 Q 24 49 30 45 Q 24 41 18 45 Z',
      crownDetails: [
        // Cúspides linguais menores + sulco lingual
        'M 26 42 L 26 20',
        'M 16 26 Q 21 31 26 26',
      ],
      cejLine: 'M 12 56 Q 24 61 36 56',
      canalPaths: ['M 24 54 L 21 100'],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 10 20 C 10 10, 16 5, 24 5 C 32 5, 38 10, 38 20 C 38 30, 32 35, 24 35 C 16 35, 10 30, 10 20 Z',
      grooves: [
        // Sulco em Y característico do 45
        'M 15 18 Q 24 22 33 18',
        'M 24 20 L 24 10',
      ],
      inlayPath: 'M 16 15 Q 24 13 32 15 Q 32 24 24 25 Q 16 24 16 15 Z',
      onlayPath: 'M 12 12 C 16 7, 32 7, 36 12 C 37 22, 32 28, 24 28 C 16 28, 11 22, 12 12 Z',
      faces: buildOcclusalFaces(24, 20, 7.5, 7),
    },
  },

  // --------------------------------------------------------------------------
  // 44: 1º Pré-Molar Inferior (cúspide vestibular alta, cúspide lingual bem menor)
  // --------------------------------------------------------------------------
  44: {
    baseId: 44,
    toothClass: 'premolar',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.85,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 14 74, 13 93, 20 103 C 26 103, 30 88, 33 56 Z',
      ],
      rootContours: ['M 23 60 L 21 97'],
      crown:
        'M 13 56 C 10 48, 10 32, 14 22 C 17 16, 21 13, 24 13 C 28 13, 32 16, 35 22 C 38 32, 38 48, 35 56 C 28 60, 20 60, 13 56 Z',
      crownShade:
        'M 13 56 C 20 60, 28 60, 35 56 C 37 49, 37 41, 35 35 C 28 46, 20 46, 13 35 C 11 41, 11 49, 13 56 Z',
      enamelHighlight: 'M 18 45 Q 24 49 31 45 Q 24 40 18 45 Z',
      crownDetails: ['M 24 42 L 24 17'],
      cejLine: 'M 13 56 Q 24 61 35 56',
      canalPaths: ['M 24 54 Q 22 76 20 100'],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 14, apexWidth: 9 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 14 74, 13 93, 20 103 C 26 103, 30 88, 33 56 Z',
      ],
      rootContours: ['M 23 60 L 21 97'],
      crown:
        'M 13 56 C 10 48, 11 35, 15 26 C 18 20, 21 15, 24 14 C 28 15, 31 20, 34 26 C 37 35, 38 48, 35 56 C 28 60, 20 60, 13 56 Z',
      crownShade:
        'M 13 56 C 20 60, 28 60, 35 56 C 37 49, 37 41, 35 35 C 28 46, 20 46, 13 35 C 11 41, 11 49, 13 56 Z',
      enamelHighlight: 'M 18 45 Q 24 49 30 45 Q 24 41 18 45 Z',
      crownDetails: [
        // Sulco mesiolingual típico do 44
        'M 29 22 Q 29 36 27 48',
        'M 16 32 Q 24 36 32 32',
      ],
      cejLine: 'M 13 56 Q 24 61 35 56',
      canalPaths: ['M 24 54 L 21 100'],
      implantBounds: { neckY: 56, apexY: 99, neckWidth: 14, apexWidth: 9 },
    },
    occlusal: {
      outline:
        'M 11 20 C 11 10, 16 6, 24 6 C 32 6, 37 10, 37 20 C 37 30, 32 35, 24 35 C 16 35, 11 30, 11 20 Z',
      grooves: [
        'M 16 17 Q 24 20 32 17',
        'M 24 18 L 24 28',
      ],
      inlayPath: 'M 16 15 Q 24 13 32 15 Q 32 23 24 24 Q 16 23 16 15 Z',
      onlayPath: 'M 12 12 C 16 8, 32 8, 36 12 C 36 22, 32 28, 24 28 C 16 28, 12 22, 12 12 Z',
      faces: buildOcclusalFaces(24, 20, 7, 6.5),
    },
  },

  // --------------------------------------------------------------------------
  // 43: Canino Inferior (coroa esguia, raiz longa e robusta)
  // --------------------------------------------------------------------------
  43: {
    baseId: 43,
    toothClass: 'canine',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.85,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 13 74, 13 96, 21 105 C 27 104, 31 86, 33 56 Z',
      ],
      rootContours: ['M 24 60 L 22 99'],
      crown:
        'M 15 56 C 11 48, 10 31, 14 21 C 18 14, 22 10, 25 10 C 29 12, 33 18, 35 26 C 38 35, 37 49, 34 56 C 28 60, 20 60, 15 56 Z',
      crownShade:
        'M 15 56 C 20 60, 28 60, 34 56 C 36 49, 36 41, 34 35 C 28 46, 20 46, 15 35 C 13 41, 13 49, 15 56 Z',
      enamelHighlight: 'M 19 45 Q 24 49 30 45 Q 25 38 19 45 Z',
      crownDetails: ['M 24 42 Q 25 27 25 14'],
      cejLine: 'M 15 56 Q 24 61 34 56',
      canalPaths: ['M 24 54 Q 22 78 21 102'],
      implantBounds: { neckY: 56, apexY: 101, neckWidth: 13, apexWidth: 8 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 15 56 C 13 74, 14 96, 21 105 C 27 104, 31 86, 33 56 Z',
      ],
      rootContours: ['M 24 60 L 22 99'],
      crown:
        'M 15 56 C 11 48, 10 31, 14 21 C 18 14, 22 10, 25 10 C 29 12, 33 18, 35 26 C 38 35, 37 49, 34 56 C 28 60, 20 60, 15 56 Z',
      crownShade:
        'M 15 56 C 20 60, 28 60, 34 56 C 36 49, 36 41, 34 35 C 28 46, 20 46, 15 35 C 13 41, 13 49, 15 56 Z',
      enamelHighlight: 'M 19 45 Q 24 48 29 45 Q 24 41 19 45 Z',
      crownDetails: [
        'M 18 48 Q 24 39 30 48',
        'M 24 41 L 25 16',
      ],
      cejLine: 'M 15 56 Q 24 61 34 56',
      canalPaths: ['M 24 54 Q 22 78 21 102'],
      implantBounds: { neckY: 56, apexY: 101, neckWidth: 13, apexWidth: 8 },
    },
    occlusal: {
      outline:
        'M 11 20 C 11 11, 17 7, 24 7 C 31 7, 37 11, 37 20 C 37 29, 31 34, 24 34 C 17 34, 11 29, 11 20 Z',
      grooves: [
        'M 15 21 Q 24 25 33 21',
        'M 24 12 L 24 23',
      ],
      inlayPath: 'M 17 17 Q 24 15 31 17 Q 31 24 24 25 Q 17 24 17 17 Z',
      onlayPath: 'M 13 13 C 17 9, 31 9, 35 13 C 35 22, 31 27, 24 27 C 17 27, 13 22, 13 13 Z',
      faces: buildOcclusalFaces(24, 20, 7, 5.5),
    },
  },

  // --------------------------------------------------------------------------
  // 42: Incisivo Lateral Inferior (levemente mais largo que o 41, borda distal inclinada)
  // --------------------------------------------------------------------------
  42: {
    baseId: 42,
    toothClass: 'incisor',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.74,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 17 56 C 15 74, 15 92, 21 101 C 26 101, 29 86, 31 56 Z',
      ],
      rootContours: ['M 24 60 L 22 95'],
      crown:
        'M 16 56 C 14 48, 12 26, 13 14 C 15 11, 20 11, 24 11 C 29 11, 33 11, 35 14 C 36 26, 34 48, 32 56 C 27 60, 21 60, 16 56 Z',
      crownShade:
        'M 16 56 C 21 60, 27 60, 32 56 C 33 48, 33 40, 32 34 C 27 45, 21 45, 16 34 C 15 40, 15 48, 16 56 Z',
      enamelHighlight: 'M 19 45 Q 24 49 29 45 Q 24 32 19 45 Z',
      crownDetails: ['M 21 35 L 21 15', 'M 27 35 L 27 15'],
      cejLine: 'M 16 56 Q 24 61 32 56',
      canalPaths: ['M 24 54 Q 22 76 21 98'],
      implantBounds: { neckY: 56, apexY: 98, neckWidth: 11, apexWidth: 7 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 17 56 C 15 74, 15 92, 21 101 C 26 101, 29 86, 31 56 Z',
      ],
      rootContours: ['M 24 60 L 22 95'],
      crown:
        'M 16 56 C 14 48, 12 26, 13 14 C 15 11, 20 11, 24 11 C 29 11, 33 11, 35 14 C 36 26, 34 48, 32 56 C 27 60, 21 60, 16 56 Z',
      crownShade:
        'M 16 56 C 21 60, 27 60, 32 56 C 33 48, 33 40, 32 34 C 27 45, 21 45, 16 34 C 15 40, 15 48, 16 56 Z',
      enamelHighlight: 'M 20 45 Q 24 48 28 45 Q 24 42 20 45 Z',
      crownDetails: [
        'M 18 48 Q 24 38 30 48',
        'M 17 44 Q 16 29 18 16',
        'M 31 44 Q 32 29 30 16',
      ],
      cejLine: 'M 16 56 Q 24 61 32 56',
      canalPaths: ['M 24 54 Q 22 76 21 98'],
      implantBounds: { neckY: 56, apexY: 98, neckWidth: 11, apexWidth: 7 },
    },
    occlusal: {
      outline:
        'M 13 20 C 13 13, 18 10, 24 10 C 30 10, 35 13, 35 20 C 35 27, 30 31, 24 31 C 18 31, 13 27, 13 20 Z',
      grooves: ['M 16 20 Q 24 22 32 20'],
      inlayPath: 'M 18 17 Q 24 15 30 17 Q 30 23 24 24 Q 18 23 18 17 Z',
      onlayPath: 'M 15 14 C 18 11, 30 11, 33 14 C 33 21, 29 25, 24 25 C 19 25, 15 21, 15 14 Z',
      faces: buildOcclusalFaces(24, 20, 6, 4.5),
    },
  },

  // --------------------------------------------------------------------------
  // 41: Incisivo Central Inferior (menor dente da arcada, simétrico e esguio)
  // --------------------------------------------------------------------------
  41: {
    baseId: 41,
    toothClass: 'incisor',
    isUpper: false,
    isDeciduous: false,
    widthWeight: 0.70,
    vestibular: {
      backRoots: [],
      frontRoots: [
        'M 18 56 C 16 74, 16 92, 22 100 C 27 100, 29 86, 30 56 Z',
      ],
      rootContours: ['M 24 60 L 23 94'],
      crown:
        'M 17 56 C 15 48, 13 26, 14 14 C 16 11, 20 11, 24 11 C 28 11, 32 11, 34 14 C 35 26, 33 48, 31 56 C 26 60, 22 60, 17 56 Z',
      crownShade:
        'M 17 56 C 22 60, 26 60, 31 56 C 32 48, 32 40, 31 34 C 26 45, 22 45, 17 34 C 16 40, 16 48, 17 56 Z',
      enamelHighlight: 'M 19 45 Q 24 49 29 45 Q 24 32 19 45 Z',
      crownDetails: ['M 21 35 L 21 15', 'M 27 35 L 27 15'],
      cejLine: 'M 17 56 Q 24 61 31 56',
      canalPaths: ['M 24 54 L 22 97'],
      implantBounds: { neckY: 56, apexY: 97, neckWidth: 10, apexWidth: 6.5 },
    },
    palatalLingual: {
      backRoots: [],
      frontRoots: [
        'M 18 56 C 16 74, 16 92, 22 100 C 27 100, 29 86, 30 56 Z',
      ],
      rootContours: ['M 24 60 L 23 94'],
      crown:
        'M 17 56 C 15 48, 13 26, 14 14 C 16 11, 20 11, 24 11 C 28 11, 32 11, 34 14 C 35 26, 33 48, 31 56 C 26 60, 22 60, 17 56 Z',
      crownShade:
        'M 17 56 C 22 60, 26 60, 31 56 C 32 48, 32 40, 31 34 C 26 45, 22 45, 17 34 C 16 40, 16 48, 17 56 Z',
      enamelHighlight: 'M 20 45 Q 24 48 28 45 Q 24 42 20 45 Z',
      crownDetails: [
        'M 19 48 Q 24 39 29 48',
        'M 18 44 Q 17 29 19 16',
        'M 30 44 Q 31 29 29 16',
      ],
      cejLine: 'M 17 56 Q 24 61 31 56',
      canalPaths: ['M 24 54 L 22 97'],
      implantBounds: { neckY: 56, apexY: 97, neckWidth: 10, apexWidth: 6.5 },
    },
    occlusal: {
      outline:
        'M 14 20 C 14 13, 18 10, 24 10 C 30 10, 34 13, 34 20 C 34 27, 30 31, 24 31 C 18 31, 14 27, 14 20 Z',
      grooves: ['M 17 20 Q 24 22 31 20'],
      inlayPath: 'M 19 17 Q 24 15 29 17 Q 29 23 24 24 Q 19 23 19 17 Z',
      onlayPath: 'M 16 14 C 19 11, 29 11, 32 14 C 32 21, 28 25, 24 25 C 20 25, 16 21, 16 14 Z',
      faces: buildOcclusalFaces(24, 20, 5.5, 4.5),
    },
  },
};

// ============================================================================
// BASE ANATÔMICA DECÍDUA (QUADRANTES DIREITOS: 55-51, 85-81)
// Coroas mais baixas/globosas com constrição cervical marcada; raízes divergentes
// ============================================================================
const buildDeciduousClone = (
  baseId: number,
  sourceId: number,
  overrides: Partial<ToothAnatomyTemplate>
): ToothAnatomyTemplate => {
  const src = ANATOMY_TEMPLATES[sourceId];
  return {
    ...src,
    baseId,
    isDeciduous: true,
    ...overrides,
  };
};

// 55: 2º Molar Decíduo Superior (semelhante ao 16 porém menor, raízes muito divergentes)
ANATOMY_TEMPLATES[55] = {
  baseId: 55,
  toothClass: 'molar',
  isUpper: true,
  isDeciduous: true,
  widthWeight: 1.0,
  vestibular: {
    backRoots: ['M 17 55 C 16 38, 18 18, 24 11 C 29 13, 31 35, 30 55 Z'],
    frontRoots: [
      'M 8 56 C 4 40, 0 22, 5 12 C 9 14, 14 34, 20 46 C 23 34, 28 16, 35 12 C 41 16, 42 38, 39 56 Z',
    ],
    rootContours: ['M 13 53 C 10 38, 7 25, 7 16', 'M 35 53 C 37 38, 37 25, 36 16'],
    crown:
      'M 7 56 C 4 62, 4 76, 8 83 C 11 87, 15 89, 18 89 C 21 89, 22 85, 24 85 C 26 85, 28 89, 32 89 C 36 89, 40 85, 41 79 C 43 70, 41 61, 38 56 C 30 52, 16 52, 7 56 Z',
    crownShade:
      'M 7 56 C 16 52, 30 52, 38 56 C 40 62, 40 69, 38 74 C 31 64, 14 64, 7 74 C 5 68, 5 62, 7 56 Z',
    enamelHighlight: 'M 12 64 Q 21 60 32 63 Q 22 67 12 64 Z',
    crownDetails: ['M 24 62 L 24 84'],
    cejLine: 'M 7 56 Q 23 51 38 56',
    canalPaths: ['M 19 57 Q 10 38 7 15', 'M 24 56 L 24 14', 'M 29 57 Q 35 38 36 15'],
    furcationPoints: [{ x: 22, y: 48 }],
    implantBounds: { neckY: 56, apexY: 14, neckWidth: 15, apexWidth: 9 },
  },
  palatalLingual: {
    backRoots: ['M 8 56 C 5 40, 2 22, 6 13 C 11 16, 15 34, 20 46 L 27 46 C 30 34, 33 17, 36 13 C 41 18, 41 38, 39 56 Z'],
    frontRoots: ['M 14 56 C 13 39, 15 18, 24 11 C 32 13, 34 36, 33 56 Z'],
    rootContours: ['M 24 53 L 24 16'],
    crown:
      'M 7 56 C 4 62, 5 76, 9 83 C 12 88, 16 89, 21 89 C 25 89, 28 86, 31 88 C 36 88, 40 84, 41 77 C 43 69, 41 61, 38 56 C 30 52, 16 52, 7 56 Z',
    crownShade:
      'M 7 56 C 16 52, 30 52, 38 56 C 40 62, 40 69, 38 74 C 31 64, 14 64, 7 74 C 5 68, 5 62, 7 56 Z',
    enamelHighlight: 'M 14 64 Q 24 60 33 63 Q 24 67 14 64 Z',
    crownDetails: ['M 27 62 L 28 85'],
    cejLine: 'M 7 56 Q 23 51 38 56',
    canalPaths: ['M 24 57 L 24 14'],
    furcationPoints: [{ x: 23, y: 48 }],
    implantBounds: { neckY: 56, apexY: 14, neckWidth: 15, apexWidth: 9 },
  },
  occlusal: ANATOMY_TEMPLATES[16].occlusal,
};

// 54: 1º Molar Decíduo Superior (menor, bossa vestibular proeminente)
ANATOMY_TEMPLATES[54] = buildDeciduousClone(54, 55, {
  widthWeight: 0.90,
  occlusal: ANATOMY_TEMPLATES[17].occlusal,
});

// 53, 52, 51: Canino e Incisivos Decíduos Superiores (coroas mais curtas e largas)
ANATOMY_TEMPLATES[53] = buildDeciduousClone(53, 13, { widthWeight: 0.84 });
ANATOMY_TEMPLATES[52] = buildDeciduousClone(52, 12, { widthWeight: 0.76 });
ANATOMY_TEMPLATES[51] = buildDeciduousClone(51, 11, { widthWeight: 0.88 });

// 85: 2º Molar Decíduo Inferior (semelhante ao 46 porém com raízes mais divergentes)
ANATOMY_TEMPLATES[85] = {
  baseId: 85,
  toothClass: 'molar',
  isUpper: false,
  isDeciduous: true,
  widthWeight: 1.02,
  vestibular: {
    backRoots: [],
    frontRoots: [
      'M 7 54 C 4 70, 0 88, 5 99 C 10 100, 16 84, 21 66 C 26 84, 33 100, 39 99 C 44 89, 42 70, 40 54 Z',
    ],
    rootContours: ['M 13 58 C 10 73, 8 85, 7 94', 'M 35 58 C 37 73, 37 85, 37 94'],
    crown:
      'M 7 54 C 4 47, 4 32, 7 24 C 9 19, 13 18, 16 18 C 19 18, 20 21, 22 21 C 24 21, 26 18, 29 18 C 32 18, 34 21, 36 21 C 38 21, 40 19, 42 22 C 44 27, 43 43, 40 54 C 31 58, 16 58, 7 54 Z',
    crownShade:
      'M 7 54 C 16 58, 31 58, 40 54 C 42 47, 42 40, 40 35 C 32 45, 14 45, 7 35 C 5 40, 5 47, 7 54 Z',
    enamelHighlight: 'M 12 44 Q 22 48 34 44 Q 23 40 12 44 Z',
    crownDetails: ['M 21 44 L 21 24', 'M 34 44 L 34 24'],
    cejLine: 'M 7 54 Q 23 59 40 54',
    canalPaths: ['M 18 53 Q 10 73 7 96', 'M 30 53 Q 36 73 37 96'],
    furcationPoints: [{ x: 22, y: 65 }],
    implantBounds: { neckY: 54, apexY: 96, neckWidth: 15, apexWidth: 9 },
  },
  palatalLingual: {
    backRoots: [],
    frontRoots: [
      'M 7 54 C 4 70, 1 88, 6 99 C 11 100, 16 84, 21 66 C 26 84, 33 100, 39 99 C 44 89, 42 70, 40 54 Z',
    ],
    rootContours: ['M 13 58 L 8 94', 'M 35 58 L 37 94'],
    crown:
      'M 7 54 C 4 47, 5 32, 9 23 C 12 18, 16 17, 20 17 C 23 17, 24 22, 26 22 C 28 22, 31 17, 35 17 C 39 17, 41 21, 42 28 C 43 37, 42 48, 40 54 C 31 58, 16 58, 7 54 Z',
    crownShade:
      'M 7 54 C 16 58, 31 58, 40 54 C 42 47, 42 40, 40 35 C 32 45, 14 45, 7 35 C 5 40, 5 47, 7 54 Z',
    enamelHighlight: 'M 13 44 Q 23 48 34 44 Q 24 40 13 44 Z',
    crownDetails: ['M 25 44 L 25 24'],
    cejLine: 'M 7 54 Q 23 59 40 54',
    canalPaths: ['M 18 53 Q 10 73 7 96', 'M 30 53 Q 36 73 37 96'],
    furcationPoints: [{ x: 22, y: 65 }],
    implantBounds: { neckY: 54, apexY: 96, neckWidth: 15, apexWidth: 9 },
  },
  occlusal: ANATOMY_TEMPLATES[46].occlusal,
};

// 84: 1º Molar Decíduo Inferior
ANATOMY_TEMPLATES[84] = buildDeciduousClone(84, 85, {
  widthWeight: 0.90,
  occlusal: ANATOMY_TEMPLATES[47].occlusal,
});

// 83, 82, 81: Canino e Incisivos Decíduos Inferiores
ANATOMY_TEMPLATES[83] = buildDeciduousClone(83, 43, { widthWeight: 0.80 });
ANATOMY_TEMPLATES[82] = buildDeciduousClone(82, 42, { widthWeight: 0.72 });
ANATOMY_TEMPLATES[81] = buildDeciduousClone(81, 41, { widthWeight: 0.68 });

/**
 * Mapeia qualquer código FDI (11-48, 51-85) para seu template anatômico direito + flag de espelhamento.
 */
export function getToothAnatomy(fdiId: number): {
  template: ToothAnatomyTemplate;
  mirrorX: boolean;
  isUpper: boolean;
  isDeciduous: boolean;
} {
  const isUpper = isUpperArch(fdiId);
  const isDeciduous = isDeciduousTooth(fdiId);
  const mirrorX = isLeftQuadrant(fdiId);

  const quadrant = Math.floor(fdiId / 10);
  const digit = fdiId % 10;

  let baseId = fdiId;
  if (quadrant === 2) baseId = 10 + digit;
  else if (quadrant === 3) baseId = 40 + digit;
  else if (quadrant === 6) baseId = 50 + digit;
  else if (quadrant === 7) baseId = 80 + digit;

  const template = ANATOMY_TEMPLATES[baseId] || ANATOMY_TEMPLATES[isUpper ? 11 : 41];
  return { template, mirrorX, isUpper, isDeciduous };
}
