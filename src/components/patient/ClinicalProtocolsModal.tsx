import React, { useState, useMemo } from 'react';
import { 
  X, Search, Sparkles, Pill, AlertTriangle, ShieldCheck, 
  Clock, Plus, Copy, Check, Filter, BookOpen, Layers
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CLINICAL_PROTOCOLS, SPECIALTIES_LIST, ClinicalProtocol } from '../../data/clinicalProtocols';
import { Patient } from '../../types';

interface ClinicalProtocolsModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  onApplyProtocol: (protocol: ClinicalProtocol, mode: 'append' | 'replace') => void;
}

export const ClinicalProtocolsModal: React.FC<ClinicalProtocolsModalProps> = ({
  isOpen,
  onClose,
  patient,
  onApplyProtocol
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Check patient allergy overlap
  const patientAllergiesLower = (patient.allergies || '').toLowerCase();

  const filteredProtocols = useMemo(() => {
    return CLINICAL_PROTOCOLS.filter((protocol) => {
      const matchSpecialty = selectedSpecialty === 'all' || protocol.specialty === selectedSpecialty;
      if (!matchSpecialty) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const matchTitle = protocol.title.toLowerCase().includes(q);
      const matchIndication = protocol.indication.toLowerCase().includes(q);
      const matchDrugs = protocol.drugs.some(d => 
        d.name.toLowerCase().includes(q) || 
        d.concentration.toLowerCase().includes(q) ||
        d.instruction.toLowerCase().includes(q)
      );
      const matchSpecialtyName = protocol.specialtyName.toLowerCase().includes(q);

      return matchTitle || matchIndication || matchDrugs || matchSpecialtyName;
    });
  }, [searchQuery, selectedSpecialty]);

  if (!isOpen) return null;

  const handleCopyText = (protocol: ClinicalProtocol) => {
    const formatted = formatProtocolText(protocol);
    navigator.clipboard.writeText(formatted);
    setCopiedId(protocol.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const formatProtocolText = (protocol: ClinicalProtocol) => {
    const header = `--- ${protocol.title.toUpperCase()} ---`;
    const drugsList = protocol.drugs.map((d, i) => {
      return `${i + 1}. ${d.name} ${d.concentration} (${d.form})\n   Posologia: ${d.instruction}\n   Duração: ${d.duration}`;
    }).join('\n\n');
    return `${header}\n\n${drugsList}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm animate-fade-in">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="p-4 sm:p-6 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 bg-zinc-50/50 dark:bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-text-primary flex items-center gap-2">
                Biblioteca de Protocolos Clínicos & Posologias
              </h2>
              <p className="text-xs text-text-secondary">
                Diretrizes baseadas no CFO, AHA e sociedades de especialidades com dosagens validadas.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Specialties Filter Bar */}
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3 bg-white dark:bg-zinc-900">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por protocolo, antibiótico, analgésico, siso, endocardite, dosagem..."
              className="w-full bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl pl-10 pr-4 py-2 text-sm text-text-primary placeholder:text-zinc-400 focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-xs text-zinc-400 hover:text-zinc-600 absolute right-3 top-1/2 -translate-y-1/2"
              >
                Limpar
              </button>
            )}
          </div>

          {/* Specialty Filter Chips */}
          <div className="flex overflow-x-auto gap-1.5 pb-1 hide-scrollbar">
            {SPECIALTIES_LIST.map((spec) => (
              <button
                key={spec.id}
                onClick={() => setSelectedSpecialty(spec.id)}
                className={`text-xs px-3 py-1.5 rounded-lg whitespace-nowrap font-medium transition-colors ${
                  selectedSpecialty === spec.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                }`}
              >
                {spec.name}
              </button>
            ))}
          </div>
        </div>

        {/* Protocols List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {filteredProtocols.length === 0 ? (
            <div className="text-center py-12 text-zinc-400">
              <Pill className="w-10 h-10 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Nenhum protocolo clínico encontrado para essa busca.</p>
              <button
                onClick={() => { setSearchQuery(''); setSelectedSpecialty('all'); }}
                className="mt-3 text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
              >
                Limpar filtros de busca
              </button>
            </div>
          ) : (
            filteredProtocols.map((protocol) => {
              // Check if any drug in protocol clashes with patient allergy
              const hasAllergyWarning = patientAllergiesLower && protocol.drugs.some(d => {
                const drugNameLower = d.name.toLowerCase();
                return (
                  (patientAllergiesLower.includes('penicilina') && (drugNameLower.includes('amoxicilina') || drugNameLower.includes('penicilina'))) ||
                  (patientAllergiesLower.includes('dipirona') && drugNameLower.includes('dipirona')) ||
                  (patientAllergiesLower.includes('aine') && (drugNameLower.includes('ibuprofeno') || drugNameLower.includes('nimesulida') || drugNameLower.includes('cetorolaco')))
                );
              });

              return (
                <div
                  key={protocol.id}
                  className={`bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl border transition-all p-4 sm:p-5 space-y-3 ${
                    hasAllergyWarning
                      ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/20 dark:bg-rose-950/20'
                      : 'border-zinc-200 dark:border-zinc-700/80 hover:border-indigo-300 dark:hover:border-indigo-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs px-2.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold uppercase tracking-wide">
                        {protocol.specialtyName}
                      </span>
                      {protocol.isTwoCopies && (
                        <span className="text-xs px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-bold">
                          Exige 2 Vias
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <button
                        onClick={() => handleCopyText(protocol)}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-100 transition-colors"
                        title="Copiar texto do protocolo"
                      >
                        {copiedId === protocol.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === protocol.id ? 'Copiado!' : 'Copiar'}</span>
                      </button>

                      <button
                        onClick={() => {
                          onApplyProtocol(protocol, 'append');
                          onClose();
                        }}
                        className="flex items-center gap-1 px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar à Receita</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-text-primary">
                      {protocol.title}
                    </h3>
                    <p className="text-xs text-text-secondary mt-0.5">
                      <strong>Indicação:</strong> {protocol.indication}
                    </p>
                  </div>

                  {hasAllergyWarning && (
                    <div className="p-2.5 rounded-xl bg-rose-100/80 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200 font-semibold">
                      <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                      <span>ATENÇÃO: O paciente possui registro de alergia compatível com fármacos deste protocolo ({patient.allergies}).</span>
                    </div>
                  )}

                  {/* Drugs List in Protocol */}
                  <div className="space-y-2 pt-1 border-t border-zinc-200/60 dark:border-zinc-700/60">
                    {protocol.drugs.map((drug, idx) => (
                      <div
                        key={idx}
                        className="bg-white dark:bg-zinc-900 p-2.5 rounded-xl border border-zinc-200/60 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                      >
                        <div>
                          <span className="font-bold text-text-primary">
                            {idx + 1}. {drug.name} {drug.concentration}
                          </span>
                          <span className="text-zinc-500 ml-1.5">({drug.form})</span>
                          <p className="text-text-secondary mt-0.5">{drug.instruction}</p>
                        </div>
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 self-start sm:self-center whitespace-nowrap">
                          {drug.duration}
                        </span>
                      </div>
                    ))}
                  </div>

                  {protocol.notes && (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 italic">
                      Nota clínica: {protocol.notes}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </motion.div>
    </div>
  );
};
