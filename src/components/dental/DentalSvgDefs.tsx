import React from 'react';

interface DentalSvgDefsProps {
  prefix: string;
}

/**
 * Definições SVG compartilhadas (gradientes de esmalte, dentina/raiz, implante titânio,
 * restaurações, próteses e padrões estilo Universidade de Berna).
 * Todos os IDs são prefixados para evitar colisões quando múltiplos gráficos coexistem na página.
 */
export const DentalSvgDefs: React.FC<DentalSvgDefsProps> = ({ prefix }) => {
  return (
    <defs>
      {/* ================================================================= */}
      {/* ODONTOGRAMA REALISTA (RAIZ MARFIM/DENTINA + ESMALTE SOMBREADO)   */}
      {/* ================================================================= */}

      {/* Raiz frontal - sombreamento cilíndrico 3D em dentina/cemento */}
      <linearGradient id={`${prefix}-root-front`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#C9A263" />
        <stop offset="28%" stopColor="#E6C994" />
        <stop offset="55%" stopColor="#F4DFB8" />
        <stop offset="82%" stopColor="#D7B276" />
        <stop offset="100%" stopColor="#B88E4F" />
      </linearGradient>

      {/* Raiz posterior (ex: raiz palatina atrás das vestibulares) */}
      <linearGradient id={`${prefix}-root-back`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#A67E44" />
        <stop offset="50%" stopColor="#C8A36A" />
        <stop offset="100%" stopColor="#946D38" />
      </linearGradient>

      {/* Coroa em esmalte natural realista (gradiente vertical com brilho cervical-incisal) */}
      <linearGradient id={`${prefix}-crown-enamel`} x1="15%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stopColor="#F5F0E4" />
        <stop offset="30%" stopColor="#FFFDF9" />
        <stop offset="68%" stopColor="#FAF6EC" />
        <stop offset="100%" stopColor="#E2DAC8" />
      </linearGradient>

      {/* Sombra interna sutil na região cervical / proximal da coroa */}
      <linearGradient id={`${prefix}-crown-shade`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#B6A88D" stopOpacity="0.28" />
        <stop offset="65%" stopColor="#D6CCB8" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>

      {/* Vista oclusal esmalte */}
      <radialGradient id={`${prefix}-occlusal-enamel`} cx="45%" cy="42%" r="60%">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="55%" stopColor="#FAF6EC" />
        <stop offset="88%" stopColor="#EAE2D0" />
        <stop offset="100%" stopColor="#D7CCB6" />
      </radialGradient>

      {/* ================================================================= */}
      {/* IMPLANTE DE TITÂNIO + ABUTMENT PROTÉTICO                          */}
      {/* ================================================================= */}
      <linearGradient id={`${prefix}-implant-body`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#475569" />
        <stop offset="22%" stopColor="#94A3B8" />
        <stop offset="48%" stopColor="#F1F5F9" />
        <stop offset="75%" stopColor="#64748B" />
        <stop offset="100%" stopColor="#334155" />
      </linearGradient>

      <linearGradient id={`${prefix}-implant-abutment`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#B45309" />
        <stop offset="30%" stopColor="#F59E0B" />
        <stop offset="55%" stopColor="#FEF08A" />
        <stop offset="85%" stopColor="#D97706" />
        <stop offset="100%" stopColor="#92400E" />
      </linearGradient>

      {/* ================================================================= */}
      {/* CONDIÇÕES CLÍNICAS REALISTAS                                      */}
      {/* ================================================================= */}
      {/* Cárie */}
      <radialGradient id={`${prefix}-caries`} cx="40%" cy="40%" r="65%">
        <stop offset="0%" stopColor="#FB7185" />
        <stop offset="55%" stopColor="#E11D48" />
        <stop offset="100%" stopColor="#881337" />
      </radialGradient>

      {/* Restauração em Resina / Amálgama estético */}
      <linearGradient id={`${prefix}-restored`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="55%" stopColor="#0284C7" />
        <stop offset="100%" stopColor="#0369A1" />
      </linearGradient>

      {/* Prótese em Porcelana / Zircônia */}
      <linearGradient id={`${prefix}-porcelain`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="45%" stopColor="#F1F5F9" />
        <stop offset="80%" stopColor="#E2E8F0" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </linearGradient>

      {/* Prótese Provisória (Resina Acrílica) */}
      <linearGradient id={`${prefix}-provisorio`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FEF9C3" />
        <stop offset="55%" stopColor="#FDE047" />
        <stop offset="100%" stopColor="#EAB308" />
      </linearGradient>

      {/* Faceta Cerâmica */}
      <linearGradient id={`${prefix}-faceta`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#E0F2FE" />
        <stop offset="45%" stopColor="#60A5FA" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>

      {/* Onlay */}
      <linearGradient id={`${prefix}-onlay`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#C7D2FE" />
        <stop offset="55%" stopColor="#6366F1" />
        <stop offset="100%" stopColor="#4338CA" />
      </linearGradient>

      {/* Inlay */}
      <linearGradient id={`${prefix}-inlay`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#E9D5FF" />
        <stop offset="55%" stopColor="#A855F7" />
        <stop offset="100%" stopColor="#7E22CE" />
      </linearGradient>

      {/* Pino Intraradicular Metálico */}
      <linearGradient id={`${prefix}-pino`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#92400E" />
        <stop offset="35%" stopColor="#F59E0B" />
        <stop offset="55%" stopColor="#FEF3C7" />
        <stop offset="85%" stopColor="#D97706" />
        <stop offset="100%" stopColor="#78350F" />
      </linearGradient>

      {/* Gengiva acrílica (Prótese Total) */}
      <linearGradient id={`${prefix}-acrylic-gum`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#FDA4AF" stopOpacity="0.82" />
        <stop offset="50%" stopColor="#FB7185" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.82" />
      </linearGradient>

      {/* ================================================================= */}
      {/* PERIOGRAMA ESTILO BERNA (NEUTRO / GRAFITE SOMBREADO)              */}
      {/* ================================================================= */}
      <linearGradient id={`${prefix}-berna-root-front`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#CBD5E1" />
        <stop offset="30%" stopColor="#E2E8F0" />
        <stop offset="55%" stopColor="#F8FAFC" />
        <stop offset="85%" stopColor="#CBD5E1" />
        <stop offset="100%" stopColor="#94A3B8" />
      </linearGradient>

      <linearGradient id={`${prefix}-berna-root-back`} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#94A3B8" />
        <stop offset="50%" stopColor="#CBD5E1" />
        <stop offset="100%" stopColor="#64748B" />
      </linearGradient>

      <linearGradient id={`${prefix}-berna-crown`} x1="10%" y1="0%" x2="90%" y2="100%">
        <stop offset="0%" stopColor="#F1F5F9" />
        <stop offset="35%" stopColor="#FFFFFF" />
        <stop offset="75%" stopColor="#F1F5F9" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </linearGradient>

      {/* Hachura azul translúcida padrão zmk bern para bolsas periodontais */}
      <pattern
        id={`${prefix}-pocket-hatch`}
        width="3.5"
        height="3.5"
        patternUnits="userSpaceOnUse"
      >
        <rect width="3.5" height="3.5" fill="#2563EB" fillOpacity="0.18" />
        <line
          x1="1.75"
          y1="0"
          x2="1.75"
          y2="3.5"
          stroke="#1D4ED8"
          strokeWidth="0.7"
          strokeOpacity="0.45"
        />
      </pattern>
    </defs>
  );
};
