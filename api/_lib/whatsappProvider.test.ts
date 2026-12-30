import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIncomingWebhook } from './whatsappProvider.js';

test('parseIncomingWebhook parses Meta Cloud API text, audio, and image with caption', () => {
  const textMsg = parseIncomingWebhook({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: '1508712558996439' },
              contacts: [{ profile: { name: 'Ana Paula' } }],
              messages: [
                {
                  id: 'wamid.123',
                  from: '5511999887766',
                  type: 'text',
                  text: { body: 'Quero agendar limpeza' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(textMsg?.provider, 'meta');
  assert.equal(textMsg?.fromPhone, '5511999887766');
  assert.equal(textMsg?.senderName, 'Ana Paula');
  assert.equal(textMsg?.text, 'Quero agendar limpeza');
  assert.equal(textMsg?.messageId, 'wamid.123');
  assert.equal(textMsg?.phoneNumberId, '1508712558996439');
  assert.equal(textMsg?.mediaType, undefined);

  const audioMsg = parseIncomingWebhook({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: 'wamid.audio1',
                  from: '5511999887766',
                  type: 'audio',
                  audio: { id: 'media-1' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(audioMsg?.mediaType, 'audio');
  assert.match(audioMsg?.text || '', /Áudio enviado pelo paciente/);

  const imageMsg = parseIncomingWebhook({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: 'wamid.img1',
                  from: '5511999887766',
                  type: 'image',
                  image: { caption: 'Foto do meu dente quebrado' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(imageMsg?.mediaType, 'image');
  assert.match(imageMsg?.text || '', /Foto do meu dente quebrado/);
});

test('parseIncomingWebhook handles Evolution API text, audio, document, groups, and fromMe', () => {
  const groupMsg = parseIncomingWebhook({
    event: 'messages.upsert',
    data: {
      key: { remoteJid: '1203630@g.us', fromMe: false, id: 'g1' },
      message: { conversation: 'Oi grupo' },
    },
  });
  assert.equal(groupMsg, null);

  const evoAudio = parseIncomingWebhook({
    event: 'messages.upsert',
    data: {
      key: { remoteJid: '5521988776655@s.whatsapp.net', fromMe: false, id: 'evo-1' },
      pushName: 'Marcos',
      message: { audioMessage: { mimetype: 'audio/ogg' } },
    },
  });
  assert.equal(evoAudio?.provider, 'evolution');
  assert.equal(evoAudio?.fromPhone, '5521988776655');
  assert.equal(evoAudio?.mediaType, 'audio');
  assert.equal(evoAudio?.messageId, 'evo-1');

  const evoDoc = parseIncomingWebhook({
    event: 'messages.upsert',
    data: {
      key: { remoteJid: '5521988776655@s.whatsapp.net', fromMe: false, id: 'evo-2' },
      message: { documentMessage: { fileName: 'panoramica.pdf' } },
    },
  });
  assert.equal(evoDoc?.mediaType, 'document');
  assert.match(evoDoc?.text || '', /panoramica\.pdf/);

  const fromMe = parseIncomingWebhook({
    event: 'messages.upsert',
    data: {
      key: { remoteJid: '5521988776655@s.whatsapp.net', fromMe: true, id: 'evo-3' },
      message: { conversation: 'Resposta minha' },
    },
  });
  assert.equal(fromMe?.isFromMe, true);
});

test('parseIncomingWebhook handles Z-API text and media', () => {
  const zapiImg = parseIncomingWebhook({
    instanceId: 'inst-1',
    phone: '5531999112233',
    senderName: 'Juliana',
    messageId: 'zapi-42',
    image: { caption: 'Segue o pedido do exame' },
  });
  assert.equal(zapiImg?.provider, 'zapi');
  assert.equal(zapiImg?.fromPhone, '5531999112233');
  assert.equal(zapiImg?.mediaType, 'image');
  assert.match(zapiImg?.text || '', /Segue o pedido do exame/);
});
