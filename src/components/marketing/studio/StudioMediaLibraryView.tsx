import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioClinicMediaCategory,
  StudioClinicMediaItem,
} from '../../../types/marketingStudio';
import { createStudioId } from '../../../utils/marketingStudioUtils';
import {
  getStudioMediaCategoryLabel,
  MAX_STUDIO_CLINIC_MEDIA_ITEMS,
  normalizeSearchText,
  parseMediaTagsInput,
  STUDIO_MEDIA_CATEGORIES,
} from '../../../utils/studioMediaUtils';
import { compressClinicMediaImageFile } from '../../../services/marketingStudioAiService';
import {
  enhanceClinicPhotoWithAI,
  uploadFileToStudioBlob,
} from '../../../services/studioAiMediaService';

interface StudioMediaLibraryViewProps {
  clinicMedia: StudioClinicMediaItem[];
  autoUseClinicMedia: boolean;
  onToggleAutoUseClinicMedia: (enabled: boolean) => void;
  onAddClinicMedia: (item: StudioClinicMediaItem) => Promise<void>;
  onUpdateClinicMedia: (
    id: string,
    patch: Partial<
      Pick<
        StudioClinicMediaItem,
        'title' | 'category' | 'description' | 'tags' | 'autoUseInAI'
      >
    >
  ) => Promise<void>;
  onDeleteClinicMedia: (id: string) => Promise<void>;
  onUseMediaInActiveScene: (mediaId: string) => void;
  clinicProfile?: Partial<ClinicProfile>;
  photoDirection?: string;
}

function defaultTitleFromFilename(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!withoutExt) return 'Mídia da Clínica';
  return (
    withoutExt.charAt(0).toUpperCase() + withoutExt.slice(1)
  ).slice(0, 120);
}

function isVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v)$/i.test(file.name);
}

async function extractVideoMetadataAndThumbnail(file: File): Promise<{
  width: number;
  height: number;
  durationSec: number;
  thumbnailDataUrl: string;
}> {
  return await new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (res: {
      width: number;
      height: number;
      durationSec: number;
      thumbnailDataUrl: string;
    }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(res);
    };

    const timeout = window.setTimeout(() => {
      finish({ width: 1080, height: 1920, durationSec: 0, thumbnailDataUrl: '' });
    }, 8000);

    video.onloadedmetadata = () => {
      const targetTime = Math.min(0.6, Math.max(0, (video.duration || 0) * 0.15));
      try {
        video.currentTime = targetTime;
      } catch {
        // Fallback directly to loadeddata
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      const vw = video.videoWidth || 1080;
      const vh = video.videoHeight || 1920;
      const maxDim = 480;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      const cw = Math.max(1, Math.round(vw * scale));
      const ch = Math.max(1, Math.round(vh * scale));
      let thumb = '';
      try {
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, cw, ch);
          thumb = canvas.toDataURL('image/jpeg', 0.72);
        }
      } catch {
        thumb = '';
      }
      finish({
        width: vw,
        height: vh,
        durationSec: Number.isFinite(video.duration)
          ? Number(video.duration.toFixed(1))
          : 0,
        thumbnailDataUrl: thumb,
      });
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      finish({ width: 1080, height: 1920, durationSec: 0, thumbnailDataUrl: '' });
    };

    video.src = objectUrl;
  });
}

function formatVideoDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return 'Vídeo';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const StudioMediaLibraryView: React.FC<StudioMediaLibraryViewProps> = ({
  clinicMedia,
  autoUseClinicMedia,
  onToggleAutoUseClinicMedia,
  onAddClinicMedia,
  onUpdateClinicMedia,
  onDeleteClinicMedia,
  onUseMediaInActiveScene,
  clinicProfile,
  photoDirection,
}) => {
  const [uploadCategory, setUploadCategory] =
    useState<StudioClinicMediaCategory>('clinic');
  const [filterCategory, setFilterCategory] = useState<
    StudioClinicMediaCategory | 'all'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] =
    useState<StudioClinicMediaCategory>('clinic');
  const [editDescription, setEditDescription] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [enhancingId, setEnhancingId] = useState<string | null>(null);

  // Guided Before & After pair upload state (CFO-196/2019)
  const [showBeforeAfterUploader, setShowBeforeAfterUploader] = useState(false);
  const [baCaseName, setBaCaseName] = useState('');
  const [baBeforeFile, setBaBeforeFile] = useState<File | null>(null);
  const [baAfterFile, setBaAfterFile] = useState<File | null>(null);
  const [baTcleConfirmed, setBaTcleConfirmed] = useState(true);
  const [uploadingPair, setUploadingPair] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadBeforeAfterPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baBeforeFile || !baAfterFile) {
      setUploadError('Selecione a foto de ANTES e a foto de DEPOIS para criar o par clínico.');
      return;
    }
    if (!baTcleConfirmed) {
      setUploadError('Confirme o TCLE assinado pelo paciente conforme Resolução CFO-196/2019.');
      return;
    }
    const remainingSlots = MAX_STUDIO_CLINIC_MEDIA_ITEMS - clinicMedia.length;
    if (remainingSlots < 2) {
      setUploadError(`É preciso ao menos 2 espaços livres (limite ${MAX_STUDIO_CLINIC_MEDIA_ITEMS}) para enviar um par Antes e Depois.`);
      return;
    }

    setUploadingPair(true);
    setUploadError(null);
    try {
      const label = baCaseName.trim() || `Caso Clínico ${new Date().toLocaleDateString('pt-BR')}`;
      const caseGroup = label.slice(0, 80);
      const [beforeComp, afterComp] = await Promise.all([
        compressClinicMediaImageFile(baBeforeFile),
        compressClinicMediaImageFile(baAfterFile),
      ]);
      const now = new Date().toISOString();

      await onAddClinicMedia({
        id: createStudioId('med'),
        title: `${label} — Antes`.slice(0, 120),
        category: 'before_after',
        description: `Registro clínico real (Antes) — ${label}`,
        tags: ['antes', 'antes e depois', 'caso clinico'],
        dataUrl: beforeComp.dataUrl,
        thumbnailDataUrl: beforeComp.thumbnailDataUrl,
        mimeType: beforeComp.mimeType,
        width: beforeComp.width,
        height: beforeComp.height,
        autoUseInAI: true,
        beforeAfterRole: 'before',
        caseGroup,
        tcleAuthorized: true,
        createdAt: now,
        updatedAt: now,
      });

      await onAddClinicMedia({
        id: createStudioId('med'),
        title: `${label} — Depois`.slice(0, 120),
        category: 'before_after',
        description: `Registro clínico real (Depois) — ${label}`,
        tags: ['depois', 'antes e depois', 'caso clinico'],
        dataUrl: afterComp.dataUrl,
        thumbnailDataUrl: afterComp.thumbnailDataUrl,
        mimeType: afterComp.mimeType,
        width: afterComp.width,
        height: afterComp.height,
        autoUseInAI: true,
        beforeAfterRole: 'after',
        caseGroup,
        tcleAuthorized: true,
        createdAt: now,
        updatedAt: now,
      });

      setBaCaseName('');
      setBaBeforeFile(null);
      setBaAfterFile(null);
      setShowBeforeAfterUploader(false);
      setFilterCategory('before_after');
    } catch (err: any) {
      setUploadError(err?.message || 'Não foi possível salvar o par de Antes e Depois.');
    } finally {
      setUploadingPair(false);
    }
  };

  const handleEnhancePhoto = async (item: StudioClinicMediaItem) => {
    setEnhancingId(item.id);
    setUploadError(null);
    try {
      const enhanced = await enhanceClinicPhotoWithAI({
        sourceImageUrl: item.dataUrl,
        preset: 'lighting_warm',
        aspectRatio: item.height > item.width * 1.3 ? '9:16' : '4:5',
        brandContext: photoDirection,
        clinicProfile,
      });

      await onAddClinicMedia({
        id: createStudioId('cmedia'),
        title: `${item.title} (Tratada IA)`.slice(0, 120),
        category: item.category,
        description: item.description
          ? `${item.description} · Tratamento de luz e enquadramento IA`
          : 'Foto real aprimorada com iluminação natural de estúdio',
        tags: [...item.tags, 'ia-aprimorada'].slice(0, 10),
        dataUrl: enhanced.url,
        thumbnailDataUrl: enhanced.url,
        mimeType: enhanced.mimeType || 'image/png',
        width: item.width || 1080,
        height: item.height || 1350,
        autoUseInAI: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      setUploadError(err?.message || 'Falha ao aprimorar foto com IA.');
    } finally {
      setEnhancingId(null);
    }
  };

  const activeAiCount = useMemo(
    () => clinicMedia.filter((item) => item.autoUseInAI).length,
    [clinicMedia]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: clinicMedia.length };
    for (const cat of STUDIO_MEDIA_CATEGORIES) {
      counts[cat.id] = 0;
    }
    for (const item of clinicMedia) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [clinicMedia]);

  const filteredMedia = useMemo(() => {
    const query = normalizeSearchText(searchQuery);
    return clinicMedia.filter((item) => {
      if (filterCategory !== 'all' && item.category !== filterCategory) {
        return false;
      }
      if (!query) return true;
      const haystack = normalizeSearchText(
        [item.title, item.description, ...(item.tags || [])].join(' ')
      );
      return haystack.includes(query);
    });
  }, [clinicMedia, filterCategory, searchQuery]);

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = MAX_STUDIO_CLINIC_MEDIA_ITEMS - clinicMedia.length;
    if (remainingSlots <= 0) {
      setUploadError(
        `Limite de ${MAX_STUDIO_CLINIC_MEDIA_ITEMS} arquivos atingido. Exclua algum item antigo para enviar novos.`
      );
      return;
    }

    setUploading(true);
    setUploadError(null);
    const toUpload = files.slice(0, Math.min(6, remainingSlots));

    try {
      for (const file of toUpload) {
        const now = new Date().toISOString();
        if (isVideoFile(file)) {
          if (file.size > 115 * 1024 * 1024) {
            throw new Error(
              `O vídeo "${file.name}" excede o limite de 115 MB.`
            );
          }
          const [meta, uploaded] = await Promise.all([
            extractVideoMetadataAndThumbnail(file),
            uploadFileToStudioBlob(file, file.name, 'videos'),
          ]);
          if (uploaded.storage !== 'blob' || !uploaded.url.startsWith('https://')) {
            throw new Error(
              'O armazenamento de vídeos na nuvem (Vercel Blob) não está disponível neste ambiente.'
            );
          }
          const videoItem: StudioClinicMediaItem = {
            id: createStudioId('vid'),
            kind: 'video',
            title: defaultTitleFromFilename(file.name),
            category: uploadCategory,
            description: 'Vídeo real da clínica',
            tags: ['video', getStudioMediaCategoryLabel(uploadCategory).toLowerCase()],
            dataUrl: '',
            blobUrl: uploaded.url,
            thumbnailDataUrl: meta.thumbnailDataUrl,
            mimeType: file.type || 'video/mp4',
            width: meta.width,
            height: meta.height,
            durationSec: meta.durationSec,
            autoUseInAI: true,
            createdAt: now,
            updatedAt: now,
          };
          await onAddClinicMedia(videoItem);
        } else {
          const compressed = await compressClinicMediaImageFile(file);
          const item: StudioClinicMediaItem = {
            id: createStudioId('med'),
            kind: 'image',
            title: defaultTitleFromFilename(file.name),
            category: uploadCategory,
            description: '',
            tags: [getStudioMediaCategoryLabel(uploadCategory).toLowerCase()],
            dataUrl: compressed.dataUrl,
            thumbnailDataUrl: compressed.thumbnailDataUrl,
            mimeType: compressed.mimeType,
            width: compressed.width,
            height: compressed.height,
            autoUseInAI: true,
            createdAt: now,
            updatedAt: now,
          };
          await onAddClinicMedia(item);
        }
      }
    } catch (err: any) {
      setUploadError(
        err?.message || 'Não foi possível salvar uma ou mais mídias da clínica.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (e.target.files) {
      await processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await processFiles(e.dataTransfer.files);
    }
  };

  const startEditing = (item: StudioClinicMediaItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditDescription(item.description);
    setEditTagsText(item.tags.join(', '));
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editTitle.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateClinicMedia(editingId, {
        title: editTitle.trim().slice(0, 120),
        category: editCategory,
        description: editDescription.trim().slice(0, 240),
        tags: parseMediaTagsInput(editTagsText),
      });
      setEditingId(null);
    } catch {
      setUploadError('Não foi possível salvar as alterações da foto.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleItemAi = async (item: StudioClinicMediaItem) => {
    setBusyId(item.id);
    try {
      await onUpdateClinicMedia(item.id, { autoUseInAI: !item.autoUseInAI });
    } catch {
      setUploadError('Não foi possível atualizar o status de uso pela IA.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setBusyId(id);
    try {
      await onDeleteClinicMedia(id);
      setConfirmDeleteId(null);
      if (editingId === id) setEditingId(null);
    } catch {
      setUploadError('Não foi possível remover esta foto no momento.');
    } finally {
      setBusyId(null);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-border-subtle bg-bg px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none';

  return (
    <div className="space-y-5">
      {/* Top Control & Upload Strip */}
      <section
        aria-label="Gerenciador de fotos reais da clínica"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`bg-surface border rounded-2xl p-4 sm:p-5 space-y-4 transition-colors ${
          isDragging
            ? 'border-accent bg-accent/5'
            : 'border-border-subtle'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoUseClinicMedia}
                onChange={(e) => onToggleAutoUseClinicMedia(e.target.checked)}
                className="mt-0.5 accent-accent w-4 h-4 rounded cursor-pointer"
              />
              <span>
                <span className="block text-sm font-semibold text-text-primary">
                  Integrar fotos da clínica automaticamente nos templates da IA
                </span>
                <span className="block text-xs text-text-secondary mt-0.5">
                  A IA escolhe fotos reais do consultório, equipe e equipamentos conforme o tema do post ({activeAiCount} {activeAiCount === 1 ? 'foto ativa' : 'fotos ativas'} · limite {MAX_STUDIO_CLINIC_MEDIA_ITEMS}).
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <label
                htmlFor="studio-media-upload-category"
                className="text-xs font-medium text-text-secondary whitespace-nowrap"
              >
                Categoria:
              </label>
              <select
                id="studio-media-upload-category"
                value={uploadCategory}
                onChange={(e) =>
                  setUploadCategory(e.target.value as StudioClinicMediaCategory)
                }
                className="rounded-xl border border-border-subtle bg-bg px-3 py-2 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
              >
                {STUDIO_MEDIA_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
              multiple
              onChange={handleFileInputChange}
              aria-label="Selecionar fotos ou vídeos reais da clínica"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => setShowBeforeAfterUploader((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showBeforeAfterUploader
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border-subtle bg-bg hover:border-accent text-text-primary'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Par Antes &amp; Depois
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || clinicMedia.length >= MAX_STUDIO_CLINIC_MEDIA_ITEMS}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Enviando mídia...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  Enviar fotos ou vídeos
                </>
              )}
            </button>
          </div>
        </div>

        {/* Guided Before & After Clinical Pair Uploader (CFO-196/2019) */}
        {showBeforeAfterUploader && (
          <form
            onSubmit={handleUploadBeforeAfterPair}
            className="rounded-xl border border-accent/30 bg-accent/5 p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-text-primary">
                  Cadastrar Par de Antes e Depois (Caso Clínico Real)
                </h4>
                <p className="text-[11px] text-text-secondary mt-0.5">
                  A IA mantém suas fotos originais intactas lado a lado na arte, com moldura editorial e identificação do CRO (CFO-196/2019).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBeforeAfterUploader(false)}
                className="p-1 text-text-muted hover:text-text-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                Nome do procedimento / caso
              </label>
              <input
                type="text"
                value={baCaseName}
                onChange={(e) => setBaCaseName(e.target.value)}
                placeholder="Ex: Clareamento Dental + Restauração Estética"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block rounded-xl border border-dashed border-border-subtle bg-bg p-3 cursor-pointer hover:border-accent transition-colors">
                <span className="block text-[11px] font-bold uppercase tracking-wide text-text-secondary">
                  1. Foto ANTES
                </span>
                <span className="block text-xs text-text-primary mt-1 truncate">
                  {baBeforeFile ? baBeforeFile.name : 'Clique para escolher foto do ANTES'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setBaBeforeFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <label className="block rounded-xl border border-dashed border-border-subtle bg-bg p-3 cursor-pointer hover:border-accent transition-colors">
                <span className="block text-[11px] font-bold uppercase tracking-wide text-accent">
                  2. Foto DEPOIS
                </span>
                <span className="block text-xs text-text-primary mt-1 truncate">
                  {baAfterFile ? baAfterFile.name : 'Clique para escolher foto do DEPOIS'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setBaAfterFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <label className="flex items-start gap-2 text-[11px] text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={baTcleConfirmed}
                  onChange={(e) => setBaTcleConfirmed(e.target.checked)}
                  className="mt-0.5 accent-accent rounded"
                />
                <span>
                  Confirmo TCLE assinado pelo paciente autorizando uso clínico das imagens (CFO-196/2019).
                </span>
              </label>

              <button
                type="submit"
                disabled={uploadingPair || !baBeforeFile || !baAfterFile || !baTcleConfirmed}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold disabled:opacity-50 shrink-0 cursor-pointer"
              >
                {uploadingPair ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Salvando par...
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Salvar Par Antes &amp; Depois
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {uploadError && (
          <div
            role="alert"
            className="p-3 rounded-xl border border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {uploadError}
            </span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              aria-label="Fechar alerta de mídia"
              className="p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Filter Tabs & Search */}
        <div className="pt-3 border-t border-border-subtle flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filtrar fotos por categoria"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterCategory === 'all'}
              onClick={() => setFilterCategory('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterCategory === 'all'
                  ? 'bg-accent text-white'
                  : 'bg-bg border border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              Todas ({categoryCounts.all || 0})
            </button>
            {STUDIO_MEDIA_CATEGORIES.map((cat) => {
              const active = filterCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilterCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-accent text-white'
                      : 'bg-bg border border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {cat.shortLabel} ({categoryCounts[cat.id] || 0})
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar foto, equipe ou tag..."
              aria-label="Buscar na biblioteca de mídia"
              className="w-full rounded-xl border border-border-subtle bg-bg pl-8 pr-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Gallery Grid or Empty State */}
      {clinicMedia.length === 0 ? (
        <section className="bg-surface border border-dashed border-border-subtle rounded-2xl p-8 sm:p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto">
            <ImageIcon className="w-6 h-6 text-accent" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-sm font-bold text-text-primary">
              Monte o banco de fotos reais da clínica
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Guarde fotos da recepção, das salas de atendimento, da equipe sorrindo e dos equipamentos. Quando você gerar um template com IA, ela integrará automaticamente as imagens mais adequadas ao tema.
            </p>
            <p className="text-[11px] text-text-muted pt-1">
              Dica ética (CFO): priorize fotos do ambiente e da equipe; evite imagens clínicas de antes e depois.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Enviar primeiras fotos
            </button>
          </div>
        </section>
      ) : filteredMedia.length === 0 ? (
        <section className="bg-surface border border-border-subtle rounded-2xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-text-primary">
            Nenhuma foto encontrada neste filtro
          </p>
          <p className="text-xs text-text-secondary">
            Limpe a busca ou selecione outra categoria para visualizar toda a biblioteca.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilterCategory('all');
              setSearchQuery('');
            }}
            className="mt-2 inline-flex items-center px-3 py-1.5 rounded-lg bg-bg border border-border-subtle text-xs font-semibold text-text-primary hover:border-accent cursor-pointer"
          >
            Mostrar todas as fotos
          </button>
        </section>
      ) : (
        <div
          data-testid="clinic-media-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
        >
          {filteredMedia.map((item) => {
            const isEditing = editingId === item.id;
            const isConfirmingDelete = confirmDeleteId === item.id;
            const isBusy = busyId === item.id;

            return (
              <article
                key={item.id}
                className="bg-surface border border-border-subtle rounded-2xl overflow-hidden flex flex-col"
              >
                {/* Photo / Video Preview */}
                <div className="relative aspect-[4/3] bg-bg overflow-hidden border-b border-border-subtle group">
                  {item.kind === 'video' ? (
                    <>
                      {item.blobUrl ? (
                        <video
                          src={item.blobUrl}
                          poster={item.thumbnailDataUrl || undefined}
                          muted
                          playsInline
                          preload="metadata"
                          onMouseEnter={(e) => {
                            void e.currentTarget.play().catch(() => {});
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.pause();
                            e.currentTarget.currentTime = 0;
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-white">
                          <Film className="w-8 h-8 opacity-70" />
                        </div>
                      )}
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-semibold">
                        <Film className="w-3 h-3" />
                        {formatVideoDuration(item.durationSec)}
                      </span>
                    </>
                  ) : (
                    <img
                      src={item.thumbnailDataUrl || item.dataUrl || item.blobUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white/95 truncate">
                      {getStudioMediaCategoryLabel(item.category)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUseMediaInActiveScene(item.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/95 hover:bg-white text-zinc-900 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Layers className="w-3 h-3 text-accent" />
                      Usar na cena
                    </button>
                  </div>
                </div>

                {/* Details or Inline Edit Form */}
                {isEditing ? (
                  <form
                    onSubmit={handleSaveEdit}
                    className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div>
                        <label
                          htmlFor={`edit-title-${item.id}`}
                          className="block text-[11px] font-semibold text-text-secondary mb-1"
                        >
                          Título da foto
                        </label>
                        <input
                          id={`edit-title-${item.id}`}
                          type="text"
                          required
                          maxLength={120}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`edit-cat-${item.id}`}
                          className="block text-[11px] font-semibold text-text-secondary mb-1"
                        >
                          Categoria
                        </label>
                        <select
                          id={`edit-cat-${item.id}`}
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(
                              e.target.value as StudioClinicMediaCategory
                            )
                          }
                          className={inputClass}
                        >
                          {STUDIO_MEDIA_CATEGORIES.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor={`edit-desc-${item.id}`}
                          className="block text-[11px] font-semibold text-text-secondary mb-1"
                        >
                          Contexto para a IA
                        </label>
                        <textarea
                          id={`edit-desc-${item.id}`}
                          rows={2}
                          maxLength={240}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="Ex: Dra. Camila atendendo na sala 1 com luz natural"
                          className={`${inputClass} resize-none`}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`edit-tags-${item.id}`}
                          className="block text-[11px] font-semibold text-text-secondary mb-1"
                        >
                          Palavras-chave (separadas por vírgula)
                        </label>
                        <input
                          id={`edit-tags-${item.id}`}
                          type="text"
                          value={editTagsText}
                          onChange={(e) => setEditTagsText(e.target.value)}
                          placeholder="equipe, consultório, clareamento"
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg border border-border-subtle bg-bg text-xs font-semibold text-text-secondary hover:text-text-primary cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingEdit || !editTitle.trim()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {savingEdit ? 'Salvando...' : 'Salvar'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-xs font-bold text-text-primary line-clamp-1">
                        {item.title}
                      </h3>
                      <p className="text-[11px] text-text-secondary line-clamp-2 leading-relaxed">
                        {item.description ||
                          'Adicione uma breve descrição clicando em Editar para ajudar a IA a escolher esta foto no tema certo.'}
                      </p>
                      {item.tags.length > 0 && (
                        <p className="text-[10px] text-text-muted truncate pt-0.5">
                          {item.tags.map((t) => `#${t}`).join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="pt-2.5 border-t border-border-subtle flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleItemAi(item)}
                        aria-pressed={item.autoUseInAI}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          item.autoUseInAI
                            ? 'border-accent/35 bg-accent/10 text-accent'
                            : 'border-border-subtle bg-bg text-text-muted hover:text-text-primary'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            item.autoUseInAI ? 'bg-accent' : 'bg-text-muted'
                          }`}
                        />
                        {item.autoUseInAI ? 'IA ativa' : 'IA pausada'}
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmDelete(item.id)}
                            className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Excluir
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-bg border border-border-subtle text-[11px] font-semibold text-text-secondary whitespace-nowrap cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          {item.kind !== 'video' && (
                            <button
                              type="button"
                              disabled={enhancingId === item.id || clinicMedia.length >= MAX_STUDIO_CLINIC_MEDIA_ITEMS}
                              onClick={() => handleEnhancePhoto(item)}
                              title="Melhorar luz e enquadramento com IA (salva cópia)"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-bg hover:border-accent text-[11px] font-medium text-text-primary disabled:opacity-50 cursor-pointer"
                            >
                              {enhancingId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin text-accent" />
                              ) : (
                                <Wand2 className="w-3 h-3 text-accent" strokeWidth={1.5} />
                              )}
                              {enhancingId === item.id ? 'Tratando...' : 'Melhorar IA'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEditing(item)}
                            aria-label={`Editar foto ${item.title}`}
                            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label={`Excluir foto ${item.title}`}
                            className="p-1.5 rounded-lg text-text-muted hover:text-red-600 hover:bg-bg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
