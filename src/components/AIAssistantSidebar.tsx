import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Plus, Search, MessageSquare, Trash2, X, Sparkles, Image as ImageIcon, 
  FileText, Globe, Stethoscope, ChevronLeft, Calendar
} from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  fileType?: 'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null;
  mode?: string;
}

interface ChatSession {
  id: string;
  title: string;
  date: string;
  messages: ChatMessage[];
  lastMode?: string;
}

interface AIAssistantSidebarProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string, e: React.MouseEvent) => void;
  onNewChat: () => void;
  isOpen: boolean; // mobile drawer toggle
  onClose: () => void; // mobile drawer closer
}

export const AIAssistantSidebar: React.FC<AIAssistantSidebarProps> = ({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onNewChat,
  isOpen,
  onClose
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredSessions = sessions.filter(session => 
    session.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (session.lastMode && session.lastMode.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const getModeIcon = (mode?: string, fileType?: string | null) => {
    if (!mode) return <MessageSquare className="w-4 h-4 text-indigo-500" />;
    
    switch (mode) {
      case 'web_search':
        return <Globe className="w-4 h-4 text-emerald-500" />;
      case 'doc_reader':
        return <FileText className="w-4 h-4 text-amber-500" />;
      case 'panoramica':
      case 'periapical':
      case 'tomografia':
        return <ImageIcon className="w-4 h-4 text-blue-500" />;
      case 'intraoral':
      case 'extraoral':
        return <CameraIcon className="w-4 h-4 text-pink-500" />;
      case 'odontograma':
        return <Stethoscope className="w-4 h-4 text-violet-500" />;
      default:
        return <MessageSquare className="w-4 h-4 text-indigo-500" />;
    }
  };

  const CameraIcon = ({ className }: { className?: string }) => (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
      <circle cx="12" cy="13" r="3"/>
    </svg>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 w-[280px] shrink-0">
      {/* Sidebar Header */}
      <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0 flex items-center gap-2">
        <button
          onClick={() => {
            onNewChat();
            onClose();
          }}
          className="flex-1 py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm hover:shadow transition-all flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" /> Nova Conversa
        </button>
        <button
          onClick={onClose}
          className="md:hidden p-3.5 bg-zinc-200/60 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-750 text-zinc-650 dark:text-zinc-300 rounded-xl transition-all shrink-0 cursor-pointer flex items-center justify-center border border-zinc-200/80 dark:border-zinc-700/80 shadow-sm"
          title="Fechar painel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filter and Search */}
      <div className="px-4 py-2.5 shrink-0">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Buscar nas conversas..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs pl-9 pr-4 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-medium"
          />
        </div>
      </div>

      {/* Chat History List */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1 custom-scrollbar">
        {filteredSessions.length === 0 ? (
          <div className="text-center py-8 text-zinc-400 dark:text-zinc-500">
            <span className="text-xs font-semibold block">Nenhum chat recente</span>
            {searchTerm && <span className="text-[10px]">Tente outros termos</span>}
          </div>
        ) : (
          filteredSessions.map((session) => {
            const isActive = activeSessionId === session.id;
            const lastMessage = session.messages[session.messages.length - 1];
            
            return (
              <div
                key={session.id}
                className="group relative"
              >
                <button
                  onClick={() => {
                    onSelectSession(session.id);
                    onClose();
                  }}
                  className={`w-full text-left p-3 rounded-lg transition-all flex items-start gap-3 select-none ${
                    isActive 
                      ? 'bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/15' 
                      : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/40 text-zinc-650 dark:text-zinc-350 border border-transparent'
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    isActive 
                      ? 'bg-indigo-100/50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400' 
                      : 'bg-zinc-200/50 dark:bg-zinc-800 text-zinc-500'
                  }`}>
                    {getModeIcon(session.lastMode, lastMessage?.fileType)}
                  </div>
                  
                  <div className="flex-1 min-w-0 pr-6">
                    <p className={`text-xs font-bold truncate leading-snug ${
                      isActive ? 'text-indigo-700 dark:text-indigo-400' : 'text-zinc-800 dark:text-zinc-200'
                    }`}>
                      {session.title || 'Consulta de Inteligência'}
                    </p>
                    <p className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 flex items-center gap-1 font-semibold">
                      <Calendar className="w-3 h-3 text-zinc-350" />
                      {new Date(session.date).toLocaleDateString([], {day: '2-digit', month: '2-digit'})} • {session.messages.length} msg
                    </p>
                  </div>
                </button>

                {/* Inline Delete Button */}
                <button
                  onClick={(e) => onDeleteSession(session.id, e)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/20 dark:hover:text-red-400 rounded-md text-zinc-400 opacity-0 group-hover:opacity-100 transition-all shrink-0 cursor-pointer hidden md:block"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 shrink-0 bg-zinc-100/45 dark:bg-zinc-950/15 text-center flex items-center justify-center gap-1 text-[10px] text-zinc-400">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
        <span className="font-semibold tracking-wider uppercase">FDI Dentista Copilot v3.0</span>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar with dynamic transition */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 220 }}
            className="hidden md:block h-full shrink-0 overflow-hidden border-r border-zinc-200 dark:border-zinc-800"
          >
            <div className="w-[280px] h-full">
              {sidebarContent}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Drawer Slideout Container */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-40 md:hidden flex">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.4 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black pointer-events-auto"
              onClick={onClose}
            />

            {/* Panel */}
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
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
