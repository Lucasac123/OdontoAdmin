import dns from 'node:dns/promises';
import { isBlockedIpAddress, validateGenericWebReferenceUrl } from './_lib/urlSafety.js';

export type DentalSpecialistModality = 'panoramic' | 'periapical' | 'cbct' | 'stl3d';

interface DentalSpecialistRequestBody {
  modality?: DentalSpecialistModality;
  endpointUrl?: string;
  customEndpoint?: string;
  apiKey?: string;
  customApiKey?: string;
  modelId?: string;
  providerHint?: 'custom' | 'roboflow' | 'huggingface' | 'diagnocat' | 'pearl';
  imageBase64?: string;
  mimeType?: string;
  meshStats?: Record<string, unknown>;
  testOnly?: boolean;
}

const ENV_ENDPOINT_BY_MODALITY: Record<DentalSpecialistModality, { urlKey: string; tokenKey: string }> = {
  panoramic: { urlKey: 'DENTAL_AI_PANORAMIC_ENDPOINT', tokenKey: 'DENTAL_AI_PANORAMIC_API_KEY' },
  periapical: { urlKey: 'DENTAL_AI_PERIAPICAL_ENDPOINT', tokenKey: 'DENTAL_AI_PERIAPICAL_API_KEY' },
  cbct: { urlKey: 'DENTAL_AI_CBCT_ENDPOINT', tokenKey: 'DENTAL_AI_CBCT_API_KEY' },
  stl3d: { urlKey: 'DENTAL_AI_STL3D_ENDPOINT', tokenKey: 'DENTAL_AI_STL3D_API_KEY' },
};

async function assertPublicHostname(hostname: string): Promise<void> {
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Não foi possível resolver o domínio do endpoint especialista.');
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error('Endereço privado ou interno bloqueado por segurança.');
    }
  }
}

export async function handleDentalSpecialistPost(req: Request): Promise<Response> {
  try {
    const body = (await req.json()) as DentalSpecialistRequestBody;
    const modality: DentalSpecialistModality =
      body.modality === 'periapical' ||
      body.modality === 'cbct' ||
      body.modality === 'stl3d'
        ? body.modality
        : 'panoramic';

    const envKeys = ENV_ENDPOINT_BY_MODALITY[modality];
    const resolvedUrl =
      (body.endpointUrl || body.customEndpoint || '').trim() ||
      (process.env[envKeys.urlKey] || '').trim() ||
      (modality === 'panoramic' ? (process.env['VITE_DENTAL_SEG_ENDPOINT'] || '').trim() : '');

    const resolvedKey =
      (body.apiKey || body.customApiKey || '').trim() ||
      (process.env[envKeys.tokenKey] || '').trim() ||
      (modality === 'panoramic' ? (process.env['VITE_DENTAL_SEG_API_KEY'] || '').trim() : '');

    if (!resolvedUrl) {
      return Response.json(
        {
          configured: false,
          modality,
          error: `Nenhum endpoint especialista configurado para ${modality}.`,
        },
        { status: 400 }
      );
    }

    const validated = validateGenericWebReferenceUrl(resolvedUrl);
    if (!validated.ok) {
      const errMsg = 'error' in validated ? validated.error : 'URL de endpoint especialista inválida.';
      return Response.json({ ok: false, error: errMsg }, { status: 400 });
    }

    await assertPublicHostname(validated.url.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);

    try {
      if (body.testOnly) {
        const headers: Record<string, string> = {};
        if (resolvedKey) headers['Authorization'] = `Bearer ${resolvedKey}`;
        const probeRes = await fetch(validated.url.toString(), {
          method: 'HEAD',
          headers,
          signal: controller.signal,
        }).catch(() =>
          fetch(validated.url.toString(), {
            method: 'GET',
            headers,
            signal: controller.signal,
          })
        );

        return Response.json({
          ok: probeRes.status < 500,
          status: probeRes.status,
          modality,
          endpointHost: validated.url.hostname,
          message:
            probeRes.status < 500
              ? `Endpoint especialista (${validated.url.hostname}) respondeu HTTP ${probeRes.status}.`
              : `Endpoint retornou erro interno HTTP ${probeRes.status}.`,
        });
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (resolvedKey) {
        headers['Authorization'] = `Bearer ${resolvedKey}`;
        headers['x-api-key'] = resolvedKey;
      }

      // Roboflow hosted inference supports api_key query param + raw base64 body
      let targetUrl = validated.url.toString();
      let requestBody: string;
      if (body.providerHint === 'roboflow' || validated.url.hostname.includes('roboflow.com')) {
        const rfUrl = new URL(targetUrl);
        if (resolvedKey && !rfUrl.searchParams.has('api_key')) {
          rfUrl.searchParams.set('api_key', resolvedKey);
        }
        targetUrl = rfUrl.toString();
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        requestBody = (body.imageBase64 || '').replace(/^data:[^;]+;base64,/, '');
      } else {
        requestBody = JSON.stringify({
          modality,
          imageBase64: body.imageBase64,
          mimeType: body.mimeType || 'image/jpeg',
          meshStats: body.meshStats,
        });
      }

      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: requestBody,
        signal: controller.signal,
      });

      const rawText = await upstream.text();
      if (!upstream.ok) {
        return Response.json(
          {
            ok: false,
            modality,
            status: upstream.status,
            error: `Endpoint especialista retornou HTTP ${upstream.status}: ${rawText.slice(0, 240)}`,
          },
          { status: 502 }
        );
      }

      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return Response.json(
          { ok: false, modality, error: 'Resposta do endpoint especialista não é JSON válido.' },
          { status: 502 }
        );
      }

      // Normalize Roboflow `{ predictions: [{ x, y, width, height, class, confidence }], image: { width, height } }`
      if (Array.isArray(parsed?.predictions) && parsed?.image?.width && parsed?.image?.height) {
        const imgW = Number(parsed.image.width);
        const imgH = Number(parsed.image.height);
        const segments: any[] = [];
        const conditions: any[] = [];

        for (const p of parsed.predictions) {
          const x1 = Math.max(0, Math.min(1000, Math.round(((p.x - p.width / 2) / imgW) * 1000)));
          const y1 = Math.max(0, Math.min(1000, Math.round(((p.y - p.height / 2) / imgH) * 1000)));
          const x2 = Math.max(0, Math.min(1000, Math.round(((p.x + p.width / 2) / imgW) * 1000)));
          const y2 = Math.max(0, Math.min(1000, Math.round(((p.y + p.height / 2) / imgH) * 1000)));
          const cls = String(p.class || '').trim();
          const numMatch = cls.match(/\b([1-4][1-8])\b/);
          if (numMatch) {
            segments.push({
              box_2d: [y1, x1, y2, x2],
              toothNumber: Number(numMatch[1]),
              label: `tooth ${numMatch[1]}`,
            });
          } else if (cls) {
            conditions.push({
              box_2d: [y1, x1, y2, x2],
              className: cls,
              confidence: Number(p.confidence ?? 0.7),
            });
          }
        }

        return Response.json({
          ok: true,
          configured: true,
          modality,
          segments,
          conditions,
          modelInfo: `Roboflow Specialist (${modality})`,
        });
      }

      return Response.json({
        ok: true,
        configured: true,
        modality,
        ...parsed,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    return Response.json(
      {
        ok: false,
        error: err?.message || 'Erro ao consultar IA especialista.',
      },
      { status: 500 }
    );
  }
}

export function getDentalSpecialistServerStatus() {
  return {
    panoramic: {
      configured: Boolean(
        process.env['DENTAL_AI_PANORAMIC_ENDPOINT'] || process.env['VITE_DENTAL_SEG_ENDPOINT']
      ),
      label: 'Radiografia Panorâmica',
      defaultModel: 'Argos-DentSight v5 + Stage-2 Conditions',
    },
    periapical: {
      configured: Boolean(process.env['DENTAL_AI_PERIAPICAL_ENDPOINT']),
      label: 'Radiografia Periapical & Bitewing',
      defaultModel: 'Periapical Caries & Apex YOLO',
    },
    cbct: {
      configured: Boolean(process.env['DENTAL_AI_CBCT_ENDPOINT']),
      label: 'Tomografia Computadorizada (CBCT)',
      defaultModel: 'ToothFairy2 / ToothFairy3 (nnU-Net · U-Mamba2)',
    },
    stl3d: {
      configured: Boolean(process.env['DENTAL_AI_STL3D_ENDPOINT']),
      label: 'Modelos 3D / Escaneamento (STL)',
      defaultModel: '3DTeethSeg / MeshSegNet',
    },
  };
}
