import React, { useState, useEffect } from 'react';
import { confirmDialog } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useSync } from '../../context/SyncContext';
import { useTheme } from '../../context/ThemeContext';
import { 
  HardDrive, Download, Upload, Cloud, CloudLightning, Database, 
  CheckCircle, AlertTriangle, Clock, RefreshCw, Trash2, ShieldCheck, 
  FileText, Activity, Layers, ArrowUpRight, Check
} from 'lucide-react';
import { 
  exportLocalBackup, downloadBackupFile, validateBackupFile, 
  restoreFromBackupData, createLocalSnapshotNow, listLocalSnapshots, 
  restoreFromLocalSnapshot, deleteLocalSnapshot, backupToDrive, 
  restoreFromDrive, getAutoBackupConfig, saveAutoBackupConfig, 
  AutoBackupConfig, BackupValidationResult
} from '../../services/backupService';
import { googleDriveService, getDriveAccessToken } from '../../services/googleDriveService';
import { offlineQueueService, LocalSnapshotHeader } from '../../services/offlineQueueService';

export const BackupManager: React.FC = () => {
  const { user } = useAuth();
  const { isOnline, openDiagnostics } = useSync();
  const { accentColor } = useTheme();

  // Loading States
  const [isExporting, setIsExporting] = useState(false);
  const [isDriveBackingUp, setIsDriveBackingUp] = useState(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState(googleDriveService.isDriveConnected());
  const [driveBackups, setDriveBackups] = useState<Array<{ id: string; name: string; size?: string; modifiedTime: string }>>([]);
  const [isLoadingDriveList, setIsLoadingDriveList] = useState(false);

  // Local Snapshots State
  const [localSnapshots, setLocalSnapshots] = useState<LocalSnapshotHeader[]>([]);
  const [isLoadingSnapshots, setIsLoadingSnapshots] = useState(false);

  // Restore Modal State
  const [restoreModalData, setRestoreModalData] = useState<{
    validation: BackupValidationResult;
    sourceType: 'file' | 'drive' | 'snapshot';
    driveFileId?: string;
    snapshotId?: string;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{ current: number; total: number; collection: string } | null>(null);

  // Auto Backup Settings State
  const [autoConfig, setAutoConfig] = useState<AutoBackupConfig>(getAutoBackupConfig());
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedbackMsg({ type, text });
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  // Carrega lista de snapshots e arquivos do Drive
  const loadSnapshots = async () => {
    setIsLoadingSnapshots(true);
    try {
      const list = await listLocalSnapshots();
      setLocalSnapshots(list);
    } catch (e) {
      console.warn('Erro ao carregar snapshots:', e);
    } finally {
      setIsLoadingSnapshots(false);
    }
  };

  const loadDriveList = async () => {
    if (!googleDriveService.isDriveConnected()) return;
    setIsLoadingDriveList(true);
    try {
      const list = await googleDriveService.listBackups();
      setDriveBackups(list);
    } catch (e) {
      console.warn('Erro ao listar backups do Drive:', e);
    } finally {
      setIsLoadingDriveList(false);
    }
  };

  useEffect(() => {
    loadSnapshots();
    if (isDriveConnected) {
      loadDriveList();
    }
  }, [isDriveConnected]);

  // 1. Download Local
  const handleExportLocal = async () => {
    setIsExporting(true);
    try {
      const { jsonString, filename } = await exportLocalBackup(user?.uid);
      downloadBackupFile(jsonString, filename);
      showFeedback(`Backup baixado com sucesso: ${filename}`);
      loadSnapshots();
    } catch (err: any) {
      showFeedback(`Erro ao exportar backup: ${err?.message || err}`, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // 2. Upload de Arquivo Local para Restauração
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const validation = validateBackupFile(content);

      if (!validation.isValid) {
        showFeedback(validation.error || 'Arquivo de backup inválido', 'error');
        return;
      }

      setRestoreModalData({
        validation,
        sourceType: 'file'
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // 3. Conexão Google Drive
  const handleConnectDrive = async () => {
    setIsConnectingDrive(true);
    try {
      const token = await getDriveAccessToken();
      if (token) {
        setIsDriveConnected(true);
        showFeedback('Conectado com sucesso ao Google Drive!');
        loadDriveList();
      } else {
        showFeedback('Autenticação com Google Drive não concluída.', 'error');
      }
    } catch (err: any) {
      if (err?.message !== 'redirecting_to_google') {
        showFeedback(`Erro ao conectar Google Drive: ${err?.message || err}`, 'error');
      }
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleDisconnectDrive = () => {
    googleDriveService.disconnectDrive();
    setIsDriveConnected(false);
    setDriveBackups([]);
    showFeedback('Google Drive desconectado.');
  };

  // 4. Backup Manual no Google Drive
  const handleBackupToDriveNow = async () => {
    if (!user) return;
    setIsDriveBackingUp(true);
    try {
      await backupToDrive(user.uid);
      showFeedback('Backup enviado com sucesso para a pasta da clínica no Google Drive!');
      loadDriveList();
      loadSnapshots();
    } catch (err: any) {
      showFeedback(`Erro no backup do Drive: ${err?.message || err}`, 'error');
    } finally {
      setIsDriveBackingUp(false);
    }
  };

  // 5. Preparar restauração do Drive
  const handleRestoreFromDriveItem = async (fileId: string) => {
    try {
      const rawData = await googleDriveService.downloadBackup(fileId);
      const validation = validateBackupFile(typeof rawData === 'string' ? rawData : JSON.stringify(rawData));
      if (!validation.isValid) {
        showFeedback(validation.error || 'Backup corrompido no Drive', 'error');
        return;
      }
      setRestoreModalData({
        validation,
        sourceType: 'drive',
        driveFileId: fileId
      });
    } catch (err: any) {
      showFeedback(`Erro ao preparar restauração do Drive: ${err?.message || err}`, 'error');
    }
  };

  // 6. Preparar restauração de Snapshot Local
  const handleRestoreFromSnapshotItem = async (snapId: string) => {
    try {
      const rawData = await offlineQueueService.getSnapshotData(snapId);
      const validation = validateBackupFile(typeof rawData === 'string' ? rawData : JSON.stringify(rawData));
      if (!validation.isValid) {
        showFeedback('Snapshot inválido', 'error');
        return;
      }
      setRestoreModalData({
        validation,
        sourceType: 'snapshot',
        snapshotId: snapId
      });
    } catch (err: any) {
      showFeedback(`Erro ao carregar snapshot: ${err?.message || err}`, 'error');
    }
  };

  // 7. Confirmação e Execução de Restauração
  const handleConfirmRestore = async () => {
    if (!restoreModalData?.validation.parsedData) return;
    setIsRestoring(true);
    setRestoreProgress(null);

    try {
      const result = await restoreFromBackupData(
        restoreModalData.validation.parsedData,
        restoreMode,
        (progress) => setRestoreProgress(progress)
      );

      if (result.success) {
        showFeedback('Restauração concluída com sucesso! Atualizando sistema...');
        setRestoreModalData(null);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        showFeedback(`Restauração concluída com avisos: ${result.errors.join(', ')}`, 'error');
      }
    } catch (err: any) {
      showFeedback(`Erro fatal durante a restauração: ${err?.message || err}`, 'error');
    } finally {
      setIsRestoring(false);
      setRestoreProgress(null);
    }
  };

  // 8. Snapshot Manual
  const handleCreateSnapshot = async () => {
    try {
      await createLocalSnapshotNow(user?.uid, 'Snapshot Manual do Dentista');
      showFeedback('Snapshot de segurança criado no navegador.');
      loadSnapshots();
    } catch (err: any) {
      showFeedback(`Erro ao criar snapshot: ${err?.message || err}`, 'error');
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    if (await confirmDialog({
      title: 'Excluir snapshot local',
      message: 'Excluir este snapshot local?',
      confirmLabel: 'Excluir',
      variant: 'danger',
    })) {
      await deleteLocalSnapshot(id);
      loadSnapshots();
      showFeedback('Snapshot removido.');
    }
  };

  // 9. Atualizar Configurações de Auto-Backup
  const handleToggleAutoBackup = (enabled: boolean) => {
    const updated = { ...autoConfig, enabled };
    setAutoConfig(updated);
    saveAutoBackupConfig(updated);
    showFeedback(enabled ? 'Backup automático ativado.' : 'Backup automático desativado.');
  };

  const handleUpdateFrequency = (frequency: 'daily' | 'weekly') => {
    const updated = { ...autoConfig, frequency };
    setAutoConfig(updated);
    saveAutoBackupConfig(updated);
  };

  const handleUpdateDestination = (destination: 'local' | 'drive' | 'both') => {
    const updated = { ...autoConfig, destination };
    setAutoConfig(updated);
    saveAutoBackupConfig(updated);
  };

  return (
    <div className="space-y-6">
      
      {/* Feedback Toast */}
      {feedbackMsg && (
        <div className={`p-4 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold transition-colors shadow-md ${
          feedbackMsg.type === 'success' 
            ? 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800' 
            : 'bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
        }`}>
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
            <span>{feedbackMsg.text}</span>
          </div>
          <button onClick={() => setFeedbackMsg(null)} className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">
            &times;
          </button>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        {/* Firebase Storage Card */}
        <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              Principal Ativo
            </span>
          </div>
          <div>
            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Banco de Dados Cloud</h4>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Firestore com replicação global e segurança ativa.</p>
          </div>
        </div>

        {/* Google Drive Card */}
        <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <CloudLightning className="w-5 h-5" />
            </div>
            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
              isDriveConnected 
                ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' 
                : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
            }`}>
              {isDriveConnected ? 'Drive Conectado' : 'Não Vinculado'}
            </span>
          </div>
          <div>
            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Google Drive</h4>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Backups externos de segurança na sua conta Google.</p>
          </div>
        </div>

        {/* Offline Engine Card */}
        <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <button
              onClick={openDiagnostics}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Ver Fila
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div>
            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Fila Offline & Snapshots</h4>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Persistência local no IndexedDB contra quedas de internet.</p>
          </div>
        </div>

      </div>

      {/* Main Action Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Card 1: Download Local & Export */}
        <div className="p-6 rounded-3xl bg-surface border border-zinc-200 dark:border-zinc-800 shadow-premium flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Download className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Exportar Backup Local (.json)</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Download imediato de todos os dados clínicos e financeiros</p>
              </div>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed mt-2">
              Gera um arquivo compacto e padronizado contendo pacientes, prontuários, consultas, odontogramas e finanças. Você pode guardar esse arquivo em um pendrive ou computador para segurança.
            </p>
          </div>

          <div className="pt-2">
            <button
              onClick={handleExportLocal}
              disabled={isExporting}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-white text-xs font-bold uppercase tracking-wider transition-colors shadow-md cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: accentColor }}
            >
              {isExporting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {isExporting ? 'Processando e Baixando...' : 'Baixar Arquivo de Backup Completo'}
            </button>
          </div>
        </div>

        {/* Card 2: Importar & Restaurar Arquivo */}
        <div className="p-6 rounded-3xl bg-surface border border-zinc-200 dark:border-zinc-800 shadow-premium flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Upload className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Restaurar Arquivo de Backup</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Carregar arquivo .json com validação de integridade</p>
              </div>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed mt-2">
              Selecione um arquivo de backup previamente exportado. O sistema exibirá uma pré-visualização completa dos registros antes de aplicar as alterações no banco de dados.
            </p>
          </div>

          <div className="pt-2">
            <label className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl border-2 border-dashed border-zinc-300 dark:border-zinc-700 hover:border-indigo-500 dark:hover:border-indigo-400 text-zinc-700 dark:text-zinc-300 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer bg-zinc-50/50 dark:bg-zinc-850/50">
              <Upload className="w-4 h-4 text-indigo-500" />
              Selecionar Arquivo .JSON para Restaurar
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

      </div>

      {/* Card 3: Google Drive Cloud Backup */}
      <div className="p-6 sm:p-8 rounded-3xl bg-surface border border-zinc-200 dark:border-zinc-800 shadow-premium space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-150 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Sincronização em Nuvem (Google Drive)</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Armazena cópias na pasta dedicada DentalApp_Data</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDriveConnected ? (
              <>
                <button
                  onClick={handleBackupToDriveNow}
                  disabled={isDriveBackingUp}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isDriveBackingUp ? 'animate-spin' : ''}`} />
                  {isDriveBackingUp ? 'Enviando...' : 'Backup no Drive Agora'}
                </button>
                <button
                  onClick={handleDisconnectDrive}
                  className="px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-400 transition-colors cursor-pointer"
                >
                  Desconectar
                </button>
              </>
            ) : (
              <button
                onClick={handleConnectDrive}
                disabled={isConnectingDrive}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:opacity-90 text-white dark:text-zinc-900 text-xs font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isConnectingDrive ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CloudLightning className="w-3.5 h-3.5" />}
                {isConnectingDrive ? 'Conectando...' : 'Conectar Conta Google Drive'}
              </button>
            )}
          </div>
        </div>

        {/* Backups List on Google Drive */}
        {isDriveConnected && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                Arquivos de Backup Salvos no Google Drive
              </h4>
              <button
                onClick={loadDriveList}
                disabled={isLoadingDriveList}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingDriveList ? 'animate-spin' : ''}`} />
                Atualizar Lista
              </button>
            </div>

            {driveBackups.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500">
                {isLoadingDriveList ? 'Consultando pasta no Google Drive...' : 'Nenhum arquivo de backup encontrado ainda. Clique em "Backup no Drive Agora" acima para gerar o primeiro.'}
              </div>
            ) : (
              <div className="border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-150 dark:divide-zinc-800">
                {driveBackups.map((file) => (
                  <div key={file.id} className="p-3.5 flex items-center justify-between gap-3 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-850/50 transition-colors">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">{file.name}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Modificado em: {new Date(file.modifiedTime).toLocaleString('pt-BR')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleRestoreFromDriveItem(file.id)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Restaurar
                      </button>
                      <button
                        onClick={async () => {
                          if (await confirmDialog({
                            title: 'Excluir backup do Drive',
                            message: `Excluir o arquivo ${file.name} do Google Drive?`,
                            confirmLabel: 'Excluir',
                            variant: 'danger',
                          })) {
                            await googleDriveService.deleteBackup(file.id);
                            loadDriveList();
                            showFeedback('Arquivo excluído do Drive.');
                          }
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Card 4: Snapshots Locais (IndexedDB) */}
      <div className="p-6 sm:p-8 rounded-3xl bg-surface border border-zinc-200 dark:border-zinc-800 shadow-premium space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-150 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Histórico de Snapshots Locais (Disaster Recovery)</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Cópias automáticas salvas no banco de dados do navegador (retenção dos últimos 5)</p>
            </div>
          </div>

          <button
            onClick={handleCreateSnapshot}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            Criar Snapshot Agora
          </button>
        </div>

        {localSnapshots.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500">
            Nenhum snapshot local salvo no momento. Eles são gerados automaticamente durante rotinas e restaurações.
          </div>
        ) : (
          <div className="border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-150 dark:divide-zinc-800">
            {localSnapshots.map((snap) => (
              <div key={snap.id} className="p-3.5 flex items-center justify-between gap-3 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-850/50 transition-colors">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">{snap.name}</span>
                    {snap.isAuto && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 uppercase">
                        Automático
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-zinc-400 mt-1">
                    <span>{new Date(snap.createdAt).toLocaleString('pt-BR')}</span>
                    <span>{snap.patientCount} pacientes</span>
                    <span>{snap.totalDocuments} registros</span>
                    <span>{(snap.sizeBytes / 1024).toFixed(1)} KB</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleRestoreFromSnapshotItem(snap.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Restaurar
                  </button>
                  <button
                    onClick={() => handleDeleteSnapshot(snap.id)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Card 5: Configuração de Rotina Automática */}
      <div className="p-6 sm:p-8 rounded-3xl bg-surface border border-zinc-200 dark:border-zinc-800 shadow-premium space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Rotina de Backup Automático</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Proteção preventiva contínua para sua clínica odontológica</p>
          </div>

          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={autoConfig.enabled}
              onChange={(e) => handleToggleAutoBackup(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-colors peer-checked:bg-indigo-600"></div>
          </label>
        </div>

        {autoConfig.enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider">Frequência</label>
              <select
                value={autoConfig.frequency}
                onChange={(e) => handleUpdateFrequency(e.target.value as any)}
                className="w-full p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-850 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                <option value="daily">Diário (a cada 24 horas)</option>
                <option value="weekly">Semanal (a cada 7 dias)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider">Destino do Backup</label>
              <select
                value={autoConfig.destination}
                onChange={(e) => handleUpdateDestination(e.target.value as any)}
                className="w-full p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-850 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                <option value="local">Apenas Local (Navegador / IndexedDB)</option>
                <option value="drive">Apenas Google Drive</option>
                <option value="both">Ambos (Local + Google Drive)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* MODAL DE PRÉ-VISUALIZAÇÃO E CONFIRMAÇÃO DE RESTAURAÇÃO */}
      {restoreModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden p-6 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">Confirmar Restauração de Dados</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Verifique os dados contidos antes de prosseguir</p>
              </div>
            </div>

            {/* Resumo de Dados Encontrados */}
            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="flex justify-between text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <span>Total de Registros:</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  {restoreModalData.validation.totalRecords} itens
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-500 pt-1">
                {Object.entries(restoreModalData.validation.summary || {}).map(([key, val]) => (
                  <div key={key} className="flex justify-between border-b border-zinc-100 dark:border-zinc-800 pb-1">
                    <span className="capitalize">{key}:</span>
                    <span className="font-bold text-zinc-700 dark:text-zinc-300">{val}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Seletor de Modo de Restauração */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Modo de Aplicação:</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    restoreMode === 'merge'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <p className="text-xs">Mesclar (Recomendado)</p>
                  <p className="text-[10px] text-zinc-400 mt-0.5">Mantém novos dados e atualiza coincidentes</p>
                </button>

                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    restoreMode === 'replace'
                      ? 'border-rose-600 bg-rose-50/50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <p className="text-xs">Substituir</p>
                  <p className="text-[10px] text-zinc-400 mt-0.5">Sobrescreve registros correspondentes</p>
                </button>
              </div>
            </div>

            {/* Progresso de Restauro */}
            {restoreProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-500">
                  <span>Restaurando coleção: {restoreProgress.collection}</span>
                  <span>{restoreProgress.current} / {restoreProgress.total}</span>
                </div>
                <div className="w-full bg-zinc-200 dark:bg-zinc-700 rounded-full h-2 overflow-hidden">
                  <div 
                    className="bg-indigo-600 h-2 rounded-full transition-colors duration-300"
                    style={{ width: `${Math.round((restoreProgress.current / restoreProgress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Ações */}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRestoreModalData(null)}
                disabled={isRestoring}
                className="px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoring}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shadow-md cursor-pointer disabled:opacity-50"
              >
                {isRestoring ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {isRestoring ? 'Restaurando...' : 'Confirmar e Restaurar'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
