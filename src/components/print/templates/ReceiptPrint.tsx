import React from 'react';
import { ClinicProfile, useClinicProfile } from '../../../hooks/useClinicProfile';
import {
  formatCroDisplay,
  formatCurrencyBRL,
  formatDateBR,
  numberToBRLWords,
  translatePaymentMethod,
} from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface ReceiptPrintProps {
  receiptNumber?: string;
  patientName: string;
  patientCpf?: string;
  payerName?: string;
  payerCpf?: string;
  amount: number;
  date: unknown;
  description?: string;
  paymentMethod?: string;
  twoCopies?: boolean;
  clinicOverride?: Partial<ClinicProfile>;
}

export const ReceiptPrint: React.FC<ReceiptPrintProps> = ({
  receiptNumber,
  patientName,
  patientCpf,
  payerName,
  payerCpf,
  amount,
  date,
  description = 'Serviços odontológicos prestados',
  paymentMethod,
  twoCopies = true,
  clinicOverride,
}) => {
  const profile = useClinicProfile(clinicOverride);
  const amountBRL = formatCurrencyBRL(amount);
  const amountWords = numberToBRLWords(amount);
  const dateFormatted = formatDateBR(date);
  const croText = formatCroDisplay(profile.cro);
  const docCode = receiptNumber || `REC-${new Date().getFullYear()}`;

  const renderBody = (viaLabel: string, compact: boolean) => (
    <div className={compact ? 'space-y-2.5' : 'space-y-5'}>
      <div className="flex items-center justify-between bg-slate-50 border border-slate-300 rounded-md px-3.5 py-2 avoid-break">
        <div>
          <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500 block">
            Recibo Nº
          </span>
          <span className="text-xs font-mono font-bold text-slate-900">{docCode}</span>
        </div>
        <div className="text-center">
          <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500 block">
            Forma de Pagamento
          </span>
          <span className="text-xs font-semibold text-slate-800">
            {translatePaymentMethod(paymentMethod)}
          </span>
        </div>
        <div className="text-right">
          <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500 block">
            Valor Recebido
          </span>
          <span className="text-sm font-black font-mono text-slate-900">{amountBRL}</span>
        </div>
      </div>

      <div
        className={`font-serif text-slate-900 text-justify ${
          compact ? 'text-[11px] leading-[1.6]' : 'text-[14px] leading-[1.85]'
        }`}
      >
        {(payerName && payerName.trim() !== '' && payerName.trim() !== (patientName || '').trim()) ||
        (payerCpf && payerCpf.trim() !== '' && payerCpf.trim() !== (patientCpf || '').trim()) ? (
          <p className="indent-6">
            Recebi de <strong>{payerName || patientName || 'Responsável não identificado'}</strong>,
            inscrito(a) no CPF sob o nº <strong>{payerCpf || patientCpf || '___________________'}</strong>, a
            importância de <strong>{amountBRL}</strong> (<em>{amountWords}</em>), referente à
            prestação de serviços odontológicos ao(à) paciente{' '}
            <strong>{patientName || 'Paciente não identificado'}</strong>
            {patientCpf ? ` (CPF ${patientCpf})` : ''}: <strong>{description}</strong>, realizados na
            data de <strong>{dateFormatted}</strong>.
          </p>
        ) : (
          <p className="indent-6">
            Recebi de <strong>{patientName || 'Paciente não identificado'}</strong>, inscrito(a) no
            CPF sob o nº <strong>{patientCpf || '___________________'}</strong>, a importância de{' '}
            <strong>{amountBRL}</strong> (<em>{amountWords}</em>), referente à prestação de serviços
            odontológicos: <strong>{description}</strong>, realizados na data de{' '}
            <strong>{dateFormatted}</strong>.
          </p>
        )}
        <p className="mt-2">
          Pelo presente instrumento, dou plena, geral e irrevogável quitação da quantia acima
          especificada.
        </p>
      </div>

      <div
        className={`border border-slate-200 rounded bg-slate-50 px-3 py-2 text-slate-600 avoid-break ${
          compact ? 'text-[8px]' : 'text-[9px]'
        }`}
      >
        <p>
          <strong>Emitente:</strong> {profile.dentistName}
          {croText ? ` · ${croText}` : ''}
          {profile.cpfCnpj ? ` · CPF/CNPJ: ${profile.cpfCnpj}` : ''}
        </p>
        <p className="mt-0.5 text-slate-500">
          Para dedução no IRPF de profissionais autônomos (Pessoa Física), confirme também a
          emissão eletrônica via aplicativo oficial <strong>Receita Saúde</strong> (ou NFS-e no
          caso de clínica Pessoa Jurídica).
        </p>
      </div>
    </div>
  );

  if (twoCopies) {
    return (
      <PrintSheet>
        <div className="flex-1 flex flex-col justify-between pb-6 border-b border-dashed border-slate-400">
          <div>
            <PrintHeader
              clinic={clinicOverride}
              compact
              title="Recibo de Serviços Odontológicos"
              via={`1ª VIA — PACIENTE (${viaLabelPlaceholder('paciente')})`}
            />
            {renderBody('1ª VIA — PACIENTE', true)}
          </div>
          <PrintFooter
            clinic={clinicOverride}
            compact
            signatureMode="dentist"
            showCpfCnpj
            date={dateFormatted}
          />
        </div>

        <div className="flex-1 flex flex-col justify-between pt-6">
          <div>
            <PrintHeader
              clinic={clinicOverride}
              compact
              title="Recibo de Serviços Odontológicos"
              via={`2ª VIA — CONSULTÓRIO (${viaLabelPlaceholder('clinica')})`}
            />
            {renderBody('2ª VIA — CONSULTÓRIO', true)}
          </div>
          <PrintFooter
            clinic={clinicOverride}
            compact
            signatureMode="dentist"
            showCpfCnpj
            date={dateFormatted}
          />
        </div>
      </PrintSheet>
    );
  }

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title="Recibo de Prestação de Serviços Odontológicos"
        subtitle="Comprovante de Pagamento e Quitação"
        via="VIA ÚNICA"
      />
      <div className="flex-1 py-4">{renderBody('VIA ÚNICA', false)}</div>
      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        showCpfCnpj
        date={dateFormatted}
      />
    </PrintSheet>
  );
};

function viaLabelPlaceholder(kind: 'paciente' | 'clinica'): string {
  return kind === 'paciente' ? 'COMPROVANTE' : 'ARQUIVO';
}
