import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Sparkles, Check, Stethoscope, Activity, CheckCircle2, DollarSign } from 'lucide-react';
import { Patient } from '../../types';
import { ClinicalFindingItem, addFindingsToTreatmentProposals, recordClinicalEvolutionEntry } from '../../services/clinicalSyncService';

interface ClinicalSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  findings: ClinicalFindingItem[];
  sourceTitle: 'Odontograma' | 'Periograma';
  onSuccess?: () => void;
}

export const ClinicalSyncModal: React.FC<ClinicalSyncModalProps> = ({
  isOpen,
  onClose,
  patient,
  findings: initialFindings,
  sourceTitle,
  onSuccess
}) => {
  const [items, setItems] = useState<ClinicalFindingItem[]>(initialFindings);
  const [customTitle, setCustomTitle] = useState(
    `Plano sugerido via ${sourceTitle} (${new Date().toLocaleDateString('pt-BR')})`
  );
  const [logEvolution, setLogEvolution] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Sync state when new findings are passed
  React.useEffect(() => {
    setItems(initialFindings);
    setCustomTitle(`Plano sugerido via ${sourceTitle} (${new Date().toLocaleDateString('pt-BR')})`);
  }, [initialFindings, sourceTitle]);

  const toggleItem = (id: string) => {
    setItems(prev => prev.map(item => item.id === id ? { ...item, selected: !item.selected } : item));
  };

  const selectedItems = items.filter(i => i.selected);
  const totalEstimated = selectedItems.reduce((acc, i) => acc + i.defaultPrice, 0);

  const handleConfirm = async () => {
    if (selectedItems.length === 0) return;
    setIsSubmitting(true);

    try {
      // 1. Add to patient treatment proposals
      await addFindingsToTreatmentProposals(patient, selectedItems, customTitle);

      // 2. Optionally record clinical evolution log
      if (logEvolution) {
        const evolutionSummary = `Exame clínico de ${sourceTitle} realizado. Procedimentos propostos e identificados:\n` +
          selectedItems.map(i => `• ${i.suggestedProcedure} ${i.tooth ? `(Elemento: ${i.tooth})` : ''} - Condição: ${i.condition}`).join('\n');

        await recordClinicalEvolutionEntry(
          patient.id,
          evolutionSummary,
          `Exame de ${sourceTitle}`,
          selectedItems.map(i => i.tooth).filter(Boolean).slice(0, 4).join(', ')
        );
      }

      setSuccessMessage('Procedimentos e evolução integrados com sucesso!');
      setTimeout(() => {
        setIsSubmitting(false);
        setSuccessMessage(null);
        onSuccess?.();
        onClose();
      }, 1200);
    } catch (e) {
      console.error('Error syncing clinical findings:', e);
      setIsSubmitting(false);
      alert('Ocorreu um erro ao vincular os procedimentos ao prontuário.');
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.5 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="relative w-full max-w-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden z-10"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-950/20">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                  Integrar {sourceTitle} à Ficha Clínica
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Paciente: <span className="font-semibold text-zinc-700 dark:text-zinc-300">{patient.name}</span>
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 overflow-y-auto space-y-4 text-xs">
            {successMessage ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-2">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 animate-bounce" />
                <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{successMessage}</p>
              </div>
            ) : (
              <>
                {/* Proposal Title input */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block">
                    Título da Proposta no Plano de Tratamento:
                  </label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-medium focus:ring-1 focus:ring-indigo-500 outline-none"
                  />
                </div>

                {/* Findings List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      Procedimentos Identificados ({selectedItems.length} selecionados):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = items.every(i => i.selected);
                        setItems(prev => prev.map(i => ({ ...i, selected: !allSelected })));
                      }}
                      className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold hover:underline cursor-pointer"
                    >
                      {items.every(i => i.selected) ? 'Desmarcar Todos' : 'Selecionar Todos'}
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <div className="p-6 text-center rounded-xl bg-zinc-50 dark:bg-zinc-950/40 border border-zinc-200 dark:border-zinc-800 text-zinc-400">
                      Nenhuma patologia ou indicação de procedimento encontrada no exame atual.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-[35vh] overflow-y-auto pr-1">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          onClick={() => toggleItem(item.id)}
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                            item.selected
                              ? 'bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800 text-zinc-900 dark:text-zinc-100'
                              : 'bg-zinc-50/50 dark:bg-zinc-950/10 border-zinc-200 dark:border-zinc-800 text-zinc-400 opacity-60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                              item.selected
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-zinc-300 dark:border-zinc-700'
                            }`}>
                              {item.selected && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold truncate text-xs">{item.suggestedProcedure}</p>
                              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                                {item.condition} {item.tooth ? `· Dente ${item.tooth}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              R$ {item.defaultPrice.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Option to also log in clinical evolution */}
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={logEvolution}
                      onChange={(e) => setLogEvolution(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded border-zinc-300 dark:border-zinc-700 focus:ring-indigo-500"
                    />
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Registrar automaticamente nota detalhada na <strong>Evolução Clínica</strong>
                    </span>
                  </label>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          {!successMessage && (
            <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-950/30">
              <div className="text-xs">
                <span className="text-zinc-400">Total Previsto: </span>
                <span className="font-mono font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                  R$ {totalEstimated.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-bold transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || selectedItems.length === 0}
                  onClick={handleConfirm}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm transition-all disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                >
                  {isSubmitting ? (
                    <span>Salvando...</span>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Vincular à Ficha</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
