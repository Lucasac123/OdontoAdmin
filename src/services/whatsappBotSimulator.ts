import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  Appointment,
  Patient,
  WhatsAppBotConfig,
  WhatsAppConversationMessage,
} from '../types';
import { StudioVerbalIdentity } from '../types/marketingStudio';
import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  formatDateBR,
  getAvailableSlotsForDate,
  getSaoPauloNowParts,
  getUpcomingAvailabilitySummary,
  isSlotAvailable,
  matchesHandoffKeyword,
  parseLocalDateTimeISO,
  phonesMatch,
} from '../utils/whatsappScheduling';
import { findNextFutureAppointment } from '../utils/appointmentEngine';
import { applyCentralAiConfigToWhatsApp, buildCentralAiConfig } from '../utils/centralAiConfig';
import { generateContentRouterStream } from './aiRouter';
import { buildInventoryAiRouterConfig } from './inventoryAiService';

export interface SimulatorTurnParams {
  dentistId: string;
  clinicProfile: ClinicProfile;
  config: WhatsAppBotConfig;
  patientName: string;
  patientPhone: string;
  userText: string;
  history: WhatsAppConversationMessage[];
  patients: Patient[];
  appointments: Appointment[];
  persistToFirestore: boolean;
  verbalIdentity?: StudioVerbalIdentity;
  signal?: AbortSignal;
}

export interface SimulatorTurnResult {
  replyText: string;
  toolUsed?: string;
  handoffTriggered: boolean;
  scheduledNow: boolean;
  simulatedAppointment?: Appointment;
  simulatedPatient?: Patient;
  cancelledAppointmentId?: string;
  rescheduledAppointment?: { id: string; date: string };
  confirmedAppointmentId?: string;
}

interface ParsedAiActionResponse {
  reply?: string;
  action?: {
    type?:
      | 'none'
      | 'check_slots'
      | 'book'
      | 'confirm'
      | 'list_appointments'
      | 'cancel'
      | 'reschedule'
      | 'handoff';
    date?: string;
    time?: string;
    patientName?: string;
    reason?: string;
    confirmado?: boolean;
  };
}

function extractJsonObject(raw: string): ParsedAiActionResponse | null {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as ParsedAiActionResponse;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]) as ParsedAiActionResponse;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function runWhatsAppBotSimulationTurn(
  params: SimulatorTurnParams
): Promise<SimulatorTurnResult> {
  params.config = applyCentralAiConfigToWhatsApp(params.config, buildCentralAiConfig({ clinicProfile: params.clinicProfile, whatsAppConfig: params.config }));
  const now = new Date();
  const spNow = getSaoPauloNowParts(now);

  // 1. Keyword handoff check (mirrors real webhook)
  const matchedKw = matchesHandoffKeyword(
    params.userText,
    params.config.handoffKeywords
  );
  if (matchedKw) {
    return {
      replyText:
        'Entendi! Para cuidar disso com toda atenção, encaminhei sua mensagem para nossa equipe de atendimento. Em instantes alguém da clínica continuará por aqui.',
      toolUsed: `handoff_keyword:${matchedKw}`,
      handoffTriggered: true,
      scheduledNow: false,
    };
  }

  let matchedPatient =
    params.patients.find((p) => phonesMatch(p.phone, params.patientPhone)) ||
    null;
  const localAppointments = [...params.appointments];
  const toolsUsed: string[] = [];

  let scheduledNow = false;
  let handoffTriggered = false;
  let simulatedAppointment: Appointment | undefined;
  let simulatedPatient: Patient | undefined;
  let cancelledAppointmentId: string | undefined;
  let rescheduledAppointment: { id: string; date: string } | undefined;
  let confirmedAppointmentId: string | undefined;

  const bookingRule =
    params.config.bookingMode === 'auto_schedule'
      ? 'Você PODE confirmar agendamentos (book), confirmar presença (confirm), remarcar (reschedule) e cancelar (cancel).'
      : params.config.bookingMode === 'pending_confirmation'
        ? 'Você PODE registrar pré-agendamentos usando action.type="book" avisando que a recepção confirmará.'
        : 'Modo info_only: NÃO agende diretamente; use action.type="handoff" se o paciente pedir agendamento.';

  const verbalRules = params.verbalIdentity
    ? [
        params.verbalIdentity.neighborhoodCity
          ? `- Localização da clínica: ${params.verbalIdentity.neighborhoodCity}`
          : '',
        params.verbalIdentity.instagramHandle
          ? `- Instagram: ${params.verbalIdentity.instagramHandle}`
          : '',
        params.verbalIdentity.differentials
          ? `- Diferenciais da clínica: ${params.verbalIdentity.differentials}`
          : '',
        params.verbalIdentity.avoidWords
          ? `- Expressões que você NÃO deve usar: ${params.verbalIdentity.avoidWords}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const systemInstruction = `Você é a secretária virtual de WhatsApp da clínica "${params.clinicProfile.clinicName}" (dentista: ${params.clinicProfile.dentistName}).
Data/hora atual em Brasília: ${spNow.dateStr} (${String(
    Math.floor(spNow.minutesOfDay / 60)
  ).padStart(2, '0')}:${String(spNow.minutesOfDay % 60).padStart(2, '0')}).
Paciente: ${matchedPatient?.name || params.patientName} | Telefone: ${params.patientPhone} | Cadastrado: ${
    matchedPatient ? 'Sim' : 'Não'
  }.

INFORMAÇÕES DA CLÍNICA:
- Boas-vindas: ${params.config.welcomeMessage}
- Detalhes: ${params.config.clinicInfo || 'Não informado.'}
- ${bookingRule}
${verbalRules ? `\nIDENTIDADE DA CLÍNICA:\n${verbalRules}` : ''}

REGRAS ÉTICAS (CFO-118/2012):
1. NUNCA invente horários. Antes de sugerir ou confirmar horários, chame action.type="check_slots".
2. NUNCA informe preços, descontos, promoções ou parcelas. Se perguntarem valores, responda educadamente que são definidos após avaliação clínica presencial e ofereça agendar avaliação ou transferir para recepção.
3. NUNCA faça diagnóstico ou prescreva medicamentos. Em casos de dor intensa/urgência, use action.type="handoff".
4. Se o paciente confirmar presença em uma consulta já marcada (ex: "Sim", "Confirmo"), chame action.type="confirm".

FORMATO OBRIGATÓRIO DE RESPOSTA (APENAS JSON VÁLIDO):
{
  "action": {
    "type": "none" | "check_slots" | "book" | "confirm" | "list_appointments" | "cancel" | "reschedule" | "handoff",
    "date": "AAAA-MM-DD (opcional)",
    "time": "HH:mm (opcional)",
    "patientName": "Nome completo (opcional)",
    "reason": "Motivo curto (opcional)"
  },
  "reply": "Mensagem final curta em português para enviar ao paciente (deixe vazio apenas se estiver aguardando retorno de uma ação intermediária como check_slots)"
}`;

  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);

  const conversationMessages: any[] = params.history
    .slice(-10)
    .filter((m) => m.text && m.text.trim())
    .map((m) => ({
      role: m.role === 'patient' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));

  conversationMessages.push({
    role: 'user',
    parts: [{ text: params.userText }],
  });

  let finalReply = '';

  for (let round = 0; round < 3; round++) {
    let rawChunkText = '';
    const stream = generateContentRouterStream(
      providersPriority,
      apiKeys,
      conversationMessages,
      systemInstruction,
      params.signal,
      {
        responseMimeType: 'application/json',
        temperature: 0.3,
      }
    );

    for await (const chunk of stream) {
      if (chunk.text) rawChunkText += chunk.text;
    }

    const parsed = extractJsonObject(rawChunkText);
    if (!parsed) {
      finalReply = rawChunkText.trim();
      break;
    }

    const actionType = parsed.action?.type || 'none';
    if (actionType === 'none') {
      finalReply = (parsed.reply || '').trim();
      break;
    }

    const canonicalTool = ({ check_slots: 'consultar_horarios_disponiveis', book: 'agendar_consulta', confirm: 'confirmar_consulta', list_appointments: 'listar_consultas_paciente', cancel: 'cancelar_ou_reagendar_consulta', reschedule: 'cancelar_ou_reagendar_consulta', handoff: 'transferir_para_humano' } as Record<string, string>)[actionType] || actionType;
    toolsUsed.push(canonicalTool);
    let toolFeedback = '';

    if (actionType === 'check_slots') {
      const targetDate = (parsed.action?.date || '').trim();
      if (targetDate) {
        const res = getAvailableSlotsForDate(
          targetDate,
          params.config,
          localAppointments,
          now
        );
        toolFeedback = JSON.stringify(res);
      } else {
        const summary = getUpcomingAvailabilitySummary(
          params.config.advanceBookingDays || 14,
          params.config,
          localAppointments,
          now
        );
        toolFeedback = JSON.stringify({ diasDisponiveis: summary });
      }
    } else if (actionType === 'book') {
      if (params.config.bookingMode === 'info_only') {
        toolFeedback = JSON.stringify({
          sucesso: false,
          erro: 'Modo apenas informativo ativo. Ofereça transferir para humano.',
        });
      } else {
        const dateStr = (parsed.action?.date || '').trim();
        const timeStr = (parsed.action?.time || '').trim();
        const nome = (
          parsed.action?.patientName ||
          matchedPatient?.name ||
          params.patientName
        ).trim();
        const motivo = (
          parsed.action?.reason || 'Avaliação odontológica'
        ).trim();

        if (
          !dateStr ||
          !timeStr ||
          !isSlotAvailable(
            dateStr,
            timeStr,
            params.config,
            localAppointments,
            now
          )
        ) {
          const avail = dateStr
            ? getAvailableSlotsForDate(
                dateStr,
                params.config,
                localAppointments,
                now
              )
            : null;
          toolFeedback = JSON.stringify({
            sucesso: false,
            erro: 'Horário indisponível ou inválido.',
            horariosAlternativos: avail?.slots.slice(0, 6) || [],
          });
        } else {
          if (!matchedPatient) {
            const patientPayload: Omit<Patient, 'id'> = {
              dentistId: params.dentistId,
              responsibleDentistId:
                params.config.defaultDentistId || params.dentistId,
              name: nome,
              phone: params.patientPhone,
              source: 'WhatsApp IA',
              status: 'Em Tratamento',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            if (params.persistToFirestore) {
              const pRef = await addDoc(
                collection(db, 'patients'),
                patientPayload
              );
              matchedPatient = { id: pRef.id, ...patientPayload };
            } else {
              matchedPatient = {
                id: `sim_patient_${Date.now()}`,
                ...patientPayload,
              };
            }
            simulatedPatient = matchedPatient;
          }

          const apptDate = parseLocalDateTimeISO(dateStr, timeStr);
          const prefix =
            params.config.bookingMode === 'pending_confirmation'
              ? '[Pré-agendamento WhatsApp - Confirmar] '
              : '[Agendado via WhatsApp IA] ';
          const apptPayload: Omit<Appointment, 'id'> = {
            dentistId: params.dentistId,
            responsibleDentistId:
              params.config.defaultDentistId || params.dentistId,
            patientId: matchedPatient.id,
            patientName: matchedPatient.name,
            date: apptDate.toISOString(),
            duration: params.config.appointmentDurationMinutes || 45,
            notes: `${prefix}${motivo}`,
            status: 'scheduled',
            createdAt: new Date().toISOString(),
          };

          let apptId = `sim_appt_${Date.now()}`;
          if (params.persistToFirestore) {
            const aRef = await addDoc(
              collection(db, 'appointments'),
              apptPayload
            );
            apptId = aRef.id;
          }

          const createdAppt: Appointment = { id: apptId, ...apptPayload };
          localAppointments.push(createdAppt);
          simulatedAppointment = createdAppt;
          scheduledNow = true;

          toolFeedback = JSON.stringify({
            sucesso: true,
            gravadoNaAgendaReal: params.persistToFirestore,
            dataBR: formatDateBR(dateStr),
            horario: timeStr,
            modo: params.config.bookingMode,
          });
        }
      }
    } else if (actionType === 'list_appointments') {
      const nowMs = now.getTime();
      const list = localAppointments
        .filter((a) => {
          if (a.status !== 'scheduled') return false;
          const ms = new Date(a.date).getTime();
          if (!Number.isFinite(ms) || ms < nowMs) return false;
          return matchedPatient ? a.patientId === matchedPatient.id : false;
        })
        .map((a) => {
          const sp = getSaoPauloNowParts(new Date(a.date));
          return {
            id: a.id,
            dataBR: formatDateBR(sp.dateStr),
            horario: `${String(Math.floor(sp.minutesOfDay / 60)).padStart(
              2,
              '0'
            )}:${String(sp.minutesOfDay % 60).padStart(2, '0')}`,
            notes: a.notes || '',
          };
        });
      toolFeedback = JSON.stringify({ consultas: list });
    } else if (actionType === 'confirm') {
      const target = matchedPatient ? findNextFutureAppointment(localAppointments, (a) => a.patientId === matchedPatient!.id, now) : null;

      if (!target) {
        toolFeedback = JSON.stringify({
          sucesso: false,
          erro: 'Nenhuma consulta futura encontrada para este paciente.',
        });
      } else {
        const confirmedAtIso = new Date().toISOString();
        if (params.persistToFirestore) {
          await updateDoc(doc(db, 'appointments', target.id), {
            confirmationStatus: 'confirmed',
            confirmedAt: confirmedAtIso,
          });
        }
        target.confirmationStatus = 'confirmed';
        target.confirmedAt = confirmedAtIso;
        confirmedAppointmentId = target.id;
        const sp = getSaoPauloNowParts(new Date(target.date));
        toolFeedback = JSON.stringify({
          sucesso: true,
          acao: 'confirmada',
          dataBR: formatDateBR(sp.dateStr),
          horario: `${String(Math.floor(sp.minutesOfDay / 60)).padStart(
            2,
            '0'
          )}:${String(sp.minutesOfDay % 60).padStart(2, '0')}`,
        });
      }
    } else if (actionType === 'cancel' || actionType === 'reschedule') {
      const nowMs = now.getTime();
      const target = localAppointments
        .filter((a) => {
          if (a.status !== 'scheduled') return false;
          const ms = new Date(a.date).getTime();
          return (
            Number.isFinite(ms) &&
            ms >= nowMs &&
            matchedPatient &&
            a.patientId === matchedPatient.id
          );
        })
        .sort(
          (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
        )[0];

      if (!target) {
        toolFeedback = JSON.stringify({
          sucesso: false,
          erro: 'Nenhuma consulta futura encontrada para este paciente.',
        });
      } else if (actionType === 'cancel' && parsed.action?.confirmado !== true) {
        toolFeedback = JSON.stringify({ sucesso: false, erro: 'Cancelar exige confirmação explícita do paciente (confirmado=true após o sim).' });
      } else if (actionType === 'cancel') {
        if (params.persistToFirestore) {
          await updateDoc(doc(db, 'appointments', target.id), {
            status: 'cancelled',
          });
        }
        target.status = 'cancelled';
        cancelledAppointmentId = target.id;
        toolFeedback = JSON.stringify({ sucesso: true, acao: 'cancelada' });
      } else {
        const novaData = (parsed.action?.date || '').trim();
        const novoHorario = (parsed.action?.time || '').trim();
        if (
          !novaData ||
          !novoHorario ||
          !isSlotAvailable(
            novaData,
            novoHorario,
            params.config,
            localAppointments,
            now
          )
        ) {
          const avail = novaData
            ? getAvailableSlotsForDate(
                novaData,
                params.config,
                localAppointments,
                now
              )
            : null;
          toolFeedback = JSON.stringify({
            sucesso: false,
            erro: 'Novo horário indisponível.',
            horariosAlternativos: avail?.slots.slice(0, 6) || [],
          });
        } else {
          const newIso = parseLocalDateTimeISO(
            novaData,
            novoHorario
          ).toISOString();
          if (params.persistToFirestore) {
            await updateDoc(doc(db, 'appointments', target.id), {
              date: newIso,
            });
          }
          target.date = newIso;
          rescheduledAppointment = { id: target.id, date: newIso };
          scheduledNow = true;
          toolFeedback = JSON.stringify({
            sucesso: true,
            acao: 'reagendada',
            dataBR: formatDateBR(novaData),
            horario: novoHorario,
          });
        }
      }
    } else if (actionType === 'handoff') {
      handoffTriggered = true;
      toolFeedback = JSON.stringify({
        sucesso: true,
        transferidoParaHumano: true,
        motivo: parsed.action?.reason || 'Solicitação do paciente',
      });
      if (parsed.reply && parsed.reply.trim()) {
        finalReply = parsed.reply.trim();
        break;
      }
    }

    conversationMessages.push({
      role: 'model',
      parts: [{ text: rawChunkText }],
    });
    conversationMessages.push({
      role: 'user',
      parts: [
        {
          text: `RESULTADO DA FERRAMENTA (${actionType}): ${toolFeedback}\nAgora responda em JSON com action.type="none" e o texto final em "reply" para o paciente.`,
        },
      ],
    });
  }

  if (!finalReply) {
    finalReply = handoffTriggered
      ? 'Entendi! Já encaminhei sua mensagem para nossa equipe de recepção, que vai continuar seu atendimento por aqui.'
      : 'Recebi sua mensagem! Como posso ajudar com seu agendamento hoje?';
  }

  return {
    replyText: finalReply,
    toolUsed:
      toolsUsed.length > 0 ? Array.from(new Set(toolsUsed)).join(', ') : undefined,
    handoffTriggered,
    scheduledNow,
    simulatedAppointment,
    simulatedPatient,
    cancelledAppointmentId,
    rescheduledAppointment,
    confirmedAppointmentId,
  };
}
