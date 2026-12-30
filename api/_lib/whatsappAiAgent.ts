import type {
  Appointment,
  Patient,
  WhatsAppBotConfig,
  WhatsAppConversationMessage,
} from '../../src/types.js';
import {
  formatDateBR,
  getAvailableSlotsForDate,
  getSaoPauloNowParts,
  getUpcomingAvailabilitySummary,
  isSlotAvailable,
  parseLocalDateTimeISO,
  phonesMatch,
} from '../../src/utils/whatsappScheduling.js';
import { fsAddDoc, fsPatchDoc } from './firestoreRest.js';
import { buildGeminiFunctionDeclarations, buildOpenAITools } from '../../src/utils/aiActionRegistry.js';
import { findNextFutureAppointment } from '../../src/utils/appointmentEngine.js';
import { FREE_NATIVE_PROVIDERS, getConfiguredNativeProviders, getNativeProviderKey, isServerFreeNativeModel, type FreeNativeProvider } from './freeNativeCatalog.js';
import {
  buildGeminiEndpointUrl,
  getGeminiBackendsForKey,
  getPrimaryServerGeminiKey,
  sanitizeEnvValue,
} from './envKeys.js';

export interface RunAgentInput {
  dentistId: string;
  clinicName: string;
  dentistName: string;
  fromPhone: string;
  senderName?: string;
  patientText: string;
  history: WhatsAppConversationMessage[];
  config: WhatsAppBotConfig;
  patients: Patient[];
  appointments: Appointment[];
  matchedPatient: Patient | null;
  verbalIdentity?: {
    instagramHandle?: string;
    neighborhoodCity?: string;
    signature?: string;
    differentials?: string;
    avoidWords?: string;
  };
}

export interface RunAgentResult {
  replyText: string;
  patientId?: string;
  patientName: string;
  appointmentId?: string;
  scheduledNow: boolean;
  confirmedNow?: boolean;
  handoffTriggered: boolean;
  handoffReason?: string;
  toolUsed?: string;
}

const GEMINI_TOOLS = buildGeminiFunctionDeclarations();

function getServerGeminiKey(): string {
  return getPrimaryServerGeminiKey();
}

export async function runWhatsAppAiAgent(
  input: RunAgentInput
): Promise<RunAgentResult> {
  const apiKey = getServerGeminiKey();
  // Sem chave Gemini, o agente usa os provedores nativos gratuitos abaixo (OpenAI tools).

  const now = new Date();
  const spNow = getSaoPauloNowParts(now);

  let currentPatient = input.matchedPatient;
  let currentPatientName =
    currentPatient?.name || input.senderName || `Paciente ${input.fromPhone.slice(-4)}`;
  const localAppointments = [...input.appointments];

  let scheduledNow = false;
  let confirmedNow = false;
  let appointmentId: string | undefined;
  let handoffTriggered = false;
  let handoffReason: string | undefined;
  const toolsUsed: string[] = [];

  const executeTool = async (fnName: string, args: Record<string, any>): Promise<Record<string, any>> => {
    toolsUsed.push(fnName);
  let toolOutput: Record<string, any> = {};

  if (fnName === 'consultar_horarios_disponiveis') {
    const targetDate = typeof args.data === 'string' ? args.data.trim() : '';
    if (targetDate) {
      const dayAvail = getAvailableSlotsForDate(
        targetDate,
        input.config,
        localAppointments,
        now
      );
      toolOutput = dayAvail;
    } else {
      const upcoming = getUpcomingAvailabilitySummary(
        input.config.advanceBookingDays || 14,
        input.config,
        localAppointments,
        now
      );
      toolOutput = { diasDisponiveis: upcoming };
    }
  } else if (fnName === 'agendar_consulta') {
    if (input.config.bookingMode === 'info_only') {
      toolOutput = {
        sucesso: false,
        erro: 'A clínica configurou o atendente apenas para informações. Ofereça transferir para um atendente humano.',
      };
    } else {
      const nomePaciente = String(
        args.nome_paciente || currentPatientName
      ).trim();
      const dataStr = String(args.data || '').trim();
      const horarioStr = String(args.horario || '').trim();
      const motivo = String(args.motivo || 'Avaliação odontológica').trim();

      if (!isSlotAvailable(dataStr, horarioStr, input.config, localAppointments, now)) {
        const avail = getAvailableSlotsForDate(
          dataStr,
          input.config,
          localAppointments,
          now
        );
        toolOutput = {
          sucesso: false,
          erro: 'Este horário não está disponível.',
          horariosAlternativos: avail.slots.slice(0, 6),
        };
      } else {
        if (!currentPatient) {
          const newPatientPayload: Omit<Patient, 'id'> = {
            dentistId: input.dentistId,
            responsibleDentistId:
              input.config.defaultDentistId || input.dentistId,
            name: nomePaciente,
            phone: input.fromPhone,
            source: 'WhatsApp IA',
            status: 'Em Tratamento',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          const createdPatientId = await fsAddDoc(
            'patients',
            newPatientPayload
          );
          currentPatient = {
            id: createdPatientId,
            ...newPatientPayload,
          };
        }
        currentPatientName = currentPatient.name;

        const apptDate = parseLocalDateTimeISO(dataStr, horarioStr);
        const prefix =
          input.config.bookingMode === 'pending_confirmation'
            ? '[Pré-agendamento WhatsApp - Confirmar] '
            : '[Agendado via WhatsApp IA] ';
        const apptPayload: Omit<Appointment, 'id'> = {
          dentistId: input.dentistId,
          responsibleDentistId:
            input.config.defaultDentistId || input.dentistId,
          patientId: currentPatient.id,
          patientName: currentPatient.name,
          date: apptDate.toISOString(),
          duration: input.config.appointmentDurationMinutes || 45,
          notes: `${prefix}${motivo}`,
          status: 'scheduled',
          createdAt: new Date().toISOString(),
        };
        appointmentId = await fsAddDoc('appointments', apptPayload);
        localAppointments.push({ id: appointmentId, ...apptPayload });
        scheduledNow = true;

        toolOutput = {
          sucesso: true,
          appointmentId,
          dataBR: formatDateBR(dataStr),
          horario: horarioStr,
          modo: input.config.bookingMode,
        };
      }
    }
  } else if (fnName === 'listar_consultas_paciente') {
    const nowMs = now.getTime();
    const futureAppts = localAppointments
      .filter((a) => {
        if (a.status !== 'scheduled') return false;
        const ms = new Date(a.date).getTime();
        if (!Number.isFinite(ms) || ms < nowMs) return false;
        if (currentPatient && a.patientId === currentPatient.id) return true;
        const p = input.patients.find((pt) => pt.id === a.patientId);
        return Boolean(p && phonesMatch(p.phone, input.fromPhone));
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    toolOutput = {
      consultas: futureAppts.map((a) => {
        const sp = getSaoPauloNowParts(new Date(a.date));
        return {
          id: a.id,
          dataBR: formatDateBR(sp.dateStr),
          data: sp.dateStr,
          horario: `${String(Math.floor(sp.minutesOfDay / 60)).padStart(
            2,
            '0'
          )}:${String(sp.minutesOfDay % 60).padStart(2, '0')}`,
          observacoes: a.notes || '',
        };
      }),
    };
  } else if (fnName === 'confirmar_consulta') {
    const nowMs = now.getTime();
    const targetAppt = findNextFutureAppointment(localAppointments, (a) => {
        if (currentPatient && a.patientId === currentPatient.id) return true;
        const p = input.patients.find((pt) => pt.id === a.patientId);
        return Boolean(p && phonesMatch(p.phone, input.fromPhone));
      }, now);

    if (!targetAppt) {
      toolOutput = {
        sucesso: false,
        erro: 'Nenhuma consulta futura encontrada para este número.',
      };
    } else {
      const confirmedAtIso = new Date().toISOString();
      await fsPatchDoc('appointments', targetAppt.id, {
        confirmationStatus: 'confirmed',
        confirmedAt: confirmedAtIso,
      });
      targetAppt.confirmationStatus = 'confirmed';
      targetAppt.confirmedAt = confirmedAtIso;
      confirmedNow = true;
      appointmentId = targetAppt.id;
      const sp = getSaoPauloNowParts(new Date(targetAppt.date));
      toolOutput = {
        sucesso: true,
        acao: 'confirmada',
        dataBR: formatDateBR(sp.dateStr),
        horario: `${String(Math.floor(sp.minutesOfDay / 60)).padStart(
          2,
          '0'
        )}:${String(sp.minutesOfDay % 60).padStart(2, '0')}`,
      };
    }
  } else if (fnName === 'cancelar_ou_reagendar_consulta') {
    const acao = String(args.acao || '').toLowerCase();
    const nowMs = now.getTime();
    const targetAppt = findNextFutureAppointment(localAppointments, (a) => {
        if (currentPatient && a.patientId === currentPatient.id) return true;
        const p = input.patients.find((pt) => pt.id === a.patientId);
        return Boolean(p && phonesMatch(p.phone, input.fromPhone));
      }, now);

    if (!targetAppt) {
      toolOutput = {
        sucesso: false,
        erro: 'Nenhuma consulta futura encontrada para este número.',
      };
    } else if (acao === 'cancelar' && args.confirmado !== true) {
      toolOutput = { sucesso: false, erro: 'Cancelar exige confirmação explícita do paciente. Pergunte se pode cancelar e só chame de novo com confirmado=true após o sim.' };
    } else if (acao === 'cancelar') {
      await fsPatchDoc('appointments', targetAppt.id, {
        status: 'cancelled',
      });
      targetAppt.status = 'cancelled';
      toolOutput = { sucesso: true, acao: 'cancelada' };
    } else if (acao === 'reagendar') {
      const novaData = String(args.nova_data || '').trim();
      const novoHorario = String(args.novo_horario || '').trim();
      if (
        !isSlotAvailable(
          novaData,
          novoHorario,
          input.config,
          localAppointments,
          now
        )
      ) {
        const avail = getAvailableSlotsForDate(
          novaData,
          input.config,
          localAppointments,
          now
        );
        toolOutput = {
          sucesso: false,
          erro: 'Novo horário indisponível.',
          horariosAlternativos: avail.slots.slice(0, 6),
        };
      } else {
        const newIso = parseLocalDateTimeISO(
          novaData,
          novoHorario
        ).toISOString();
        await fsPatchDoc('appointments', targetAppt.id, {
          date: newIso,
          confirmationStatus: 'pending',
          reminderSentAt: '',
        });
        targetAppt.date = newIso;
        targetAppt.confirmationStatus = 'pending';
        targetAppt.reminderSentAt = '';
        scheduledNow = true;
        appointmentId = targetAppt.id;
        toolOutput = {
          sucesso: true,
          acao: 'reagendada',
          dataBR: formatDateBR(novaData),
          horario: novoHorario,
        };
      }
    } else {
      toolOutput = { sucesso: false, erro: 'Ação inválida.' };
    }
  } else if (fnName === 'transferir_para_humano') {
    handoffTriggered = true;
    handoffReason = String(args.motivo || 'Solicitação de atendimento humano');
    toolOutput = { sucesso: true, transferido: true };
  }

    return toolOutput;
  };

  const bookingBehaviorText =
    input.config.bookingMode === 'auto_schedule'
      ? 'Você PODE confirmar agendamentos, confirmar presença, remarcar e cancelar diretamente na agenda usando as ferramentas disponíveis.'
      : input.config.bookingMode === 'pending_confirmation'
        ? 'Você PODE registrar pré-agendamentos usando agendar_consulta e deve informar ao paciente que a recepção confirmará o horário em breve.'
        : 'Você NÃO deve criar agendamentos diretamente; informe horários apenas para referência e use transferir_para_humano quando o paciente quiser marcar.';

  const verbalSection = input.verbalIdentity
    ? [
        input.verbalIdentity.neighborhoodCity
          ? `- Localização/bairro: ${input.verbalIdentity.neighborhoodCity}`
          : '',
        input.verbalIdentity.instagramHandle
          ? `- Instagram oficial: ${input.verbalIdentity.instagramHandle}`
          : '',
        input.verbalIdentity.differentials
          ? `- Diferenciais: ${input.verbalIdentity.differentials}`
          : '',
        input.verbalIdentity.avoidWords
          ? `- Expressões que você NÃO deve usar: ${input.verbalIdentity.avoidWords}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const systemInstruction = `Você é a secretária virtual de atendimento via WhatsApp da clínica "${input.clinicName}" (dentista responsável: ${input.dentistName}).
Data e hora atual em Brasília: ${spNow.dateStr} (${Math.floor(spNow.minutesOfDay / 60)
    .toString()
    .padStart(2, '0')}:${(spNow.minutesOfDay % 60).toString().padStart(2, '0')}).
Paciente atual: ${currentPatientName} | Telefone: ${input.fromPhone} | Cadastro existente: ${
    currentPatient ? 'Sim' : 'Não'
  }.

DIRETRIZES DA CLÍNICA:
- Mensagem de boas-vindas de referência: ${input.config.welcomeMessage}
- Informações da clínica: ${input.config.clinicInfo || 'Não informado.'}
- ${bookingBehaviorText}
${verbalSection ? `\nIDENTIDADE VERBAL DA CLÍNICA:\n${verbalSection}` : ''}

REGRAS ÉTICAS E DE SEGURANÇA (CFO-118/2012):
1. NUNCA invente horários. Sempre chame consultar_horarios_disponiveis antes de informar disponibilidade.
2. NUNCA informe preços, valores, descontos, promoções ou parcelas. Se perguntarem preço, diga com cordialidade que valores são definidos após avaliação clínica presencial e ofereça transferir_para_humano ou agendar uma avaliação.
3. NUNCA faça diagnóstico clínico ou prescreva medicamentos.
4. Se o paciente relatar dor intensa, sangramento, inchaço ou trauma, priorize transferir_para_humano imediatamente.
5. Para agendar, peça o nome completo (se ainda não tiver) e confirme data + horário antes de chamar agendar_consulta.
6. Se o paciente confirmar presença de uma consulta já agendada (ex: respondendo "Sim", "Confirmo", "Estarei aí" a um lembrete), chame confirmar_consulta imediatamente para atualizar a agenda.
7. Escreva respostas curtas, naturais e acolhedoras para WhatsApp em português do Brasil (máximo 3-4 frases por mensagem).
8. Para CANCELAR, pergunte antes "Posso cancelar sua consulta?" e só chame cancelar_ou_reagendar_consulta com confirmado=true após o sim explícito. Remarcar também pede confirmação do paciente na conversa.
9. Se a mensagem indicar [Áudio enviado pelo paciente no WhatsApp], explique com simpatia que no momento você só lê mensagens de texto e peça para o paciente escrever em poucas palavras ou ofereça transferir para a equipe. Se indicar [Foto/imagem enviada...] ou [Documento/arquivo enviado...], agradeça o envio e avise que a equipe clínica/recepção vai analisar o material (chame transferir_para_humano se parecer urgência ou exame clínico).`;

  const contents: any[] = input.history
    .slice(-12)
    .filter((m) => m.text && m.text.trim())
    .map((m) => ({
      role: m.role === 'patient' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));

  contents.push({
    role: 'user',
    parts: [{ text: input.patientText }],
  });

  // ── Ramo GRATUITO sem Gemini: Mistral/OpenRouter :free/OpenCode (OpenAI tools) ──
  if (!apiKey) {
    const openAiMessages: any[] = [
      { role: 'system', content: systemInstruction },
      ...input.history.slice(-12).filter((m) => m.text && m.text.trim()).map((m) => ({
        role: m.role === 'patient' ? 'user' : 'assistant',
        content: m.text,
      })),
      { role: 'user', content: input.patientText },
    ];
    const nativeProviders = getConfiguredNativeProviders();
    if (nativeProviders.length === 0) {
      throw new Error('Nenhum provedor de IA gratuito configurado no servidor (Gemini, Mistral, OpenRouter ou OpenCode).');
    }
    let freeReply = '';
    let handledBy: FreeNativeProvider | null = null;
    let usedModel = '';
    for (let round = 0; round < 4 && !freeReply; round++) {
      let didToolCall = false;
      for (const provider of nativeProviders) {
        const entry = getNativeProviderKey(provider);
        if (!entry) continue;
        const spec = FREE_NATIVE_PROVIDERS[provider];
        const models = spec.models.balanced.filter((m) => isServerFreeNativeModel(provider, m));
        for (const model of models) {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${entry.key}`,
          };
          if (provider === 'openrouter') {
            headers['HTTP-Referer'] = 'https://odonto-admin.vercel.app';
            headers['X-Title'] = 'OdontoAdmin';
          }
          let data: any = null;
          try {
            const res = await fetch(spec.chatUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify({ model, messages: openAiMessages, tools: buildOpenAITools(), temperature: 0.3 }),
              signal: AbortSignal.timeout(45000),
            });
            if (!res.ok) continue;
            data = await res.json().catch(() => null);
          } catch {
            continue;
          }
          const msg = data?.choices?.[0]?.message;
          if (!msg) continue;
          handledBy = provider;
          usedModel = model;
          if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            openAiMessages.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
            for (const call of msg.tool_calls) {
              const fnName = String(call?.function?.name || '');
              let args: Record<string, any> = {};
              try { args = JSON.parse(String(call?.function?.arguments || '{}')); } catch {}
              const toolOutput = await executeTool(fnName, args);
              openAiMessages.push({ role: 'tool', tool_call_id: call?.id || fnName, content: JSON.stringify(toolOutput) });
            }
            didToolCall = true;
            break;
          }
          if (typeof msg.content === 'string' && msg.content.trim()) {
            freeReply = msg.content.trim();
            break;
          }
        }
        if (didToolCall || freeReply) break;
      }
      if (!didToolCall && !freeReply) break;
    }
    void handledBy;
    void usedModel;
    if (!freeReply) {
      freeReply = handoffTriggered
        ? 'Entendi! Já encaminhei sua mensagem para nossa equipe de recepção, que vai responder por aqui em instantes.'
        : 'Recebi sua mensagem! Como posso ajudar com o seu atendimento odontológico hoje?';
    }
    return {
      replyText: freeReply,
      patientId: currentPatient?.id,
      patientName: currentPatientName,
      appointmentId,
      scheduledNow,
      confirmedNow,
      handoffTriggered,
      handoffReason,
      toolUsed: toolsUsed.length > 0 ? Array.from(new Set(toolsUsed)).join(', ') : undefined,
    };
  }

  const configuredModel = sanitizeEnvValue(process.env.WHATSAPP_GEMINI_MODEL);
  const candidateModels = Array.from(
    new Set([
      ...(configuredModel &&
      !configuredModel.startsWith('gemini-2.5-') &&
      !configuredModel.startsWith('gemini-2.0-') &&
      !configuredModel.startsWith('gemini-1.5-')
        ? [configuredModel]
        : []),
      'gemini-4-hydrogen',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
    ])
  );
  const candidateBackends = getGeminiBackendsForKey(apiKey);
  let activeBackend = candidateBackends[0];
  let activeModel = candidateModels[0];

  let finalReply = '';

  for (let round = 0; round < 4; round++) {
    const modelsToTry = round === 0 ? candidateModels : [activeModel];
    const backendsToTry = round === 0 ? candidateBackends : [activeBackend];
    let res: Response | null = null;
    let lastErrTxt = '';

    outer: for (const model of modelsToTry) {
      const generationConfig: Record<string, any> = {
        maxOutputTokens: 600,
      };
      if (!model.startsWith('gemini-4')) {
        generationConfig.temperature = 0.3;
      }

      const requestPayload = JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: GEMINI_TOOLS,
        generationConfig,
      });

      for (const backend of backendsToTry) {
        const endpoint = buildGeminiEndpointUrl(backend, model, 'generateContent');
        const attempt = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: requestPayload,
        });

        if (attempt.ok) {
          activeBackend = backend;
          activeModel = model;
          res = attempt;
          break outer;
        }

        lastErrTxt = await attempt.text().catch(() => '');
        res = attempt;
        const isModelRetryable =
          attempt.status === 404 ||
          attempt.status === 429 ||
          attempt.status === 503;
        const isAuthOrKeyErr =
          attempt.status === 401 ||
          attempt.status === 403 ||
          (attempt.status === 400 && /api.?key/i.test(lastErrTxt));
        if (!isAuthOrKeyErr && !isModelRetryable) {
          break outer;
        }
        if (isModelRetryable && !isAuthOrKeyErr) {
          break; // try next model
        }
      }
    }

    if (!res || !res.ok) {
      throw new Error(`Gemini HTTP ${res?.status || 502}: ${lastErrTxt}`);
    }

    const data = (await res.json()) as any;
    const candidate = data?.candidates?.[0];
    const parts: any[] = candidate?.content?.parts || [];

    const functionCalls = parts.filter((p) => p?.functionCall);
    const textParts = parts
      .filter((p) => typeof p?.text === 'string')
      .map((p) => p.text);

    if (functionCalls.length === 0) {
      finalReply = textParts.join('\n').trim();
      break;
    }

    contents.push({
      role: 'model',
      parts,
    });

    const responseParts: any[] = [];

    for (const part of functionCalls) {
      const fnName = String(part.functionCall?.name || '');
      const args = (part.functionCall?.args || {}) as Record<string, any>;
      toolsUsed.push(fnName);

      const toolOutput = await executeTool(fnName, args);
      responseParts.push({
        functionResponse: {
          name: fnName,
          response: toolOutput,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  if (!finalReply) {
    finalReply = handoffTriggered
      ? 'Entendi! Já encaminhei sua mensagem para nossa equipe de recepção, que vai responder por aqui em instantes.'
      : 'Recebi sua mensagem! Como posso ajudar com o seu atendimento odontológico hoje?';
  }

  return {
    replyText: finalReply,
    patientId: currentPatient?.id,
    patientName: currentPatientName,
    appointmentId,
    scheduledNow,
    confirmedNow,
    handoffTriggered,
    handoffReason,
    toolUsed: toolsUsed.length > 0 ? Array.from(new Set(toolsUsed)).join(', ') : undefined,
  };
}
