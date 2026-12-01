import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus, StickyNote, Trash2 } from 'lucide-react';
import { QuickNote } from '../../types';
import { KeepNote } from '../../services/googleKeepService';

interface QuickNotesCardProps {
  userId: string;
  quickNotes: QuickNote[];
  keepNotes: KeepNote[];
  isKeepLoading: boolean;
  newNote: string;
  isAddingNote: boolean;
  onChangeNewNote: (value: string) => void;
  onAddNote: (e: React.FormEvent) => void;
  onRequestDeleteNote: (note: QuickNote) => void;
}

export const QuickNotesCard: React.FC<QuickNotesCardProps> = ({
  userId,
  quickNotes,
  keepNotes,
  isKeepLoading,
  newNote,
  isAddingNote,
  onChangeNewNote,
  onAddNote,
  onRequestDeleteNote,
}) => {
  const combinedNotes = [
    ...quickNotes.map((n) => ({ ...n, source: 'local' as const })),
    ...keepNotes.map((n) => ({
      id: n.name,
      content:
        n.body.text?.text ||
        n.body.list?.listItems.map((li) => `- ${li.text.text}`).join('\n') ||
        '',
      createdAt: new Date().toISOString(),
      dentistId: userId,
      source: 'keep' as const,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="premium-card p-6 flex flex-col">
      <div className="flex items-center justify-between mb-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
              Notas rápidas
            </h2>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-surface-raised border border-border-subtle text-text-secondary">
              Google Keep
            </span>
          </div>
          <p className="text-xs text-text-secondary mt-0.5">
            Lembretes rápidos sincronizados no seu workspace
          </p>
        </div>

        <a
          href="https://keep.google.com"
          target="_blank"
          rel="noopener noreferrer"
          className="w-9 h-9 rounded-lg bg-surface-raised border border-border-subtle flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors"
          title="Abrir Google Keep"
          aria-label="Abrir Google Keep"
        >
          <StickyNote className="w-4 h-4" strokeWidth={1.5} />
        </a>
      </div>

      <form onSubmit={onAddNote} className="mb-5">
        <textarea
          disabled={isAddingNote}
          value={newNote}
          onChange={(e) => onChangeNewNote(e.target.value)}
          placeholder="Escreva um lembrete"
          className="w-full bg-surface-raised/60 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:ring-2 focus:ring-accent/15 focus:border-accent transition-colors resize-none h-24 disabled:opacity-50 outline-none"
        />
        <button
          type="submit"
          disabled={isAddingNote || !newNote.trim()}
          className="mt-2.5 w-full h-9 flex items-center justify-center gap-2 bg-accent text-white px-4 rounded-lg hover:bg-accent-hover active:scale-[0.98] transition-colors text-xs font-medium disabled:opacity-50 cursor-pointer"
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

      <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1 hide-scrollbar flex-1">
        {isKeepLoading && combinedNotes.length === 0 ? (
          <p className="text-xs text-text-muted text-center py-8">
            Carregando notas
          </p>
        ) : combinedNotes.length === 0 ? (
          <p className="text-xs text-text-muted text-center py-8">
            Nenhuma nota cadastrada
          </p>
        ) : (
          <AnimatePresence initial={false}>
            {combinedNotes.map((note) => (
              <motion.div
                key={note.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="p-3.5 bg-surface-raised/50 rounded-xl flex items-start justify-between gap-3 border border-border-subtle hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors group relative"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-text-primary leading-relaxed whitespace-pre-wrap break-words">
                    {note.content}
                  </p>
                  {note.source === 'keep' && (
                    <span className="text-[11px] font-medium text-text-muted mt-1 block">
                      Google Keep
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onRequestDeleteNote(note)}
                  className="text-text-muted hover:text-red-600 dark:hover:text-red-400 p-1.5 rounded-lg hover:bg-red-500/10 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 shrink-0 cursor-pointer"
                  aria-label="Excluir nota"
                  title="Excluir nota"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
