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
    <div className="premium-card p-6 sm:p-8 !translate-y-0 hover:!shadow-premium flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold text-text-primary">
              Notas Rápidas
            </h2>
            <span className="text-[9px] font-black tracking-normal uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-500 font-sans">
              Google Keep
            </span>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Lembretes rápidos sincronizados no seu workspace
          </p>
        </div>

        <a
          href="https://keep.google.com"
          target="_blank"
          rel="noopener noreferrer"
          className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center hover:scale-[1.05] active:scale-[0.95] transition-transform shadow-sm border border-amber-500/10"
          title="Abrir Google Keep"
          aria-label="Abrir Google Keep"
        >
          <StickyNote className="w-5 h-5 text-amber-600 dark:text-amber-500" />
        </a>
      </div>

      <form onSubmit={onAddNote} className="mb-6">
        <textarea
          disabled={isAddingNote}
          value={newNote}
          onChange={(e) => onChangeNewNote(e.target.value)}
          placeholder="Escreva um lembrete..."
          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all resize-none h-24 shadow-inner disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isAddingNote || !newNote.trim()}
          className="mt-3 w-full flex items-center justify-center gap-2 bg-indigo-600 text-white px-4 py-2.5 rounded-2xl hover:bg-indigo-700 active:scale-[0.98] transition-all font-medium shadow-md dark:shadow-none disabled:opacity-50 cursor-pointer"
        >
          {isAddingNote ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Adicionando...
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" /> Adicionar Nota
            </>
          )}
        </button>
      </form>

      <div className="space-y-3 max-h-64 overflow-y-auto pr-1 hide-scrollbar flex-1">
        {isKeepLoading && combinedNotes.length === 0 ? (
          <p className="text-xs text-text-secondary text-center py-8">
            Carregando notas...
          </p>
        ) : combinedNotes.length === 0 ? (
          <p className="text-xs text-text-secondary text-center py-8 italic">
            Nenhuma nota cadastrada.
          </p>
        ) : (
          <AnimatePresence initial={false}>
            {combinedNotes.map((note) => (
              <motion.div
                key={note.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="p-4 bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl flex items-start justify-between gap-3 border border-zinc-100 dark:border-zinc-800 hover:border-accent/30 transition-all group relative"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-text-primary leading-relaxed whitespace-pre-wrap break-words">
                    {note.content}
                  </p>
                  {note.source === 'keep' && (
                    <span className="text-[9px] font-bold text-amber-600 dark:text-amber-500 uppercase mt-1 block">
                      Google Keep
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onRequestDeleteNote(note)}
                  className="text-zinc-400 hover:text-red-500 p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 transition-all opacity-100 md:opacity-0 md:group-hover:opacity-100 shrink-0 cursor-pointer"
                  aria-label="Excluir nota"
                  title="Excluir nota"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
