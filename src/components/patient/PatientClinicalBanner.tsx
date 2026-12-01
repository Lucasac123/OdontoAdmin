import React, { useState } from 'react';
import { Patient } from '../../types';
import {
  AlertTriangle,
  ShieldAlert,
  Heart,
  Activity,
  Baby,
  Ban,
  Phone,
  Stethoscope,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { extractPatientAllergies } from '../../services/protocolSearchService';

interface PatientClinicalBannerProps {
  patient: Patient;
  onNavigateTab?: (tabId: string) => void;
}

export const PatientClinicalBanner: React.FC<PatientClinicalBannerProps> = ({
  patient,
  onNavigateTab,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  let anamnesisData: any = {};
  if (patient.anamnesis) {
    try {
      anamnesisData = JSON.parse(patient.anamnesis);
    } catch {
      anamnesisData = {};
    }
  }

  const calculateAge = (dobString?: string) => {
    if (!dobString) return null;
    const dob = new Date(dobString);
    if (isNaN(dob.getTime())) return null;
    const diffMs = Date.now() - dob.getTime();
    const ageDt = new Date(diffMs);
    return Math.abs(ageDt.getUTCFullYear() - 1970);
  };

  const age = calculateAge(patient.dob);

  const calculateAsa = (): { score: string; label: string; color: string; desc: string } => {
    if (patient.asaScore) {
      if (patient.asaScore === 'ASA I')
        return {
          score: 'ASA I',
          label: 'Saudável',
          color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
          desc: 'Paciente saudável normal sem distúrbio sistêmico',
        };
      if (patient.asaScore === 'ASA II')
        return {
          score: 'ASA II',
          label: 'Risco Leve',
          color: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25',
          desc: 'Doença sistêmica leve controlada',
        };
      if (patient.asaScore === 'ASA III')
        return {
          score: 'ASA III',
          label: 'Risco Moderado-Alto',
          color: 'bg-orange-500/10 text-orange-800 dark:text-orange-300 border-orange-500/25',
          desc: 'Doença sistêmica grave que limita a atividade',
        };
      return {
        score: 'ASA IV',
        label: 'Alto Risco',
        color: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
        desc: 'Ameaça constante à vida',
      };
    }

    if (anamnesisData.cardiacIssues || anamnesisData.bleedingDisorders) {
      return {
        score: 'ASA III',
        label: 'Risco Moderado',
        color: 'bg-orange-500/10 text-orange-800 dark:text-orange-300 border-orange-500/25',
        desc: 'Cardiopatia ou alteração de coagulação',
      };
    }
    if (
      anamnesisData.hypertension ||
      anamnesisData.diabetes ||
      anamnesisData.asthma ||
      anamnesisData.pregnancy ||
      anamnesisData.smoker
    ) {
      return {
        score: 'ASA II',
        label: 'Risco Leve',
        color: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25',
        desc: 'Condição crônica ou gestação',
      };
    }
    return {
      score: 'ASA I',
      label: 'Hígido',
      color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
      desc: 'Sem alterações sistêmicas relatadas',
    };
  };

  const asa = calculateAsa();

  const criticalAlerts: { label: string; type: 'danger' | 'warning' | 'info'; icon: any }[] = [];

  const rawAllergies = extractPatientAllergies(patient);
  if (rawAllergies) {
    criticalAlerts.push({
      label: `Alergia: ${rawAllergies}`,
      type: 'danger',
      icon: ShieldAlert,
    });
  }

  if (anamnesisData.anesthesiaReaction) {
    criticalAlerts.push({
      label: 'Reação a Anestésico',
      type: 'danger',
      icon: Ban,
    });
  }

  if (anamnesisData.bleedingDisorders) {
    criticalAlerts.push({
      label: 'Risco Hemorrágico',
      type: 'danger',
      icon: AlertTriangle,
    });
  }

  if (anamnesisData.cardiacIssues) {
    criticalAlerts.push({
      label: 'Cardiopatia / Endocardite',
      type: 'danger',
      icon: Heart,
    });
  }

  if (anamnesisData.hypertension) {
    criticalAlerts.push({
      label: anamnesisData.bloodPressure ? `Hipertensão (${anamnesisData.bloodPressure})` : 'Hipertensão',
      type: 'warning',
      icon: Activity,
    });
  }

  if (anamnesisData.diabetes) {
    criticalAlerts.push({
      label: 'Diabetes',
      type: 'warning',
      icon: AlertTriangle,
    });
  }

  if (anamnesisData.pregnancy) {
    criticalAlerts.push({
      label: 'Gestante / Lactante',
      type: 'warning',
      icon: Baby,
    });
  }

  if (anamnesisData.asthma) {
    criticalAlerts.push({
      label: 'Asma / Respiratória',
      type: 'warning',
      icon: Activity,
    });
  }

  if (anamnesisData.smoker) {
    criticalAlerts.push({
      label: 'Tabagista',
      type: 'info',
      icon: AlertTriangle,
    });
  }

  const handleCopySummary = () => {
    const lines = [
      `RESUMO CLÍNICO: ${patient.name}`,
      `Idade: ${age ? `${age} anos` : 'Não informada'} | ASA: ${asa.score}`,
      `Alergias: ${rawAllergies || 'Nenhuma relatada'}`,
      `Condições Sistêmicas: ${criticalAlerts.map((a) => a.label).join(', ') || 'Sem relatos'}`,
      anamnesisData.medications ? `Medicações de uso contínuo: ${anamnesisData.medications}` : '',
      anamnesisData.mainComplaint ? `Queixa Principal: ${anamnesisData.mainComplaint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(lines);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const hasAlerts = criticalAlerts.length > 0;
  const hasDanger = criticalAlerts.some((a) => a.type === 'danger');
  const hasWarning = criticalAlerts.some((a) => a.type === 'warning');
  const hasExpandableDetails = Boolean(
    hasAlerts ||
      patient.healthInsurance ||
      patient.emergencyContactPhone ||
      anamnesisData.medications ||
      anamnesisData.mainComplaint ||
      anamnesisData.notes
  );

  const subtleBorderAccent = hasDanger
    ? 'border-l-2 border-l-rose-500/80'
    : hasWarning
      ? 'border-l-2 border-l-amber-500/80'
      : '';

  const renderBadgeClasses = (type: 'danger' | 'warning' | 'info') =>
    type === 'danger'
      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25 font-semibold'
      : type === 'warning'
        ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25 font-medium'
        : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25 font-medium';

  return (
    <div
      className={`bg-zinc-50/80 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl px-3 py-2 transition-colors duration-200 ${subtleBorderAccent}`}
    >
      {/* Collapsed / Main Slim Row */}
      <div className="flex items-center justify-between gap-2 min-h-[26px]">
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto hide-scrollbar">
          <div
            title={asa.desc}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 cursor-help ${asa.color}`}
          >
            <Stethoscope className="w-3 h-3 shrink-0" />
            <span>{asa.score}</span>
          </div>

          {age !== null && (
            <span className="text-[11px] text-text-secondary bg-white/80 dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700/70 px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0">
              <span className="sm:hidden">{age}a</span>
              <span className="hidden sm:inline">{age} anos</span>
            </span>
          )}

          {hasAlerts ? (
            <>
              {criticalAlerts.slice(0, 2).map((alert, index) => {
                const Icon = alert.icon;
                return (
                  <span
                    key={index}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border whitespace-nowrap shrink-0 ${renderBadgeClasses(alert.type)}`}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="max-w-[160px] sm:max-w-[240px] truncate">{alert.label}</span>
                  </span>
                );
              })}
              {criticalAlerts.length > 2 && (
                <button
                  type="button"
                  onClick={() => setIsExpanded((prev) => !prev)}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline px-1 whitespace-nowrap shrink-0"
                >
                  +{criticalAlerts.length - 2}
                </button>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap truncate">
              <Check className="w-3 h-3 text-emerald-500 shrink-0" />
              <span>Sem alertas clínicos</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopySummary}
            className="hidden sm:inline-flex items-center gap-1 p-1.5 text-[11px] font-medium text-zinc-500 hover:text-text-primary hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-lg transition-colors"
            title="Copiar resumo clínico"
            aria-label="Copiar resumo clínico"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('anamnesis')}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg transition-colors"
              title="Editar Anamnese e alertas"
            >
              <span>Anamnese</span>
            </button>
          )}

          {hasExpandableDetails && (
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1 text-zinc-500 hover:text-text-primary hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-lg transition-colors"
              title={isExpanded ? 'Recolher detalhes clínicos' : 'Ver detalhes clínicos'}
              aria-label={isExpanded ? 'Recolher detalhes clínicos' : 'Ver detalhes clínicos'}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Details Drawer */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 pt-2.5 border-t border-zinc-200/70 dark:border-zinc-800 space-y-2.5 text-xs text-zinc-600 dark:text-zinc-300">
              {hasAlerts && (
                <div className="flex flex-wrap gap-1.5">
                  {criticalAlerts.map((alert, index) => {
                    const Icon = alert.icon;
                    return (
                      <span
                        key={index}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border ${renderBadgeClasses(alert.type)}`}
                      >
                        <Icon className="w-3 h-3 shrink-0" />
                        <span>{alert.label}</span>
                      </span>
                    );
                  })}
                </div>
              )}

              {(patient.healthInsurance || patient.emergencyContactPhone) && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {patient.healthInsurance && (
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/70 font-medium">
                      Convênio: {patient.healthInsurance}
                    </span>
                  )}
                  {patient.emergencyContactPhone && (
                    <span className="inline-flex items-center gap-1 text-text-secondary">
                      <Phone className="w-3 h-3 text-emerald-500" />
                      Emergência: {patient.emergencyContactName || 'Contato'} ({patient.emergencyContactPhone})
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {anamnesisData.medications && (
                  <div>
                    <span className="font-semibold text-text-primary block mb-0.5 text-[11px]">
                      Medicamentos Contínuos:
                    </span>
                    <p className="bg-white dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60 text-[11px]">
                      {anamnesisData.medications}
                    </p>
                  </div>
                )}
                {anamnesisData.mainComplaint && (
                  <div>
                    <span className="font-semibold text-text-primary block mb-0.5 text-[11px]">
                      Queixa Principal:
                    </span>
                    <p className="bg-white dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60 text-[11px]">
                      {anamnesisData.mainComplaint}
                    </p>
                  </div>
                )}
                {anamnesisData.notes && (
                  <div className="md:col-span-2">
                    <span className="font-semibold text-text-primary block mb-0.5 text-[11px]">
                      Observações Clínicas:
                    </span>
                    <p className="bg-white dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60 text-[11px]">
                      {anamnesisData.notes}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex sm:hidden items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-primary"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copiado!' : 'Copiar Resumo'}</span>
                </button>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('anamnesis')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400"
                  >
                    <span>Editar Anamnese</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
