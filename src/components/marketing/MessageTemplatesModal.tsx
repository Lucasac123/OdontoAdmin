import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  MarketingMessageTemplate,
  MarketingTemplateCategory,
} from '../../types';
import { ClinicProfile } from '../../hooks/useClinicProfile';
import {
  checkCfoCompliance,
  DEFAULT_MARKETING_TEMPLATES,
  MARKETING_TEMPLATE_CATEGORIES,
  MARKETING_VARIABLES,
  renderMarketingMessage,
} from '../../data/marketingTemplates';
import {
  generateMarketingVariationsWithAI,
  MARKETING_AI_TONES,
  MarketingAiTone,
} from '../../services/marketingAiService';

interface MessageTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: MarketingMessageTemplate[];
  initialSelectedId?: string | null;
  clinicProfile: ClinicProfile;
  onSaveTemplates: (updated: MarketingMessageTemplate[]) => Promise<void>;
  onApplyTemplate?: (template: MarketingMessageTemplate) => void;
}

export const MessageTemplatesModal: React.FC<MessageTemplatesModalProps> = ({
  isOpen,
  onClose,
  templates,
  initialSelectedId,
  clinicProfile,
  onSaveTemplates,
  onApplyTemplate,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] =
    useState<MarketingTemplateCategory>('custom');
  const [draftContent, setDraftContent] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [isAiOpen, setIsAiOpen] = useState(false);
  const [aiTone, setAiTone] = useState<MarketingAiTone>('acolhedor');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiVariations, setAiVariations] = useState<string[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const cfoWarnings = useMemo(
    () => checkCfoCompliance(draftContent),
    [draftContent]
  );

  const loadTemplateIntoDraft = (template: MarketingMessageTemplate) => {
    setSelectedId(template.id);
    setIsCreating(false);
    setDraftName(template.name);
    setDraftCategory(template.category);
    setDraftContent(template.content);
    setConfirmDeleteId(null);
    setFeedback(null);
    setAiVariations([]);
    setAiError(null);
  };

  const handleGenerateAiVariations = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const results = await generateMarketingVariationsWithAI({
        baseText: draftContent,
        category: draftCategory,
        tone: aiTone,
        clinicProfile,
      });
      setAiVariations(results);
    } catch (error) {
      setAiError(
        error instanceof Error
          ? error.message
          : 'Erro ao gerar sugestões com IA.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const preferred =
      (initialSelectedId && templates.find((t) => t.id === initialSelectedId)) ||
      templates[0];
    if (preferred) {
      loadTemplateIntoDraft(preferred);
    } else {
      setIsCreating(true);
      setSelectedId(null);
      setDraftName('');
      setDraftCategory('custom');
      setDraftContent('');
      setConfirmDeleteId(null);
      setFeedback(null);
    }
  }, [isOpen, initialSelectedId, templates]);

  const activeTemplate =
    !isCreating && selectedId
      ? templates.find((t) => t.id === selectedId) || null
      : null;

  const handleStartCreate = () => {
    setIsCreating(true);
    setSelectedId(null);
    setDraftName('');
    setDraftCategory('custom');
    setDraftContent('');
    setConfirmDeleteId(null);
    setFeedback(null);
  };

  const handleInsertVariable = (variableKey: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraftContent((prev) => `${prev}${prev ? ' ' : ''}${variableKey}`);
      return;
    }

    const start = el.selectionStart ?? draftContent.length;
    const end = el.selectionEnd ?? draftContent.length;
    const nextValue =
      draftContent.slice(0, start) + variableKey + draftContent.slice(end);
    setDraftContent(nextValue);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + variableKey.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleRestoreDefault = () => {
    if (!activeTemplate) return;
    const factory = DEFAULT_MARKETING_TEMPLATES.find(
      (item) => item.id === activeTemplate.id
    );
    if (!factory) return;
    setDraftName(factory.name);
    setDraftCategory(factory.category);
    setDraftContent(factory.content);
    setFeedback({
      type: 'success',
      text: 'Texto padrão restaurado. Clique em "Salvar modelo" para confirmar.',
    });
  };

  const persistTemplate = async (): Promise<MarketingMessageTemplate | null> => {
    const trimmedName = draftName.trim();
    const trimmedContent = draftContent.trim();

    if (!trimmedName) {
      setFeedback({ type: 'error', text: 'Informe um nome para o modelo.' });
      return null;
    }
    if (!trimmedContent) {
      setFeedback({
        type: 'error',
        text: 'O conteúdo da mensagem não pode ficar vazio.',
      });
      return null;
    }

    const now = new Date().toISOString();
    let savedItem: MarketingMessageTemplate;
    let updatedList: MarketingMessageTemplate[];

    if (isCreating || !activeTemplate) {
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `custom_${crypto.randomUUID()}`
          : `custom_${Date.now()}`;
      savedItem = {
        id,
        name: trimmedName,
        category: draftCategory,
        content: trimmedContent,
        isSystem: false,
        updatedAt: now,
      };
      updatedList = [...templates, savedItem];
    } else {
      savedItem = {
        ...activeTemplate,
        name: trimmedName,
        category: activeTemplate.isSystem
          ? activeTemplate.category
          : draftCategory,
        content: trimmedContent,
        updatedAt: now,
      };
      updatedList = templates.map((item) =>
        item.id === activeTemplate.id ? savedItem : item
      );
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      await onSaveTemplates(updatedList);
      setIsCreating(false);
      setSelectedId(savedItem.id);
      setFeedback({ type: 'success', text: 'Modelo salvo com sucesso!' });
      return savedItem;
    } catch (error) {
      console.error('Erro ao salvar modelo de mensagem:', error);
      setFeedback({
        type: 'error',
        text: 'Não foi possível salvar o modelo. Tente novamente.',
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    const target = templates.find((item) => item.id === id);
    if (!target || target.isSystem) return;

    setIsSaving(true);
    setFeedback(null);
    try {
      const updatedList = templates.filter((item) => item.id !== id);
      await onSaveTemplates(updatedList);
      setConfirmDeleteId(null);
      const next = updatedList[0];
      if (next) {
        loadTemplateIntoDraft(next);
      } else {
        handleStartCreate();
      }
      setFeedback({ type: 'success', text: 'Modelo excluído.' });
    } catch (error) {
      console.error('Erro ao excluir modelo:', error);
      setFeedback({
        type: 'error',
        text: 'Erro ao excluir o modelo. Tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUseInComposer = async () => {
    if (!onApplyTemplate) return;
    if (isCreating) {
      const saved = await persistTemplate();
      if (saved) {
        onApplyTemplate(saved);
        onClose();
      }
      return;
    }

    if (activeTemplate) {
      const hasChanges =
        draftName.trim() !== activeTemplate.name ||
        draftContent.trim() !== activeTemplate.content ||
        draftCategory !== activeTemplate.category;

      if (hasChanges) {
        const saved = await persistTemplate();
        if (saved) {
          onApplyTemplate(saved);
          onClose();
        }
      } else {
        onApplyTemplate(activeTemplate);
        onClose();
      }
    }
  };

  const previewText = renderMarketingMessage(
    draftContent || 'Escreva sua mensagem para visualizar a prévia aqui...',
    { name: 'Maria Silva' },
    clinicProfile
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="fixed inset-4 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-5xl bg-surface border border-border-subtle rounded-3xl shadow-2xl z-[70] flex flex-col max-h-[90vh] overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 p-5 md:p-6 border-b border-border-subtle bg-bg/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg md:text-xl font-bold text-text-primary">
                    Configurar Mensagens Prontas
                  </h2>
                  <p className="text-xs md:text-sm text-text-secondary">
                    Personalize os textos de aniversariantes, preventivo, inativos e crie seus próprios modelos.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-text-secondary hover:text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
                aria-label="Fechar configuração de mensagens"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
              {/* Left Column: Template List */}
              <div className="md:col-span-4 p-4 md:p-5 flex flex-col gap-3 bg-bg/30">
                <button
                  type="button"
                  onClick={handleStartCreate}
                  className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors border ${
                    isCreating
                      ? 'bg-accent text-white border-accent shadow-sm'
                      : 'bg-surface text-accent border-accent/30 hover:bg-accent/10'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  Nova Mensagem
                </button>

                <div className="space-y-2 overflow-y-auto max-h-56 md:max-h-[480px] pr-1">
                  {templates.map((item) => {
                    const meta = MARKETING_TEMPLATE_CATEGORIES[item.category];
                    const isSelected = !isCreating && selectedId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => loadTemplateIntoDraft(item)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-colors ${
                          isSelected
                            ? 'border-accent bg-accent/10 shadow-sm'
                            : 'border-border-subtle bg-surface hover:border-accent/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            {meta.shortLabel}
                          </span>
                          {item.isSystem && (
                            <span className="text-[10px] font-semibold text-text-secondary uppercase tracking-wider">
                              Padrão
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-text-primary truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-text-secondary line-clamp-2 mt-0.5">
                          {item.content}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Editor */}
              <div className="md:col-span-8 p-5 md:p-6 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                      Nome do modelo
                    </label>
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="Ex: Retorno Limpeza 6 meses"
                      className="w-full px-3.5 py-2.5 bg-bg border border-border-subtle rounded-xl focus:ring-2 focus:ring-accent/20 focus:border-accent outline-none text-sm text-text-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                      Categoria
                    </label>
                    <select
                      value={draftCategory}
                      disabled={Boolean(activeTemplate?.isSystem)}
                      onChange={(e) =>
                        setDraftCategory(e.target.value as MarketingTemplateCategory)
                      }
                      className="w-full px-3.5 py-2.5 bg-bg border border-border-subtle rounded-xl focus:ring-2 focus:ring-accent/20 focus:border-accent outline-none text-sm text-text-primary disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                      {Object.entries(MARKETING_TEMPLATE_CATEGORIES).map(
                        ([key, meta]) => (
                          <option key={key} value={key}>
                            {meta.label}
                          </option>
                        )
                      )}
                    </select>
                    {activeTemplate?.isSystem && (
                      <p className="text-[11px] text-text-secondary mt-1">
                        Vinculado automaticamente ao filtro correspondente.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider">
                      Conteúdo da mensagem
                    </label>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setIsAiOpen((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        {isAiOpen ? 'Fechar IA' : 'Gerar com IA'}
                      </button>
                      <span className="text-[11px] font-medium text-text-secondary">
                        {draftContent.length} caracteres
                      </span>
                    </div>
                  </div>
                  <textarea
                    ref={textareaRef}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    placeholder="Escreva o texto padrão da mensagem..."
                    className="w-full h-36 p-4 bg-bg border border-border-subtle rounded-2xl focus:ring-2 focus:ring-accent/20 focus:border-accent outline-none text-sm text-text-primary leading-relaxed resize-none"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-text-secondary mr-1">
                      Inserir variável:
                    </span>
                    {MARKETING_VARIABLES.map((variable) => (
                      <button
                        key={variable.key}
                        type="button"
                        onClick={() => handleInsertVariable(variable.key)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-bg hover:bg-accent/10 text-text-primary hover:text-accent border border-border-subtle transition-colors"
                        title={`Inserir ${variable.label}`}
                      >
                        <code className="text-accent">{variable.key}</code>{' '}
                        <span className="text-text-secondary">({variable.label})</span>
                      </button>
                    ))}
                  </div>
                </div>

                {isAiOpen && (
                  <div className="p-4 rounded-2xl bg-accent/5 border border-accent/20 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {MARKETING_AI_TONES.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setAiTone(t.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              aiTone === t.id
                                ? 'bg-accent text-white border-accent'
                                : 'bg-surface text-text-secondary border-border-subtle hover:text-text-primary'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={handleGenerateAiVariations}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-accent text-white hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        {aiLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        {aiLoading ? 'Gerando...' : 'Gerar 3 opções'}
                      </button>
                    </div>
                    {aiError && (
                      <p className="text-xs text-red-500 font-semibold">{aiError}</p>
                    )}
                    {aiVariations.length > 0 && (
                      <div className="space-y-2">
                        {aiVariations.map((variation, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setDraftContent(variation);
                              setAiVariations([]);
                            }}
                            className="w-full text-left p-3 rounded-xl bg-surface hover:border-accent border border-border-subtle text-xs text-text-primary transition-colors"
                          >
                            <span className="font-bold text-accent block mb-1">
                              Usar opção {idx + 1}
                            </span>
                            {variation}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {cfoWarnings.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs space-y-1.5">
                    <div className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Alerta de Ética Odontológica (CFO-118/2012)
                    </div>
                    {cfoWarnings.map((w, idx) => (
                      <p key={idx} className="text-amber-700/90 dark:text-amber-300/90">
                        <strong>{w.rule}</strong> ("{w.matched}"): {w.suggestion}
                      </p>
                    ))}
                  </div>
                )}

                {/* Live Preview */}
                <div className="bg-bg/70 border border-border-subtle rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-accent" />
                      Prévia da mensagem (exemplo: Maria Silva)
                    </span>
                  </div>
                  <p className="text-xs md:text-sm text-text-primary whitespace-pre-wrap leading-relaxed">
                    {previewText}
                  </p>
                </div>

                {feedback && (
                  <div
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
                      feedback.type === 'success'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                        : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}

                {/* Footer Actions */}
                <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3 mt-auto">
                  <div className="flex items-center gap-2">
                    {activeTemplate?.isSystem && (
                      <button
                        type="button"
                        onClick={handleRestoreDefault}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold text-text-secondary hover:text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-border-subtle transition-colors flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restaurar padrão
                      </button>
                    )}

                    {activeTemplate && !activeTemplate.isSystem && (
                      confirmDeleteId === activeTemplate.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleDeleteTemplate(activeTemplate.id)}
                            className="px-3 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-700 transition-colors"
                          >
                            Confirmar exclusão
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-2 rounded-xl text-xs font-semibold text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeTemplate.id)}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-red-500/20 transition-colors flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir
                        </button>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 ml-auto">
                    {onApplyTemplate && (
                      <button
                        type="button"
                        disabled={isSaving || !draftContent.trim() || !draftName.trim()}
                        onClick={handleUseInComposer}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-accent bg-accent/10 hover:bg-accent/20 border border-accent/20 transition-colors disabled:opacity-40 flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Usar no compositor
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void persistTemplate()}
                      className="px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold text-white bg-accent hover:bg-accent-hover transition-colors disabled:opacity-40 flex items-center gap-2 shadow-sm"
                    >
                      <Save className="w-4 h-4" />
                      {isSaving ? 'Salvando...' : 'Salvar modelo'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
