#!/usr/bin/env node
/**
 * Renderiza uma composição Hyperframes (arquivo local ou URL pública) para MP4
 * com o CLI oficial: frame a frame, determinístico, fora do navegador.
 *
 * Uso:
 *   node scripts/render-hyperframes.mjs --html comp.html --out video.mp4
 *   node scripts/render-hyperframes.mjs --html https://exemplo.com/comp.html --quality delivery --fps 60
 */
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, readFile, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[key] = next;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const htmlSource = args.html || args.input;
const outPath = path.resolve(args.out || 'hyperframes-render.mp4');
const quality = args.quality || 'looks';
const fps = args.fps || '60';
const format = args.format || 'mp4';
const force = args.force === 'true';

if (!htmlSource) {
  console.error('Uso: node scripts/render-hyperframes.mjs --html <arquivo|url> [--out video.mp4] [--quality looks|delivery|draft] [--fps 60] [--force]');
  process.exit(2);
}

const workDir = path.join(os.tmpdir(), `hf-render-${Date.now()}`);
await mkdir(workDir, { recursive: true });
const indexPath = path.join(workDir, 'index.html');

let html;
if (/^https?:\/\//i.test(htmlSource)) {
  console.log(`Baixando composição de ${htmlSource}`);
  const res = await fetch(htmlSource);
  if (!res.ok) throw new Error(`Falha ao baixar a composição (HTTP ${res.status}).`);
  html = await res.text();
  // Mídia relativa da URL base continua resolvendo contra a origem remota.
  const base = htmlSource.endsWith('.html') ? htmlSource : `${htmlSource.replace(/\/?$/, '/')}index.html`;
  if (!/<base\s/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${base}">`);
  }
} else {
  const srcPath = path.resolve(htmlSource);
  if (!existsSync(srcPath)) throw new Error(`Arquivo não encontrado: ${srcPath}`);
  html = await readFile(srcPath, 'utf8');
  // Copia assets vizinhos (imagens/vídeos locais referenciados) para a pasta de render.
  const srcDir = path.dirname(srcPath);
  for (const entry of ['assets', 'media', 'images']) {
    const candidate = path.join(srcDir, entry);
    if (existsSync(candidate)) await cp(candidate, path.join(workDir, entry), { recursive: true });
  }
}

const lintProblems = [];
if (!html.includes('window.__timelines')) lintProblems.push('window.__timelines não registrada');
if (!html.includes('data-composition-id')) lintProblems.push('data-composition-id ausente');
if (lintProblems.length && !force) {
  console.error(`Composição reprovada na validação: ${lintProblems.join('; ')}. Use --force para renderizar mesmo assim.`);
  process.exit(2);
}
if (lintProblems.length) console.warn(`Avisos ignorados (--force): ${lintProblems.join('; ')}`);

await writeFile(indexPath, html, 'utf8');
await mkdir(path.dirname(outPath), { recursive: true });

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const cmdArgs = ['-y', 'hyperframes@0.10.28', 'render', workDir, '-o', outPath, '--quality', quality, '--fps', fps, '--format', format];
console.log(`Renderizando: ${npxCmd} ${cmdArgs.join(' ')}`);
const result = spawnSync(npxCmd, cmdArgs, { stdio: 'inherit', shell: process.platform === 'win32' });
if (result.status !== 0) {
  console.error('Falha no render do Hyperframes.');
  process.exit(result.status || 1);
}
console.log(`MP4 final pronto: ${outPath}`);
