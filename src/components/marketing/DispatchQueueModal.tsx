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
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-4 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-5xl bg-surface border border-border-subtle rounded-xl shadow-lg z-[70] flex flex-col max-h-[90vh] overflow-hidden"
          >
            {/* Header */}
            <div className="p-5 border-b border-border-subtle bg-bg/50 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0">
                  <Send className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div>
                  <h2 className="text-base font-medium text-text-primary">
                    Fila de envio assistido (1 a 1)
                  </h2>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Envie individualmente via WhatsApp Web com registro automático
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-text-secondary hover:text-text-primary hover:bg-surface-raised rounded-lg transition-colors cursor-pointer"
                aria-label="Fechar fila de envio"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Progress Bar */}
            <div className="px-5 py-3 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 text-xs font-medium tabular-nums">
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
                <div className="flex-1 h-1.5 bg-bg rounded-full overflow-hidden border border-border-subtle">
                  <div
                    className="h-full bg-accent transition-colors duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="text-xs font-mono tabular-nums font-medium text-accent">
                  {progressPercent}%
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
              {/* Left: Active Patient Card */}
              <div className="md:col-span-8 p-5 flex flex-col gap-4">
                {isFinished && (
                  <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" strokeWidth={1.5} />
                      <div>
                        <p className="text-sm font-medium text-text-primary">
                          Fila finalizada
                        </p>
                        <p className="text-xs text-text-secondary tabular-nums">
                          {counts.sent} contato(s) registrado(s) · {counts.skipped} pulado(s)
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-9 px-4 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      Concluir fila
                    </button>
                  </div>
                )}

                {currentItem ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 p-4 rounded-lg bg-bg border border-border-subtle">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono tabular-nums font-medium text-accent">
                            Paciente {currentIndex + 1} de {counts.total}
                          </span>
                          {currentItem.status === 'sent' && (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              · Enviado
                            </span>
                          )}
                          {currentItem.status === 'skipped' && (
                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                              · Pulado
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-medium text-text-primary mt-1">
                          {currentItem.patient.name}
                        </h3>
                        <p className="text-xs text-text-secondary tabular-nums mt-0.5">
                          {currentItem.patient.phone || 'Sem telefone cadastrado'}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 text-xs text-text-secondary tabular-nums">
                        {currentInsight?.openDealsTotalValue ? (
                          <span className="px-2.5 py-1 rounded-md bg-surface border border-border-subtle">
                            Orçamento aberto: R${' '}
                            {currentInsight.openDealsTotalValue.toLocaleString(
                              'pt-BR',
                              { minimumFractionDigits: 2 }
                            )}
                          </span>
                        ) : null}
                        {currentInsight?.daysSinceLastContact !== null &&
                          currentInsight?.daysSinceLastContact !== undefined && (
                            <span className="px-2.5 py-1 rounded-md bg-surface border border-border-subtle">
                              Último contato há {currentInsight.daysSinceLastContact}d
                            </span>
                          )}
                      </div>
                    </div>

                    {!currentItem.phone && (
                      <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                        Este paciente não possui telefone válido com DDD para abrir o WhatsApp. Você pode pular ou copiar o texto.
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-medium text-text-secondary">
                          Mensagem personalizada para {currentItem.patient.name.split(' ')[0]}
                        </label>
                        {currentItem.message !== currentItem.defaultMessage && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCurrentMessage(currentItem.defaultMessage)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                            Restaurar modelo
                          </button>
                        )}
                      </div>
                      <textarea
                        value={currentItem.message}
                        onChange={(e) => updateCurrentMessage(e.target.value)}
                        className="w-full h-44 p-3.5 bg-bg border border-border-subtle rounded-lg focus:border-accent outline-none text-sm text-text-primary leading-relaxed resize-none"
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
                          className="h-9 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-secondary border border-border-subtle disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
                          Anterior
                        </button>
                        <button
                          type="button"
                          onClick={handleSkip}
                          className="h-9 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-secondary border border-border-subtle flex items-center gap-1.5 cursor-pointer"
                        >
                          <SkipForward className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Pular
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={handleCopyAndMark}
                          className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-primary border border-border-subtle flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                          {copiedCurrent ? 'Copiado' : 'Copiar e marcar'}
                        </button>
                        <button
                          type="button"
                          disabled={!currentItem.phone || !currentItem.message.trim()}
                          onClick={handleOpenWhatsAppAndMark}
                          className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-40 flex items-center gap-2 cursor-pointer"
                        >
                          <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
                          Abrir WhatsApp e próximo
                          <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-12 text-center text-sm text-text-secondary">
                    Nenhum paciente elegível na fila
                  </div>
                )}
              </div>

              {/* Right: Queue List */}
              <div className="md:col-span-4 p-4 bg-bg/30 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-secondary flex items-center gap-2">
                    <Users className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                    Lista da fila ({counts.total})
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
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          isCurrent
                            ? 'border-accent bg-accent/8'
                            : 'border-border-subtle bg-surface hover:bg-surface-raised'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-text-primary truncate tabular-nums">
                            {idx + 1}. {item.patient.name}
                          </p>
                          <p className="text-[11px] text-text-secondary truncate tabular-nums">
                            {item.patient.phone || 'Sem telefone'}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            item.status === 'sent'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.status === 'skipped'
                                ? 'text-amber-600 dark:text-amber-400'
                                : item.status === 'invalid_phone'
                                  ? 'text-red-500'
                                  : 'text-text-muted'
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
