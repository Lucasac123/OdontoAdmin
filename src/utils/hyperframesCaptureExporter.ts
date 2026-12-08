export interface CustomHyperframesWebmOptions {
  html: string;
  width: number;
  height: number;
  durationSec: number;
  title: string;
  voiceoverUrl?: string | null;
  voiceoverVolume?: number;
  skipDownload?: boolean;
  onProgress?: (pct: number) => void;
}

export interface CustomHyperframesPngOptions {
  html: string;
  width: number;
  height: number;
  slideIndex: number;
  title: string;
  skipDownload?: boolean;
}

function slugifyFileName(title: string, fallback: string): string {
  const clean = (title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return clean || fallback;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function pickSupportedWebmMime(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

/**
 * Records a live custom HyperFrames (HTML + GSAP + SVG) composition in the browser
 * using Region Capture (CropTarget) when supported, mixed directly with TTS voiceover audio.
 */
export async function exportCustomHyperframesAsWebm(
  options: CustomHyperframesWebmOptions
): Promise<{ blob: Blob; fileName: string }> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function' ||
    typeof MediaRecorder === 'undefined'
  ) {
    throw new Error(
      'Este navegador não suporta gravação direta da composição. Use o botão "HTML" para baixar o pacote HyperFrames.'
    );
  }

  const width = Math.max(320, Math.round(options.width || 1080));
  const height = Math.max(320, Math.round(options.height || 1920));
  const durationSec = Math.max(1, Math.min(180, Number(options.durationSec) || 15));

  // Mount a centered, crisp capture overlay so Region Capture crops exactly the HyperFrames frame
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99999;background:rgba(10,12,16,0.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;';

  const statusPill = document.createElement('div');
  statusPill.style.cssText =
    'color:#f8fafc;font:600 13px/1.4 Inter,system-ui,sans-serif;background:rgba(255,255,255,0.1);padding:6px 14px;border-radius:999px;';
  statusPill.textContent = 'Selecione esta aba na janela do navegador para gravar o vídeo...';

  const maxW = Math.max(320, window.innerWidth - 64);
  const maxH = Math.max(240, window.innerHeight - 110);
  const scale = Math.min(maxW / width, maxH / height, 1);
  const boxW = Math.round(width * scale);
  const boxH = Math.round(height * scale);

  const captureBox = document.createElement('div');
  captureBox.style.cssText = `width:${boxW}px;height:${boxH}px;position:relative;overflow:hidden;border-radius:10px;background:#000;box-shadow:0 20px 60px rgba(0,0,0,0.6);`;

  const iframe = document.createElement('iframe');
  iframe.title = 'HyperFrames Capture Host';
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  iframe.style.cssText = `width:${width}px;height:${height}px;transform:scale(${scale});transform-origin:top left;border:0;display:block;`;
  iframe.srcdoc = options.html;

  captureBox.appendChild(iframe);
  overlay.appendChild(statusPill);
  overlay.appendChild(captureBox);
  document.body.appendChild(overlay);

  let displayStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      iframe.onload = () => setTimeout(finish, 350);
      setTimeout(finish, 1800);
    });

    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: 30,
        displaySurface: 'browser',
      } as MediaTrackConstraints,
      audio: false,
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions);

    const videoTrack = displayStream.getVideoTracks()[0];
    const CropTargetCtor = (window as any).CropTarget;
    if (videoTrack && CropTargetCtor?.fromElement && typeof (videoTrack as any).cropTo === 'function') {
      try {
        const cropTarget = await CropTargetCtor.fromElement(captureBox);
        await (videoTrack as any).cropTo(cropTarget);
      } catch {
        // Fallback: keep full-tab capture if Region Capture is declined
      }
    }

    const tracks: MediaStreamTrack[] = [...displayStream.getVideoTracks()];

    // Mix TTS voiceover cleanly via Web Audio so audio is always captured
    let voiceSource: AudioBufferSourceNode | null = null;
    if (options.voiceoverUrl) {
      try {
        const res = await fetch(options.voiceoverUrl);
        if (res.ok) {
          const arrBuf = await res.arrayBuffer();
          const Ctx = window.AudioContext || (window as any).webkitAudioContext;
          audioCtx = new Ctx();
          const decoded = await audioCtx.decodeAudioData(arrBuf);
          const dest = audioCtx.createMediaStreamDestination();
          const gain = audioCtx.createGain();
          gain.gain.value =
            typeof options.voiceoverVolume === 'number' ? options.voiceoverVolume : 1;
          voiceSource = audioCtx.createBufferSource();
          voiceSource.buffer = decoded;
          voiceSource.connect(gain);
          gain.connect(dest);
          tracks.push(...dest.stream.getAudioTracks());
        }
      } catch {
        // Proceed with video-only WebM if audio fetch/decode fails
      }
    }

    const combinedStream = new MediaStream(tracks);
    const mimeType = pickSupportedWebmMime();
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 6_000_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const stoppedPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    // Seek to t=0 and mute iframe's own <audio> to avoid echo while Web Audio feeds recorder
    iframe.contentWindow?.postMessage({ type: 'hf:volume', voiceover: 0 }, '*');
    iframe.contentWindow?.postMessage({ type: 'hf:seek', timeSec: 0 }, '*');

    statusPill.textContent = 'Gravando composição HyperFrames...';
    recorder.start(250);
    if (voiceSource) {
      voiceSource.start(0);
    }

    const startPerf = performance.now();
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const elapsed = (now - startPerf) / 1000;
        const clamped = Math.min(durationSec, elapsed);
        iframe.contentWindow?.postMessage({ type: 'hf:seek', timeSec: clamped }, '*');
        const pct = Math.min(99, Math.round((clamped / durationSec) * 100));
        options.onProgress?.(pct);
        statusPill.textContent = `Gravando composição HyperFrames (${pct}%)...`;

        if (elapsed >= durationSec) {
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    try {
      voiceSource?.stop();
    } catch {
      // ignore
    }
    recorder.stop();
    const blob = await stoppedPromise;
    options.onProgress?.(100);

    const fileName = `${slugifyFileName(options.title, 'hyperframes-video')}.webm`;
    if (!options.skipDownload) {
      triggerBlobDownload(blob, fileName);
    }
    return { blob, fileName };
  } finally {
    if (displayStream) {
      displayStream.getTracks().forEach((t) => t.stop());
    }
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    overlay.remove();
  }
}

async function inlineExternalImagesInNode(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) return;
      try {
        const res = await fetch(src, { mode: 'cors' });
        if (!res.ok) return;
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
        if (dataUrl) img.setAttribute('src', dataUrl);
      } catch {
        // Keep original src if CORS blocks fetch
      }
    })
  );
}

/**
 * Exports a single slide of a custom HTML/CSS/SVG HyperFrames Post or Carousel to PNG.
 */
export async function exportCustomHyperframesSlideAsPng(
  options: CustomHyperframesPngOptions
): Promise<{ blob: Blob; fileName: string }> {
  const width = Math.max(320, Math.round(options.width || 1080));
  const height = Math.max(320, Math.round(options.height || 1350));

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  iframe.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px;border:0;opacity:0;pointer-events:none;`;
  iframe.srcdoc = options.html;
  document.body.appendChild(iframe);

  try {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      iframe.onload = () => setTimeout(finish, 250);
      setTimeout(finish, 1800);
    });

    const doc = iframe.contentDocument;
    if (!doc) {
      throw new Error('Não foi possível acessar o documento do slide para exportação.');
    }

    iframe.contentWindow?.postMessage(
      { type: 'hf:slide', slideIndex: options.slideIndex },
      '*'
    );
    await new Promise((r) => setTimeout(r, 140));

    if ((doc as any).fonts?.ready) {
      await (doc as any).fonts.ready.catch(() => {});
    }

    const cloneBody = doc.body.cloneNode(true) as HTMLElement;
    await inlineExternalImagesInNode(cloneBody);

    // Collect inline <style> rules so foreignObject renders identically
    const styleTexts = Array.from(doc.querySelectorAll('style'))
      .map((s) => s.textContent || '')
      .join('\n');

    const serializer = new XMLSerializer();
    const xhtmlBody = serializer.serializeToString(cloneBody);
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <foreignObject width="100%" height="100%">
    <div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;overflow:hidden;position:relative;">
      <style>${styleTexts.replace(/<\/style>/gi, '')}</style>
      ${xhtmlBody}
    </div>
  </foreignObject>
</svg>`;

    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Falha ao rasterizar slide HTML/SVG para PNG.'));
        image.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');
      ctx.drawImage(img, 0, 0, width, height);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Falha ao codificar imagem PNG.'))),
          'image/png',
          0.95
        );
      });

      const fileName = `${slugifyFileName(options.title, 'slide')}-slide-${options.slideIndex + 1}.png`;
      if (!options.skipDownload) {
        triggerBlobDownload(blob, fileName);
      }
      return { blob, fileName };
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  } finally {
    iframe.remove();
  }
}
