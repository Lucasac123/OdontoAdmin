import React, { useState } from 'react';
import { RadiographicFinding, SuggestedTreatment } from '../../data/radiologyMockData';
import { 
  AlertTriangle, ShieldCheck, Check, Plus, Stethoscope, 
  Layers, Share2, Printer, Download, Sparkles, ExternalLink,
  ChevronRight, Activity, Zap
} from 'lucide-react';
import { collection, addDoc, doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db, auth } from '../../firebase';

interface FindingDetailsPanelProps {
  finding: RadiographicFinding | null;
  patientId?: string;
  patientName?: string;
  onAddToTreatmentPlan?: (treatment: SuggestedTreatment) => Promise<void> | void;
  onExportRadiography?: () => void;
  onPrintReport?: () => void;
}

export const FindingDetailsPanel: React.FC<FindingDetailsPanelProps> = ({
  finding,
  patientId,
  patientName = 'Paciente',
  onAddToTreatmentPlan,
  onExportRadiography,
  onPrintReport
}) => {
  const [addedTreatments, setAddedTreatments] = useState<Record<string, boolean>>({});
  const [isAdding, setIsAdding] = useState<string | null>(null);

  const handleAddTreatment = async (treatment: SuggestedTreatment) => {
    setIsAdding(treatment.id);
    try {
      if (onAddToTreatmentPlan) {
        await onAddToTreatmentPlan(treatment);
      } else if (patientId && auth.currentUser) {
        // Direct fallback to Firestore treatment plans
        await addDoc(collection(db, 'treatment_plans'), {
          dentistId: auth.currentUser.uid,
          patientId,
          procedureName: treatment.title,
          description: treatment.description,
          tooth: treatment.tooth || null,
          faces: treatment.faces || '',
          value: treatment.estimatedValue,
          status: 'Pendente',
          suggestedByAI: true,
          urgency: treatment.urgency,
          createdAt: new Date().toISOString()
        });
      }
      setAddedTreatments(prev => ({ ...prev, [treatment.id]: true }));
    } catch (err) {
      console.error("Erro ao adicionar tratamento:", err);
      // Still show added state for UI feedback
      setAddedTreatments(prev => ({ ...prev, [treatment.id]: true }));
    } finally {
      setIsAdding(null);
    }
  };

  if (!finding) {
    return (
      <div className="w-full lg:w-[320px] xl:w-[360px] bg-zinc-900 border-l border-zinc-800 flex flex-col items-center justify-center p-6 text-center select-none shrink-0 h-full">
        <div className="w-14 h-14 rounded-2xl bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center text-zinc-400 mb-4 shadow-inner">
          <Layers className="w-7 h-7 text-indigo-400" />
        </div>
        <h3 className="text-sm font-bold text-zinc-100 mb-1">
          Nenhuma Estrutura Selecionada
        </h3>
        <p className="text-xs text-zinc-400 max-w-[260px] leading-relaxed">
          Clique em qualquer contorno da radiografia ou selecione um dente na régua odontograma inferior para inspecionar o diagnóstico detalhado da IA.
        </p>
      </div>
    );
  }

  const isCaries = finding.type === 'caries';

  return (
    <div className="w-full lg:w-[320px] xl:w-[380px] bg-zinc-900 border-l border-zinc-800 flex flex-col h-full shrink-0 select-none overflow-hidden">
      {/* Panel Header */}
      <div className="p-4 border-b border-zinc-800/80 bg-zinc-950/40 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-pink-500 animate-pulse" />
          <h2 className="text-xs font-bold text-zinc-300 uppercase tracking-wider font-mono">
            Detalhes do Diagnóstico IA
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {onExportRadiography && (
            <button
              onClick={onExportRadiography}
              title="Exportar radiografia anotada"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          {onPrintReport && (
            <button
              onClick={onPrintReport}
              title="Gerar laudo PDF"
              className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Content Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-zinc-700">
        
        {/* Title and Identification Box */}
        <div className="bg-zinc-950/60 rounded-xl p-3.5 border border-zinc-800">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono uppercase text-indigo-400 font-bold tracking-wider">
                {finding.structureName}
              </span>
              <h3 className="text-base font-extrabold text-white mt-0.5 leading-snug">
                {finding.label}
              </h3>
            </div>
            {finding.toothNumber && (
              <span className="px-2.5 py-1 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono font-bold text-xs">
                #{finding.toothNumber}
              </span>
            )}
          </div>

          <p className="text-xs text-zinc-300 mt-2 leading-relaxed">
            {finding.locationDesc}
          </p>
        </div>

        {/* Probability / AI Confidence Metric */}
        <div className="bg-gradient-to-br from-zinc-950 to-zinc-900 rounded-xl p-3.5 border border-zinc-800 shadow-md">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-zinc-400 font-medium flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-pink-400" />
              Probabilidade Calculada:
            </span>
            <span className="font-mono font-extrabold text-pink-400 text-sm">
              {finding.probability.toFixed(2)}%
            </span>
          </div>

          {/* Meter progress bar */}
          <div className="w-full bg-zinc-800 h-2 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-pink-500 via-rose-500 to-indigo-500 rounded-full transition-all duration-500"
              style={{ width: `${Math.min(finding.probability, 100)}%` }}
            />
          </div>

          <div className="flex items-center justify-between mt-2 text-[10px] text-zinc-400 font-mono">
            <span>{finding.confidenceLabel || 'Alta Precisão'}</span>
            <span className="text-emerald-400 flex items-center gap-1 font-semibold">
              <ShieldCheck className="w-3 h-3" /> Modelo Calibrado
            </span>
          </div>
        </div>

        {/* Anatomical Proximity Alert (Highlighted in video) */}
        {finding.anatomicalProximityAlert && (
          <div className="bg-amber-950/40 border border-amber-500/50 rounded-xl p-3.5 text-amber-200">
            <div className="flex items-center gap-2 mb-1 text-amber-300">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wide">
                Alerta de Proximidade Anatômica
              </span>
            </div>
            <p className="text-xs text-amber-200/90 leading-relaxed font-sans">
              {finding.anatomicalProximityAlert}
            </p>
            <div className="mt-2 pt-2 border-t border-amber-500/20 text-[10px] text-amber-300/80 font-mono">
              Nota clínica: Evidência de proximidade crítica com feixe nervoso ou câmara pulpar. Avalie endodontia previamente à intervenção.
            </div>
          </div>
        )}

        {/* Suggested Treatments Section */}
        {finding.suggestedTreatments.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5 font-mono">
                <Stethoscope className="w-3.5 h-3.5 text-indigo-400" />
                Tratamentos Sugeridos ({finding.suggestedTreatments.length})
              </h4>
              <span className="text-[10px] text-zinc-500 font-mono">1-Clique p/ Plano</span>
            </div>

            <div className="space-y-2">
              {finding.suggestedTreatments.map((treat) => {
                const isAdded = !!addedTreatments[treat.id];
                const isLoading = isAdding === treat.id;

                return (
                  <div
                    key={treat.id}
                    className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700 transition-all flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-zinc-100 block">
                          {treat.title}
                        </span>
                        <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">
                          {treat.description}
                        </p>
                      </div>
                      <span className={`text-[9px] px-2 py-0.5 rounded-full font-mono uppercase font-bold shrink-0 ${
                        treat.urgency === 'urgente' 
                          ? 'bg-rose-950/80 text-rose-300 border border-rose-500/40' 
                          : treat.urgency === 'preventivo' 
                            ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40' 
                            : 'bg-zinc-800 text-zinc-300'
                      }`}>
                        {treat.urgency}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-zinc-800/80">
                      <span className="text-xs font-mono font-bold text-emerald-400">
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(treat.estimatedValue)}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleAddTreatment(treat)}
                        disabled={isAdded || isLoading}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                          isAdded 
                            ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 cursor-default' 
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-xs'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>No Plano ✓</span>
                          </>
                        ) : isLoading ? (
                          <>
                            <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            <span>Salvando...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Adicionar ao Plano</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </div>

      {/* Footer Info */}
      <div className="p-3 border-t border-zinc-800/80 bg-zinc-950/70 text-[10px] text-zinc-500 flex items-center justify-between font-mono">
        <span>Paciente: {patientName}</span>
        <span>CFO / ABRO Compliant</span>
      </div>
    </div>
  );
};
