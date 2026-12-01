import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Search,
  MessageSquare,
  Trash2,
  X,
  Sparkles,
  Image as ImageIcon,
  FileText,
  Globe,
  Stethoscope,
  Calendar,
  Camera,
  Check,
  Telescope,
  Scan,
} from 'lucide-react';
import { ChatSession } from '../data/aiPresets';

interface AIAssistantSidebarProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string, e: React.MouseEvent) => void;
  onNewChat: () => void;
  isOpen: boolean;
  onClose: () => void;
}

export const AIAssistantSidebar: React.FC<AIAssistantSidebarProps> = ({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onNewChat,
  isOpen,
  onClose,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredSessions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (session) =>
        session.title.toLowerCase().includes(q) ||
        (session.lastMode && session.lastMode.toLowerCase().includes(q))
    );
  }, [sessions, searchTerm]);

  const groupedSessions = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;

    const groups: { label: string; items: ChatSession[] }[] = [
      { label: 'Hoje', items: [] },
      { label: 'Últimos 7 dias', items: [] },
      { label: 'Anteriores', items: [] },
    ];

    for (const s of filteredSessions) {
      const ts = new Date(s.date).getTime();
      if (!Number.isNaN(ts) && ts >= startOfToday) {
        groups[0].items.push(s);
      } else if (!Number.isNaN(ts) && ts >= sevenDaysAgo) {
        groups[1].items.push(s);
      } else {
        groups[2].items.push(s);
      }
    }

    return groups.filter((g) => g.items.length > 0);
  }, [filteredSessions]);

  const getSessionIcon = (session: ChatSession) => {
    const hasVisual = session.messages?.some((m) => Boolean(m.visualExamCard));
    const hasDeep = session.messages?.some((m) => Boolean(m.isDeepResearch));
    if (hasVisual || session.lastMode === 'visual_card') {
      return <Scan className="w-4 h-4 text-indigo-500" />;
    }
    if (hasDeep || session.lastMode === 'deep_research') {
      return <Telescope className="w-4 h-4 text-indigo-500" />;
    }
    switch (session.lastMode) {
      case 'web_search':
        return <Globe className="w-4 h-4 text-emerald-500" />;
      case 'doc_reader':
        return <FileText className="w-4 h-4 text-amber-500" />;
      case 'panoramica':
      case 'periapical':
      case 'radiodontica':
      case 'tomografia':
      case 'escaneamento':
        return <ImageIcon className="w-4 h-4 text-blue-500" />;
      case 'intraoral':
      case 'extraoral':
      case 'extraoral_photo':
        return <Camera className="w-4 h-4 text-pink-500" />;
      case 'odontograma':
        return <Stethoscope className="w-4 h-4 text-violet-500" />;
      default:
        return <MessageSquare className="w-4 h-4 text-indigo-500" />;
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 w-[280px] shrink-0">
      {/* Sidebar Header */}
      <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onClose();
          }}
          className="flex-1 py-2.5 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Nova Conversa
        </button>
        <button
          type="button"
          onClick={onClose}
          className="md:hidden p-2.5 bg-zinc-200/70 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-xl transition-all shrink-0 cursor-pointer flex items-center justify-center border border-zinc-200 dark:border-zinc-700"
          title="Fechar painel"
          aria-label="Fechar histórico"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filter and Search */}
      <div className="px-3.5 py-2.5 shrink-0">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
          <input
            type="text"
            placeholder="Buscar nas conversas..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-medium"
          />
        </div>
      </div>

      {/* Chat History List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4 hide-scrollbar">
        {groupedSessions.length === 0 ? (
          <div className="text-center py-10 px-4 text-zinc-400 dark:text-zinc-500">
            <MessageSquare className="w-7 h-7 mx-auto mb-2 opacity-40" />
            <span className="text-xs font-semibold block">Nenhum chat recente</span>
            {searchTerm && <span className="text-[11px] block mt-0.5">Tente outros termos</span>}
          </div>
        ) : (
          groupedSessions.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                {group.label}
              </div>
              {group.items.map((session) => {
                const isActive = activeSessionId === session.id;
                const isConfirming = confirmDeleteId === session.id;

                return (
                  <div key={session.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onSelectSession(session.id);
                        onClose();
                      }}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-start gap-2.5 select-none cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 shadow-xs'
                          : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 border border-transparent'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          isActive
                            ? 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                            : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {getSessionIcon(session)}
                      </div>

                      <div className={`flex-1 min-w-0 ${isConfirming ? 'pr-20' : 'pr-8'}`}>
                        <p
                          className={`text-xs font-bold truncate leading-snug ${
                            isActive
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-zinc-800 dark:text-zinc-200'
                          }`}
                        >
                          {session.title || 'Consulta Clínica'}
                        </p>
                        <p className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 flex items-center gap-1 font-medium">
                          <Calendar className="w-3 h-3 text-zinc-400 shrink-0" />
                          {new Date(session.date).toLocaleDateString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit',
                          })}{' '}
                          • {session.messages.length} msg
                        </p>
                      </div>
                    </button>

                    {/* 2-tap inline Delete Button (visible on mobile & hover on desktop) */}
                    {isConfirming ? (
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                            onDeleteSession(session.id, e);
                          }}
                          className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm cursor-pointer"
                          title="Confirmar exclusão"
                        >
                          <Check className="w-3 h-3" />
                          Excluir
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          className="p-1 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-200 hover:bg-zinc-300 cursor-pointer"
                          title="Cancelar"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(session.id);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 rounded-lg text-zinc-400 opacity-80 md:opacity-0 md:group-hover:opacity-100 transition-all shrink-0 cursor-pointer"
                        title="Excluir conversa"
                        aria-label="Excluir conversa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 shrink-0 bg-zinc-100/60 dark:bg-zinc-950/40 text-center flex items-center justify-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400">
        <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
        <span className="font-semibold tracking-wider uppercase">OdontoAdmin IA Copilot</span>
      </div>
    </div>
  );

  return (
    <>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ type: 'spring', damping: 26, stiffness: 240 }}
            className="hidden md:block h-full shrink-0 overflow-hidden"
          >
            <div className="w-[280px] h-full">{sidebarContent}</div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.45 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black pointer-events-auto"
              onClick={onClose}
            />

            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 26, stiffness: 240 }}
              className="relative flex flex-col h-full bg-zinc-50 dark:bg-zinc-900 shadow-2xl z-50 overflow-hidden"
            >
              {sidebarContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
