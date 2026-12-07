import React, { useState } from 'react';
import { Download, Smartphone, CheckCircle2, Share, PlusSquare, RefreshCw, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useTheme } from '../context/ThemeContext';
import { formatPwaShortName } from '../utils/logoUtils';

interface PWAInstallCardProps {
  onFallbackGuide?: () => void;
}

export const PWAInstallCard: React.FC<PWAInstallCardProps> = ({ onFallbackGuide }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { customLogo, brandAppName, accentColor, pwaSyncStatus } = useTheme();
  const [showGuideModal, setShowGuideModal] = useState(false);

  const displayName = brandAppName.trim() || 'OdontoAdmin';
  const shortName = formatPwaShortName(displayName, 'OdontoAdmin');

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    if (onFallbackGuide && !isIOS) {
      onFallbackGuide();
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/30 flex flex-col justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex flex-col items-center gap-1 shrink-0">
            <div
              className={`w-12 h-12 rounded-2xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-center overflow-hidden shadow-xs ${
                customLogo ? 'bg-white' : 'brand-gradient-bg'
              }`}
            >
              <img
                src={customLogo || '/icon-192.png'}
                alt={displayName}
                className={`w-full h-full ${
                  customLogo
                    ? 'object-contain p-1'
                    : 'object-cover mix-blend-luminosity opacity-95 brightness-110 grayscale contrast-125'
                }`}
              />
            </div>
            <span className="text-[10px] font-medium text-text-muted max-w-[68px] truncate">
              {shortName}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
                Versão Web App (PWA)
              </h4>
              {isInstalled ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  Instalado
                </span>
              ) : isInstallable ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                  Pronto p/ instalar
                </span>
              ) : null}
              {customLogo && pwaSyncStatus === 'synced' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-text-secondary">
                  Ícone HTTPS ativo
                </span>
              )}
            </div>
            <p className="text-[11px] text-text-secondary mt-1.5 leading-relaxed">
              Instale <strong>{displayName}</strong> no computador, tablet ou celular com sua
              logomarca em PNG real (192px, 512px e maskable) via HTTPS.
            </p>
            {customLogo && (
              <p className="text-[10px] text-text-muted mt-1 leading-relaxed">
                No Android/Desktop já instalado, o Chrome atualiza o ícone automaticamente em
                segundo plano; no iPhone, basta remover o atalho antigo e adicionar novamente.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              style={{ backgroundColor: accentColor }}
              className="flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 text-white text-xs font-semibold uppercase tracking-wider rounded-xl hover:opacity-95 transition-opacity cursor-pointer shadow-xs active:scale-95"
            >
              {isIOS ? <Smartphone className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              {isInstallable
                ? `Instalar ${shortName}`
                : isIOS
                  ? 'Instalar no iPhone / iPad'
                  : 'Instalar PWA'}
            </button>
          )}
          {customLogo && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-surface text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              title="Recarregar para o navegador ler imediatamente o novo manifesto HTTPS"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Atualizar manifesto
            </button>
          )}
        </div>
      </div>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Como instalar o aplicativo"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  Instalar {displayName}
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  Siga os passos rápidos do seu navegador
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Fechar instruções"
                className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-text-secondary leading-relaxed">
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
                <p className="font-semibold text-text-primary flex items-center gap-1.5">
                  <Share className="w-3.5 h-3.5" /> iPhone / iPad (Safari)
                </p>
                <p>
                  1. Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                  <br />
                  2. Role e toque em <strong>Adicionar à Tela de Início</strong>.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-800 space-y-1">
                <p className="font-semibold text-text-primary flex items-center gap-1.5">
                  <PlusSquare className="w-3.5 h-3.5" /> Android (Chrome) & Computador (Chrome/Edge)
                </p>
                <p>
                  • No Android: toque no menu <strong>⋮</strong> e selecione{' '}
                  <strong>Instalar aplicativo</strong>.
                  <br />• No Computador: clique no ícone de instalação na barra de endereços ou
                  recarregue a página após alterar a logo.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};
