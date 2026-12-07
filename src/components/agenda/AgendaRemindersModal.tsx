import React, { useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Bell,
  Bot,
  Mail,
  MessageCircle,
  X,
} from 'lucide-react';
import { NotificationSettings, WhatsAppBotConfig } from '../../types';
import {
  channelUsesEmail,
  getAutoReminderStatusSummary,
  insertReminderVariable,
  REMINDER_TEMPLATE_VARIABLES,
  renderAgendaReminderMessage,
} from '../../utils/agendaRemindersUtils';

interface AgendaRemindersModalProps {
  isOpen: boolean;
  notifSettings: NotificationSettings;
  botConfig: WhatsAppBotConfig;
  clinicName: string;
  sampleDentistName?: string;
  onChangeSettings: (next: NotificationSettings) => void;
  onSave: (e: React.FormEvent) => void;
  onClose: () => void;
  onOpenAiAttendantReminders: () => void;
}

export const AgendaRemindersModal: React.FC<AgendaRemindersModalProps> = ({
  isOpen,
  notifSettings,
  botConfig,
  clinicName,
  sampleDentistName,
  onChangeSettings,
  onSave,
  onClose,
  onOpenAiAttendantReminders,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const autoStatus = useMemo(
    () => getAutoReminderStatusSummary(botConfig),
    [botConfig]
  );

  const showEmailFields = channelUsesEmail(notifSettings.type);

  const previewText = useMemo(
    () =>
      renderAgendaReminderMessage(notifSettings.messageTemplate, {
        patientName: 'Mariana Oliveira',
        dateBR: '15/12/2026',
        timeHHMM: '09:30',
        dentistName: sampleDentistName || 'Dr(a). Responsável',
        clinicName: notifSettings.senderName?.trim() || clinicName || 'Clínica',
      }),
    [
      notifSettings.messageTemplate,
      notifSettings.senderName,
      sampleDentistName,
      clinicName,
    ]
  );

  const handleInsertVariable = (variable: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? null;
    const end = el?.selectionEnd ?? null;
    const updated = insertReminderVariable(
      notifSettings.messageTemplate,
      variable,
      start,
      end
    );
    onChangeSettings({
      ...notifSettings,
      messageTemplate: updated,
    });

    if (el && typeof start === 'number') {
      const nextPos = start + variable.length;
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      });
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="agenda-reminders-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-surface rounded-3xl shadow-2xl border border-zinc-200 dark:border-zinc-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="agenda-reminders-modal-title"
                    className="text-lg font-bold text-text-primary leading-tight"
                  >
                    Central de Lembretes
                  </h3>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Integrado com a IA Atendente para evitar duplicidade
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar configurações de lembretes"
                className="p-2 text-text-secondary hover:text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <form
              onSubmit={onSave}
              className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
            >
              {/* Section 1: Automatic WhatsApp Reminders (IA Atendente) */}
              <section className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/40 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        autoStatus.remindersEnabled && autoStatus.botEnabled
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                          : autoStatus.remindersEnabled
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400'
                            : 'bg-zinc-200/80 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      <Bot className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-text-primary">
                          Automático via IA Atendente (WhatsApp)
                        </h4>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                            autoStatus.remindersEnabled && autoStatus.botEnabled
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : autoStatus.remindersEnabled
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {autoStatus.badgeText}
                        </span>
                      </div>
                      <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                        {autoStatus.description}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={onOpenAiAttendantReminders}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-surface border border-indigo-200 dark:border-indigo-500/30 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
                  >
                    Configurar na IA Atendente
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </section>

              {/* Section 2: Manual Dispatch & Gmail (Agenda) */}
              <section className="space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-text-primary flex items-center gap-2">
                    <Mail className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Envio Manual &amp; E-mail (Agenda)
                  </h4>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Disparo sob demanda pelo botão do dia — ideal para E-mail (Gmail) ou abrir o WhatsApp Web sem usar API.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 p-3.5 bg-zinc-50 dark:bg-zinc-900/40 rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <div>
                    <label
                      htmlFor="agenda-manual-button-toggle"
                      className="text-sm font-semibold text-text-primary block cursor-pointer"
                    >
                      Mostrar botão de envio rápido na Agenda
                    </label>
                    <p className="text-xs text-text-secondary">
                      Exibe o atalho no topo do dia para disparar lembretes em lote.
                    </p>
                  </div>
                  <button
                    id="agenda-manual-button-toggle"
                    type="button"
                    role="switch"
                    aria-checked={notifSettings.enabled}
                    onClick={() =>
                      onChangeSettings({
                        ...notifSettings,
                        enabled: !notifSettings.enabled,
                      })
                    }
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      notifSettings.enabled
                        ? 'bg-indigo-600'
                        : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${
                        notifSettings.enabled ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="agenda-reminder-channel"
                    className="block text-xs font-semibold text-text-secondary mb-1.5"
                  >
                    Canal do envio manual
                  </label>
                  <select
                    id="agenda-reminder-channel"
                    value={notifSettings.type}
                    onChange={(e) =>
                      onChangeSettings({
                        ...notifSettings,
                        type: e.target.value as NotificationSettings['type'],
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="whatsapp">WhatsApp Web (manual)</option>
                    <option value="email">E-mail (Gmail)</option>
                    <option value="all">Ambos (WhatsApp Web + E-mail Gmail)</option>
                  </select>
                </div>

                {showEmailFields && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="agenda-sender-email"
                        className="block text-xs font-semibold text-text-secondary mb-1.5"
                      >
                        E-mail do Remetente (Gmail)
                      </label>
                      <input
                        id="agenda-sender-email"
                        type="email"
                        placeholder="ex: clinica@gmail.com"
                        value={notifSettings.senderEmail || ''}
                        onChange={(e) =>
                          onChangeSettings({
                            ...notifSettings,
                            senderEmail: e.target.value,
                          })
                        }
                        className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="agenda-sender-name"
                        className="block text-xs font-semibold text-text-secondary mb-1.5"
                      >
                        Nome do Consultório
                      </label>
                      <input
                        id="agenda-sender-name"
                        type="text"
                        placeholder={clinicName || 'ex: Clínica OdontoVida'}
                        value={notifSettings.senderName || ''}
                        onChange={(e) =>
                          onChangeSettings({
                            ...notifSettings,
                            senderName: e.target.value,
                          })
                        }
                        className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Section 3: Shared Message Template */}
              <section className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div>
                  <label
                    htmlFor="agenda-shared-message-template"
                    className="block text-sm font-bold text-text-primary flex items-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Mensagem Padrão Compartilhada
                  </label>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Sincronizada com a IA Atendente — ao salvar, o mesmo texto vale para o envio manual, E-mail e confirmação automática 24h.
                  </p>
                </div>

                <textarea
                  ref={textareaRef}
                  id="agenda-shared-message-template"
                  value={notifSettings.messageTemplate}
                  onChange={(e) =>
                    onChangeSettings({
                      ...notifSettings,
                      messageTemplate: e.target.value,
                    })
                  }
                  rows={4}
                  className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none leading-relaxed"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-text-secondary mr-1">
                    Inserir variável:
                  </span>
                  {REMINDER_TEMPLATE_VARIABLES.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleInsertVariable(tag)}
                      className="text-[11px] font-mono tabular-nums bg-zinc-100 dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-500/20 hover:text-indigo-700 dark:hover:text-indigo-300 border border-zinc-200 dark:border-zinc-700 px-2 py-1 rounded-lg text-text-secondary transition-colors cursor-pointer"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary mb-1">
                    Prévia da mensagem
                  </p>
                  <p className="text-xs text-text-primary leading-relaxed whitespace-pre-wrap">
                    {previewText}
                  </p>
                </div>
              </section>

              {/* Footer actions */}
              <div className="flex justify-end gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  Salvar Configurações
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
