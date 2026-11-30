import React, { useState, useRef } from 'react';
import { RadiographicExam } from '../../data/radiologyMockData';
import { 
  Plus, Search, Filter, Calendar, Sparkles, Image as ImageIcon, 
  ChevronLeft, ChevronRight, FileBox, CheckCircle2, User, Upload
} from 'lucide-react';

interface RadiologyGalleryPanelProps {
  exams: RadiographicExam[];
  selectedExamId: string;
  onSelectExam: (exam: RadiographicExam) => void;
  onUploadNewExam: (file: File, modality: 'panoramica' | 'periapical' | 'tomografia') => void;
  isUploading?: boolean;
  patientsList?: { id: string; name: string }[];
  selectedPatientId?: string;
  onSelectPatient?: (patientId: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const RadiologyGalleryPanel: React.FC<RadiologyGalleryPanelProps> = ({
  exams,
  selectedExamId,
  onSelectExam,
  onUploadNewExam,
  isUploading = false,
  patientsList = [],
  selectedPatientId,
  onSelectPatient,
  isCollapsed = false,
  onToggleCollapse
}) => {
  const [filterModality, setFilterModality] = useState<string>('all');
  const [uploadModality, setUploadModality] = useState<'panoramica' | 'periapical' | 'tomografia'>('panoramica');
  const [searchTerm, setSearchTerm] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredExams = exams.filter(e => {
    const matchesModality = filterModality === 'all' || e.modality === filterModality;
    const matchesSearch = e.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          e.date.includes(searchTerm);
    return matchesModality && matchesSearch;
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onUploadNewExam(file, uploadModality);
    }
  };

  if (isCollapsed) {
    return (
      <div className="w-12 bg-zinc-900 border-r border-zinc-800 flex flex-col items-center py-4 gap-4 shrink-0 select-none">
        <button
          onClick={onToggleCollapse}
          className="p-2 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-700 transition-colors"
          title="Expandir galeria de exames"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="p-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shadow-xs"
          title="Adicionar nova imagem"
        >
          <Plus className="w-4 h-4" />
        </button>
        <input 
          ref={fileInputRef} 
          type="file" 
          accept="image/*,.dcm" 
          className="hidden" 
          onChange={handleFileChange} 
        />
      </div>
    );
  }

  return (
    <div className="w-full lg:w-[280px] xl:w-[300px] bg-zinc-900 border-r border-zinc-800 flex flex-col h-full shrink-0 select-none overflow-hidden">
      
      {/* Header & Upload Button */}
      <div className="p-3.5 border-b border-zinc-800 bg-zinc-950/40 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-indigo-600/30 text-indigo-400 border border-indigo-500/30 flex items-center justify-center">
              <ImageIcon className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider font-mono">
              Galeria de Exames
            </span>
          </div>

          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1 rounded text-zinc-400 hover:text-white transition-colors"
              title="Recolher painel"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Upload Modality Selector & Upload Button */}
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1 p-0.5 bg-zinc-950 rounded-lg border border-zinc-800 text-[10px] font-semibold">
            {(
              [
                { id: 'panoramica', label: 'Panorâmica' },
                { id: 'periapical', label: 'Periapical' },
                { id: 'tomografia', label: 'CBCT' },
              ] as const
            ).map((mod) => (
              <button
                key={mod.id}
                type="button"
                onClick={() => setUploadModality(mod.id)}
                className={`py-1 rounded-md transition-colors cursor-pointer ${
                  uploadModality === mod.id
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {mod.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
          >
            {isUploading ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Analisando com IA...</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Adicionar Nova Imagem</span>
              </>
            )}
          </button>
        </div>
        <input 
          ref={fileInputRef} 
          type="file" 
          accept="image/*,.dcm" 
          className="hidden" 
          onChange={handleFileChange} 
        />

        {/* Patient Selector if available */}
        {patientsList.length > 0 && onSelectPatient && (
          <div className="flex items-center gap-1.5 bg-zinc-950/80 px-2.5 py-1.5 rounded-lg border border-zinc-800 text-xs">
            <User className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={selectedPatientId || ''}
              onChange={(e) => onSelectPatient(e.target.value)}
              className="bg-transparent text-zinc-200 w-full focus:outline-none text-[11px] font-medium truncate"
            >
              {patientsList.map(p => (
                <option key={p.id} value={p.id} className="bg-zinc-900 text-zinc-100">
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por data ou título..."
            className="w-full pl-8 pr-3 py-1.5 bg-zinc-950/80 border border-zinc-800 rounded-lg text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 transition-colors"
          />
        </div>

        {/* Modality Filter Pills */}
        <div className="flex items-center gap-1 p-0.5 bg-zinc-950 rounded-lg border border-zinc-800 text-[10px] font-medium text-zinc-400">
          <button
            onClick={() => setFilterModality('all')}
            className={`flex-1 py-1 rounded text-center transition-colors ${
              filterModality === 'all' ? 'bg-zinc-800 text-white font-bold' : 'hover:text-zinc-200'
            }`}
          >
            Todas
          </button>
          <button
            onClick={() => setFilterModality('panoramica')}
            className={`flex-1 py-1 rounded text-center transition-colors ${
              filterModality === 'panoramica' ? 'bg-zinc-800 text-white font-bold' : 'hover:text-zinc-200'
            }`}
          >
            Pan
          </button>
          <button
            onClick={() => setFilterModality('periapical')}
            className={`flex-1 py-1 rounded text-center transition-colors ${
              filterModality === 'periapical' ? 'bg-zinc-800 text-white font-bold' : 'hover:text-zinc-200'
            }`}
          >
            Peri
          </button>
          <button
            onClick={() => setFilterModality('tomografia')}
            className={`flex-1 py-1 rounded text-center transition-colors ${
              filterModality === 'tomografia' ? 'bg-zinc-800 text-white font-bold' : 'hover:text-zinc-200'
            }`}
          >
            CBCT
          </button>
        </div>
      </div>

      {/* Exam List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin scrollbar-thumb-zinc-700">
        {filteredExams.length === 0 ? (
          <div className="text-center py-12 px-4 text-zinc-500 text-xs flex flex-col items-center">
            <Upload className="w-8 h-8 text-zinc-600 mb-2 opacity-60" />
            <p className="font-semibold text-zinc-300 mb-1">Nenhum exame no momento</p>
            <p className="text-[11px] text-zinc-500 max-w-[200px] mb-4">Clique no botão abaixo para adicionar a primeira radiografia.</p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer"
            >
              + Adicionar Exame
            </button>
          </div>
        ) : (
          filteredExams.map((exam) => {
            const isSelected = exam.id === selectedExamId;

            return (
              <div
                key={exam.id}
                onClick={() => onSelectExam(exam)}
                className={`group relative p-2 rounded-xl border transition-all cursor-pointer flex gap-2.5 ${
                  isSelected 
                    ? 'bg-zinc-800/90 border-indigo-500 shadow-md ring-1 ring-indigo-500/30' 
                    : 'bg-zinc-950/60 border-zinc-800/80 hover:bg-zinc-800/50 hover:border-zinc-700'
                }`}
              >
                {/* Thumbnail Preview */}
                <div className="w-16 h-14 rounded-lg bg-black border border-zinc-800 overflow-hidden shrink-0 relative flex items-center justify-center">
                  <img
                    src={exam.imageUrl}
                    alt={exam.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  {exam.isAiAnalyzed && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-zinc-950" />
                  )}
                </div>

                {/* Exam Details */}
                <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                  <div>
                    <h4 className="text-xs font-bold text-zinc-100 truncate group-hover:text-indigo-300 transition-colors">
                      {exam.title}
                    </h4>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400 font-mono">
                      <span>{exam.date}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-400 uppercase font-semibold">
                        {exam.modalityLabel}
                      </span>
                    </div>
                  </div>

                  {/* Status Badges */}
                  <div className="flex items-center gap-2 mt-1 text-[10px] font-mono">
                    {exam.findingsCount > 0 ? (
                      <span className="text-pink-400 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-pink-500" />
                        {exam.findingsCount} achados
                      </span>
                    ) : (
                      <span className="text-zinc-500">
                        Sem achados
                      </span>
                    )}

                    {exam.criticalAlertsCount > 0 && (
                      <span className="text-amber-400 font-bold">
                        {exam.criticalAlertsCount} alerta(s)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Meta */}
      <div className="p-3 border-t border-zinc-800 bg-zinc-950/60 text-[10px] text-zinc-500 flex items-center justify-between font-mono">
        <span>{filteredExams.length} exame(s)</span>
        <span className="text-emerald-400 flex items-center gap-1">
          <Sparkles className="w-3 h-3" /> IA Pronta
        </span>
      </div>
    </div>
  );
};
