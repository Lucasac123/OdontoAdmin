import React, { useState } from 'react';
import { Patient } from '../../types';
import { 
  AlertTriangle, ShieldAlert, Heart, Activity, 
  Baby, Ban, User, Phone, Stethoscope, ChevronDown, ChevronUp, Copy, Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface PatientClinicalBannerProps {
  patient: Patient;
  onNavigateTab?: (tabId: string) => void;
}

export const PatientClinicalBanner: React.FC<PatientClinicalBannerProps> = ({ 
  patient,
  onNavigateTab 
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  // Parse anamnesis safely
  let anamnesisData: any = {};
  if (patient.anamnesis) {
    try {
      anamnesisData = JSON.parse(patient.anamnesis);
    } catch {
      anamnesisData = {};
    }
  }

  // Calculate age
  const calculateAge = (dobString?: string) => {
    if (!dobString) return null;
    const dob = new Date(dobString);
    if (isNaN(dob.getTime())) return null;
    const diffMs = Date.now() - dob.getTime();
    const ageDt = new Date(diffMs);
    return Math.abs(ageDt.getUTCFullYear() - 1970);
  };

  const age = calculateAge(patient.dob);

  // Determine ASA score automatically if not manually set
  const calculateAsa = (): { score: string; label: string; color: string; desc: string } => {
    if (patient.asaScore) {
      if (patient.asaScore === 'ASA I') return { score: 'ASA I', label: 'Saudável', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700', desc: 'Paciente saudável normal sem distúrbio sistêmico' };
      if (patient.asaScore === 'ASA II') return { score: 'ASA II', label: 'Risco Leve', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-700', desc: 'Doença sistêmica leve controlada' };
      if (patient.asaScore === 'ASA III') return { score: 'ASA III', label: 'Risco Moderado-Alto', color: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-300 dark:border-orange-700', desc: 'Doença sistêmica grave que limita a atividade' };
      return { score: 'ASA IV', label: 'Alto Risco', color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300 dark:border-rose-700', desc: 'Ameaça constante à vida' };
    }

    if (anamnesisData.cardiacIssues || anamnesisData.bleedingDisorders) {
      return { score: 'ASA III', label: 'Risco Cirúrgico Moderado', color: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-300 dark:border-orange-700', desc: 'Cardiopatia ou alteração de coagulação' };
    }
    if (anamnesisData.hypertension || anamnesisData.diabetes || anamnesisData.asthma || anamnesisData.pregnancy || anamnesisData.smoker) {
      return { score: 'ASA II', label: 'Risco Sistêmico Leve', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-700', desc: 'Condição crônica ou gestação' };
    }
    return { score: 'ASA I', label: 'Paciente Hígido', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700', desc: 'Sem alterações sistêmicas relatadas' };
  };

  const asa = calculateAsa();

  // Critical alerts list
  const criticalAlerts: { label: string; type: 'danger' | 'warning' | 'info'; icon: any }[] = [];

  const rawAllergies = (patient.allergies || anamnesisData.allergies || '').trim();
  if (rawAllergies) {
    criticalAlerts.push({
      label: `Alergia: ${rawAllergies}`,
      type: 'danger',
      icon: ShieldAlert
    });
  }

  if (anamnesisData.anesthesiaReaction) {
    criticalAlerts.push({
      label: 'Histórico de Reação a Anestésico Local',
      type: 'danger',
      icon: Ban
    });
  }

  if (anamnesisData.bleedingDisorders) {
    criticalAlerts.push({
      label: 'Risco de Sangramento / Hemorragia',
      type: 'danger',
      icon: AlertTriangle
    });
  }

  if (anamnesisData.cardiacIssues) {
    criticalAlerts.push({
      label: 'Cardiopatia / Risco Endocardite',
      type: 'danger',
      icon: Heart
    });
  }

  if (anamnesisData.hypertension) {
    criticalAlerts.push({
      label: anamnesisData.bloodPressure ? `Hipertensão (PA: ${anamnesisData.bloodPressure})` : 'Hipertensão Arterial',
      type: 'warning',
      icon: Activity
    });
  }

  if (anamnesisData.diabetes) {
    criticalAlerts.push({
      label: 'Diabetes Mellitus',
      type: 'warning',
      icon: AlertTriangle
    });
  }

  if (anamnesisData.pregnancy) {
    criticalAlerts.push({
      label: 'Paciente Gestante / Lactante',
      type: 'warning',
      icon: Baby
    });
  }

  if (anamnesisData.asthma) {
    criticalAlerts.push({
      label: 'Asma / Doença Respiratória',
      type: 'warning',
      icon: Activity
    });
  }

  if (anamnesisData.smoker) {
    criticalAlerts.push({
      label: 'Tabagista',
      type: 'info',
      icon: AlertTriangle
    });
  }

  const handleCopySummary = () => {
    const lines = [
      `RESUMO CLÍNICO: ${patient.name}`,
      `Idade: ${age ? `${age} anos` : 'Não informada'} | ASA: ${asa.score}`,
      `Alergias: ${rawAllergies || 'Nenhuma relatada'}`,
      `Condições Sistêmicas: ${criticalAlerts.map(a => a.label).join(', ') || 'Sem relatos'}`,
      anamnesisData.medications ? `Medicações de uso contínuo: ${anamnesisData.medications}` : '',
      anamnesisData.mainComplaint ? `Queixa Principal: ${anamnesisData.mainComplaint}` : ''
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(lines);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const hasAlerts = criticalAlerts.length > 0;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 shadow-sm transition-all duration-200">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Left: Patient Quick Vitals & ASA */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-text-primary text-sm sm:text-base">
              {patient.socialName ? `${patient.name} (${patient.socialName})` : patient.name}
            </span>
            {age !== null && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 font-medium">
                {age} anos
              </span>
            )}
          </div>

          <div 
            title={asa.desc}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${asa.color} cursor-help`}
          >
            <Stethoscope className="w-3.5 h-3.5" />
            <span>{asa.score}</span>
            <span className="font-medium hidden sm:inline">({asa.label})</span>
          </div>

          {patient.healthInsurance && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-medium">
              Convênio: {patient.healthInsurance}
            </span>
          )}

          {patient.emergencyContactPhone && (
            <span className="hidden md:flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              <Phone className="w-3 h-3 text-emerald-500" />
              Emergência: {patient.emergencyContactName || 'Contato'} ({patient.emergencyContactPhone})
            </span>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 self-end lg:self-auto">
          {onNavigateTab && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigateTab('odontogram')}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-lg transition-colors border border-zinc-200 dark:border-zinc-700/60"
                title="Abrir Odontograma"
              >
                <span>Odontograma</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('periogram')}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-lg transition-colors border border-zinc-200 dark:border-zinc-700/60"
                title="Abrir Periograma"
              >
                <span>Periograma</span>
              </button>
            </div>
          )}

          <button
            onClick={handleCopySummary}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-lg transition-colors"
            title="Copiar resumo clínico formatado"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Copiado!' : 'Copiar Resumo'}</span>
          </button>

          {onNavigateTab && (
            <button
              onClick={() => onNavigateTab('anamnesis')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 rounded-lg transition-colors"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Editar Alertas</span>
            </button>
          )}

          {hasAlerts && (
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1.5 text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              title={isExpanded ? 'Recolher detalhes' : 'Ver todos os alertas'}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Alert Badges */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 sm:gap-2">
        {hasAlerts ? (
          criticalAlerts.slice(0, isExpanded ? undefined : 4).map((alert, index) => {
            const Icon = alert.icon;
            const badgeClasses = 
              alert.type === 'danger'
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/80 font-semibold'
                : alert.type === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/80 font-medium'
                : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-900/80 font-medium';

            return (
              <span
                key={index}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border ${badgeClasses}`}
              >
                <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{alert.label}</span>
              </span>
            );
          })
        ) : (
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            Nenhuma alergia ou comorbidade crítica registrada na Anamnese.
          </span>
        )}

        {!isExpanded && criticalAlerts.length > 4 && (
          <button
            onClick={() => setIsExpanded(true)}
            className="text-xs text-indigo-600 dark:text-indigo-400 font-medium hover:underline px-1"
          >
            +{criticalAlerts.length - 4} mais...
          </button>
        )}
      </div>

      {/* Expanded Clinical Notes */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-3 pt-3 border-t border-zinc-150 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 grid grid-cols-1 md:grid-cols-2 gap-3"
          >
            {anamnesisData.medications && (
              <div>
                <span className="font-bold text-zinc-700 dark:text-zinc-200 block mb-0.5">Medicamentos Contínuos:</span>
                <p className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60">
                  {anamnesisData.medications}
                </p>
              </div>
            )}
            {anamnesisData.mainComplaint && (
              <div>
                <span className="font-bold text-zinc-700 dark:text-zinc-200 block mb-0.5">Queixa Principal:</span>
                <p className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60">
                  {anamnesisData.mainComplaint}
                </p>
              </div>
            )}
            {anamnesisData.notes && (
              <div className="md:col-span-2">
                <span className="font-bold text-zinc-700 dark:text-zinc-200 block mb-0.5">Observações Clínicas Adicionais:</span>
                <p className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60">
                  {anamnesisData.notes}
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
