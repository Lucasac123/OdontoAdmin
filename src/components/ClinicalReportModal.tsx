import React, { useState, useEffect } from 'react';
import { X, Printer, Copy, Check, FileText, User, Stethoscope } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useClinicProfile } from '../hooks/useClinicProfile';
import { usePrint } from '../context/PrintContext';
import { formatCroDisplay, formatDateLongBR } from '../utils/printUtils';
import { ClinicalReportPrint } from './print/templates/ClinicalReportPrint';

interface ClinicalReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportContent: string;
  defaultPatientName?: string;
  defaultMode?: string;
}

export const ClinicalReportModal: React.FC<ClinicalReportModalProps> = ({
  isOpen,
  onClose,
  reportContent,
  defaultPatientName = '',
  defaultMode = 'Clínica Geral'
}) => {
  const clinicProfile = useClinicProfile();
  const { printDocument, isPrinting } = usePrint();
  const [patientName, setPatientName] = useState(defaultPatientName || 'Paciente em Avaliação');
  const [dentistName, setDentistName] = useState(clinicProfile.dentistName);
  const [cro, setCro] = useState(formatCroDisplay(clinicProfile.cro) || 'CRO-UF');
  const [clinicName, setClinicName] = useState(clinicProfile.clinicName);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPatientName(defaultPatientName || 'Paciente em Avaliação');
      setDentistName(clinicProfile.dentistName);
      setCro(formatCroDisplay(clinicProfile.cro) || 'CRO-UF');
      setClinicName(clinicProfile.clinicName);
    }
  }, [isOpen, defaultPatientName, clinicProfile.dentistName, clinicProfile.cro, clinicProfile.clinicName]);

  const currentDate = formatDateLongBR();

  const handlePrint = async () => {
    await printDocument({
      orientation: 'portrait',
      documentTitle: `Laudo Clínico - ${patientName}`,
      content: (
        <ClinicalReportPrint
          clinicName={clinicName}
          patientName={patientName}
          dentistName={dentistName}
          cro={cro}
          modality={defaultMode}
          reportContent={reportContent}
          date={currentDate}
        />
      ),
    });
  };

  const handleCopy = () => {
    const textToCopy = `LAUDO ODONTOLÓGICO CLÍNICO\n${clinicName}\nData: ${currentDate}\nPaciente: ${patientName}\nEspecialidade: ${defaultMode}\nProfissional: ${dentistName} - ${cro}\n\nPARECER CLÍNICO:\n${reportContent}`;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm print:p-0 print:bg-white print:static">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl rounded-2xl w-full max-w-3xl flex flex-col max-h-[92vh] overflow-hidden print:border-none print:shadow-none print:w-full print:max-w-none print:max-h-none print:rounded-none"
        >
          {/* Header Bar - Hidden in Print */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/40 shrink-0 print:hidden">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Laudo & Parecer Clínico Odontológico
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Copiar texto do laudo"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiado!' : 'Copiar'}</span>
              </button>
              <button
                onClick={handlePrint}
                disabled={isPrinting}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                title="Imprimir ou Salvar em PDF"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isPrinting ? 'Preparando...' : 'Imprimir / PDF'}</span>
              </button>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Printable Report Canvas */}
          <div className="flex-1 overflow-y-auto p-6 sm:p-10 space-y-6 text-zinc-900 dark:text-zinc-100 print:p-8 print:text-black print:overflow-visible">
            
            {/* Timbre do Consultório */}
            <div className="border-b-2 border-indigo-600 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Stethoscope className="w-6 h-6 text-indigo-600 print:text-black" />
                  <input
                    type="text"
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    className="text-lg font-semibold tracking-tight bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-indigo-500 focus:outline-none w-full max-w-md"
                    placeholder="Nome do Consultório"
                  />
                </div>
                <p className="text-xs text-zinc-500 mt-1">Odontologia Especializada & Diagnóstico por Imagem</p>
              </div>
              <div className="text-left sm:text-right font-mono tabular-nums text-xs text-zinc-500">
                <p>Data do Parecer: {currentDate}</p>
                <p>Modalidade: {defaultMode}</p>
              </div>
            </div>

            {/* Metadados do Paciente & Profissional */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-zinc-50 dark:bg-zinc-800/40 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 print:border-zinc-300 print:bg-transparent">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block">Paciente</label>
                <div className="flex items-center gap-1.5">
                  <User className="w-4 h-4 text-zinc-400" />
                  <input
                    type="text"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    className="text-sm font-bold bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-indigo-500 focus:outline-none w-full"
                    placeholder="Nome Completo do Paciente"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block">Cirurgião(ã)-Dentista Responsável</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={dentistName}
                    onChange={(e) => setDentistName(e.target.value)}
                    className="text-sm font-semibold bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-indigo-500 focus:outline-none w-3/5"
                    placeholder="Nome do Dentista"
                  />
                  <input
                    type="text"
                    value={cro}
                    onChange={(e) => setCro(e.target.value)}
                    className="text-xs font-mono tabular-nums text-zinc-500 bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-indigo-500 focus:outline-none w-2/5"
                    placeholder="CRO"
                  />
                </div>
              </div>
            </div>

            {/* Corpo do Laudo / Parecer */}
            <div className="space-y-3">
              <h4 className="text-xs uppercase font-semibold tracking-wider text-indigo-700 dark:text-indigo-400 border-b border-zinc-200 dark:border-zinc-800 pb-1.5 print:text-black print:border-black">
                Achados Clínicos, Diagnóstico & Conduta Recomendada
              </h4>
              <div className="text-sm leading-relaxed font-sans text-zinc-800 dark:text-zinc-200 print:text-black markdown-body">
                <Markdown remarkPlugins={[remarkGfm]}>{reportContent}</Markdown>
              </div>
            </div>

            {/* Rodapé e Área de Assinatura */}
            <div className="pt-12 mt-8 border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-6 print:pt-16 print:border-zinc-400">
              <p className="text-[10px] text-zinc-400 max-w-sm text-center sm:text-left">
                Documento gerado para apoio à decisão clínica e documentação interna do paciente.
              </p>
              <div className="text-center w-64">
                <div className="border-b border-zinc-400 dark:border-zinc-600 mb-2 w-full" />
                <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200 print:text-black">{dentistName}</p>
                <p className="text-[11px] font-mono tabular-nums text-zinc-500">{cro}</p>
              </div>
            </div>

          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
