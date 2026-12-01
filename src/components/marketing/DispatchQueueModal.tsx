import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  RotateCcw,
  Send,
  SkipForward,
  Users,
  X,
} from 'lucide-react';
import {
  MarketingContactLog,
  MarketingTemplateCategory,
  Patient,
} from '../../types';
import { ClinicProfile } from '../../hooks/useClinicProfile';
import {
  normalizeWhatsAppPhone,
  renderMarketingMessage,
} from '../../data/marketingTemplates';
import { PatientMarketingInsight } from '../../utils/marketingAnalytics';

type QueueItemStatus = 'pending' | 'sent' | 'skipped' | 'invalid_phone';

interface QueueItem {
  patient: Patient;
  phone: string | null;
  message: string;
  defaultMessage: string;
  status: QueueItemStatus;
}

interface DispatchQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  patients: Patient[];
  insights: Map<string, PatientMarketingInsight>;
  templateText: string;
  templateMeta: {
    id?: string;
    name?: string;
    category: MarketingTemplateCategory;
  };
  clinicProfile: ClinicProfile;
  onRecordContact: (entry: Omit<MarketingContactLog, 'id'>) => Promise<void>;
}

export const DispatchQueueModal: React.FC<DispatchQueueModalProps> = ({
  isOpen,
  onClose,
  patients,
  insights,
  templateText,
  templateMeta,
  clinicProfile,
  onRecordContact,
}) => {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [copiedCurrent, setCopiedCurrent] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const eligible = patients.filter((p) => !p.marketingOptOut);
    const items: QueueItem[] = eligible.map((patient) => {
      const phone = normalizeWhatsAppPhone(patient.phone);
      const rendered = renderMarketingMessage(
        templateText,
        patient,
        clinicProfile
      );
      return {
        patient,
        phone,
        message: rendered,
        defaultMessage: rendered,
        status: phone ? 'pending' : 'invalid_phone',
      };
    });

    setQueue(items);
    const firstPending = items.findIndex((item) => item.status === 'pending');
    setCurrentIndex(firstPending >= 0 ? firstPending : 0);
    setCopiedCurrent(false);
  }, [isOpen, patients, templateText, clinicProfile]);

  const counts = useMemo(() => {
    let sent = 0;
    let skipped = 0;
    let invalid = 0;
    let pending = 0;
    for (const item of queue) {
      if (item.status === 'sent') sent += 1;
      else if (item.status === 'skipped') skipped += 1;
      else if (item.status === 'invalid_phone') invalid += 1;
      else pending += 1;
    }
    return { sent, skipped, invalid, pending, total: queue.length };
  }, [queue]);

  const currentItem = queue[currentIndex] || null;
  const currentInsight = currentItem
    ? insights.get(currentItem.patient.id) || null
    : null;

  const advanceToNextPending = (updatedQueue: QueueItem[], fromIdx: number) => {
    const afterIdx = updatedQueue.findIndex(
      (item, idx) => idx > fromIdx && item.status === 'pending'
    );
    if (afterIdx >= 0) {
      setCurrentIndex(afterIdx);
      return;
    }
    const anyPending = updatedQueue.findIndex(
      (item) => item.status === 'pending'
    );
    if (anyPending >= 0) {
      setCurrentIndex(anyPending);
    } else if (fromIdx + 1 < updatedQueue.length) {
      setCurrentIndex(fromIdx + 1);
    }
  };

  const updateCurrentMessage = (nextMsg: string) => {
    setQueue((prev) =>
      prev.map((item, idx) =>
        idx === currentIndex ? { ...item, message: nextMsg } : item
      )
    );
  };

  const handleOpenWhatsAppAndMark = async () => {
    if (!currentItem || !currentItem.phone) return;
    const url = `https://wa.me/${currentItem.phone}?text=${encodeURIComponent(
      currentItem.message
    )}`;
    window.open(url, '_blank', 'noopener,noreferrer');

    const updatedQueue = queue.map((item, idx) =>
      idx === currentIndex ? { ...item, status: 'sent' as const } : item
    );
    setQueue(updatedQueue);

    await onRecordContact({
      patientId: currentItem.patient.id,
      patientName: currentItem.patient.name,
      templateId: templateMeta.id,
      templateName: templateMeta.name,
      category: templateMeta.category,
      channel: 'whatsapp',
      messagePreview: currentItem.message.slice(0, 180),
      sentAt: new Date().toISOString(),
    });

    advanceToNextPending(updatedQueue, currentIndex);
  };

  const handleCopyAndMark = async () => {
    if (!currentItem) return;
    try {
      await navigator.clipboard.writeText(currentItem.message);
      setCopiedCurrent(true);
      setTimeout(() => setCopiedCurrent(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }

    const updatedQueue = queue.map((item, idx) =>
      idx === currentIndex ? { ...item, status: 'sent' as const } : item
    );
    setQueue(updatedQueue);

    await onRecordContact({
      patientId: currentItem.patient.id,
      patientName: currentItem.patient.name,
      templateId: templateMeta.id,
      templateName: templateMeta.name,
      category: templateMeta.category,
      channel: 'copy',
      messagePreview: currentItem.message.slice(0, 180),
      sentAt: new Date().toISOString(),
    });

    advanceToNextPending(updatedQueue, currentIndex);
  };

  const handleSkip = () => {
    if (!currentItem) return;
    const updatedQueue = queue.map((item, idx) =>
      idx === currentIndex && item.status === 'pending'
        ? { ...item, status: 'skipped' as const }
        : item
    );
    setQueue(updatedQueue);
    advanceToNextPending(updatedQueue, currentIndex);
  };

  const processedCount = counts.sent + counts.skipped + counts.invalid;
  const progressPercent =
    counts.total > 0 ? Math.round((processedCount / counts.total) * 100) : 0;
  const isFinished = counts.total > 0 && counts.pending === 0;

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
            <div className="p-5 md:p-6 border-b border-border-subtle bg-bg/60 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg md:text-xl font-bold text-text-primary">
                    Fila de Envio Assistido (1 a 1)
                  </h2>
                  <p className="text-xs md:text-sm text-text-secondary">
                    Envie individualmente via WhatsApp Web com registro automático e proteção anti-spam.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-text-secondary hover:text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
                aria-label="Fechar fila de envio"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Progress Bar */}
            <div className="px-5 md:px-6 py-3 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 text-xs font-bold">
                <span className="text-emerald-600 dark:text-emerald-400">
                  Enviados: {counts.sent}
                </span>
                <span className="text-amber-600 dark:text-amber-400">
                  Pulados: {counts.skipped}
                </span>
                {counts.invalid > 0 && (
                  <span className="text-red-500">
                    Sem telefone: {counts.invalid}
                  </span>
                )}
                <span className="text-text-secondary">
                  Restantes: {counts.pending}
                </span>
              </div>
              <div className="flex items-center gap-3 min-w-[180px] flex-1 max-w-xs">
                <div className="flex-1 h-2 bg-bg rounded-full overflow-hidden border border-border-subtle">
                  <div
                    className="h-full bg-accent transition-colors duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="text-xs font-semibold text-accent">
                  {progressPercent}%
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
              {/* Left: Active Patient Card */}
              <div className="md:col-span-8 p-5 md:p-6 flex flex-col gap-4">
                {isFinished && (
                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-text-primary">
                          Fila finalizada!
                        </p>
                        <p className="text-xs text-text-secondary">
                          {counts.sent} contato(s) registrado(s), {counts.skipped} pulado(s).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                    >
                      Concluir Fila
                    </button>
                  </div>
                )}

                {currentItem ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 p-4 rounded-2xl bg-bg border border-border-subtle">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-accent uppercase tracking-wider">
                            Paciente {currentIndex + 1} de {counts.total}
                          </span>
                          {currentItem.status === 'sent' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              Enviado
                            </span>
                          )}
                          {currentItem.status === 'skipped' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              Pulado
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-text-primary mt-1">
                          {currentItem.patient.name}
                        </h3>
                        <p className="text-xs text-text-secondary font-medium mt-0.5">
                          {currentItem.patient.phone || 'Sem telefone cadastrado'}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {currentInsight?.openDealsTotalValue ? (
                          <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20">
                            Orçamento aberto: R${' '}
                            {currentInsight.openDealsTotalValue.toLocaleString(
                              'pt-BR',
                              { minimumFractionDigits: 2 }
                            )}
                          </span>
                        ) : null}
                        {currentInsight?.daysSinceLastContact !== null &&
                          currentInsight?.daysSinceLastContact !== undefined && (
                            <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              Último contato há{' '}
                              {currentInsight.daysSinceLastContact}d
                            </span>
                          )}
                      </div>
                    </div>

                    {!currentItem.phone && (
                      <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        Este paciente não possui telefone válido com DDD para abrir o WhatsApp. Você pode pular ou copiar o texto.
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-bold text-text-secondary uppercase tracking-wider">
                          Mensagem personalizada para {currentItem.patient.name.split(' ')[0]}
                        </label>
                        {currentItem.message !== currentItem.defaultMessage && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCurrentMessage(currentItem.defaultMessage)
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary hover:text-text-primary"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restaurar modelo
                          </button>
                        )}
                      </div>
                      <textarea
                        value={currentItem.message}
                        onChange={(e) => updateCurrentMessage(e.target.value)}
                        className="w-full h-44 p-4 bg-bg border border-border-subtle rounded-2xl focus:ring-2 focus:ring-accent/20 focus:border-accent outline-none text-sm text-text-primary leading-relaxed resize-none"
                      />
                    </div>

                    <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2.5 mt-auto">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={currentIndex === 0}
                          onClick={() =>
                            setCurrentIndex((prev) => Math.max(0, prev - 1))
                          }
                          className="px-3 py-2.5 rounded-xl text-xs font-bold bg-bg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-secondary border border-border-subtle disabled:opacity-40 flex items-center gap-1"
                        >
                          <ChevronLeft className="w-4 h-4" />
                          Anterior
                        </button>
                        <button
                          type="button"
                          onClick={handleSkip}
                          className="px-3 py-2.5 rounded-xl text-xs font-bold bg-bg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-secondary border border-border-subtle flex items-center gap-1.5"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                          Pular
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={handleCopyAndMark}
                          className="px-4 py-2.5 rounded-xl text-xs font-bold bg-bg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-primary border border-border-subtle flex items-center gap-1.5"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedCurrent ? 'Copiado!' : 'Copiar e Marcar'}
                        </button>
                        <button
                          type="button"
                          disabled={!currentItem.phone || !currentItem.message.trim()}
                          onClick={handleOpenWhatsAppAndMark}
                          className="px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold bg-accent hover:bg-accent-hover text-white shadow-sm disabled:opacity-40 flex items-center gap-2"
                        >
                          <ExternalLink className="w-4 h-4" />
                          Abrir WhatsApp e Próximo
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-12 text-center text-sm text-text-secondary">
                    Nenhum paciente elegível na fila.
                  </div>
                )}
              </div>

              {/* Right: Queue List */}
              <div className="md:col-span-4 p-4 md:p-5 bg-bg/30 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-accent" />
                    Lista da Fila ({counts.total})
                  </span>
                </div>
                <div className="space-y-1.5 overflow-y-auto max-h-60 md:max-h-[430px] pr-1">
                  {queue.map((item, idx) => {
                    const isCurrent = idx === currentIndex;
                    return (
                      <button
                        key={item.patient.id}
                        type="button"
                        onClick={() => setCurrentIndex(idx)}
                        className={`w-full text-left p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                          isCurrent
                            ? 'border-accent bg-accent/10 shadow-sm'
                            : 'border-border-subtle bg-surface hover:border-accent/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-text-primary truncate">
                            {idx + 1}. {item.patient.name}
                          </p>
                          <p className="text-[11px] text-text-secondary truncate">
                            {item.patient.phone || 'Sem telefone'}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            item.status === 'sent'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : item.status === 'skipped'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : item.status === 'invalid_phone'
                                  ? 'bg-red-500/10 text-red-500'
                                  : 'bg-bg text-text-secondary'
                          }`}
                        >
                          {item.status === 'sent'
                            ? 'Enviado'
                            : item.status === 'skipped'
                              ? 'Pulado'
                              : item.status === 'invalid_phone'
                                ? 'S/ Tel'
                                : 'Pendente'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
