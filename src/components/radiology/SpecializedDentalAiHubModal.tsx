import React, { useEffect, useState } from 'react';
import {
  Box,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Layers,
  Scan,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AllModalitiesSpecialistConfig,
  DENTAL_SPECIALIST_TRACKS,
  DentalSpecialistModality,
  loadSpecializedDentalAiConfig,
  saveSpecializedDentalAiConfig,
} from '../../services/specializedDentalAiRegistry';

interface SpecializedDentalAiHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialModality?: DentalSpecialistModality;
  onConfigSaved?: () => void;
}

interface ServerSpecialistStatus {
  panoramic?: { configured: boolean; label: string; defaultModel: string };
  periapical?: { configured: boolean; label: string; defaultModel: string };
  cbct?: { configured: boolean; label: string; defaultModel: string };
  stl3d?: { configured: boolean; label: string; defaultModel: string };
}

const MODALITY_ORDER: DentalSpecialistModality[] = [
  'panoramic',
  'periapical',
  'cbct',
  'stl3d',
];

const MODALITY_ICONS: Record<DentalSpecialistModality, React.FC<{ className?: string }>> = {
  panoramic: Scan,
  periapical: Sparkles,
  cbct: Layers,
  stl3d: Box,
};

export const SpecializedDentalAiHubModal: React.FC<SpecializedDentalAiHubModalProps> = ({
  isOpen,
  onClose,
  initialModality = 'panoramic',
  onConfigSaved,
}) => {
  const [activeTab, setActiveTab] = useState<DentalSpecialistModality>(initialModality);
  const [config, setConfig] = useState<AllModalitiesSpecialistConfig>(() =>
    loadSpecializedDentalAiConfig()
  );
  const [serverStatus, setServerStatus] = useState<ServerSpecialistStatus | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialModality);
    setConfig(loadSpecializedDentalAiConfig());
    setSavedNotice(false);

    fetch('/api/dental-specialist/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.modalities) {
          setServerStatus(data.modalities);
        }
      })
      .catch(() => {});
  }, [isOpen, initialModality]);

  if (!isOpen) return null;

  const track = DENTAL_SPECIALIST_TRACKS[activeTab];
  const currentModConfig = config[activeTab];
  const selectedModel =
    track.models.find((m) => m.id === currentModConfig.selectedModelId) || track.models[0];
  const serverConfigured = Boolean(serverStatus?.[activeTab]?.configured);

  const handleSave = () => {
    saveSpecializedDentalAiConfig(config);
    setSavedNotice(true);
    onConfigSaved?.();
    setTimeout(() => setSavedNotice(false), 2200);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="specialist-dental-ai-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-surface border border-border-subtle rounded-2xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border-subtle flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} />
              <h2
                id="specialist-dental-ai-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                IAs Especialistas por Modalidade de Exame
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Cada tipo de exame usa uma IA treinada especificamente para sua área (em vez de um modelo genérico único).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar IAs Especialistas"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modality Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-border-subtle bg-bg/50 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {MODALITY_ORDER.map((mod) => {
              const t = DENTAL_SPECIALIST_TRACKS[mod];
              const Icon = MODALITY_ICONS[mod];
              const isSelected = activeTab === mod;
              const isConfigured =
                Boolean(serverStatus?.[mod]?.configured) || Boolean(config[mod].endpointUrl);
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setActiveTab(mod)}
                  className={`px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-accent bg-accent/8 text-text-primary'
                      : 'border-border-subtle bg-surface hover:bg-surface-raised text-text-secondary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold truncate">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-accent' : 'text-text-muted'}`} />
                      <span className="truncate">{t.shortLabel}</span>
                    </span>
                    {isConfigured && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[10px] text-text-muted mt-0.5 truncate">
                    {t.models.find((m) => m.id === config[mod].selectedModelId)?.name || t.models[0].name}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Modality Details */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border-subtle">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">{track.title}</h3>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Formatos aceitos: <span className="font-mono text-text-primary">{track.acceptedFormats}</span>
              </p>
            </div>
            <div className="text-[11px] text-text-secondary">
              Status do endpoint:{' '}
              <strong
                className={
                  serverConfigured || currentModConfig.endpointUrl
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-text-primary'
                }
              >
                {serverConfigured
                  ? 'Configurado no servidor (env)'
                  : currentModConfig.endpointUrl
                    ? 'Endpoint próprio ativo'
                    : activeTab === 'panoramic'
                      ? 'ONNX local + fallback clínico'
                      : activeTab === 'stl3d'
                        ? 'Analisador geométrico STL local'
                        : 'Pronto para conectar endpoint'}
              </strong>
            </div>
          </div>

          {/* Model Selection Radio Cards */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-text-secondary">
              Escolha o modelo especializado para {track.shortLabel.toLowerCase()}:
            </p>
            <div className="space-y-2.5">
              {track.models.map((model) => {
                const isChosen = currentModConfig.selectedModelId === model.id;
                return (
                  <div
                    key={model.id}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        [activeTab]: {
                          ...prev[activeTab],
                          selectedModelId: model.id,
                        },
                      }))
                    }
                    className={`p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      isChosen
                        ? 'border-accent bg-accent/5'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-text-primary">
                            {model.name}
                          </span>
                          <span className="text-[11px] text-text-muted">
                            · {model.vendor} ·{' '}
                            {model.licenseType === 'open_source' ? 'Open-Source' : 'API Clínica'}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                          {model.specialtySummary}
                        </p>
                      </div>
                      <a
                        href={model.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline shrink-0 whitespace-nowrap"
                      >
                        Docs
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
                      {model.capabilities.map((cap) => (
                        <span key={cap} className="inline-flex items-center gap-1">
                          <Check className="w-3 h-3 text-accent shrink-0" />
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Endpoint Configuration */}
          <div className="p-4 rounded-xl border border-border-subtle bg-bg space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-text-primary">
                Conexão do endpoint especializado ({selectedModel.name})
              </h4>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Opcional: informe a URL de inferência deste modelo (Hugging Face Space, Roboflow Serverless, FastAPI GPU ou API clínica) ou defina{' '}
                <code className="font-mono text-text-primary">{track.envVarPrefix}_ENDPOINT</code> e{' '}
                <code className="font-mono text-text-primary">{track.envVarPrefix}_API_KEY</code> nas variáveis do servidor.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-text-secondary mb-1">
                  URL do endpoint ({track.shortLabel})
                </label>
                <input
                  type="url"
                  value={currentModConfig.endpointUrl}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      [activeTab]: {
                        ...prev[activeTab],
                        endpointUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={selectedModel.defaultApiHint || 'https://...'}
                  className="w-full h-9 px-3 rounded-lg border border-border-subtle bg-surface text-xs font-mono text-text-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-text-secondary mb-1">
                  Token / API Key (opcional se já estiver no servidor)
                </label>
                <input
                  type="password"
                  value={currentModConfig.apiKey || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      [activeTab]: {
                        ...prev[activeTab],
                        apiKey: e.target.value,
                      },
                    }))
                  }
                  placeholder="Usa secret do servidor por padrão"
                  className="w-full h-9 px-3 rounded-lg border border-border-subtle bg-surface text-xs font-mono text-text-primary focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border-subtle bg-surface flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-text-secondary">
            {savedNotice
              ? 'Roteamento por modalidade salvo. Próximas análises usarão o modelo escolhido.'
              : 'As chamadas passam pelo proxy seguro /api/dental-specialist.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised text-xs font-medium text-text-primary cursor-pointer whitespace-nowrap"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Salvar roteamento</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
