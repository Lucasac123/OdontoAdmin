import React, { useState, useEffect, useRef } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { Patient } from '../../types';
import { 
  Save, Heart, ShieldAlert, Activity, Baby, Ban, 
  Stethoscope, AlertTriangle, CheckCircle2, Clock, Check, Loader2
} from 'lucide-react';
import { useSync } from '../../context/SyncContext';

const COMMON_ALLERGIES = [
  'Penicilina',
  'Amoxicilina',
  'Dipirona',
  'AINEs (Ibuprofeno / Nimesulida / AAS)',
  'Látex',
  'Sulfa',
  'Iodo',
  'Anestésico Local'
];

export const AnamnesisTab = ({ patient }: { patient: Patient }) => {
  const [formData, setFormData] = useState({
    mainComplaint: '',
    medicalHistory: '',
    allergies: patient.allergies || '',
    medications: '',
    bloodPressure: '',
    diabetes: false,
    hypertension: false,
    cardiacIssues: false,
    bleedingDisorders: false,
    anticoagulantUse: false,
    pregnancy: false,
    asthma: false,
    hepatitis: false,
    hiv: false,
    rheumaticFever: false,
    smoker: false,
    alcohol: false,
    anesthesiaReaction: false,
    notes: '',
    asaScore: (patient.asaScore || 'ASA I') as 'ASA I' | 'ASA II' | 'ASA III' | 'ASA IV'
  });

  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const { addSyncTask } = useSync();

  const formDataRef = useRef(formData);
  const initialDataRef = useRef(patient.anamnesis || '');

  useEffect(() => {
    if (patient.anamnesis) {
      try { 
        const parsed = JSON.parse(patient.anamnesis);
        setFormData(prev => ({
          ...prev,
          ...parsed,
          allergies: parsed.allergies || patient.allergies || '',
          asaScore: patient.asaScore || parsed.asaScore || prev.asaScore
        })); 
        initialDataRef.current = patient.anamnesis;
      }
      catch (e) { 
        console.error('Failed to parse anamnesis', e); 
      }
    }
  }, [patient.anamnesis, patient.allergies, patient.asaScore]);

  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  useEffect(() => {
    return () => {
      const currentDataStr = JSON.stringify(formDataRef.current);
      if (initialDataRef.current !== currentDataStr) {
        handleSave(true, formDataRef.current);
      }
    };
  }, []);

  // Compute suggested ASA automatically
  const getSuggestedAsa = (): 'ASA I' | 'ASA II' | 'ASA III' | 'ASA IV' => {
    if (formData.cardiacIssues || formData.bleedingDisorders) return 'ASA III';
    if (formData.hypertension || formData.diabetes || formData.asthma || formData.pregnancy || formData.smoker || formData.anesthesiaReaction) return 'ASA II';
    return 'ASA I';
  };

  const handleSave = (silent = false, dataToSave = formData) => {
    if (!silent) setIsSaving(true);

    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      anamnesis: JSON.stringify(dataToSave),
      allergies: dataToSave.allergies,
      asaScore: dataToSave.asaScore,
      updatedAt: new Date().toISOString()
    }).then(() => {
      if (!silent) {
        setJustSaved(true);
        setTimeout(() => setJustSaved(false), 2000);
      }
    }).catch(error => {
      if (!silent) handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    }).finally(() => {
      if (!silent) setIsSaving(false);
    });

    addSyncTask(savePromise);
    initialDataRef.current = JSON.stringify(dataToSave);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  // Allergy chips toggle
  const toggleAllergyChip = (chip: string) => {
    setFormData(prev => {
      const current = prev.allergies ? prev.allergies.split(',').map(s => s.trim()).filter(Boolean) : [];
      let updated: string[];
      if (current.includes(chip)) {
        updated = current.filter(c => c !== chip);
      } else {
        updated = [...current, chip];
      }
      return { ...prev, allergies: updated.join(', ') };
    });
  };

  const isChipActive = (chip: string) => {
    if (!formData.allergies) return false;
    return formData.allergies.toLowerCase().includes(chip.toLowerCase());
  };

  return (
    <>
      {/* ─── SCREEN UI ─── */}
      <div className="no-print space-y-6">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-800/40 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <Stethoscope className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                Ficha de Anamnese & Avaliação Sistêmica
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Os dados clínicos inseridos alimentam o banner de segurança e as prescrições de todas as abas.
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto min-w-0">
            {/* ASA Classification Selector */}
            <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 shadow-sm flex-1 sm:flex-none min-w-0">
              <span className="text-xs font-semibold text-text-secondary whitespace-nowrap shrink-0">Classificação ASA:</span>
              <select
                name="asaScore"
                value={formData.asaScore}
                onChange={handleChange}
                className="text-xs font-bold bg-transparent text-indigo-600 dark:text-indigo-400 outline-none cursor-pointer min-w-0 flex-1 sm:flex-none truncate"
              >
                <option value="ASA I">ASA I (Saudável)</option>
                <option value="ASA II">ASA II (Risco Leve)</option>
                <option value="ASA III">ASA III (Risco Moderado)</option>
                <option value="ASA IV">ASA IV (Risco Severo)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleSave()}
              disabled={isSaving}
              title={justSaved ? 'Salvo!' : isSaving ? 'Salvando...' : 'Salvar Anamnese'}
              aria-label={justSaved ? 'Anamnese salva' : isSaving ? 'Salvando anamnese' : 'Salvar Anamnese'}
              className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white w-9 h-9 p-0 sm:w-auto sm:h-auto sm:px-5 sm:py-2 rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {justSaved ? (
                <Check className="w-4 h-4 text-emerald-300 shrink-0" />
              ) : isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Save className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden sm:inline whitespace-nowrap">
                {justSaved ? 'Salvo!' : isSaving ? 'Salvando...' : 'Salvar Anamnese'}
              </span>
            </button>
          </div>
        </div>

        {/* ASA Recommendation Callout if different */}
        {getSuggestedAsa() !== formData.asaScore && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 p-3 rounded-xl flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
              <span>
                Com base nas respostas sistêmicas, a classificação sugerida é <strong>{getSuggestedAsa()}</strong>.
              </span>
            </div>
            <button
              onClick={() => setFormData(prev => ({ ...prev, asaScore: getSuggestedAsa() }))}
              className="px-2.5 py-1 bg-amber-200/80 dark:bg-amber-900/60 font-bold rounded-lg hover:bg-amber-300 transition-colors"
            >
              Aplicar {getSuggestedAsa()}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Complaints, Allergies & Medications (6 cols) */}
          <div className="lg:col-span-6 space-y-5">
            {/* Main Complaint */}
            <div className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-2">
              <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider">
                Motivo da Consulta / Queixa Principal *
              </label>
              <textarea
                name="mainComplaint"
                disabled={isSaving}
                value={formData.mainComplaint}
                onChange={handleChange}
                placeholder="Ex: Dor ao mastigar no dente molar inferior direito há 3 dias..."
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:ring-2 focus:ring-indigo-500 resize-none h-20 outline-none"
              />
            </div>

            {/* Allergies with Quick Chips */}
            <div className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" /> Alergias a Medicamentos & Substâncias
                </label>
                <span className="text-[11px] text-zinc-400">Clique nas opções frequentes:</span>
              </div>

              {/* Allergy Chips */}
              <div className="flex flex-wrap gap-1.5">
                {COMMON_ALLERGIES.map((chip) => {
                  const active = isChipActive(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggleAllergyChip(chip)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${
                        active
                          ? 'bg-rose-600 text-white border-rose-600 font-bold shadow-sm'
                          : 'bg-zinc-50 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-rose-400'
                      }`}
                    >
                      {active ? `✓ ${chip}` : `+ ${chip}`}
                    </button>
                  );
                })}
              </div>

              <textarea
                name="allergies"
                disabled={isSaving}
                value={formData.allergies}
                onChange={handleChange}
                placeholder="Especifique as alergias do paciente ou reações já apresentadas..."
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:ring-2 focus:ring-rose-500 resize-none h-20 outline-none"
              />
            </div>

            {/* Medications in Use */}
            <div className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-2">
              <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider">
                Medicamentos em Uso Contínuo
              </label>
              <textarea
                name="medications"
                disabled={isSaving}
                value={formData.medications}
                onChange={handleChange}
                placeholder="Ex: Losartana 50mg (1x/dia), Metformina 850mg, AAS 100mg..."
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:ring-2 focus:ring-indigo-500 resize-none h-20 outline-none"
              />
            </div>

            {/* Medical History */}
            <div className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-2">
              <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider">
                Histórico Médico Pregresso / Cirurgias Anteriores
              </label>
              <textarea
                name="medicalHistory"
                disabled={isSaving}
                value={formData.medicalHistory}
                onChange={handleChange}
                placeholder="Ex: Cirurgia bariátrica em 2021, histórico de apendicectomia..."
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-text-primary text-sm focus:ring-2 focus:ring-indigo-500 resize-none h-20 outline-none"
              />
            </div>
          </div>

          {/* Right Column: Categorized Systemic Conditions & Checkboxes (6 cols) */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-surface p-4 sm:p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-4">
              <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                <Heart className="w-4 h-4 text-rose-500" /> Condições Sistêmicas e Fisiológicas
              </h3>

              {/* Group 1: Cardiovascular */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-150 dark:border-zinc-800 space-y-3">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 block">
                  Aparelho Cardiovascular
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="hypertension"
                      checked={formData.hypertension}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Hipertensão Arterial</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="cardiacIssues"
                      checked={formData.cardiacIssues}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Cardiopatia / Risco Endocardite</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="rheumaticFever"
                      checked={formData.rheumaticFever}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Histórico de Febre Reumática</span>
                  </label>

                  <div>
                    <input
                      type="text"
                      name="bloodPressure"
                      value={formData.bloodPressure}
                      onChange={handleChange}
                      placeholder="Pressão Aferida (ex: 120/80)"
                      className="w-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-text-primary outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Group 2: Hematology & Bleeding */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-150 dark:border-zinc-800 space-y-2.5">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 block">
                  Coagulação & Hemostasia
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="bleedingDisorders"
                      checked={formData.bleedingDisorders}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Distúrbio Hemorrágico / Sangramento</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="anticoagulantUse"
                      checked={formData.anticoagulantUse}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Uso de Anticoagulante / Antiagregante</span>
                  </label>
                </div>
              </div>

              {/* Group 3: Endocrine & Respiratory */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-150 dark:border-zinc-800 space-y-2.5">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 block">
                  Endócrino & Respiratório
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="diabetes"
                      checked={formData.diabetes}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Diabetes Mellitus</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="asthma"
                      checked={formData.asthma}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Asma / Bronquite</span>
                  </label>
                </div>
              </div>

              {/* Group 4: Habits & Pregnancy */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-150 dark:border-zinc-800 space-y-2.5">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 block">
                  Fisiologia & Hábitos
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="pregnancy"
                      checked={formData.pregnancy}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Gestante / Lactante</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="smoker"
                      checked={formData.smoker}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Tabagista</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="alcohol"
                      checked={formData.alcohol}
                      onChange={handleChange}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-xs font-medium text-text-primary">Etilismo</span>
                  </label>
                </div>
              </div>

              {/* Critical Alert: Anesthesia Reaction */}
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    name="anesthesiaReaction"
                    checked={formData.anesthesiaReaction}
                    onChange={handleChange}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-rose-300"
                  />
                  <div>
                    <span className="text-xs font-bold text-rose-700 dark:text-rose-300 block">
                      Reação Adversa Prévia a Anestésicos Locais
                    </span>
                    <span className="text-[11px] text-rose-600/80 dark:text-rose-400">
                      Gera alerta permanente no cabeçalho e na calculadora de anestésicos.
                    </span>
                  </div>
                </label>
              </div>

              {/* Additional Clinical Notes */}
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">
                  Observações Clínicas Gerais
                </label>
                <textarea
                  name="notes"
                  disabled={isSaving}
                  value={formData.notes}
                  onChange={handleChange}
                  placeholder="Informações adicionais relevantes para o tratamento..."
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary text-xs focus:ring-2 focus:ring-indigo-500 resize-none h-16 outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
