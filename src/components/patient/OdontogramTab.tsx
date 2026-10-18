import React, { useState, useEffect, useRef } from 'react';
import { doc, updateDoc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, auth } from '../../firebase';
import { Patient, FileRecord } from '../../types';
import { Save, Loader2, Info, ChevronRight, AlertCircle, CheckCircle2, BrainCircuit, Activity, XCircle, CheckCircle, Copy, Sparkles, Wand2, Image as ImageIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { generateContent } from '../../services/gemini';
import { useSync } from '../../context/SyncContext';
import Markdown from 'react-markdown';
import { extractFindingsFromOdontogram, getPeriodontalRiskMap, ClinicalFindingItem, PeriodontalToothRisk } from '../../services/clinicalSyncService';
import { ClinicalSyncModal } from './ClinicalSyncModal';

type ToothStatus = 'healthy' | 'caries' | 'restored' | 'extracted' | 'missing' | 'implant' | 'endo' | 'periodontia' | 'protese' | 'faceta' | 'onlay' | 'inlay' | 'pino';

type FaceKey = 'V' | 'M' | 'D' | 'O' | 'P' | 'L'; // Vestibular, Mesial, Distal, Oclusal/Incisal, Palatina, Lingual

interface ToothState {
  id: number;
  status: ToothStatus;
  statuses?: ToothStatus[];
  notes: string;
  faces?: Record<FaceKey, boolean>;
  proteseType?: 'provisorio' | 'coroa_unitaria' | 'ponte' | 'ppr' | 'total' | 'sobre_implante';
  linkedTeeth?: number[];
}

const getFaceName = (key: FaceKey): string => {
  switch (key) {
    case 'V': return 'Vestibular';
    case 'M': return 'Mesial';
    case 'D': return 'Distal';
    case 'O': return 'Oclusal / Incisal';
    case 'P': return 'Palatina';
    case 'L': return 'Lingual';
    default: return '';
  }
};

const getToothFacesMapping = (id: number) => {
  const isUpper = isUpperArch(id);
  const q14 = [11,12,13,14,15,16,17,18, 51,52,53,54,55, 41,42,43,44,45,46,47,48, 81,82,83,84,85];
  
  return {
    center: 'O' as FaceKey,
    top: (isUpper ? 'P' : 'V') as FaceKey,   // Superior: Palatal is Top. Inferior: Vestibular is Top.
    bottom: (isUpper ? 'V' : 'L') as FaceKey, // Superior: Vestibular is Bottom. Inferior: Lingual is Bottom.
    left: (q14.includes(id) ? 'D' : 'M') as FaceKey,
    right: (q14.includes(id) ? 'M' : 'D') as FaceKey,
  };
};

const statusConfig: Record<ToothStatus, { label: string; color: string; bg: string; border: string }> = {
  healthy: { label: 'Saudável', color: 'text-zinc-500 dark:text-zinc-400', bg: 'bg-white dark:bg-zinc-800', border: 'border-zinc-200 dark:border-zinc-700' },
  caries: { label: 'Cárie', color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500', border: 'border-rose-600' },
  restored: { label: 'Restaurado', color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500', border: 'border-cyan-600' },
  extracted: { label: 'Extraído', color: 'text-zinc-900 dark:text-zinc-100', bg: 'bg-zinc-900 dark:bg-black', border: 'border-zinc-950' },
  missing: { label: 'Ausente', color: 'text-zinc-400', bg: 'bg-zinc-300 dark:bg-zinc-600', border: 'border-zinc-400' },
  implant: { label: 'Implante', color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-500', border: 'border-teal-600' },
  endo: { label: 'Endodontia', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500', border: 'border-violet-600' },
  periodontia: { label: 'Periodontia', color: 'text-rose-600 dark:text-rose-450', bg: 'bg-rose-500', border: 'border-rose-600' },
  protese: { label: 'Prótese', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500', border: 'border-amber-600' },
  faceta: { label: 'Faceta', color: 'text-blue-500 dark:text-blue-400', bg: 'bg-blue-400', border: 'border-blue-500' },
  onlay: { label: 'Onlay', color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500', border: 'border-indigo-600' },
  inlay: { label: 'Inlay', color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500', border: 'border-purple-600' },
  pino: { label: 'Pinos Intraradiculares', color: 'text-amber-500 dark:text-amber-400', bg: 'bg-gradient-to-r from-amber-500 to-yellow-500', border: 'border-amber-500' }
};

type ToothClass = 'molar' | 'premolar' | 'canine' | 'incisor';

const getToothClass = (id: number): ToothClass => {
  const m = [18, 17, 16, 26, 27, 28, 38, 37, 36, 46, 47, 48, 55, 54, 64, 65, 75, 74, 84, 85];
  const p = [15, 14, 24, 25, 35, 34, 44, 45];
  const c = [13, 23, 33, 43, 53, 63, 73, 83];
  
  if (m.includes(id)) return 'molar';
  if (p.includes(id)) return 'premolar';
  if (c.includes(id)) return 'canine';
  return 'incisor';
};

const isUpperArch = (id: number): boolean => {
  return (id >= 11 && id <= 28) || (id >= 51 && id <= 65);
};

const ToothIcon = ({ 
  id, 
  status, 
  statuses,
  faces, 
  isSelected, 
  proteseType, 
  isLinkedByProtese,
  perioRisk,
  onClick 
}: { 
  id: number; 
  status: ToothStatus; 
  statuses?: ToothStatus[];
  faces?: Record<FaceKey, boolean>; 
  isSelected: boolean; 
  proteseType?: string; 
  isLinkedByProtese?: boolean;
  perioRisk?: PeriodontalToothRisk;
  onClick: () => void 
}) => {
  const activeStatuses = (statuses && statuses.length > 0) ? statuses : [status];

  // Map active status list to a crown display status
  const getCrownStyleStatus = (): ToothStatus => {
    if (activeStatuses.includes('protese') || isLinkedByProtese) return 'protese';
    if (activeStatuses.includes('faceta')) return 'faceta';
    if (activeStatuses.includes('onlay')) return 'onlay';
    if (activeStatuses.includes('inlay')) return 'inlay';
    if (activeStatuses.includes('caries')) return 'caries';
    if (activeStatuses.includes('restored')) return 'restored';
    if (activeStatuses.includes('periodontia')) return 'periodontia';
    if (activeStatuses.includes('endo')) return 'endo';
    if (activeStatuses.includes('pino')) return 'pino';
    return 'healthy';
  };

  const crownStyleStatus = getCrownStyleStatus();
  const effectiveStatus = (crownStyleStatus === 'protese' || isLinkedByProtese) ? 'protese' : crownStyleStatus;
  const effectiveProteseType = proteseType;
  const isUpper = isUpperArch(id);
  const toothClass = getToothClass(id);
  const mapping = getToothFacesMapping(id);

  // Select SVG paths based on class and arch
  let rootPath = '';
  let crownPath = '';
  let extraCanalPaths: string[] = [];

  if (isUpper) {
    // UPPER ARCH (Y=12 to 45 for root, Y=45 to 82 for crown)
    if (toothClass === 'molar') {
      rootPath = 'M 8 45 C 5 28, 2 12, 10 8 C 12 12, 15 28, 17 38 C 17 28, 18 12, 20 10 C 22 10, 23 28, 24 38 C 25 28, 28 12, 30 8 C 38 12, 35 28, 32 45 Z';
      crownPath = 'M 8 45 C 6 48, 4 65, 8 72 C 10 75, 13 78, 14 78 C 16 78, 18 73, 20 73 C 22 73, 24 78, 26 78 C 27 78, 30 75, 32 72 C 36 65, 34 48, 32 45 Z';
      extraCanalPaths = [
        'M 18 45 Q 15 32 10 12',
        'M 20 45 L 20 12',
        'M 22 45 Q 25 32 30 12'
      ];
    } else if (toothClass === 'premolar') {
      rootPath = 'M 10 45 C 8 28, 5 15, 14 12 C 16 16, 18 28, 20 38 C 22 28, 24 16, 26 12 C 35 15, 32 28, 30 45 Z';
      crownPath = 'M 10 45 C 8 48, 7 63, 11 67 C 14 71, 18 75, 20 75 C 22 75, 26 71, 29 67 C 33 63, 32 48, 30 45 Z';
      extraCanalPaths = [
        'M 19 45 Q 15 30 12 14',
        'M 21 45 Q 25 30 28 14'
      ];
    } else if (toothClass === 'canine') {
      rootPath = 'M 12 45 C 10 32, 14 6, 20 3 C 26 6, 30 32, 28 45 Z';
      crownPath = 'M 12 45 C 10 52, 9 68, 20 81 C 31 68, 30 52, 28 45 Z';
      extraCanalPaths = ['M 20 45 L 20 6'];
    } else { // incisor
      const isCentral = [11, 21, 31, 41, 51, 61, 71, 81].includes(id);
      if (isCentral) {
        rootPath = 'M 14 45 C 12 30, 15 10, 20 8 C 25 10, 28 30, 26 45 Z';
        crownPath = 'M 14 45 C 11 50, 9 75, 10 79 Q 20 82 30 79 C 31 75, 29 50, 26 45 Z';
      } else { // lateral
        rootPath = 'M 13 45 C 11 30, 15 10, 20 8 C 25 10, 29 30, 27 45 Z';
        crownPath = 'M 13 45 C 11 50, 10 75, 11 79 Q 20 82 29 79 C 30 75, 29 50, 27 45 Z';
      }
      extraCanalPaths = ['M 20 45 L 20 10'];
    }
  } else {
    // LOWER ARCH (Y=18 to 55 for crown, Y=55 to 88 for root - pointing down)
    if (toothClass === 'molar') {
      crownPath = 'M 8 52 C 6 49, 4 32, 8 25 C 10 22, 13 19, 14 19 C 16 19, 18 24, 20 24 C 22 24, 24 19, 26 19 C 27 19, 30 22, 32 25 C 36 32, 34 49, 32 52 Z';
      rootPath = 'M 8 52 C 8 64, 4 86, 11 94 C 14 94, 16 78, 18 65 C 19 65, 20 78, 22 94 C 29 94, 25 64, 32 52 Z';
      extraCanalPaths = [
        'M 18 52 Q 13 68 11 91',
        'M 22 52 Q 27 68 29 91'
      ];
    } else if (toothClass === 'premolar') {
      crownPath = 'M 10 52 C 8 49, 7 34, 11 27 C 14 23, 18 19, 20 19 C 22 19, 26 23, 29 27 C 33 34, 32 49, 30 52 Z';
      rootPath = 'M 10 52 C 10 66, 14 88, 20 92 C 26 88, 30 66, 30 52 Z';
      extraCanalPaths = ['M 20 52 L 20 88'];
    } else if (toothClass === 'canine') {
      crownPath = 'M 12 52 C 10 45, 9 29, 20 17 C 31 29, 30 45, 28 52 Z';
      rootPath = 'M 12 52 C 10 65, 14 89, 20 94 C 26 89, 30 65, 28 52 Z';
      extraCanalPaths = ['M 20 52 L 20 91'];
    } else { // incisor
      const isCentral = [11, 21, 31, 41, 51, 61, 71, 81].includes(id);
      if (isCentral) {
        crownPath = 'M 14.5 52 C 13 47, 10 25, 12 21 Q 20 19, 28 21 C 30 25, 27 47, 25.5 52 Z';
        rootPath = 'M 14.5 52 C 13.5 64, 15.5 85, 20 90 C 24.5 85, 26.5 64, 25.5 52 Z';
      } else { // lateral
        crownPath = 'M 13.5 52 C 12 47, 11 25, 12.5 21 Q 20 19, 27.5 21 C 29 25, 28 47, 26.5 52 Z';
        rootPath = 'M 13.5 52 C 12.5 64, 15 85, 20 90 C 25 85, 27.5 64, 26.5 52 Z';
      }
      extraCanalPaths = ['M 20 52 L 20 86'];
    }
  }

  // Visual filters & outlines
  const isSelectedBorder = isSelected 
    ? 'stroke-[var(--accent)] dark:stroke-[var(--accent)] stroke-[2.2px] filter drop-shadow-[0_0_4px_rgba(var(--accent-rgb),0.7)]' 
    : 'stroke-[#1E293B] dark:stroke-[#94A3B8] stroke-[1.2px]';
  const rootStroke = isSelected 
    ? 'stroke-[var(--accent)] dark:stroke-[var(--accent)] stroke-[1.8px]' 
    : 'stroke-[#475569] dark:stroke-[#475569] stroke-[0.9px]';

  // Face geometries helper inside crown bounds
  // UPPER (Midpoint around CX=20, CY=63.5)
  const upperCenterFace = 'M 14 63.5 L 20 57.5 L 26 63.5 L 20 69.5 Z';
  const upperTopFace = 'M -10 35 L 50 35 L 26 57.5 L 14 57.5 Z';
  const upperBottomFace = 'M 14 69.5 L 26 69.5 L 50 90 L -10 90 Z';
  const upperLeftFace = 'M -10 35 L 14 57.5 L 14 69.5 L -10 90 Z';
  const upperRightFace = 'M 50 35 L 50 90 L 26 69.5 L 26 57.5 Z';

  // LOWER (Midpoint around CX=20, CY=33.5)
  const lowerCenterFace = 'M 14 33.5 L 20 27.5 L 26 33.5 L 20 39.5 Z';
  const lowerTopFace = 'M -10 10 L 50 10 L 26 27.5 L 14 27.5 Z';
  const lowerBottomFace = 'M 14 39.5 L 26 39.5 L 50 60 L -10 60 Z';
  const lowerLeftFace = 'M -10 10 L 14 27.5 L 14 39.5 L -10 60 Z';
  const lowerRightFace = 'M 50 10 L 50 60 L 26 39.5 L 26 27.5 Z';

  const getRegionFill = (region: 'center' | 'top' | 'bottom' | 'left' | 'right') => {
    const key = mapping[region];
    const hasAnyActiveFace = faces && Object.values(faces).some(v => v === true);
    
    // Default fallback to center face if caries/restored has no specified faces yet
    const isFaceActive = faces?.[key] === true || (!hasAnyActiveFace && region === 'center' && (crownStyleStatus === 'caries' || crownStyleStatus === 'restored'));
    
    if (isFaceActive) {
      if (crownStyleStatus === 'caries') return 'url(#caries-grad)';
      if (crownStyleStatus === 'restored') return 'url(#restored-grad)';
    }

    if (crownStyleStatus === 'protese') {
      if (effectiveProteseType === 'provisorio') return '#FEF08A'; // temporary warm yellowish resin
      return 'url(#porcelain-crown-grad)'; // pristine clinical glazed white
    }

    if (crownStyleStatus === 'faceta') return 'url(#faceta-grad)';
    if (crownStyleStatus === 'onlay') return 'url(#onlay-grad)';
    if (crownStyleStatus === 'inlay') return 'url(#inlay-grad)';
    
    return 'url(#crown-grad)';
  };

  return (
    <motion.g
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className="cursor-pointer select-none"
    >
      <svg
        x="0"
        y="0"
        width="44"
        height="105"
        viewBox="0 0 40 100"
        className="overflow-visible"
      >
        <defs>
          <clipPath id={`clip-crown-${id}`}>
            <path d={crownPath} />
          </clipPath>
        </defs>
        <g className="transition-all duration-300">
          {/* Missing / Extracted state representation */}
          {activeStatuses.includes('missing') || activeStatuses.includes('extracted') ? (
            <g className="opacity-25 transition-opacity duration-300">
              <path d={rootPath} fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="3 3" className="text-zinc-500 dark:text-zinc-500" />
              <path d={crownPath} fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="text-zinc-500 dark:text-zinc-500" />
              {activeStatuses.includes('extracted') && (
                <path d="M 12 28 L 28 68 M 28 28 L 12 68" stroke="#EF4444" strokeWidth="1.8" strokeOpacity="0.5" strokeLinecap="round" />
              )}
            </g>
          ) : (
            <>
              {/* Periodontia Inflammatory Soft Blur Glow Behind Root */}
              {activeStatuses.includes('periodontia') && (
                <path
                  d={rootPath}
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="6"
                  strokeLinecap="round"
                  opacity="0.5"
                  className="animate-pulse"
                  style={{ filter: 'blur(2px)' }}
                />
              )}

              {/* Root Layer */}
              {(activeStatuses.includes('implant') || (activeStatuses.includes('protese') && proteseType === 'sobre_implante')) ? (
                // Titanium Screw representation
                isUpper ? (
                  <g>
                    <path d="M 12 45 L 28 45 L 25 15 L 15 15 Z" fill="url(#implant-screw)" stroke="#334155" strokeWidth="0.8" />
                    <line x1="12" y1="41" x2="28" y2="41" stroke="#475569" strokeWidth="1.5" />
                    <line x1="13" y1="36" x2="27" y2="36" stroke="#475569" strokeWidth="1.5" />
                    <line x1="14" y1="31" x2="26" y2="31" stroke="#475569" strokeWidth="1.5" />
                    <line x1="15" y1="26" x2="25" y2="26" stroke="#475569" strokeWidth="1.5" />
                    <line x1="16" y1="21" x2="24" y2="21" stroke="#475569" strokeWidth="1.5" />
                    <path d="M 17 15 L 23 15 M 19 12 L 21 12" stroke="#475569" strokeWidth="1" />
                    {activeStatuses.includes('implant') && (
                      <path d="M 10 45 L 30 45 L 26 52 L 14 52 Z" fill="#EAB308" stroke="#CA8A04" strokeWidth="0.8" />
                    )}
                  </g>
                ) : (
                  <g>
                    <path d="M 12 52 L 28 52 L 25 82 L 15 82 Z" fill="url(#implant-screw)" stroke="#334155" strokeWidth="0.8" />
                    <line x1="12" y1="56" x2="28" y2="56" stroke="#475569" strokeWidth="1.5" />
                    <line x1="13" y1="61" x2="27" y2="61" stroke="#475569" strokeWidth="1.5" />
                    <line x1="14" y1="66" x2="26" y2="66" stroke="#475569" strokeWidth="1.5" />
                    <line x1="15" y1="71" x2="25" y2="71" stroke="#475569" strokeWidth="1.5" />
                    <line x1="16" y1="76" x2="24" y2="76" stroke="#475569" strokeWidth="1.5" />
                    <path d="M 17 82 L 23 82 M 19 85 L 21 85" stroke="#475569" strokeWidth="1" />
                    {activeStatuses.includes('implant') && (
                      <path d="M 10 52 L 30 52 L 26 45 L 14 45 Z" fill="#EAB308" stroke="#CA8A04" strokeWidth="0.8" />
                    )}
                  </g>
                )
              ) : (
                // Beautiful anatomical root with cementum tanning
                <path
                  d={rootPath}
                  fill="url(#root-grad)"
                  className={`transition-colors duration-300 ${rootStroke}`}
                />
              )}

              {/* Multi-Face Crown Layout with elegant clipping - Hidden for bare implants */}
              {(!activeStatuses.includes('implant') || activeStatuses.includes('protese')) && (
                <g clipPath={`url(#clip-crown-${id})`}>
                  <path d={isUpper ? upperLeftFace : lowerLeftFace} fill={getRegionFill('left')} stroke="#CBD5E1" strokeWidth="0.3" strokeOpacity="0.4" className="transition-colors duration-300" />
                  <path d={isUpper ? upperRightFace : lowerRightFace} fill={getRegionFill('right')} stroke="#CBD5E1" strokeWidth="0.3" strokeOpacity="0.4" className="transition-colors duration-300" />
                  <path d={isUpper ? upperTopFace : lowerTopFace} fill={getRegionFill('top')} stroke="#CBD5E1" strokeWidth="0.3" strokeOpacity="0.4" className="transition-colors duration-300" />
                  <path d={isUpper ? upperBottomFace : lowerBottomFace} fill={getRegionFill('bottom')} stroke="#CBD5E1" strokeWidth="0.3" strokeOpacity="0.4" className="transition-colors duration-300" />
                  <path d={isUpper ? upperCenterFace : lowerCenterFace} fill={getRegionFill('center')} stroke="#CBD5E1" strokeWidth="0.3" strokeOpacity="0.3" className="transition-colors duration-300" />
                </g>
              )}

              {/* Endodontics core canal fillings representation */}
              {activeStatuses.includes('endo') && (
                <g>
                  {extraCanalPaths.map((canalPath, index) => (
                    <path
                      key={index}
                      d={canalPath}
                      fill="none"
                      stroke="#EC4899"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      className="filter drop-shadow-[0_0_2px_rgba(236,72,153,0.8)]"
                    />
                  ))}
                  {/* Vertical pulp chamber link inside crown */}
                  <line
                     x1="20"
                     y1={isUpper ? "45" : "55"}
                     x2="20"
                     y2={isUpper ? "64" : "33"}
                     stroke="#EC4899"
                     strokeWidth="2"
                     strokeLinecap="round"
                     className="filter drop-shadow-[0_0_2px_rgba(236,72,153,0.8)]"
                  />
                  {/* Root canal entry obturator cavity in crown center */}
                  <circle cx="20" cy={isUpper ? 58 : 39} r="4" fill="#EC4899" stroke="#BE185D" strokeWidth="0.8" />
                  <circle cx="20" cy={isUpper ? 58 : 39} r="1.5" fill="#FFFFFF" />
                </g>
              )}

              {/* Pino Intraradicular representation */}
              {activeStatuses.includes('pino') && (
                <g>
                  {/* Thick gold metallic post down root canals */}
                  {extraCanalPaths.map((canalPath, index) => (
                    <path
                      key={index}
                      d={canalPath}
                      fill="none"
                      stroke="url(#pino-grad)"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      className="filter drop-shadow-[0_1px_1px_rgba(0,0,0,0.15)]"
                    />
                  ))}
                  {/* Thread details along the pin canals */}
                  {isUpper ? (
                    <g>
                      <line x1="17" y1="35" x2="23" y2="35" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                      <line x1="18" y1="28" x2="22" y2="28" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                      <line x1="18" y1="21" x2="22" y2="21" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                    </g>
                  ) : (
                    <g>
                      <line x1="17" y1="65" x2="23" y2="65" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                      <line x1="18" y1="72" x2="22" y2="72" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                      <line x1="18" y1="79" x2="22" y2="79" stroke="#78350F" strokeWidth="0.8" opacity="0.6" />
                    </g>
                  )}

                  {/* Built-up core anchorage inside crown (pulp chamber) */}
                  <path
                    d={isUpper 
                      ? "M 15 45 L 25 45 L 23 58 L 17 58 Z" 
                      : "M 15 55 L 25 55 L 23 42 L 17 42 Z"
                    }
                    fill="url(#pino-grad)"
                    stroke="#B45309"
                    strokeWidth="1.2"
                    className="filter drop-shadow-[0_1px_2px_rgba(180,83,9,0.35)]"
                  />
                  {/* Core metallic specular shine glint */}
                  <line
                    x1="18"
                    y1={isUpper ? "47" : "53"}
                    x2="22"
                    y2={isUpper ? "56" : "44"}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    opacity="0.9"
                  />
                </g>
              )}

              {/* Faceta highlight/shell overlay on crown */}
              {activeStatuses.includes('faceta') && (
                <g>
                  {/* Slightly smaller crown shape representing the veneer plate */}
                  <path
                    d={crownPath}
                    fill="url(#faceta-grad)"
                    stroke="#2563EB"
                    strokeWidth="1.2"
                    opacity="0.9"
                    className="filter drop-shadow-[0_1px_2px_rgba(37,99,235,0.4)]"
                  />
                  {/* Ceramic shining overlay line */}
                  <path
                    d={isUpper ? "M 12 50 Q 20 47 28 50" : "M 12 24 Q 20 21 28 24"}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    opacity="0.75"
                  />
                </g>
              )}

              {/* Onlay Overlay layout */}
              {activeStatuses.includes('onlay') && (
                <g>
                  <path
                    d={crownPath}
                    fill="url(#onlay-grad)"
                    stroke="#4F46E5"
                    strokeWidth="1.2"
                    opacity="0.9"
                  />
                  <circle cx="20" cy={isUpper ? 63 : 34} r="7" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="1" />
                  <text x="20" y={isUpper ? 66.5 : 37.5} textAnchor="middle" fontSize="9" fontWeight="900" fill="#4F46E5" className="font-sans font-black select-none pointer-events-none">O</text>
                </g>
              )}

              {/* Inlay Overlay layout */}
              {activeStatuses.includes('inlay') && (
                <g>
                  <path
                    d={crownPath}
                    fill="url(#inlay-grad)"
                    stroke="#9333EA"
                    strokeWidth="1.2"
                    opacity="0.9"
                  />
                  <circle cx="20" cy={isUpper ? 63 : 34} r="7" fill="#FFFFFF" stroke="#9333EA" strokeWidth="1" />
                  <text x="20" y={isUpper ? 66.5 : 37.5} textAnchor="middle" fontSize="9" fontWeight="900" fill="#9333EA" className="font-sans font-black select-none pointer-events-none">I</text>
                </g>
              )}

              {/* Screw access cavity for implant supported prosthetics */}
              {activeStatuses.includes('protese') && proteseType === 'sobre_implante' && (
                <g>
                  <circle cx="20" cy={isUpper ? 63 : 34} r="4.5" fill="#334155" stroke="#CBD5E1" strokeWidth="0.8" />
                  <circle cx="20" cy={isUpper ? 63 : 34} r="1.5" fill="#E2E8F0" />
                </g>
              )}

              {/* Crown Contour Overlay */}
              {(!activeStatuses.includes('implant') || activeStatuses.includes('protese')) && (
                <path
                  d={crownPath}
                  fill="none"
                  className={`transition-all duration-300 ${isSelectedBorder}`}
                />
              )}
            </>
          )}

          {/* Tooth ID Label Badge positioned outside the anatomy */}
          {(() => {
            let badgeFill = 'fill-zinc-100 dark:fill-zinc-805/95';
            let badgeStroke = 'stroke-[#E4E4E7] dark:stroke-zinc-700/80';
            let badgeTextClass = 'fill-zinc-800 dark:fill-zinc-200';

            let badgeStatus: ToothStatus = 'healthy';
            if (activeStatuses.includes('extracted')) badgeStatus = 'extracted';
            else if (activeStatuses.includes('missing')) badgeStatus = 'missing';
            else if (activeStatuses.includes('implant')) badgeStatus = 'implant';
            else if (activeStatuses.includes('protese') || isLinkedByProtese) badgeStatus = 'protese';
            else if (activeStatuses.includes('faceta')) badgeStatus = 'faceta';
            else if (activeStatuses.includes('onlay')) badgeStatus = 'onlay';
            else if (activeStatuses.includes('inlay')) badgeStatus = 'inlay';
            else if (activeStatuses.includes('pino')) badgeStatus = 'pino';
            else if (activeStatuses.includes('endo')) badgeStatus = 'endo';
            else if (activeStatuses.includes('caries')) badgeStatus = 'caries';
            else if (activeStatuses.includes('restored')) badgeStatus = 'restored';
            else if (activeStatuses.includes('periodontia')) badgeStatus = 'periodontia';

            if (badgeStatus === 'protese') {
              if (effectiveProteseType === 'provisorio') {
                badgeFill = 'fill-yellow-105/95 dark:fill-yellow-950/65';
                badgeStroke = 'stroke-yellow-400 dark:stroke-yellow-600';
                badgeTextClass = 'fill-yellow-700 dark:fill-yellow-300';
              } else if (effectiveProteseType === 'total') {
                badgeFill = 'fill-rose-105/95 dark:fill-rose-950/65';
                badgeStroke = 'stroke-rose-400 dark:stroke-rose-600';
                badgeTextClass = 'fill-rose-700 dark:fill-rose-300';
              } else {
                badgeFill = 'fill-indigo-55/95 dark:fill-indigo-950/40';
                badgeStroke = 'stroke-indigo-300 dark:stroke-indigo-700';
                badgeTextClass = 'fill-indigo-600 dark:fill-indigo-400';
              }
            } else if (badgeStatus === 'pino') {
              badgeFill = 'fill-amber-50 dark:fill-amber-950/40';
              badgeStroke = 'stroke-amber-400 dark:stroke-amber-600';
              badgeTextClass = 'fill-amber-700 dark:fill-amber-405';
            } else if (badgeStatus === 'endo') {
              badgeFill = 'fill-violet-50 dark:fill-violet-950/40';
              badgeStroke = 'stroke-violet-400 dark:stroke-violet-600';
              badgeTextClass = 'fill-violet-700 dark:fill-violet-400';
            } else if (badgeStatus === 'implant') {
              badgeFill = 'fill-teal-50 dark:fill-teal-950/40';
              badgeStroke = 'stroke-teal-400 dark:stroke-teal-600';
              badgeTextClass = 'fill-teal-700 dark:fill-teal-400';
            } else if (badgeStatus === 'caries' || badgeStatus === 'periodontia') {
              badgeFill = 'fill-rose-50 dark:fill-rose-950/40';
              badgeStroke = 'stroke-rose-400 dark:stroke-rose-600';
              badgeTextClass = 'fill-rose-700 dark:fill-rose-400';
            } else if (badgeStatus === 'restored') {
              badgeFill = 'fill-cyan-50 dark:fill-cyan-950/40';
              badgeStroke = 'stroke-cyan-400 dark:stroke-cyan-600';
              badgeTextClass = 'fill-cyan-700 dark:fill-cyan-400';
            } else if (badgeStatus === 'faceta' || badgeStatus === 'onlay' || badgeStatus === 'inlay') {
              badgeFill = 'fill-blue-50 dark:fill-blue-950/40';
              badgeStroke = 'stroke-blue-400 dark:stroke-blue-600';
              badgeTextClass = 'fill-blue-700 dark:fill-blue-400';
            }

            return isUpper ? (
              <g transform="translate(0, 0)">
                <rect x="11" y="86" width="18" height="11" rx="2.5" fill="none" strokeWidth="1" className={`${badgeFill} ${badgeStroke} select-none pointer-events-none`} />
                <text x="20" y="94.5" textAnchor="middle" fontSize="7.5" fontWeight="bold" className={`${badgeTextClass} select-none pointer-events-none font-sans`}>
                  {id}
                </text>
                {perioRisk?.hasDeepPocket && (
                  <g transform="translate(26, 88)" className="cursor-help">
                    <title>{`Alerta Periodontal: Bolsa de ${perioRisk.maxDepth}mm`}</title>
                    <circle cx="2" cy="2" r="2.5" fill="#EF4444" stroke="#FFFFFF" strokeWidth="0.8" className="animate-pulse" />
                  </g>
                )}
              </g>
            ) : (
              <g transform="translate(0, 0)">
                <rect x="11" y="1" width="18" height="11" rx="2.5" fill="none" strokeWidth="1" className={`${badgeFill} ${badgeStroke} select-none pointer-events-none`} />
                <text x="20" y="9.5" textAnchor="middle" fontSize="7.5" fontWeight="bold" className={`${badgeTextClass} select-none pointer-events-none font-sans`}>
                  {id}
                </text>
                {perioRisk?.hasDeepPocket && (
                  <g transform="translate(26, 3)" className="cursor-help">
                    <title>{`Alerta Periodontal: Bolsa de ${perioRisk.maxDepth}mm`}</title>
                    <circle cx="2" cy="2" r="2.5" fill="#EF4444" stroke="#FFFFFF" strokeWidth="0.8" className="animate-pulse" />
                  </g>
                )}
              </g>
            );
          })()}
        </g>
      </svg>
    </motion.g>
  );
};

const FaceSelector = ({ id, faces, status, onToggle }: { id: number; faces: Record<FaceKey, boolean>; status: ToothStatus; onToggle: (face: FaceKey) => void }) => {
  const isUpper = isUpperArch(id);
  const mapping = getToothFacesMapping(id);

  // Get color based on status and presence
  const getFaceColorClass = (face: FaceKey) => {
    if (!faces?.[face]) {
      return 'fill-zinc-50 dark:fill-zinc-800/80 hover:fill-zinc-100 dark:hover:fill-zinc-700/80 stroke-zinc-300 dark:stroke-zinc-700';
    }
    if (status === 'caries') {
      return 'fill-rose-500 hover:fill-rose-600 stroke-rose-600 dark:fill-rose-600/90 dark:stroke-rose-700';
    }
    if (status === 'restored') {
      return 'fill-cyan-500 hover:fill-cyan-600 stroke-cyan-600 dark:fill-cyan-600/90 dark:stroke-cyan-700';
    }
    return 'fill-indigo-500 hover:fill-indigo-600 stroke-indigo-600';
  };

  return (
    <div className="flex flex-col items-center justify-center p-5 bg-zinc-50 dark:bg-zinc-900/40 rounded-3xl border border-zinc-200 dark:border-zinc-800 space-y-4">
      <div className="text-center space-y-1">
        <p className="text-[10px] font-black tracking-widest text-text-secondary uppercase select-none">Faces do Dente {id}</p>
        <p className="text-[11px] text-text-secondary">Selecione as superfícies afetadas</p>
      </div>
      
      <div className="relative w-32 h-32">
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible drop-shadow-sm">
          {/* Top Face (Vestibular or Lingual) */}
          <path
            d="M 15 15 L 50 50 L 85 15 L 100 0 L 0 0 Z"
            className={`cursor-pointer transition-colors duration-200 ${getFaceColorClass(mapping.top)}`}
            onClick={() => onToggle(mapping.top)}
          />
          
          {/* Bottom Face (Palatina or Vestibular) */}
          <path
            d="M 15 85 L 50 50 L 85 85 L 100 100 L 0 100 Z"
            className={`cursor-pointer transition-colors duration-200 ${getFaceColorClass(mapping.bottom)}`}
            onClick={() => onToggle(mapping.bottom)}
          />

          {/* Left Face */}
          <path
            d="M 15 15 L 50 50 L 15 85 L 0 100 L 0 0 Z"
            className={`cursor-pointer transition-colors duration-200 ${getFaceColorClass(mapping.left)}`}
            onClick={() => onToggle(mapping.left)}
          />

          {/* Right Face */}
          <path
            d="M 85 15 L 50 50 L 85 85 L 100 100 L 100 0 Z"
            className={`cursor-pointer transition-colors duration-200 ${getFaceColorClass(mapping.right)}`}
            onClick={() => onToggle(mapping.right)}
          />

          {/* Center Face (Oclusal / Incisal) */}
          <rect
            x="32"
            y="32"
            width="36"
            height="36"
            rx="5"
            className={`cursor-pointer transition-all duration-200 ${getFaceColorClass(mapping.center)}`}
            onClick={() => onToggle(mapping.center)}
          />

          {/* Label texts overlay */}
          <text x="50" y="22" textAnchor="middle" fontSize="9" fontWeight="bold" className="fill-zinc-600 dark:fill-zinc-300 pointer-events-none select-none font-sans">
            {mapping.top}
          </text>
          <text x="50" y="85" textAnchor="middle" fontSize="9" fontWeight="bold" className="fill-zinc-600 dark:fill-zinc-300 pointer-events-none select-none font-sans">
            {mapping.bottom}
          </text>
          <text x="21" y="53" textAnchor="middle" fontSize="9" fontWeight="bold" className="fill-zinc-600 dark:fill-zinc-300 pointer-events-none select-none font-sans">
            {mapping.left}
          </text>
          <text x="79" y="53" textAnchor="middle" fontSize="9" fontWeight="bold" className="fill-zinc-600 dark:fill-zinc-300 pointer-events-none select-none font-sans">
            {mapping.right}
          </text>
          <text x="50" y="53" textAnchor="middle" fontSize="9" fontWeight="bold" className="fill-zinc-800 dark:fill-zinc-100 pointer-events-none select-none font-sans">
            {mapping.center}
          </text>
        </svg>
      </div>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10px] font-medium text-text-secondary select-none">
        <span>{mapping.top}: {getFaceName(mapping.top)}</span>
        <span>{mapping.bottom}: {getFaceName(mapping.bottom)}</span>
        <span>{mapping.left}: {getFaceName(mapping.left)}</span>
        <span>{mapping.right}: {getFaceName(mapping.right)}</span>
        <span>{mapping.center}: {getFaceName(mapping.center)}</span>
      </div>
    </div>
  );
};

export const OdontogramTab = ({ patient }: { patient: Patient }) => {
  const adultTeeth = [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
  ];

  const pediatricTeeth = [
    [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
    [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]
  ];

  const getArchTeeth = (toothId: number, mode: 'adult' | 'pediatric'): number[] => {
    const archSubset = mode === 'adult' ? adultTeeth : pediatricTeeth;
    if (archSubset[0].includes(toothId)) {
      return archSubset[0];
    } else if (archSubset[1].includes(toothId)) {
      return archSubset[1];
    }
    return [];
  };

  const [odontogramMode, setOdontogramMode] = useState<'adult' | 'pediatric'>('adult');
  const [teethState, setTeethState] = useState<Record<number, ToothState>>({});
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isHybridMode, setIsHybridMode] = useState(false);
  const { addSyncTask } = useSync();
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncFindings, setSyncFindings] = useState<ClinicalFindingItem[]>([]);

  // Compute Periodontal risk map from patient.periograms or patient.periogram
  const periodontalRiskMap = React.useMemo(() => {
    let periogramData: Record<number, any> = {};
    if (patient.periograms) {
      try {
        const hist = JSON.parse(patient.periograms);
        if (Array.isArray(hist) && hist.length > 0) {
          periogramData = hist[0].data || {};
        }
      } catch (e) {}
    } else if (patient.periogram) {
      try {
        periogramData = JSON.parse(patient.periogram);
      } catch (e) {}
    }
    return getPeriodontalRiskMap(periogramData);
  }, [patient.periograms, patient.periogram]);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 640 && isHybridMode) {
        setIsHybridMode(false);
      }
    };
    // Run once on mount
    handleResize();
    
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isHybridMode]);

  useEffect(() => {
    if (patient.odontogram) {
      try {
        setTeethState(JSON.parse(patient.odontogram));
      } catch (e) {
        console.error("Failed to parse odontogram", e);
      }
    }
  }, [patient.odontogram]);

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'files'),
      where('patientId', '==', patient.id),
      where('dentistId', '==', auth.currentUser.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FileRecord));
      setFiles(data.filter(f => f.type === 'intraoral' || f.type === 'xray'));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'files'));

    return () => unsubscribe();
  }, [patient.id]);

  const analyzeTooth = async (toothId: number) => {
    setIsAnalyzing(true);
    setAiAnalysis(null);
    
    try {
      const getToothStatusLabel = (status: string) => {
        const map: Record<string, string> = {
          healthy: 'Hígido (Saudável)',
          missing: 'Ausente',
          extracted: 'Extraído',
          implant: 'Implante Dentário',
          protese: 'Prótese',
          faceta: 'Faceta Estética',
          onlay: 'Restauração Onlay',
          inlay: 'Restauração Inlay',
          pino: 'Pino Intraradicular',
          endo: 'Tratamento Endodôntico (Canal)',
          caries: 'Lesão de Cárie Ativa',
          restored: 'Restaurado',
          periodontia: 'Comprometimento Periodontal'
        };
        return map[status] || status;
      };

      const tooth = teethState[toothId];
      let toothContext = `Mapeamento FDI do Dente ${toothId}:\n`;
      if (tooth) {
        const activeConds = tooth.statuses && tooth.statuses.length > 0 ? tooth.statuses : [tooth.status || 'healthy'];
        toothContext += `- Condições Clínicas Mapeadas: ${activeConds.map(getToothStatusLabel).join(', ')}\n`;
        
        if (tooth.faces) {
          const activeFaces = Object.entries(tooth.faces)
            .filter(([_, active]) => active)
            .map(([face]) => face);
          if (activeFaces.length > 0) {
            toothContext += `- Faces Dentárias Afetadas: ${activeFaces.join(', ')}\n`;
          }
        }
        
        if (tooth.notes) {
          toothContext += `- Anotações do Dentista: "${tooth.notes}"\n`;
        }
      } else {
        toothContext += `- Dente hígido ou sem alterações mapeadas no prontuário.\n`;
      }

      const prompt = `Como assistente odontológico clínico de alta competência, analise os achados do Dente FDI ${toothId} para o paciente ${patient.name}:\n\n${toothContext}\nForneça uma análise de diagnóstico hipotético preliminar, considerações de prognóstico para a saúde bucal geral e sugestões de conduta clínica apropriada para o dentista. Seja direto, estruturado e use tom acadêmico profissional.`;

      const text = await generateContent(
        'gemini-2.5-flash',
        [{ role: 'user', parts: [{ text: prompt }] }],
        {
          systemInstruction: "Você é um co-piloto odontológico avançado. Auxilie o dentista na elaboração de planejamentos clínicos baseando-se nos dados do odontograma."
        }
      );
      
      setAiAnalysis(`*(Análise IA)*\n\n${text}`);
    } catch (error) {
      console.error('AI analysis error', error);
      setAiAnalysis('Erro ao realizar a análise clínica.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Analysis is now triggered manually by the user
  useEffect(() => {
    if (selectedTooth) {
      setAiAnalysis(null);
    }
  }, [selectedTooth]);

  const teethStateRef = useRef(teethState);
  const initialTeethStateRef = useRef(patient.odontogram || '');

  useEffect(() => {
    teethStateRef.current = teethState;
  }, [teethState]);

  useEffect(() => {
    return () => {
      const currentStateStr = JSON.stringify(teethStateRef.current);
      if (initialTeethStateRef.current !== currentStateStr) {
        handleSave(true, teethStateRef.current);
      }
    };
  }, []);

  const handleSave = (silent = false, customTeethState?: Record<number, ToothState>) => {
    const dataToSave = customTeethState || teethState;
    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      odontogram: JSON.stringify(dataToSave),
      updatedAt: new Date().toISOString()
    }).then(() => {
      if (!silent) {
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 3000);
      }
    }).catch(error => {
      if (!silent) handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    });
    
    addSyncTask(savePromise);
    initialTeethStateRef.current = JSON.stringify(dataToSave);
  };

  const handleToothClick = (id: number) => {
    setSelectedTooth(id);
    if (!teethState[id]) {
      setTeethState(prev => ({ ...prev, [id]: { id, status: 'healthy', notes: '' } }));
    }
  };

  const toggleToothStatus = (targetStatus: ToothStatus) => {
    if (selectedTooth) {
      setTeethState(prev => {
        const current = prev[selectedTooth] || { id: selectedTooth, status: 'healthy', notes: '' };
        let currentStatuses = current.statuses && current.statuses.length > 0
          ? [...current.statuses]
          : [current.status || 'healthy'];

        const exclusiveStatuses: ToothStatus[] = ['healthy', 'missing', 'extracted'];

        if (exclusiveStatuses.includes(targetStatus)) {
          // Exclusive condition replaces everything
          currentStatuses = [targetStatus];
        } else {
          // Remove exclusive conditions if adding diagnostic additions
          currentStatuses = currentStatuses.filter(s => !exclusiveStatuses.includes(s));

          if (currentStatuses.includes(targetStatus)) {
            // Toggle off
            currentStatuses = currentStatuses.filter(s => s !== targetStatus);
            if (currentStatuses.length === 0) {
              currentStatuses = ['healthy'];
            }
          } else {
            // Toggle on
            currentStatuses.push(targetStatus);
          }
        }

        // Determine primary status from current list (for backward compatibility)
        const priorityOrder: ToothStatus[] = [
          'missing', 'extracted', 'implant', 'protese', 'faceta', 'onlay', 'inlay', 'pino', 'endo', 'caries', 'restored', 'periodontia'
        ];
        let primaryStatus: ToothStatus = 'healthy';
        for (const cond of priorityOrder) {
          if (currentStatuses.includes(cond)) {
            primaryStatus = cond;
            break;
          }
        }

        const nextState = { ...prev };
        const wasTotal = current.status === 'protese' && current.proteseType === 'total';
        const isTotalNow = primaryStatus === 'protese' && current.proteseType === 'total';

        if (wasTotal && !isTotalNow) {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          arch.forEach(toothId => {
            if (nextState[toothId]?.proteseType === 'total') {
              nextState[toothId] = {
                id: toothId,
                status: 'healthy',
                statuses: ['healthy'],
                notes: nextState[toothId]?.notes || '',
                faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                linkedTeeth: []
              };
            }
          });
        }

        nextState[selectedTooth] = {
          ...current,
          status: primaryStatus,
          statuses: currentStatuses,
          faces: current.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
        };

        return nextState;
      });
    }
  };

  const updateToothStatus = (status: ToothStatus) => {
    if (selectedTooth) {
      setTeethState(prev => {
        const wasTotal = prev[selectedTooth]?.status === 'protese' && prev[selectedTooth]?.proteseType === 'total';
        const nextState = { ...prev };

        if (wasTotal && status !== 'protese') {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          arch.forEach(toothId => {
            if (nextState[toothId]?.proteseType === 'total') {
              nextState[toothId] = {
                id: toothId,
                status: 'healthy',
                statuses: ['healthy'],
                notes: nextState[toothId]?.notes || '',
                faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                linkedTeeth: []
              };
            }
          });
        }

        const exclusiveStatuses: ToothStatus[] = ['healthy', 'missing', 'extracted'];
        let nextStatuses: ToothStatus[] = [];
        
        if (exclusiveStatuses.includes(status)) {
          nextStatuses = [status];
        } else {
          const currentStatuses = prev[selectedTooth]?.statuses || [prev[selectedTooth]?.status || 'healthy'];
          nextStatuses = currentStatuses.filter(s => !exclusiveStatuses.includes(s));
          if (!nextStatuses.includes(status)) {
            nextStatuses.push(status);
          }
        }

        nextState[selectedTooth] = { 
          ...nextState[selectedTooth], 
          status,
          statuses: nextStatuses,
          faces: nextState[selectedTooth]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
        };
        return nextState;
      });
    }
  };

  const updateToothProteseType = (proteseType: 'provisorio' | 'coroa_unitaria' | 'ponte' | 'ppr' | 'total' | 'sobre_implante') => {
    if (selectedTooth) {
      setTeethState(prev => {
        if (proteseType === 'total') {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          const nextState = { ...prev };
          arch.forEach((toothId, idx) => {
            const linkedTeeth = idx < arch.length - 1 ? [arch[idx + 1]] : [];
            nextState[toothId] = {
              id: toothId,
              status: 'protese',
              proteseType: 'total',
              linkedTeeth,
              notes: prev[toothId]?.notes || '',
              faces: prev[toothId]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
            };
          });
          return nextState;
        } else {
          const wasTotal = prev[selectedTooth]?.proteseType === 'total';
          const nextState = { ...prev };

          if (wasTotal) {
            const arch = getArchTeeth(selectedTooth, odontogramMode);
            arch.forEach(toothId => {
              if (nextState[toothId]?.proteseType === 'total') {
                nextState[toothId] = {
                  id: toothId,
                  status: 'healthy',
                  notes: nextState[toothId]?.notes || '',
                  faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                  linkedTeeth: []
                };
              }
            });
          }

          nextState[selectedTooth] = {
            ...prev[selectedTooth],
            status: 'protese',
            proteseType,
            linkedTeeth: prev[selectedTooth]?.linkedTeeth || []
          };
          return nextState;
        }
      });
    }
  };

  const toggleLinkTooth = (targetId: number) => {
    if (selectedTooth) {
      if (isUpperArch(selectedTooth) !== isUpperArch(targetId)) return; // Guarantee only teeth on the same arch can be linked
      setTeethState(prev => {
        const current = prev[selectedTooth] || { id: selectedTooth, status: 'protese', notes: '', faces: { V: false, M: false, D: false, O: false, P: false, L: false }, linkedTeeth: [] };
        const linked = current.linkedTeeth || [];
        const isLinked = linked.includes(targetId);
        
        const newLinked = isLinked 
          ? linked.filter(t => t !== targetId)
          : [...linked, targetId];
          
        return {
          ...prev,
          [selectedTooth]: {
            ...current,
            linkedTeeth: newLinked
          }
        };
      });
    }
  };

  const toggleFace = (face: FaceKey) => {
    if (selectedTooth) {
      setTeethState(prev => {
        const current = prev[selectedTooth] || { id: selectedTooth, status: 'healthy', notes: '', faces: { V: false, M: false, D: false, O: false, P: false, L: false } };
        const faces = current.faces || { V: false, M: false, D: false, O: false, P: false, L: false };
        return {
          ...prev,
          [selectedTooth]: {
            ...current,
            faces: {
              ...faces,
              [face]: !faces[face]
            }
          }
        };
      });
    }
  };

  const updateToothNotes = (notes: string) => {
    if (selectedTooth) {
      setTeethState(prev => ({
        ...prev,
        [selectedTooth]: { ...prev[selectedTooth], notes }
      }));
    }
  };

  const copyAnalysisToNotes = () => {
    if (aiAnalysis && selectedTooth) {
      const currentNotes = teethState[selectedTooth]?.notes || '';
      const newNotes = currentNotes 
        ? `${currentNotes}\n\n---\nSugestão IA:\n${aiAnalysis}`
        : `Sugestão IA:\n${aiAnalysis}`;
      updateToothNotes(newNotes);
    }
  };

  const renderArch = (teeth: number[][]) => {
    const isAdult = teeth[0].length > 10;
    const spacing = isAdult ? 46 : 60;
    const archWidth = (teeth[0].length - 1) * spacing;
    const offset = (800 - archWidth) / 2 - 20; // -20 because ToothIcon starts at x=5

    const getToothCoords = (toothId: number) => {
      let row = -1;
      let index = -1;
      if (teeth[0].includes(toothId)) {
        row = 0;
        index = teeth[0].indexOf(toothId);
      } else if (teeth[1].includes(toothId)) {
        row = 1;
        index = teeth[1].indexOf(toothId);
      }

      if (row === -1 || index === -1) return null;
      const x = offset + index * spacing + 22; // half of icon width
      const y = row === 0 ? 18 + 50 : 140 + 50; // center of icon height
      return { x, y };
    };

    return (
      <svg viewBox="0 0 800 270" className="w-full h-auto max-w-4xl mx-auto drop-shadow-sm overflow-visible">
        {/* Modern Clinical Gradients */}
        <defs>
          <linearGradient id="root-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#EAD3AB" />
            <stop offset="40%" stopColor="#D9BB8A" />
            <stop offset="100%" stopColor="#Bfa16f" />
          </linearGradient>
          <linearGradient id="crown-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="25%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#E2E8F0" />
          </linearGradient>
          <linearGradient id="caries-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="100%" stopColor="#991B1B" />
          </linearGradient>
          <linearGradient id="restored-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#0891B2" />
          </linearGradient>
          <linearGradient id="implant-screw" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#94A3B8" />
            <stop offset="45%" stopColor="#CBD5E1" />
            <stop offset="75%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="porcelain-crown-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="20%" stopColor="#F1F5F9" />
            <stop offset="80%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>
          <linearGradient id="faceta-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="50%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id="onlay-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#A5B4FC" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
          <linearGradient id="inlay-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#C084FC" />
            <stop offset="100%" stopColor="#7E22CE" />
          </linearGradient>
          <linearGradient id="pino-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#D97706" />
            <stop offset="45%" stopColor="#F59E0B" />
            <stop offset="75%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#92400E" />
          </linearGradient>
        </defs>

        {/* Center Guide Lines (Vertical Midline and Horizontal Arch Separator) */}
        <line x1="400" y1="10" x2="400" y2="260" stroke="currentColor" strokeWidth="1.2" strokeDasharray="5 5" className="text-zinc-300 dark:text-zinc-800" />
        <line x1="20" y1="132" x2="780" y2="132" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="text-zinc-200 dark:text-zinc-800" />

        {/* Prosthetic Connections (Bridges, PPR, Dentures, etc.) */}
        <g>
          {/* Complete Dentures (Total) drawn first, continuously for the entire active arch if set */}
          {(() => {
            const hasUpperTotal = teeth[0].some(id => {
              const state = teethState[id];
              if (!state) return false;
              const hasProteseInStatuses = (state.statuses && state.statuses.length > 0 ? state.statuses : [state.status]).includes('protese');
              return hasProteseInStatuses && state.proteseType === 'total';
            });
            const hasLowerTotal = teeth[1].some(id => {
              const state = teethState[id];
              if (!state) return false;
              const hasProteseInStatuses = (state.statuses && state.statuses.length > 0 ? state.statuses : [state.status]).includes('protese');
              return hasProteseInStatuses && state.proteseType === 'total';
            });
            
            const elements = [];
            
            if (hasUpperTotal) {
              const startCoords = getToothCoords(teeth[0][0]);
              const endCoords = getToothCoords(teeth[0][teeth[0].length - 1]);
              if (startCoords && endCoords) {
                const baseDentureY = 63;
                const borderDentureY = 57;
                elements.push(
                  <g key="upper-total-denture">
                    <path
                      d={`M ${startCoords.x} ${baseDentureY} L ${endCoords.x} ${baseDentureY}`}
                      fill="none"
                      stroke="#FDA4AF"
                      strokeWidth="11"
                      strokeLinecap="round"
                      opacity="0.65"
                    />
                    <path
                      d={`M ${startCoords.x} ${borderDentureY} L ${endCoords.x} ${borderDentureY}`}
                      fill="none"
                      stroke="#F43F5E"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      opacity="0.35"
                    />
                  </g>
                );
              }
            }
            
            if (hasLowerTotal) {
              const startCoords = getToothCoords(teeth[1][0]);
              const endCoords = getToothCoords(teeth[1][teeth[1].length - 1]);
              if (startCoords && endCoords) {
                const baseDentureY = 195;
                const borderDentureY = 201;
                elements.push(
                  <g key="lower-total-denture">
                    <path
                      d={`M ${startCoords.x} ${baseDentureY} L ${endCoords.x} ${baseDentureY}`}
                      fill="none"
                      stroke="#FDA4AF"
                      strokeWidth="11"
                      strokeLinecap="round"
                      opacity="0.65"
                    />
                    <path
                      d={`M ${startCoords.x} ${borderDentureY} L ${endCoords.x} ${borderDentureY}`}
                      fill="none"
                      stroke="#F43F5E"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      opacity="0.35"
                    />
                  </g>
                );
              }
            }
            
            return elements;
          })()}

          {Object.entries(teethState).map(([idStr, state]) => {
            const id = parseInt(idStr);
            if (state.status !== 'protese' || !state.linkedTeeth || state.linkedTeeth.length === 0) return null;
            
            const startCoords = getToothCoords(id);
            if (!startCoords) return null;

            return state.linkedTeeth.map(targetId => {
              const hasBidirectional = teethState[targetId]?.linkedTeeth?.includes(id);
              if (hasBidirectional && id >= targetId) return null; // draw only once per bidirectional pair
              
              const endCoords = getToothCoords(targetId);
              if (!endCoords) return null;

              const { proteseType } = state;
              
              if (proteseType === 'provisorio') {
                return (
                  <g key={`${id}-${targetId}`} className="opacity-80">
                    <path
                      d={`M ${startCoords.x} ${startCoords.y} Q ${(startCoords.x + endCoords.x) / 2} ${startCoords.y - 12} ${endCoords.x} ${endCoords.y}`}
                      fill="none"
                      stroke="#EAB308"
                      strokeWidth="3.5"
                      strokeDasharray="4 3"
                      strokeLinecap="round"
                    />
                  </g>
                );
              }

              if (proteseType === 'ponte' || proteseType === 'coroa_unitaria') {
                return (
                  <g key={`${id}-${targetId}`}>
                    <path
                      d={`M ${startCoords.x} ${startCoords.y} Q ${(startCoords.x + endCoords.x) / 2} ${startCoords.y - 8} ${endCoords.x} ${endCoords.y}`}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="7"
                      strokeLinecap="round"
                    />
                    <path
                      d={`M ${startCoords.x} ${startCoords.y} Q ${(startCoords.x + endCoords.x) / 2} ${startCoords.y - 8} ${endCoords.x} ${endCoords.y}`}
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </g>
                );
              }

              if (proteseType === 'ppr') {
                const isUpper = (id >= 11 && id <= 28) || (id >= 51 && id <= 65);
                const controlY = isUpper ? startCoords.y - 18 : startCoords.y + 18;
                return (
                  <g key={`${id}-${targetId}`} className="opacity-90">
                    <path
                      d={`M ${startCoords.x} ${startCoords.y} Q ${(startCoords.x + endCoords.x) / 2} ${controlY} ${endCoords.x} ${endCoords.y}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    {/* retention clasps */}
                    <path
                      d={`M ${startCoords.x - 7} ${startCoords.y - 3} Q ${startCoords.x} ${startCoords.y + 8} ${startCoords.x + 7} ${startCoords.y - 3}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                    />
                    <path
                      d={`M ${endCoords.x - 7} ${endCoords.y - 3} Q ${endCoords.x} ${endCoords.y + 8} ${endCoords.x + 7} ${endCoords.y - 3}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                    />
                  </g>
                );
              }

              if (proteseType === 'total') {
                return null; // Drawn continuously at parent level above
              }

              if (proteseType === 'sobre_implante') {
                const isUpper = (id >= 11 && id <= 28) || (id >= 51 && id <= 65);
                const barY = isUpper ? 63 : 195;
                return (
                  <g key={`${id}-${targetId}`}>
                    <path
                      d={`M ${startCoords.x} ${barY} L ${endCoords.x} ${barY}`}
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    <path
                      d={`M ${startCoords.x} ${barY} L ${endCoords.x} ${barY}`}
                      fill="none"
                      stroke="#334155"
                      strokeWidth="1"
                      strokeLinecap="round"
                    />
                    <circle cx={startCoords.x} cy={barY} r="2.5" fill="#EAB308" stroke="#CA8A04" strokeWidth="0.5" />
                    <circle cx={endCoords.x} cy={barY} r="2.5" fill="#EAB308" stroke="#CA8A04" strokeWidth="0.5" />
                  </g>
                );
              }

              return null;
            });
          })}
        </g>

        {/* Prosthetic ID Label Connections (Removed per user request) */}


        {/* Upper Arch */}
        <g transform={`translate(${offset}, 18)`}>
          {teeth[0].map((id, index) => {
            const state = teethState[id] || { id, status: 'healthy', notes: '' };
            let effectiveStatuses = state.statuses && state.statuses.length > 0 ? [...state.statuses] : [state.status];
            let effectiveStatus = state.status;
            let effectiveProteseType = state.proteseType;
            let isLinkedByProtese = false;

            const hasProteseInStatuses = effectiveStatuses.includes('protese');
            if (!hasProteseInStatuses) {
              const linkingTooth = Object.values(teethState).find(t => {
                const tStatuses = t.statuses && t.statuses.length > 0 ? t.statuses : [t.status];
                return tStatuses.includes('protese') && t.linkedTeeth?.includes(id);
              });
              if (linkingTooth) {
                effectiveStatus = 'protese';
                effectiveProteseType = linkingTooth.proteseType;
                isLinkedByProtese = true;
                if (!effectiveStatuses.includes('protese')) {
                  effectiveStatuses.push('protese');
                }
              }
            }

            return (
              <g key={id} transform={`translate(${index * spacing}, 0)`}>
                <ToothIcon
                  id={id}
                  status={effectiveStatus}
                  statuses={effectiveStatuses}
                  faces={state.faces}
                  isSelected={selectedTooth === id}
                  proteseType={effectiveProteseType}
                  isLinkedByProtese={isLinkedByProtese}
                  perioRisk={periodontalRiskMap[id]}
                  onClick={() => handleToothClick(id)}
                />
              </g>
            );
          })}
        </g>
        <text x="400" y="12" textAnchor="middle" className="fill-zinc-400 dark:fill-zinc-500 text-[10px] uppercase tracking-[0.2em] font-black opacity-70 font-sans">Arcada Superior</text>

        {/* Lower Arch */}
        <g transform={`translate(${offset}, 140)`}>
          {teeth[1].map((id, index) => {
            const state = teethState[id] || { id, status: 'healthy', notes: '' };
            let effectiveStatuses = state.statuses && state.statuses.length > 0 ? [...state.statuses] : [state.status];
            let effectiveStatus = state.status;
            let effectiveProteseType = state.proteseType;
            let isLinkedByProtese = false;

            const hasProteseInStatuses = effectiveStatuses.includes('protese');
            if (!hasProteseInStatuses) {
              const linkingTooth = Object.values(teethState).find(t => {
                const tStatuses = t.statuses && t.statuses.length > 0 ? t.statuses : [t.status];
                return tStatuses.includes('protese') && t.linkedTeeth?.includes(id);
              });
              if (linkingTooth) {
                effectiveStatus = 'protese';
                effectiveProteseType = linkingTooth.proteseType;
                isLinkedByProtese = true;
                if (!effectiveStatuses.includes('protese')) {
                  effectiveStatuses.push('protese');
                }
              }
            }

            return (
              <g key={id} transform={`translate(${index * spacing}, 0)`}>
                <ToothIcon
                  id={id}
                  status={effectiveStatus}
                  statuses={effectiveStatuses}
                  faces={state.faces}
                  isSelected={selectedTooth === id}
                  proteseType={effectiveProteseType}
                  isLinkedByProtese={isLinkedByProtese}
                  perioRisk={periodontalRiskMap[id]}
                  onClick={() => handleToothClick(id)}
                />
              </g>
            );
          })}
        </g>
        <text x="400" y="262" textAnchor="middle" className="fill-zinc-400 dark:fill-zinc-500 text-[10px] uppercase tracking-[0.2em] font-black opacity-70 font-sans">Arcada Inferior</text>
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-surface p-4 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/30 rounded-xl flex items-center justify-center">
            <Activity className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary">Odontograma Interativo</h2>
            <p className="text-xs text-text-secondary">Selecione os dentes para registrar condições.</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="flex bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl flex-1 sm:flex-none">
            <button
              onClick={() => setOdontogramMode('adult')}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${odontogramMode === 'adult' ? 'bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
            >
              ADULTO
            </button>
            <button
              onClick={() => setOdontogramMode('pediatric')}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${odontogramMode === 'pediatric' ? 'bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
            >
              INFANTIL
            </button>
          </div>
          
          <button 
            type="button"
            onClick={() => {
              const findings = extractFindingsFromOdontogram(JSON.stringify(teethState));
              setSyncFindings(findings);
              setIsSyncModalOpen(true);
            }}
            className="flex items-center justify-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 px-4 py-2.5 rounded-xl transition-all shadow-xs text-sm font-bold cursor-pointer"
            title="Gerar procedimentos no Plano de Tratamento e registrar na Evolução Clínica"
          >
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">Integrar à Ficha</span>
          </button>

          <button 
            onClick={() => handleSave()}
            className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-5 py-2.5 rounded-xl hover:bg-indigo-700 disabled:opacity-50 transition-all shadow-sm shadow-indigo-200 dark:shadow-none text-sm font-bold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span className="hidden sm:inline">Salvar</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {showSuccess && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-4 py-3 rounded-2xl border border-emerald-100 dark:border-emerald-500/20 text-sm font-medium"
          >
            <CheckCircle2 className="w-4 h-4" />
            Alterações salvas com sucesso no prontuário!
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        <div className="xl:col-span-3 bg-surface p-6 sm:p-10 rounded-[2.5rem] border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-x-auto">
          <div className="min-w-[700px] lg:min-w-0">
            {odontogramMode === 'adult' ? renderArch(adultTeeth) : renderArch(pediatricTeeth)}
          </div>
          
          <div className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-4 border-t border-zinc-100 dark:border-zinc-800 pt-8">
            {Object.entries(statusConfig).map(([key, config]) => (
              <div key={key} className="flex items-center gap-2.5 group cursor-default">
                <div className={`w-4 h-4 rounded-full ${config.bg} border border-zinc-200 dark:border-zinc-700 shadow-sm group-hover:scale-110 transition-transform`} />
                <span className="text-[11px] font-bold text-text-secondary uppercase tracking-wider">{config.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-1">
          <AnimatePresence mode="wait">
            {selectedTooth ? (
              <motion.div
                key={selectedTooth}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm h-full flex flex-col"
              >
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-2xl font-bold text-text-primary">Dente {selectedTooth}</h3>
                    <p className="text-sm text-text-secondary">
                      {selectedTooth <= 28 && selectedTooth >= 11 ? 'Arcada Superior' : 'Arcada Inferior'}
                    </p>
                  </div>
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${statusConfig[teethState[selectedTooth]?.status || 'healthy'].bg}`}>
                    <span className="text-white font-bold">{selectedTooth}</span>
                  </div>
                </div>

                <div className="space-y-6 flex-1">
                  <div>
                    <label className="block text-sm font-semibold text-text-primary mb-3">Status Clínico Principal</label>
                    <select
                      value={teethState[selectedTooth]?.status || 'healthy'}
                      onChange={(e) => updateToothStatus(e.target.value as ToothStatus)}
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-3 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                    >
                      {(Object.keys(statusConfig) as ToothStatus[]).map(status => (
                        <option key={status} value={status}>
                          {statusConfig[status].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Co-existing statuses selections */}
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-bold text-text-secondary uppercase tracking-widest mb-3">
                      <span>Condições Coexistentes</span>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal normal-case italic">(Selecione múltiplas)</span>
                    </label>
                    <div className="flex flex-wrap gap-2 p-3 bg-zinc-50 dark:bg-zinc-850/60 rounded-2xl border border-zinc-200/60 dark:border-zinc-800/80">
                      {(Object.keys(statusConfig) as ToothStatus[]).map(statusKey => {
                        const isSelectedStatus = (teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status || 'healthy']).includes(statusKey);
                        const config = statusConfig[statusKey];
                        
                        return (
                          <button
                            key={statusKey}
                            type="button"
                            onClick={() => toggleToothStatus(statusKey)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all border cursor-pointer ${
                              isSelectedStatus
                                ? `${config.bg} text-white ${config.border} shadow-sm scale-102`
                                : 'bg-white dark:bg-zinc-805 text-text-secondary border-zinc-200 dark:border-zinc-700/60 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isSelectedStatus ? 'bg-white' : config.bg || 'bg-zinc-300'}`} />
                            {config.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Prosthesis Type and Linking controls */}
                  {(teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('protese') && (
                    <div className="space-y-4 p-4 bg-zinc-50 dark:bg-zinc-900/40 rounded-3xl border border-zinc-200 dark:border-zinc-800">
                      <div>
                        <label className="block text-xs font-black tracking-wider text-text-secondary uppercase mb-2">Tipo de Prótese</label>
                        <select
                          value={teethState[selectedTooth]?.proteseType || 'coroa_unitaria'}
                          onChange={(e) => updateToothProteseType(e.target.value as any)}
                          className="w-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                          <option value="provisorio">Provisório</option>
                          <option value="coroa_unitaria">Coroa Unitária Definitiva</option>
                          <option value="ponte">Ponte de Múltiplos Elementos</option>
                          <option value="ppr">Prótese Parcial Removível (PPR)</option>
                          <option value="total">Prótese Total (Dentadura)</option>
                          <option value="sobre_implante">Prótese Sobre Implante</option>
                        </select>
                      </div>

                      {/* Linking Teeth Grid */}
                      {['provisorio', 'ponte', 'ppr', 'sobre_implante'].includes(teethState[selectedTooth]?.proteseType || '') && (
                        <div className="space-y-2">
                          <label className="block text-[10px] font-black tracking-widest text-text-secondary uppercase">Linkar com Outros Dentes</label>
                          <p className="text-[10px] text-text-secondary">Selecione os dentes para criar a conexão da prótese:</p>
                          
                          <div className="max-h-36 overflow-y-auto border border-zinc-200 dark:border-zinc-700/85 rounded-xl p-2 bg-white dark:bg-zinc-800 text-xs">
                            <div className="grid grid-cols-6 gap-1">
                              {(odontogramMode === 'adult' 
                                ? [...adultTeeth[0], ...adultTeeth[1]].sort() 
                                : [...pediatricTeeth[0], ...pediatricTeeth[1]].sort()
                              ).filter(tId => isUpperArch(tId) === isUpperArch(selectedTooth))
                              .map(tId => {
                                if (tId === selectedTooth) return null;
                                const isLinked = (teethState[selectedTooth]?.linkedTeeth || []).includes(tId);
                                return (
                                  <button
                                    key={tId}
                                    type="button"
                                    onClick={() => toggleLinkTooth(tId)}
                                    className={`py-1 rounded-md text-[10px] font-bold transition-all border ${isLinked ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' : 'bg-zinc-50 dark:bg-zinc-850 hover:bg-zinc-100 dark:hover:bg-zinc-750 text-text-primary border-zinc-200 dark:border-zinc-700'}`}
                                  >
                                    {tId}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {teethState[selectedTooth]?.proteseType === 'total' && (
                        <div className="space-y-1 p-3 bg-indigo-50/70 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900/30 rounded-2xl text-[11px]">
                          <p className="font-bold font-sans">Prótese Total (Dentadura)</p>
                          <p className="opacity-90 font-sans leading-relaxed">No caso de dentadura, o maxilar inteiro (superior ou inferior) é substituído. O sistema conecta e sinaliza todos os dentes dessa arcada automaticamente.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Select affected Tooth Faces if Caries or Restored is in statuses list */}
                  {(((teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('caries')) || 
                    ((teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('restored'))) && (
                    <FaceSelector
                      id={selectedTooth}
                      status={
                        (teethState[selectedTooth]?.statuses || []).includes('caries') 
                          ? 'caries' 
                          : 'restored'
                      }
                      faces={teethState[selectedTooth]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }}
                      onToggle={toggleFace}
                    />
                  )}

                  <div>
                    <label className="block text-sm font-semibold text-text-primary mb-2">Observações do Dente</label>
                    <textarea
                      value={teethState[selectedTooth]?.notes || ''}
                      onChange={(e) => updateToothNotes(e.target.value)}
                      placeholder="Descreva o estado, tratamentos realizados ou planejados para este dente..."
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-2xl p-4 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 resize-none h-40 transition-all"
                    />
                  </div>
                  
                  {/* AI Analysis Section */}
                  <div className="flex flex-col gap-3 mt-2">
                    <div className="flex items-center justify-between px-2 py-1">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100 dark:shadow-none">
                          <Sparkles className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="font-bold text-sm text-text-primary tracking-tight">Análise Inteligente</h4>
                          <p className="text-[10px] text-text-secondary font-medium uppercase tracking-wider">Powered by Gemma 4 E2B (Local)</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {aiAnalysis && !isAnalyzing && (
                          <button
                            onClick={copyAnalysisToNotes}
                            className="flex items-center gap-2 px-3.5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all active:scale-95 shadow-sm"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Aplicar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="bg-gradient-to-br from-zinc-50 to-white dark:from-zinc-900/50 dark:to-zinc-900/30 rounded-3xl border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-inner">
                      <div className="p-5">
                        {isAnalyzing ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-4">
                            <div className="relative">
                              <div className="absolute inset-0 bg-indigo-500/20 blur-xl rounded-full animate-pulse" />
                              <Loader2 className="w-10 h-10 animate-spin text-indigo-600 dark:text-indigo-400 relative z-10" />
                              <Sparkles className="w-4 h-4 text-indigo-400 absolute -top-1 -right-1 animate-bounce" />
                            </div>
                            <div className="space-y-1">
                              <p className="text-xs font-black text-text-primary uppercase tracking-[0.2em]">Processando</p>
                              <p className="text-[10px] text-text-secondary font-medium">Analisando padrões clínicos...</p>
                            </div>
                          </div>
                        ) : aiAnalysis ? (
                          <div className="prose dark:prose-invert prose-sm max-w-none prose-p:leading-relaxed prose-p:text-zinc-600 dark:prose-p:text-zinc-400 prose-strong:text-indigo-600 dark:prose-strong:text-indigo-400 prose-headings:text-text-primary prose-headings:font-bold">
                            <Markdown>{aiAnalysis}</Markdown>
                          </div>
                        ) : files.length > 0 ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-5">
                            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                              <BrainCircuit className="w-8 h-8" />
                            </div>
                            <div className="space-y-4">
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-text-primary">Pronto para Analisar</p>
                                <p className="text-[10px] text-text-secondary font-medium uppercase tracking-wider">Imagens detectadas no prontuário</p>
                              </div>
                              <button
                                onClick={() => selectedTooth && analyzeTooth(selectedTooth)}
                                className="flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-md shadow-indigo-100 dark:shadow-none active:scale-95"
                              >
                                <Sparkles className="w-4 h-4" />
                                Iniciar Análise
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-3 opacity-60">
                            <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400">
                              <ImageIcon className="w-6 h-6" />
                            </div>
                            <p className="text-[10px] font-black text-zinc-500 uppercase tracking-[0.2em]">Sem imagens para análise</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                
                <div className="mt-6 pt-6 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-start gap-3 p-3 bg-amber-50 dark:bg-amber-500/5 rounded-2xl border border-amber-100 dark:border-amber-500/10">
                    <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-800 dark:text-amber-400 leading-relaxed">
                      Lembre-se de salvar as alterações para atualizar o prontuário permanente do paciente.
                    </p>
                  </div>
                </div>
              </motion.div>
            ) : (
              <div className="bg-surface rounded-3xl border-2 border-dashed border-zinc-200 dark:border-zinc-800 p-12 h-full flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 bg-surface rounded-2xl shadow-sm flex items-center justify-center mb-4">
                  <Info className="w-8 h-8 text-zinc-400" />
                </div>
                <h4 className="text-lg font-semibold text-text-primary mb-2">Selecione um Dente</h4>
                <p className="text-sm text-text-secondary max-w-[200px]">
                  Clique em qualquer dente no odontograma para visualizar detalhes ou editar o status.
                </p>
                <div className="mt-8 flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  <span>Aguardando seleção</span>
                  <motion.div
                    animate={{ x: [0, 5, 0] }}
                    transition={{ repeat: Infinity, duration: 1.5 }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </motion.div>
                </div>
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Modal de Integração Clínica (Plano de Tratamento + Evolução) */}
      <ClinicalSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        patient={patient}
        findings={syncFindings}
        sourceTitle="Odontograma"
        onSuccess={() => {
          setShowSuccess(true);
          setTimeout(() => setShowSuccess(false), 3000);
        }}
      />
    </div>
  );
};
