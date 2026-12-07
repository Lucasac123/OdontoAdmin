import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Pencil, Pin, Plus, StickyNote, Trash2, X } from 'lucide-react';
import { QuickNote } from '../../types';
import {
  MAX_QUICK_NOTE_LENGTH,
  computeQuickNotesStats,
  formatQuickNoteTimestamp,
  isQuickNoteContentChanged,
  sortQuickNotes,
} from '../../utils/quickNotesUtils';

interface QuickNotesCardProps {
  quickNotes: QuickNote[];
  newNote: string;
  isAddingNote: boolean;
  updatingNoteId?: string | null;
  onChangeNewNote: (value: string) => void;
  onAddNote: (e: React.FormEvent) => void;
  onUpdateNoteContent: (note: QuickNote, nextContent: string) => Promise<void> | void;
  onTogglePinNote: (note: QuickNote) => Promise<void> | void;
  onToggleCompleteNote: (note: QuickNote) => Promise<void> | void;
  onRequestDeleteNote: (note: QuickNote) => void;
}

export const QuickNotesCard: React.FC<QuickNotesCardProps> = ({
  quickNotes,
  newNote,
  isAddingNote,
  updatingNoteId = null,
  onChangeNewNote,
  onAddNote,
  onUpdateNoteContent,
  onTogglePinNote,
  onToggleCompleteNote,
  onRequestDeleteNote,
}) => {
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');

  const sortedNotes = useMemo(() => sortQuickNotes(quickNotes), [quickNotes]);
  const stats = useMemo(() => computeQuickNotesStats(quickNotes), [quickNotes]);

  const startEditing = (note: QuickNote) => {
    setEditingNoteId(note.id);
    setEditingContent(note.content);
  };

  const cancelEditing = () => {
    setEditingNoteId(null);
    setEditingContent('');
  };

  const submitEdit = async (note: QuickNote) => {
    if (!isQuickNoteContentChanged(note.content, editingContent)) {
      cancelEditing();
      return;
    }
    await onUpdateNoteContent(note, editingContent);
    cancelEditing();
  };

  const handleNewNoteKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (newNote.trim() && !isAddingNote) {
        onAddNote(e as unknown as React.FormEvent);
      }
    }
  };

  const counterText =
    stats.total === 0
      ? '0 notas'
      : stats.completed > 0
        ? `${stats.active} ${stats.active === 1 ? 'ativa' : 'ativas'} · ${stats.total} total`
        : `${stats.total} ${stats.total === 1 ? 'nota' : 'notas'}`;

  return (
    <div className="premium-card p-6 flex flex-col">
      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Notas rápidas
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Anotações internas da clínica
          </p>
        </div>

        <span
          className="text-xs font-mono tabular-nums text-text-secondary whitespace-nowrap shrink-0 pt-1"
          aria-live="polite"
        >
          {counterText}
        </span>
      </div>

      <form onSubmit={onAddNote} className="mb-5">
        <textarea
          disabled={isAddingNote}
          value={newNote}
          maxLength={MAX_QUICK_NOTE_LENGTH}
          onChange={(e) => onChangeNewNote(e.target.value)}
          onKeyDown={handleNewNoteKeyDown}
          placeholder="Escreva um lembrete interno (Ctrl+Enter para salvar)"
          className="w-full bg-surface-raised/60 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:ring-2 focus:ring-accent/15 focus:border-accent transition-colors resize-none h-24 disabled:opacity-50 outline-none"
        />
        {newNote.length > MAX_QUICK_NOTE_LENGTH * 0.8 && (
          <p className="mt-1 text-right text-[11px] font-mono tabular-nums text-text-muted">
            {newNote.length}/{MAX_QUICK_NOTE_LENGTH}
          </p>
        )}
        <button
          type="submit"
          disabled={isAddingNote || !newNote.trim()}
          className="mt-2.5 w-full h-9 flex items-center justify-center gap-2 bg-accent text-white px-4 rounded-lg hover:bg-accent-hover active:scale-[0.98] transition-colors text-xs font-medium disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {isAddingNote ? (
            <>
              <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Adicionando
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" strokeWidth={1.5} /> Adicionar nota
            </>
          )}
        </button>
      </form>

      <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1 hide-scrollbar flex-1">
        {sortedNotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl border border-dashed border-border-subtle bg-surface-raised/30">
            <StickyNote
              className="w-5 h-5 text-text-muted mb-2 opacity-75"
              strokeWidth={1.5}
            />
            <p className="text-xs font-medium text-text-secondary">
              Nenhuma nota interna cadastrada
            </p>
            <p className="text-[11px] text-text-muted mt-0.5">
              Registre recados da recepção, pedidos ou lembretes do dia acima.
            </p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {sortedNotes.map((note) => {
              const isCompleted = Boolean(note.completed);
              const isPinned = Boolean(note.pinned);
              const isEditing = editingNoteId === note.id;
              const isBusy = updatingNoteId === note.id;
              const timestampLabel = formatQuickNoteTimestamp(
                note.updatedAt || note.createdAt
              );

              return (
                <motion.div
                  key={note.id}
                  layout="position"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className={`p-3.5 rounded-xl border transition-colors group relative ${
                    isCompleted
                      ? 'bg-surface-raised/30 border-border-subtle/70'
                      : isPinned
                        ? 'bg-accent/[0.04] dark:bg-accent/[0.08] border-accent/25 hover:border-accent/40'
                        : 'bg-surface-raised/50 border-border-subtle hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <textarea
                        autoFocus
                        disabled={isBusy}
                        value={editingContent}
                        maxLength={MAX_QUICK_NOTE_LENGTH}
                        onChange={(e) => setEditingContent(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void submitEdit(note);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEditing();
                          }
                        }}
                        aria-label="Editar texto da nota"
                        className="w-full bg-surface border border-border-subtle rounded-lg px-3 py-2 text-sm text-text-primary focus:ring-2 focus:ring-accent/15 focus:border-accent outline-none resize-none min-h-[72px]"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={cancelEditing}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || !editingContent.trim()}
                          onClick={() => void submitEdit(note)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                          Salvar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onToggleCompleteNote(note)}
                        aria-label={isCompleted ? 'Reabrir nota' : 'Concluir nota'}
                        aria-pressed={isCompleted}
                        title={isCompleted ? 'Reabrir nota' : 'Marcar como concluída'}
                        className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                          isCompleted
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-zinc-300 dark:border-zinc-600 hover:border-accent text-transparent hover:text-accent/40'
                        }`}
                      >
                        <Check className="w-3 h-3" strokeWidth={2.5} />
                      </button>

                      <div className="flex-1 min-w-0">
                        <p
                          onDoubleClick={() => startEditing(note)}
                          className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isCompleted
                              ? 'line-through text-text-muted'
                              : 'text-text-primary'
                          }`}
                        >
                          {note.content}
                        </p>

                        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-text-muted tabular-nums">
                          {isPinned && !isCompleted && (
                            <>
                              <span className="inline-flex items-center gap-1 font-medium text-accent">
                                <Pin className="w-3 h-3" strokeWidth={1.75} />
                                Fixada
                              </span>
                              {timestampLabel && <span aria-hidden="true">·</span>}
                            </>
                          )}
                          {isCompleted && (
                            <>
                              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                Concluída
                              </span>
                              {timestampLabel && <span aria-hidden="true">·</span>}
                            </>
                          )}
                          {timestampLabel && <span>{timestampLabel}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onTogglePinNote(note)}
                          aria-label={isPinned ? 'Desafixar nota' : 'Fixar nota no topo'}
                          aria-pressed={isPinned}
                          title={isPinned ? 'Desafixar do topo' : 'Fixar no topo'}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                            isPinned
                              ? 'text-accent bg-accent/10'
                              : 'text-text-muted/80 hover:text-text-primary hover:bg-surface md:opacity-60 md:group-hover:opacity-100 md:focus-visible:opacity-100'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEditing(note)}
                          aria-label="Editar nota"
                          title="Editar nota"
                          className="p-1.5 rounded-lg text-text-muted/80 hover:text-text-primary hover:bg-surface transition-colors md:opacity-60 md:group-hover:opacity-100 md:focus-visible:opacity-100 cursor-pointer disabled:opacity-50"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRequestDeleteNote(note)}
                          aria-label="Excluir nota"
                          title="Excluir nota"
                          className="p-1.5 rounded-lg text-text-muted/80 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors md:opacity-60 md:group-hover:opacity-100 md:focus-visible:opacity-100 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
