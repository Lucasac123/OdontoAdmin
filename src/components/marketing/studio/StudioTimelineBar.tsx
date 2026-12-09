import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Film,
  GripVertical,
  Image as ImageIcon,
  Plus,
  Trash2,
} from 'lucide-react';
import { StudioMediaAsset, StudioProject } from '../../../types/marketingStudio';
import {
  getTotalDurationSeconds,
  STUDIO_LAYOUT_OPTIONS,
  STUDIO_THEMES,
} from '../../../utils/marketingStudioUtils';

interface StudioTimelineBarProps {
  project: StudioProject;
  assets: StudioMediaAsset[];
  selectedSceneIndex: number;
  onSelectScene: (index: number) => void;
  onAddScene: () => void;
  onDuplicateScene: (index: number) => void;
  onDeleteScene: (index: number) => void;
  onMoveScene: (fromIndex: number, toIndex: number) => void;
}

export const StudioTimelineBar: React.FC<StudioTimelineBarProps> = ({
  project,
  assets,
  selectedSceneIndex,
  onSelectScene,
  onAddScene,
  onDuplicateScene,
  onDeleteScene,
  onMoveScene,
}) => {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const totalSec = getTotalDurationSeconds(project.scenes);
  const isPostSingle = project.format === 'post';
  const itemNoun =
    project.format === 'carousel' || project.format === 'post' ? 'Slide' : 'Cena';
  const themePalette =
    project.customStyle?.palette || STUDIO_THEMES[project.theme] || STUDIO_THEMES['editorial-warm'];

  return (
    <section
      aria-label="Timeline de cenas"
      className="bg-surface border border-border-subtle rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <h3 className="text-sm font-medium text-text-primary">
            Sequência de {itemNoun.toLowerCase()}s
          </h3>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {project.scenes.length}{' '}
            {project.scenes.length === 1 ? itemNoun.toLowerCase() : `${itemNoun.toLowerCase()}s`}
          </span>
          {(project.format === 'reels' || project.format === 'story') && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {totalSec.toFixed(1)}s total
              </span>
            </>
          )}
        </div>

        {!isPostSingle && (
          <button
            type="button"
            onClick={onAddScene}
            disabled={project.scenes.length >= 8}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
            Adicionar {itemNoun.toLowerCase()}
          </button>
        )}
      </div>

      <div className="flex items-stretch gap-3 overflow-x-auto pb-1 snap-x">
        {project.scenes.map((scene, index) => {
          const isSelected = index === selectedSceneIndex;
          const linkedAsset = scene.assetId
            ? assets.find((a) => a.id === scene.assetId)
            : undefined;
          const layoutLabel =
            STUDIO_LAYOUT_OPTIONS.find((l) => l.id === scene.layout)?.label || scene.layout;

          return (
            <div
              key={scene.id}
              draggable={!isPostSingle}
              onDragStart={() => setDragIdx(index)}
              onDragOver={(e) => {
                if (!isPostSingle) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== index) {
                  onMoveScene(dragIdx, index);
                }
                setDragIdx(null);
              }}
              onDragEnd={() => setDragIdx(null)}
              className={`min-w-[min(78vw,205px)] sm:min-w-[205px] max-w-[245px] flex-1 snap-start rounded-lg border p-3 flex flex-col justify-between gap-2 transition-colors ${
                isSelected
                  ? 'border-accent bg-accent/5'
                  : 'border-border-subtle bg-bg hover:border-text-muted/40'
              } ${dragIdx === index ? 'opacity-60' : ''}`}
            >
              {/* Visual Slide Thumbnail Bar */}
              <button
                type="button"
                onClick={() => onSelectScene(index)}
                className="text-left space-y-2 w-full cursor-pointer focus-visible:outline-none"
              >
                <div
                  className="h-14 w-full rounded-md border border-black/10 overflow-hidden relative flex items-center px-2.5"
                  style={{
                    backgroundColor: themePalette.bgPrimary,
                    color: themePalette.textPrimary,
                  }}
                >
                  {(scene.generatedImageUrl || (linkedAsset?.kind === 'image' && (linkedAsset.thumbnailDataUrl || linkedAsset.url))) && (
                    <img
                      src={
                        scene.generatedImageUrl ||
                        linkedAsset?.thumbnailDataUrl ||
                        linkedAsset?.url
                      }
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-55"
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-between w-full gap-1.5">
                    <span
                      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums"
                      style={{
                        backgroundColor: themePalette.accent,
                        color: themePalette.accentText,
                      }}
                    >
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    {!isPostSingle && (
                      <GripVertical className="w-3.5 h-3.5 opacity-60 shrink-0" strokeWidth={1.5} />
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary">
                  <span className="truncate">{layoutLabel}</span>
                  {(project.format === 'reels' || project.format === 'story') && (
                    <span className="font-mono tabular-nums shrink-0">
                      {scene.durationSec.toFixed(1)}s
                    </span>
                  )}
                </div>

                <p className="text-xs font-medium text-text-primary line-clamp-2 leading-snug">
                  {scene.title || `${itemNoun} sem título`}
                </p>

                {linkedAsset && (
                  <div className="flex items-center gap-1.5 text-[11px] text-text-muted pt-0.5">
                    {linkedAsset.kind === 'video' ? (
                      <Film className="w-3 h-3 shrink-0 text-accent" strokeWidth={1.5} />
                    ) : (
                      <ImageIcon className="w-3 h-3 shrink-0 text-accent" strokeWidth={1.5} />
                    )}
                    <span className="truncate">{linkedAsset.name}</span>
                  </div>
                )}
              </button>

              <div className="flex items-center justify-between gap-1 pt-2 border-t border-border-subtle">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onMoveScene(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Mover ${itemNoun.toLowerCase()} ${index + 1} para esquerda`}
                    className="p-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveScene(index, index + 1)}
                    disabled={index === project.scenes.length - 1}
                    aria-label={`Mover ${itemNoun.toLowerCase()} ${index + 1} para direita`}
                    className="p-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {!isPostSingle && (
                    <button
                      type="button"
                      onClick={() => onDuplicateScene(index)}
                      disabled={project.scenes.length >= 8}
                      aria-label={`Duplicar ${itemNoun.toLowerCase()} ${index + 1}`}
                      className="p-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface disabled:opacity-30 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteScene(index)}
                    disabled={project.scenes.length <= 1}
                    aria-label={`Remover ${itemNoun.toLowerCase()} ${index + 1}`}
                    className="p-1 rounded-md text-text-secondary hover:text-red-600 hover:bg-surface disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
