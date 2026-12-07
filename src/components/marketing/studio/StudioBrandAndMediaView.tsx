import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Images,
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
  onFeedback,
}) => {
  const [section, setSection] = useState<'media' | 'brand' | 'voice'>('media');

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
    <div className="space-y-4">
      <div className="bg-surface border border-border-subtle rounded-2xl p-2 inline-flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setSection('media')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
            section === 'media'
              ? 'bg-accent text-white shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Images className="w-3.5 h-3.5" />
          Mídia da Clínica ({clinicMedia.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('voice')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
            section === 'voice'
              ? 'bg-accent text-white shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          Minha Voz IA
          {brandKit.clonedVoice?.voiceId && (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setSection('brand')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
            section === 'brand'
              ? 'bg-accent text-white shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          Identidade Visual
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

      {section === 'voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Gemini Native Voice Replication */}
          <div className="lg:col-span-7 bg-surface border border-border-subtle rounded-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                  <Mic className="w-4 h-4 text-accent" />
                  Clonar Minha Voz (Gemini Voice Replication)
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Usa sua própria chave Gemini (sem assinatura extra). Grave 15–30s da sua voz natural e a frase de consentimento para narrar seus Reels.
                </p>
              </div>
              {brandKit.clonedVoice?.voiceId && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  Voz ativa
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1">
                Nome da voz
              </label>
              <input
                type="text"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="Ex: Dra. Camila"
                className="w-full px-3.5 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Sample Audio */}
              <div className="p-4 rounded-xl bg-bg border border-border-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-text-primary">
                    1. Amostra de Voz (15–30s)
                  </span>
                  {sampleBlob && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  )}
                </div>
                <p className="text-[11px] text-text-secondary leading-relaxed">
                  Fale naturalmente sobre um cuidado odontológico em ambiente silencioso.
                </p>
                <div className="flex flex-wrap gap-2">
                  {recordingSlot === 'sample' ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      Parar Gravação
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={recordingSlot !== null}
                      onClick={() => void startRecording('sample')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-accent text-white hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Gravar Amostra
                    </button>
                  )}
                  <label className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Subir Áudio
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
              <div className="p-4 rounded-xl bg-bg border border-border-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-text-primary">
                    2. Áudio de Consentimento
                  </span>
                  {consentBlob && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  )}
                </div>
                <p className="text-[11px] text-text-primary font-medium italic bg-surface p-2 rounded-lg border border-border-subtle">
                  "{GEMINI_CONSENT_PHRASE_PT_BR}"
                </p>
                <div className="flex flex-wrap gap-2">
                  {recordingSlot === 'consent' ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      Parar Gravação
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={recordingSlot !== null}
                      onClick={() => void startRecording('consent')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-accent text-white hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Gravar Frase
                    </button>
                  )}
                  <label className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Subir Áudio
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

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isCloning || !sampleBlob || !consentBlob}
                onClick={() => void handleCloneGeminiVoice()}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
              >
                {isCloning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                {isCloning ? 'Criando modelo de voz...' : 'Clonar Minha Voz no Gemini'}
              </button>

              {brandKit.clonedVoice?.voiceId && (
                <button
                  type="button"
                  disabled={isTestingVoice}
                  onClick={() => void handleTestClonedVoice('gemini_cloned')}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-bg hover:bg-accent/10 border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isTestingVoice ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 text-accent" />
                  )}
                  Ouvir Teste (Gemini)
                </button>
              )}
            </div>

            {testAudioUrl && (
              <div className="p-3 rounded-xl bg-bg border border-border-subtle flex items-center gap-3">
                <Volume2 className="w-4 h-4 text-accent shrink-0" />
                <audio controls src={testAudioUrl} className="w-full h-8" />
              </div>
            )}
          </div>

          {/* Fish Audio Status Card */}
          <div className="lg:col-span-5 bg-surface border border-border-subtle rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-text-primary">
              Fish Audio (Alternativa Opcional)
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Prefere usar sua voz já clonada no <strong>Fish Audio</strong> (modelo s2.1-pro, ótimo custo-benefício em PT-BR)? Configure sua chave em{' '}
              <strong>Marketing → Atendente WhatsApp → Central de Chaves → Fish Audio</strong> e ela ficará disponível automaticamente no seletor de narração do Estúdio.
            </p>
            <button
              type="button"
              disabled={isTestingVoice}
              onClick={() => void handleTestClonedVoice('fish_audio')}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-bg hover:bg-accent/10 border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isTestingVoice ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 text-accent" />
              )}
              Testar Voz Fish Audio
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
