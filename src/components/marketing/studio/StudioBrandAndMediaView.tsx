import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Images,
  Link2,
  Loader2,
  Mic,
  Palette,
  Play,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioClinicMediaItem,
} from '../../../types/marketingStudio';
import {
  cloneVoiceWithGemini,
  GEMINI_CONSENT_PHRASE_PT_BR,
  generateStudioVoiceoverWithAI,
} from '../../../services/studioAiMediaService';
import { StudioBrandKitView } from './StudioBrandKitView';
import { StudioMediaLibraryView } from './StudioMediaLibraryView';
import { StudioConnectionsView } from './StudioConnectionsView';

interface StudioBrandAndMediaViewProps {
  brandKit: StudioBrandKit;
  clinicProfile: ClinicProfile;
  clinicMedia: StudioClinicMediaItem[];
  autoUseClinicMedia: boolean;
  isSavingBrandKit: boolean;
  onToggleAutoUseClinicMedia: (enabled: boolean) => void;
  onSaveBrandKit: (next: StudioBrandKit, applyToCurrent?: boolean) => Promise<void>;
  onApplyToCurrentAndEdit: (next: StudioBrandKit) => Promise<void>;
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
  onConnectionsUpdated?: (status: {
    instagramReady: boolean;
    fishAudioReady: boolean;
  }) => void;
  onFeedback: (banner: {
    type: 'success' | 'error' | 'info';
    text: string;
  }) => void;
}

export const StudioBrandAndMediaView: React.FC<
  StudioBrandAndMediaViewProps
> = ({
  brandKit,
  clinicProfile,
  clinicMedia,
  autoUseClinicMedia,
  isSavingBrandKit,
  onToggleAutoUseClinicMedia,
  onSaveBrandKit,
  onApplyToCurrentAndEdit,
  onAddClinicMedia,
  onUpdateClinicMedia,
  onDeleteClinicMedia,
  onUseMediaInActiveScene,
  onConnectionsUpdated,
  onFeedback,
}) => {
  const [section, setSection] = useState<'media' | 'brand' | 'voice' | 'connections'>('media');

  // Voice cloning state (Gemini Voice Replication)
  const [voiceName, setVoiceName] = useState(
    brandKit.clonedVoice?.displayName ||
      clinicProfile.dentistName ||
      'Minha Voz Clínica'
  );
  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [consentBlob, setConsentBlob] = useState<Blob | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<'sample' | 'consent' | null>(
    null
  );
  const [isCloning, setIsCloning] = useState(false);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [testAudioUrl, setTestAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  const startRecording = async (slot: 'sample' | 'consent') => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (slot === 'sample') setSampleBlob(blob);
        else setConsentBlob(blob);
        stream.getTracks().forEach((t) => t.stop());
        setRecordingSlot(null);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingSlot(slot);
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text:
          err?.message ||
          'Permita o acesso ao microfone para gravar sua amostra de voz.',
      });
    }
  };

  const stopRecording = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
  };

  const handleCloneGeminiVoice = async () => {
    if (!sampleBlob || !consentBlob) {
      onFeedback({
        type: 'error',
        text: 'Grave ou envie os 2 áudios: a amostra de 15-30s e a frase oficial de consentimento.',
      });
      return;
    }
    setIsCloning(true);
    try {
      const cloned = await cloneVoiceWithGemini({
        displayName: voiceName.trim() || 'Minha Voz Clínica',
        sourceAudioBlob: sampleBlob,
        consentAudioBlob: consentBlob,
      });

      await onSaveBrandKit({
        ...brandKit,
        clonedVoice: {
          provider: 'gemini',
          voiceId: cloned.voiceId,
          displayName: cloned.displayName,
          updatedAt: cloned.createdAt,
        },
        updatedAt: new Date().toISOString(),
      });

      onFeedback({
        type: 'success',
        text: `Voz "${cloned.displayName}" clonada e salva no Estúdio! Agora você pode gerar narrações com sua própria voz.`,
      });
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text: err?.message || 'Falha ao clonar voz no Gemini.',
      });
    } finally {
      setIsCloning(false);
    }
  };

  const handleTestClonedVoice = async (
    engine: 'gemini_cloned' | 'fish_audio'
  ) => {
    setIsTestingVoice(true);
    try {
      const res = await generateStudioVoiceoverWithAI({
        text: `Olá! Aqui é da ${
          clinicProfile.clinicName || 'nossa clínica odontológica'
        }. Cuidar do seu sorriso com prevenção e tecnologia faz toda a diferença.`,
        engine,
        voiceId:
          engine === 'gemini_cloned'
            ? brandKit.clonedVoice?.voiceId
            : undefined,
        style: 'acolhedor',
      });
      setTestAudioUrl(res.url);
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text: err?.message || 'Erro ao testar voz.',
      });
    } finally {
      setIsTestingVoice(false);
    }
  };

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Seções de Marca e mídia"
        className="flex items-center gap-5 border-b border-border-subtle overflow-x-auto hide-scrollbar"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === 'media'}
          onClick={() => setSection('media')}
          className={`relative pb-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            section === 'media'
              ? 'text-text-primary font-medium'
              : 'text-text-secondary hover:text-text-primary font-normal'
          }`}
        >
          <Images className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
          <span>Mídia da clínica</span>
          <span className="font-mono text-[11px] tabular-nums text-text-muted">
            {clinicMedia.length}
          </span>
          {section === 'media' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === 'brand'}
          onClick={() => setSection('brand')}
          className={`relative pb-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            section === 'brand'
              ? 'text-text-primary font-medium'
              : 'text-text-secondary hover:text-text-primary font-normal'
          }`}
        >
          <Palette className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
          <span>Identidade visual</span>
          {section === 'brand' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === 'voice'}
          onClick={() => setSection('voice')}
          className={`relative pb-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            section === 'voice'
              ? 'text-text-primary font-medium'
              : 'text-text-secondary hover:text-text-primary font-normal'
          }`}
        >
          <Mic className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
          <span>Minha voz IA</span>
          {brandKit.clonedVoice?.voiceId && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Voz clonada ativa" />
          )}
          {section === 'voice' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === 'connections'}
          onClick={() => setSection('connections')}
          className={`relative pb-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            section === 'connections'
              ? 'text-text-primary font-medium'
              : 'text-text-secondary hover:text-text-primary font-normal'
          }`}
        >
          <Link2 className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
          <span>Conexões</span>
          {section === 'connections' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>
      </div>

      {section === 'media' && (
        <StudioMediaLibraryView
          clinicMedia={clinicMedia}
          autoUseClinicMedia={autoUseClinicMedia}
          onToggleAutoUseClinicMedia={onToggleAutoUseClinicMedia}
          onAddClinicMedia={onAddClinicMedia}
          onUpdateClinicMedia={onUpdateClinicMedia}
          onDeleteClinicMedia={onDeleteClinicMedia}
          onUseMediaInActiveScene={onUseMediaInActiveScene}
          clinicProfile={clinicProfile}
          photoDirection={brandKit.photoDirection}
        />
      )}

      {section === 'brand' && (
        <StudioBrandKitView
          brandKit={brandKit}
          clinicProfile={clinicProfile}
          isSaving={isSavingBrandKit}
          onSaveBrandKit={onSaveBrandKit}
          onApplyToCurrentAndEdit={onApplyToCurrentAndEdit}
        />
      )}

      {section === 'connections' && (
        <StudioConnectionsView onConnectionsUpdated={onConnectionsUpdated} />
      )}

      {section === 'voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Gemini Native Voice Replication */}
          <div className="lg:col-span-7 bg-surface border border-border-subtle rounded-xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
                  <Mic className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                  Clonar minha voz (Gemini Voice Replication)
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Grave 15–30s da sua voz natural e a frase de consentimento para narrar seus Reels
                </p>
              </div>
              {brandKit.clonedVoice?.voiceId && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                  Voz ativa
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">
                Nome da voz
              </label>
              <input
                type="text"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="Ex: Dra. Camila"
                className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Sample Audio */}
              <div className="p-4 rounded-lg bg-bg border border-border-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-primary">
                    1. Amostra de voz (15–30s)
                  </span>
                  {sampleBlob && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" strokeWidth={1.5} />
                  )}
                </div>
                <p className="text-xs text-text-secondary leading-relaxed">
                  Fale naturalmente sobre um cuidado odontológico em ambiente silencioso
                </p>
                <div className="flex flex-wrap gap-2">
                  {recordingSlot === 'sample' ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-red-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Parar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={recordingSlot !== null}
                      onClick={() => void startRecording('sample')}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Gravar amostra
                    </button>
                  )}
                  <label className="h-8 px-3 rounded-lg text-xs font-medium bg-surface border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                    Subir áudio
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setSampleBlob(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Consent Audio */}
              <div className="p-4 rounded-lg bg-bg border border-border-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-primary">
                    2. Áudio de consentimento
                  </span>
                  {consentBlob && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" strokeWidth={1.5} />
                  )}
                </div>
                <p className="text-xs text-text-primary bg-surface p-2.5 rounded-lg border border-border-subtle leading-relaxed">
                  "{GEMINI_CONSENT_PHRASE_PT_BR}"
                </p>
                <div className="flex flex-wrap gap-2">
                  {recordingSlot === 'consent' ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-red-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Parar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={recordingSlot !== null}
                      onClick={() => void startRecording('consent')}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Gravar frase
                    </button>
                  )}
                  <label className="h-8 px-3 rounded-lg text-xs font-medium bg-surface border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                    Subir áudio
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setConsentBlob(f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isCloning || !sampleBlob || !consentBlob}
                onClick={() => void handleCloneGeminiVoice()}
                className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
              >
                {isCloning ? (
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Mic className="w-4 h-4" strokeWidth={1.5} />
                )}
                {isCloning ? 'Criando modelo de voz...' : 'Clonar minha voz no Gemini'}
              </button>

              {brandKit.clonedVoice?.voiceId && (
                <button
                  type="button"
                  disabled={isTestingVoice}
                  onClick={() => void handleTestClonedVoice('gemini_cloned')}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isTestingVoice ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Play className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                  )}
                  Ouvir teste
                </button>
              )}
            </div>

            {testAudioUrl && (
              <div className="p-3 rounded-lg bg-bg border border-border-subtle flex items-center gap-3">
                <Volume2 className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
                <audio controls src={testAudioUrl} className="w-full h-8" />
              </div>
            )}
          </div>

          {/* Fish Audio Status Card */}
          <div className="lg:col-span-5 bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-medium text-text-primary">
              Fish Audio (alternativa opcional)
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Prefere usar sua voz já clonada no Fish Audio? Configure a chave na sub-aba{' '}
              <button
                type="button"
                onClick={() => setSection('connections')}
                className="text-accent font-medium hover:underline cursor-pointer"
              >
                Conexões
              </button>{' '}
              para selecioná-la no gerador de narração do Estúdio.
            </p>
            <button
              type="button"
              disabled={isTestingVoice}
              onClick={() => void handleTestClonedVoice('fish_audio')}
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isTestingVoice ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              ) : (
                <Play className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
              )}
              Testar voz Fish Audio
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
