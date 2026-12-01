import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, Send, Bell, UserCheck, ChevronDown } from 'lucide-react';
import { LabJob } from '../../types';
import {
  buildLabFollowUpMessage,
  buildLabNewOrderMessage,
  buildPatientReadyMessage,
  openWhatsAppWithMessage,
} from '../../utils/labUtils';

interface LabWhatsAppMenuProps {
  job: LabJob;
  patientPhone?: string;
  clinicName?: string;
  compact?: boolean;
}

export const LabWhatsAppMenu: React.FC<LabWhatsAppMenuProps> = ({
  job,
  patientPhone,
  clinicName,
  compact = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const resolvedPatientPhone = patientPhone || job.patientPhone;
  const hasLabPhone = Boolean(job.labPhone && job.labPhone.replace(/\D/g, '').length > 0);
  const hasPatientPhone = Boolean(resolvedPatientPhone && resolvedPatientPhone.replace(/\D/g, '').length > 0);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  if (!hasLabPhone && !hasPatientPhone) {
    return (
      <span
        className="inline-flex items-center justify-center p-1.5 text-zinc-300 dark:text-zinc-600 cursor-not-allowed"
        title="Cadastre o telefone do laboratório ou do paciente para enviar mensagem no WhatsApp"
      >
        <MessageCircle size={15} />
      </span>
    );
  }

  return (
    <div className="relative inline-block" ref={menuRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={
          compact
            ? 'inline-flex items-center gap-1 p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 rounded-lg transition-colors'
            : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 rounded-lg transition-colors'
        }
        title="Enviar mensagem via WhatsApp"
      >
        <MessageCircle size={14} />
        {!compact && <span>WhatsApp</span>}
        <ChevronDown size={12} className="opacity-70" />
      </button>

      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 mt-1.5 w-64 bg-surface border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-40 py-1.5 overflow-hidden"
        >
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-text-secondary border-b border-zinc-100 dark:border-zinc-800">
            Mensagens Rápidas
          </div>

          <button
            type="button"
            disabled={!hasLabPhone}
            onClick={() => {
              if (!job.labPhone) return;
              openWhatsAppWithMessage(job.labPhone, buildLabNewOrderMessage(job, clinicName));
              setIsOpen(false);
            }}
            className="w-full text-left px-3 py-2 text-xs flex items-start gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Send size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-text-primary">Enviar pedido completo (Lab)</p>
              <p className="text-[11px] text-text-secondary">
                {hasLabPhone ? job.labPhone : 'Sem telefone do laboratório'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasLabPhone}
            onClick={() => {
              if (!job.labPhone) return;
              openWhatsAppWithMessage(job.labPhone, buildLabFollowUpMessage(job));
              setIsOpen(false);
            }}
            className="w-full text-left px-3 py-2 text-xs flex items-start gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Bell size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-text-primary">Cobrar / Consultar status (Lab)</p>
              <p className="text-[11px] text-text-secondary">
                {hasLabPhone ? 'Confirma prazo e andamento' : 'Sem telefone do laboratório'}
              </p>
            </div>
          </button>

          <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

          <button
            type="button"
            disabled={!hasPatientPhone}
            onClick={() => {
              if (!resolvedPatientPhone) return;
              openWhatsAppWithMessage(
                resolvedPatientPhone,
                buildPatientReadyMessage(job, clinicName)
              );
              setIsOpen(false);
            }}
            className="w-full text-left px-3 py-2 text-xs flex items-start gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <UserCheck size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-text-primary">Avisar paciente (Pronto/Chegou)</p>
              <p className="text-[11px] text-text-secondary">
                {hasPatientPhone ? resolvedPatientPhone : 'Paciente sem telefone cadastrado'}
              </p>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};
