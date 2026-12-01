import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Search,
  Globe,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  BookmarkPlus,
  Trash2,
  FileSignature,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { motion } from 'motion/react';
import { CONSENT_TEMPLATES } from '../../data/consentTemplates';
import { DocumentTemplate, Patient } from '../../types';
import {
  ConsentTermWebResult,
  searchConsentTermsOnline,
  WebSource,
} from '../../services/protocolSearchService';

interface ConsentTermsModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  dentistName: string;
  clinicName: string;
  teethInput: string;
  savedTerms: DocumentTemplate[];
  onSelectBuiltIn: (templateId: string) => void;
  onSelectCustomTerm: (term: {
    title: string;
    shortDesc: string;
    content: string;
    savedId?: string;
  }) => void;
  onSaveTerm: (title: string, content: string) => Promise<void>;
  onDeleteSavedTerm: (id: string) => void;
}

const QUICK_TERM_QUERIES = [
  'Lentes de contato dental',
  'Bichectomia',
  'Sedação com óxido nitroso',
  'Recusa de tratamento',
];

export const ConsentTermsModal: React.FC<ConsentTermsModalProps> = ({
  isOpen,
  onClose,
  patient,
  dentistName,
  clinicName,
  teethInput,
  savedTerms,
  onSelectBuiltIn,
  onSelectCustomTerm,
  onSaveTerm,
  onDeleteSavedTerm,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [onlineTerms, setOnlineTerms] = useState<ConsentTermWebResult[]>([]);
  const [onlineSources, setOnlineSources] = useState<WebSource[]>([]);
  const [onlineSummary, setOnlineSummary] = useState('');
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [hasSearchedOnline, setHasSearchedOnline] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedOnlineIds, setSavedOnlineIds] = useState<Record<string, boolean>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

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

  const categories = useMemo(() => {
    const builtInCats = Array.from(new Set(CONSENT_TEMPLATES.map((t) => t.category)));
    const list: { id: string; label: string }[] = [{ id: 'all', label: 'Todos' }];
    if (savedTerms.length > 0) {
      list.push({ id: 'saved', label: 'Meus Termos' });
    }
    for (const cat of builtInCats) {
      list.push({ id: cat, label: cat });
    }
    return list;
  }, [savedTerms.length]);

  const filteredSavedTerms = useMemo(() => {
    if (selectedCategory !== 'all' && selectedCategory !== 'saved') return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedTerms;
    return savedTerms.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.content.toLowerCase().includes(q)
    );
  }, [savedTerms, selectedCategory, searchQuery]);

  const filteredBuiltIn = useMemo(() => {
    if (selectedCategory === 'saved') return [];
    const q = searchQuery.trim().toLowerCase();
    return CONSENT_TEMPLATES.filter((tmpl) => {
      if (selectedCategory !== 'all' && tmpl.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        tmpl.title.toLowerCase().includes(q) ||
        tmpl.shortDesc.toLowerCase().includes(q) ||
        tmpl.category.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  if (!isOpen) return null;

  const totalLocalMatches = filteredSavedTerms.length + filteredBuiltIn.length;

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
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
      const result = await searchConsentTermsOnline(
        queryToRun,
        {
          patientName: patient.name,
          cpf: patient.cpf,
          rg: patient.rg,
          dentistName,
          clinicName,
          teeth: teethInput,
        },
        controller.signal
      );
      setOnlineTerms(result.terms);
      setOnlineSources(result.sources);
      setOnlineSummary(result.summary || '');
      if (result.terms.length === 0) {
        setOnlineError('Nenhum modelo de termo foi encontrado para essa pesquisa. Tente especificar o procedimento.');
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

  const handleClearOnline = () => {
    setOnlineTerms([]);
    setOnlineSources([]);
    setOnlineSummary('');
    setOnlineError(null);
    setHasSearchedOnline(false);
  };

  const handleSaveOnlineTerm = async (term: ConsentTermWebResult) => {
    if (savingId === term.id || savedOnlineIds[term.id]) return;
    setSavingId(term.id);
    try {
      await onSaveTerm(term.title, term.content);
      setSavedOnlineIds((prev) => ({ ...prev, [term.id]: true }));
    } finally {
      setSavingId(null);
    }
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
              <FileSignature className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-text-primary">
                Biblioteca de Termos
              </h2>
              <p className="text-xs text-text-secondary">
                Modelos de consentimento e autorizações com pesquisa rápida na internet.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3 bg-white dark:bg-zinc-900">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim() && totalLocalMatches === 0 && !isSearchingOnline) {
                    e.preventDefault();
                    handleSearchOnline();
                  }
                }}
                placeholder="Buscar termo por procedimento, especialidade ou tema..."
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

          {/* Quick Searches */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-text-secondary mr-1">Pesquisas rápidas:</span>
            {QUICK_TERM_QUERIES.map((chip) => (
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

          {/* Category Filter Chips */}
          <div className="flex overflow-x-auto gap-1.5 pb-1 hide-scrollbar">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`text-xs px-3 py-1.5 rounded-lg whitespace-nowrap font-medium transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Terms List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Online Search Results */}
          {(isSearchingOnline || onlineError || onlineTerms.length > 0) && (
            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-indigo-900 dark:text-indigo-200">
                  <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Resultados da internet</span>
                </div>
                {!isSearchingOnline && (
                  <button
                    type="button"
                    onClick={handleClearOnline}
                    className="text-xs text-zinc-500 hover:text-text-primary underline"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {isSearchingOnline && (
                <div className="flex items-center gap-2.5 text-xs text-text-secondary py-3">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
                  <span>Buscando referências de termos odontológicos na internet...</span>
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

              {onlineTerms.length > 0 && !isSearchingOnline && (
                <div className="space-y-3">
                  {onlineTerms.map((term) => {
                    const isSaved = Boolean(savedOnlineIds[term.id]);
                    const isSavingThis = savingId === term.id;
                    return (
                      <div
                        key={term.id}
                        className="bg-white dark:bg-zinc-900 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 p-4 space-y-2.5 shadow-xs"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs px-2.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-semibold">
                              {term.category}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 font-semibold">
                              <Globe className="w-3 h-3" />
                              Internet
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-auto">
                            <button
                              type="button"
                              onClick={() => handleCopy(term.id, term.content)}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
                            >
                              {copiedId === term.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedId === term.id ? 'Copiado!' : 'Copiar'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSaveOnlineTerm(term)}
                              disabled={isSavingThis || isSaved}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-70"
                            >
                              {isSavingThis ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : isSaved ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5" />
                              )}
                              <span>{isSaved ? 'Salvo' : 'Salvar em Meus Termos'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                onSelectCustomTerm({
                                  title: term.title,
                                  shortDesc: term.shortDesc,
                                  content: term.content,
                                });
                                onClose();
                              }}
                              className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs"
                            >
                              <span>Usar Termo</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div>
                          <h3 className="text-sm sm:text-base font-bold text-text-primary">{term.title}</h3>
                          <p className="text-xs text-text-secondary mt-0.5">{term.shortDesc}</p>
                        </div>

                        <p className="text-xs text-text-secondary bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-200/60 dark:border-zinc-700/60 line-clamp-4 whitespace-pre-line">
                          {term.content}
                        </p>
                      </div>
                    );
                  })}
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
            </div>
          )}

          {/* Saved User Terms */}
          {filteredSavedTerms.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                Meus Termos
              </h4>
              <div className="space-y-2">
                {filteredSavedTerms.map((tmpl) => (
                  <div
                    key={tmpl.id}
                    className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500 transition-colors bg-zinc-50 dark:bg-zinc-800/40 flex items-start justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCustomTerm({
                          title: tmpl.title,
                          shortDesc: 'Modelo personalizado salvo em Meus Termos',
                          content: tmpl.content,
                          savedId: tmpl.id,
                        });
                        onClose();
                      }}
                      className="flex-1 text-left space-y-1 min-w-0"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-text-primary truncate">{tmpl.title}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold shrink-0">
                          Salvo
                        </span>
                      </div>
                      <p className="text-xs text-text-secondary line-clamp-2">{tmpl.content}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedTerm(tmpl.id)}
                      className="p-1.5 text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors shrink-0"
                      title="Excluir termo salvo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Built-in Standard Terms */}
          {filteredBuiltIn.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                Modelos Padrão
              </h4>
              <div className="space-y-2">
                {filteredBuiltIn.map((tmpl) => (
                  <div
                    key={tmpl.id}
                    onClick={() => {
                      onSelectBuiltIn(tmpl.id);
                      onClose();
                    }}
                    className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500 cursor-pointer transition-colors bg-zinc-50 dark:bg-zinc-800/40 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-text-primary">{tmpl.title}</span>
                      <span className="text-xs px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold shrink-0">
                        {tmpl.category}
                      </span>
                    </div>
                    <p className="text-xs text-text-secondary">{tmpl.shortDesc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Empty State */}
          {totalLocalMatches === 0 && (
            <div className="text-center py-10 text-zinc-400 space-y-3">
              <FileSignature className="w-10 h-10 mx-auto opacity-50" />
              <p className="text-sm font-medium">Nenhum termo local encontrado para essa busca.</p>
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
                    setSelectedCategory('all');
                  }}
                  className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                >
                  Limpar filtros de busca
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
