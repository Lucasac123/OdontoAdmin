import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_ACTION_REGISTRY,
  buildGeminiFunctionDeclarations,
  buildOpenAITools,
  riskForAction,
} from './aiActionRegistry';
import { findAppointmentConflict, findNextFutureAppointment } from './appointmentEngine';
import { buildCentralAiConfig } from './centralAiConfig';

test('registro único: WhatsApp e app compartilham agendar/cancelar/remarcar', () => {
  const names = AI_ACTION_REGISTRY.map((a) => a.name);
  assert.ok(names.includes('agendar_consulta'));
  assert.ok(names.includes('cancelar_ou_reagendar_consulta'));
  assert.equal(riskForAction('consultar_horarios_disponiveis'), 'green');
  assert.equal(riskForAction('confirmar_consulta'), 'green');
  assert.equal(riskForAction('agendar_consulta'), 'yellow');
  assert.equal(riskForAction('cancelar_ou_reagendar_consulta'), 'red');
  const gemini = buildGeminiFunctionDeclarations()[0].functionDeclarations;
  const openai = buildOpenAITools();
  assert.equal(gemini.length, openai.length);
  assert.ok(AI_ACTION_REGISTRY.filter((a) => a.channels.includes('inapp')).every((a) => a.inAppTag || a.name === 'listar_consultas_paciente'));
});

test('motor de agenda: conflito apenas com consulta agendada sobreposta', () => {
  const appts: any[] = [
    { id: '1', dentistId: 'd1', responsibleDentistId: 'd1', patientId: 'p1', date: '2026-12-10T14:00:00.000Z', duration: 60, status: 'scheduled', createdAt: '' },
    { id: '2', dentistId: 'd1', responsibleDentistId: 'd1', patientId: 'p1', date: '2026-12-10T16:00:00.000Z', duration: 60, status: 'cancelled', createdAt: '' },
  ];
  assert.equal(findAppointmentConflict(appts, '2026-12-10T14:30:00.000Z', 30)?.id, '1');
  assert.equal(findAppointmentConflict(appts, '2026-12-10T15:30:00.000Z', 30), null);
  assert.equal(findAppointmentConflict(appts, '2026-12-10T16:00:00.000Z', 30), null); // cancelada não bloqueia
  assert.equal(findAppointmentConflict(appts, '2026-12-10T14:30:00.000Z', 30, { excludeAppointmentId: '1' }), null);
});

test('motor de agenda: próxima consulta futura do paciente', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const appts: any[] = [
    { id: 'past', patientId: 'p1', date: '2026-12-08T14:00:00.000Z', status: 'scheduled' },
    { id: 'next', patientId: 'p1', date: '2026-12-12T14:00:00.000Z', status: 'scheduled' },
    { id: 'later', patientId: 'p1', date: '2026-12-20T14:00:00.000Z', status: 'scheduled' },
    { id: 'other', patientId: 'p2', date: '2026-12-10T14:00:00.000Z', status: 'scheduled' },
  ];
  assert.equal(findNextFutureAppointment(appts, (a) => a.patientId === 'p1', now)?.id, 'next');
});

test('config central: perfil da clínica preenche textos vazios do WhatsApp', () => {
  const central = buildCentralAiConfig({
    clinicProfile: { clinicName: 'OdontoTop', address: 'Rua A, 100', city: 'São Paulo' } as any,
    whatsAppConfig: { clinicInfo: '', welcomeMessage: '' } as any,
  });
  assert.match(central.clinicInfo, /OdontoTop/);
  assert.match(central.clinicInfo, /Rua A, 100/);
  assert.equal(central.whatsappAiMode, 'free_server');
  assert.equal(central.thinkingLevel, 'auto');
});
