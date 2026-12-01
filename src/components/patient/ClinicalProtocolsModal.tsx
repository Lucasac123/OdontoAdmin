import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Search,
  Pill,
  AlertTriangle,
  Plus,
  Copy,
  Check,
  BookOpen,
  Globe,
  Loader2,
  ExternalLink,
  Replace,
  BookmarkPlus,
  AlertCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { collection, addDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../../firebase';
import { useSync } from '../../context/SyncContext';
import { CLINICAL_PROTOCOLS, SPECIALTIES_LIST, ClinicalProtocol } from '../../data/clinicalProtocols';
import { Patient } from '../../types';
import {
  extractPatientAllergies,
  checkProtocolAllergyMatch,
  searchClinicalProtocolsOnline,
  WebSource,
} from '../../services/protocolSearchService';

interface ClinicalProtocolsModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  onApplyProtocol: (protocol: ClinicalProtocol, mode: 'append' | 'replace') => void;
}

const QUICK_ONLINE_QUERIES = [
  'Gestante dor aguda',
  'Alveolite seca',
  'Paciente com bisfosfonatos',
  'Infecção aguda alérgico a penicilina',
];

export const ClinicalProtocolsModal: React.FC<ClinicalProtocolsModalProps> = ({
  isOpen,
  onClose,
  patient,
  onApplyProtocol,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [onlineResults, setOnlineResults] = useState<ClinicalProtocol[]>([]);
  const [onlineSources, setOnlineSources] = useState<WebSource[]>([]);
  const [onlineSummary, setOnlineSummary] = useState('');
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [hasSearchedOnline, setHasSearchedOnline] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedOnlineIds, setSavedOnlineIds] = useState<Record<string, boolean>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  const { addSyncTask } = useSync();

  const patientAllergies = useMemo(() => extractPatientAllergies(patient), [patient]);

  useEffect(() => {
    if (!isOpen && abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsSearchingOnline(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const filteredProtocols = useMemo(() => {
    return CLINICAL_PROTOCOLS.filter((protocol) => {
      const matchSpecialty = selectedSpecialty === 'all' || protocol.specialty === selectedSpecialty;
      if (!matchSpecialty) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const matchTitle = protocol.title.toLowerCase().includes(q);
      const matchIndication = protocol.indication.toLowerCase().includes(q);
      const matchDrugs = protocol.drugs.some(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.concentration.toLowerCase().includes(q) ||
          d.instruction.toLowerCase().includes(q)
      );
      const matchSpecialtyName = protocol.specialtyName.toLowerCase().includes(q);

      return matchTitle || matchIndication || matchDrugs || matchSpecialtyName;
    });
  }, [searchQuery, selectedSpecialty]);

  if (!isOpen) return null;

  const formatProtocolText = (protocol: ClinicalProtocol) => {
    const header = `--- ${protocol.title.toUpperCase()} ---`;
    const drugsList = protocol.drugs
      .map((d, i) => {
        return `${i + 1}. ${d.name} ${d.concentration} (${d.form})\n   Posologia: ${d.instruction}\n   Duração: ${d.duration}`;
      })
      .join('\n\n');
    return `${header}\n\n${drugsList}`;
  };

  const handleCopyText = (protocol: ClinicalProtocol) => {
    const formatted = formatProtocolText(protocol);
    navigator.clipboard.writeText(formatted);
    setCopiedId(protocol.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCancelOnlineSearch = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsSearchingOnline(false);
  };

  const handleSearchOnline = async (overrideQuery?: string) => {
    const queryToRun = (overrideQuery ?? searchQuery).trim();
    if (!queryToRun) return;

    if (overrideQuery) {
      setSearchQuery(overrideQuery);
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsSearchingOnline(true);
    setOnlineError(null);
    setHasSearchedOnline(true);

    try {
      const result = await searchClinicalProtocolsOnline(queryToRun, patient, controller.signal);
      setOnlineResults(result.protocols);
      setOnlineSources(result.sources);
      setOnlineSummary(result.summary || '');
      if (result.protocols.length === 0) {
        setOnlineError('Nenhum protocolo estruturado foi encontrado para essa consulta. Tente termos mais específicos.');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setOnlineError(err?.message || 'Não foi possível concluir a pesquisa na internet.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsSearchingOnline(false);
    }
  };

  const handleClearOnlineResults = () => {
    setOnlineResults([]);
    setOnlineSources([]);
    setOnlineSummary('');
    setOnlineError(null);
    setHasSearchedOnline(false);
  };

  const handleSaveToTemplates = async (protocol: ClinicalProtocol) => {
    if (!auth.currentUser || savingId === protocol.id || savedOnlineIds[protocol.id]) return;

    setSavingId(protocol.id);
    try {
      const savePromise = addDoc(collection(db, 'documentTemplates'), {
        dentistId: auth.currentUser.uid,
        title: protocol.title,
        type: 'prescription',
        content: formatProtocolText(protocol),
        createdAt: new Date().toISOString(),
      });
      addSyncTask(savePromise);
      await savePromise;
      setSavedOnlineIds((prev) => ({ ...prev, [protocol.id]: true }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'documentTemplates');
    } finally {
      setSavingId(null);
    }
  };

  const renderProtocolCard = (protocol: ClinicalProtocol, isOnline = false) => {
    const hasAllergyWarning = checkProtocolAllergyMatch(protocol, patientAllergies);
    const isSaved = Boolean(savedOnlineIds[protocol.id]);
    const isSavingThis = savingId === protocol.id;

    return (
      <div
        key={protocol.id}
        className={`rounded-2xl border transition-colors p-4 sm:p-5 space-y-3 ${
          hasAllergyWarning
            ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/20 dark:bg-rose-950/20'
            : isOnline
              ? 'border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-zinc-900/90 shadow-xs'
              : 'bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200 dark:border-zinc-700/80 hover:border-indigo-300 dark:hover:border-indigo-800'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs px-2.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold uppercase tracking-wide">
              {protocol.specialtyName}
            </span>
            {isOnline && (
              <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 font-semibold">
                <Globe className="w-3 h-3" />
                Internet
              </span>
            )}
            {protocol.isTwoCopies && (
              <span className="text-xs px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-bold">
                Exige 2 Vias
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => handleCopyText(protocol)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
              title="Copiar texto do protocolo"
            >
              {copiedId === protocol.id ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === protocol.id ? 'Copiado!' : 'Copiar'}</span>
            </button>

            {isOnline && (
              <button
                type="button"
                onClick={() => handleSaveToTemplates(protocol)}
                disabled={isSavingThis || isSaved}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-70"
                title="Salvar este protocolo na lista de Modelos"
              >
                {isSavingThis ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isSaved ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5" />
                )}
                <span>{isSaved ? 'Salvo' : 'Salvar em Modelos'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onApplyProtocol(protocol, 'replace');
                onClose();
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-text-primary border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs font-semibold transition-colors"
              title="Substituir o texto atual da receita por este protocolo"
            >
              <Replace className="w-3.5 h-3.5" />
              <span>Substituir</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onApplyProtocol(protocol, 'append');
                onClose();
              }}
              className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-sm"
              title="Adicionar ao final da receita atual"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        <div>
          <h3 className="text-base font-bold text-text-primary">{protocol.title}</h3>
          <p className="text-xs text-text-secondary mt-0.5">
            <strong>Indicação:</strong> {protocol.indication}
          </p>
        </div>

        {hasAllergyWarning && (
          <div className="p-2.5 rounded-xl bg-rose-100/80 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200 font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>
              ATENÇÃO: O paciente possui registro de alergia compatível com fármacos deste protocolo ({patientAllergies}).
            </span>
          </div>
        )}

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

        {protocol.contraindications && (
          <p className="text-[11px] text-rose-600 dark:text-rose-400">
            <strong>Contraindicações:</strong> {protocol.contraindications}
          </p>
        )}

        {protocol.notes && (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 italic">
            Nota clínica: {protocol.notes}
          </p>
        )}
      </div>
    );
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
                Diretrizes baseadas no CFO, AHA e sociedades de especialidades, com pesquisa rápida na internet.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Specialties Filter Bar */}
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3 bg-white dark:bg-zinc-900">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim() && filteredProtocols.length === 0 && !isSearchingOnline) {
                    e.preventDefault();
                    handleSearchOnline();
                  }
                }}
                placeholder="Buscar por protocolo, antibiótico, analgésico, siso, gestante..."
                className="w-full bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl pl-10 pr-16 py-2 text-sm text-text-primary placeholder:text-zinc-400 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs text-zinc-400 hover:text-zinc-600 absolute right-3 top-1/2 -translate-y-1/2"
                >
                  Limpar
                </button>
              )}
            </div>

            {isSearchingOnline ? (
              <button
                type="button"
                onClick={handleCancelOnlineSearch}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-text-primary border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs sm:text-sm font-semibold transition-colors shrink-0"
              >
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Cancelar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSearchOnline()}
                disabled={!searchQuery.trim()}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors shadow-xs shrink-0"
              >
                <Globe className="w-4 h-4" />
                <span>Pesquisar na internet</span>
              </button>
            )}
          </div>

          {/* Quick Online Searches */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-text-secondary mr-1">Pesquisas rápidas:</span>
            {QUICK_ONLINE_QUERIES.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isSearchingOnline}
                onClick={() => handleSearchOnline(chip)}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 border border-zinc-200/70 dark:border-zinc-700/70 transition-colors disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Specialty Filter Chips */}
          <div className="flex overflow-x-auto gap-1.5 pb-1 hide-scrollbar">
            {SPECIALTIES_LIST.map((spec) => (
              <button
                key={spec.id}
                type="button"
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
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Online Search Results Section */}
          {(isSearchingOnline || onlineError || onlineResults.length > 0) && (
            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-indigo-900 dark:text-indigo-200">
                  <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Resultados da internet</span>
                </div>
                {!isSearchingOnline && (
                  <button
                    type="button"
                    onClick={handleClearOnlineResults}
                    className="text-xs text-zinc-500 hover:text-text-primary underline"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {isSearchingOnline && (
                <div className="flex items-center gap-2.5 text-xs text-text-secondary py-3">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
                  <span>Buscando diretrizes clínicas atualizadas e posologias na internet...</span>
                </div>
              )}

              {onlineError && !isSearchingOnline && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{onlineError}</span>
                </div>
              )}

              {onlineSummary && !isSearchingOnline && (
                <p className="text-xs text-text-secondary leading-relaxed">{onlineSummary}</p>
              )}

              {onlineResults.length > 0 && !isSearchingOnline && (
                <div className="space-y-3">
                  {onlineResults.map((protocol) => renderProtocolCard(protocol, true))}
                </div>
              )}

              {onlineSources.length > 0 && !isSearchingOnline && (
                <div className="pt-2 border-t border-indigo-200/60 dark:border-indigo-800/40">
                  <span className="text-[11px] font-semibold text-text-secondary block mb-1.5">
                    Fontes consultadas:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {onlineSources.map((src, idx) => (
                      <a
                        key={`${src.url}-${idx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-indigo-600 dark:text-indigo-400 hover:underline max-w-xs truncate"
                        title={src.url}
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {onlineResults.length > 0 && !isSearchingOnline && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Confira sempre dosagens, interações medicamentosas e particularidades do paciente antes de emitir a receita.
                </p>
              )}
            </div>
          )}

          {/* Local Protocols */}
          {filteredProtocols.length === 0 ? (
            <div className="text-center py-10 text-zinc-400 space-y-3">
              <Pill className="w-10 h-10 mx-auto opacity-50" />
              <p className="text-sm font-medium">Nenhum protocolo local encontrado para essa busca.</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {searchQuery.trim() && !isSearchingOnline && !hasSearchedOnline && (
                  <button
                    type="button"
                    onClick={() => handleSearchOnline()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Pesquisar &quot;{searchQuery.trim()}&quot; na internet</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedSpecialty('all');
                  }}
                  className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                >
                  Limpar filtros de busca
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {onlineResults.length > 0 && (
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                  Protocolos da Biblioteca Local
                </h4>
              )}
              {filteredProtocols.map((protocol) => renderProtocolCard(protocol, false))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
