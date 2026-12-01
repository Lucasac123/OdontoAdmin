import { collection, getDocs, writeBatch, doc, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { googleDriveService } from './googleDriveService';
import { offlineQueueService, LocalSnapshotHeader } from './offlineQueueService';

export const BACKUP_COLLECTIONS = [
  'patients',
  'dentists',
  'appointments',
  'finances',
  'inventory',
  'clinicSettings',
  'quickNotes',
  'crm_deals',
  'lab_jobs',
  'labs',
  'files',
  'clinical_evolutions',
  'procedure_templates',
  'notificationSettings',
  'fixed_expenses',
  'documentTemplates',
  'prescriptions'
];

export interface BackupMetadata {
  version: string;
  exportedAt: string;
  dentistId?: string;
  clinicName?: string;
  totalRecords: number;
  counts: Record<string, number>;
}

export interface BackupPayload {
  metadata: BackupMetadata;
  data: Record<string, any[]>;
}

export interface AutoBackupConfig {
  enabled: boolean;
  frequency: 'daily' | 'weekly';
  destination: 'local' | 'drive' | 'both';
  lastRunAt: string | null;
}

// -------------------------------------------------------------
// 1. DATA EXTRACTION ENGINE (RESILIENT)
// -------------------------------------------------------------

export const fetchAllClinicData = async (userId?: string): Promise<BackupPayload> => {
  const data: Record<string, any[]> = {};
  const counts: Record<string, number> = {};
  let totalRecords = 0;

  for (const collName of BACKUP_COLLECTIONS) {
    try {
      const itemsMap = new Map<string, any>();

      // 1. Tentativa com filtro dentistId (se aplicável)
      if (userId) {
        try {
          const qDentist = query(collection(db, collName), where('dentistId', '==', userId));
          const snapDentist = await getDocs(qDentist);
          snapDentist.docs.forEach(d => itemsMap.set(d.id, { id: d.id, ...d.data() }));
        } catch {
          // Fallback para get geral
        }
      }

      // 2. Consulta geral da coleção para registros compartilhados da clínica
      try {
        const snapAll = await getDocs(collection(db, collName));
        snapAll.docs.forEach(d => {
          if (!itemsMap.has(d.id)) {
            itemsMap.set(d.id, { id: d.id, ...d.data() });
          }
        });
      } catch (err) {
        console.warn(`Aviso ao ler coleção ${collName} no backup:`, err);
      }

      const list = Array.from(itemsMap.values());
      data[collName] = list;
      counts[collName] = list.length;
      totalRecords += list.length;
    } catch (collErr) {
      console.warn(`Erro genérico na coleção ${collName}:`, collErr);
      data[collName] = [];
      counts[collName] = 0;
    }
  }

  // Captura do perfil do usuário e configurações gerais
  if (userId) {
    try {
      const userDoc = await getDocs(query(collection(db, 'users'), where('__name__', '==', userId)));
      if (!userDoc.empty) {
        data['users'] = userDoc.docs.map(d => ({ id: d.id, ...d.data() }));
        counts['users'] = data['users'].length;
        totalRecords += counts['users'];
      }
    } catch (e) {
      console.warn('Erro ao ler perfil do usuário para o backup:', e);
    }
  }

  const metadata: BackupMetadata = {
    version: '2.0',
    exportedAt: new Date().toISOString(),
    dentistId: userId,
    counts,
    totalRecords
  };

  return { metadata, data };
};

// -------------------------------------------------------------
// 2. LOCAL DOWNLOAD & EXPORT (.JSON)
// -------------------------------------------------------------

export const exportLocalBackup = async (userId?: string): Promise<{ jsonString: string; filename: string; metadata: BackupMetadata }> => {
  const payload = await fetchAllClinicData(userId);
  const jsonString = JSON.stringify(payload, null, 2);
  
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
  const filename = `OdontoCloud_Backup_${dateStr}_${timeStr}.json`;

  return { jsonString, filename, metadata: payload.metadata };
};

export const downloadBackupFile = (jsonString: string, filename: string) => {
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// -------------------------------------------------------------
// 3. VALIDATION & INTEGRITY CHECK
// -------------------------------------------------------------

export interface BackupValidationResult {
  isValid: boolean;
  error?: string;
  metadata?: BackupMetadata;
  summary?: Record<string, number>;
  totalRecords?: number;
  parsedData?: Record<string, any[]>;
}

export const validateBackupFile = (jsonString: string): BackupValidationResult => {
  try {
    const parsed = JSON.parse(jsonString);

    if (!parsed || typeof parsed !== 'object') {
      return { isValid: false, error: 'O arquivo não contém um objeto JSON válido.' };
    }

    // Suporta formato V2 ({ metadata, data }) ou legado ({ patients: [...], appointments: [...] })
    let dataMap: Record<string, any[]> = {};
    let metadata: BackupMetadata | undefined = undefined;

    if (parsed.data && typeof parsed.data === 'object') {
      dataMap = parsed.data;
      metadata = parsed.metadata;
    } else {
      dataMap = parsed;
    }

    const summary: Record<string, number> = {};
    let totalRecords = 0;

    for (const [key, value] of Object.entries(dataMap)) {
      if (Array.isArray(value)) {
        summary[key] = value.length;
        totalRecords += value.length;
      }
    }

    if (totalRecords === 0) {
      return { isValid: false, error: 'O arquivo de backup não contém nenhum registro válido.' };
    }

    if (!metadata) {
      metadata = {
        version: '1.0-legacy',
        exportedAt: new Date().toISOString(),
        totalRecords,
        counts: summary
      };
    }

    return {
      isValid: true,
      metadata,
      summary,
      totalRecords,
      parsedData: dataMap
    };
  } catch (err: any) {
    return {
      isValid: false,
      error: `Erro ao interpretar arquivo: ${err?.message || 'Arquivo corrompido'}`
    };
  }
};

// -------------------------------------------------------------
// 4. RESTORATION ENGINE (BATCHED & SAFE)
// -------------------------------------------------------------

export const restoreFromBackupData = async (
  dataMap: Record<string, any[]>,
  mode: 'merge' | 'replace' = 'merge',
  onProgress?: (progress: { current: number; total: number; collection: string }) => void
): Promise<{ success: boolean; restoredCounts: Record<string, number>; errors: string[] }> => {
  const restoredCounts: Record<string, number> = {};
  const errors: string[] = [];

  const collectionsToProcess = Object.keys(dataMap);
  let totalProcessed = 0;
  const totalItems = Object.values(dataMap).reduce((acc, curr) => acc + (Array.isArray(curr) ? curr.length : 0), 0);

  for (const collName of collectionsToProcess) {
    const items = dataMap[collName];
    if (!Array.isArray(items) || items.length === 0) continue;

    restoredCounts[collName] = 0;

    // Processa em lotes de 200 documentos (limite do Firestore é 500)
    const BATCH_SIZE = 200;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const slice = items.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);

      for (const item of slice) {
        if (!item || !item.id) continue;
        const { id, ...docData } = item;
        const docRef = doc(db, collName, id);

        if (mode === 'replace') {
          batch.set(docRef, docData);
        } else {
          batch.set(docRef, docData, { merge: true });
        }
      }

      try {
        await batch.commit();
        restoredCounts[collName] += slice.length;
        totalProcessed += slice.length;

        if (onProgress) {
          onProgress({
            current: totalProcessed,
            total: totalItems,
            collection: collName
          });
        }
      } catch (batchErr: any) {
        console.error(`Erro ao salvar lote na coleção ${collName}:`, batchErr);
        errors.push(`Erro na coleção ${collName}: ${batchErr?.message || 'Falha de gravação'}`);
      }
    }
  }

  // Registra no histórico de snapshots locais o estado após restauração
  try {
    await offlineQueueService.saveLocalSnapshot({
      name: `Restauração Realizada (${mode === 'merge' ? 'Mesclagem' : 'Substituição'})`,
      isAuto: false,
      data: dataMap,
      patientCount: restoredCounts['patients'] || 0,
      appointmentCount: restoredCounts['appointments'] || 0,
      totalDocuments: totalProcessed
    });
  } catch (snapErr) {
    console.warn('Erro ao gravar snapshot local pós-restauração:', snapErr);
  }

  return {
    success: errors.length === 0,
    restoredCounts,
    errors
  };
};

// -------------------------------------------------------------
// 5. LOCAL SNAPSHOTS (INDEXEDDB DISASTER RECOVERY)
// -------------------------------------------------------------

export const createLocalSnapshotNow = async (userId?: string, label?: string, isAuto: boolean = false): Promise<string> => {
  const payload = await fetchAllClinicData(userId);
  const id = await offlineQueueService.saveLocalSnapshot({
    name: label || (isAuto ? 'Backup Automático Local' : 'Snapshot Manual'),
    isAuto,
    data: payload.data,
    patientCount: payload.metadata.counts['patients'] || 0,
    appointmentCount: payload.metadata.counts['appointments'] || 0,
    totalDocuments: payload.metadata.totalRecords
  });

  return id;
};

export const listLocalSnapshots = async (): Promise<LocalSnapshotHeader[]> => {
  return await offlineQueueService.listSnapshots();
};

export const restoreFromLocalSnapshot = async (
  snapshotId: string,
  mode: 'merge' | 'replace' = 'merge',
  onProgress?: (progress: { current: number; total: number; collection: string }) => void
) => {
  const data = await offlineQueueService.getSnapshotData(snapshotId);
  if (!data) throw new Error('Snapshot local não encontrado no banco de dados do navegador.');
  return await restoreFromBackupData(data, mode, onProgress);
};

export const deleteLocalSnapshot = async (snapshotId: string): Promise<void> => {
  await offlineQueueService.deleteSnapshot(snapshotId);
};

// -------------------------------------------------------------
// 6. GOOGLE DRIVE BACKUP & RESTORATION
// -------------------------------------------------------------

export const backupToDrive = async (userId: string): Promise<boolean> => {
  const payload = await fetchAllClinicData(userId);
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
  const fileName = `OdontoCloud_Backup_${dateStr}_${timeStr}.json`;

  // 1. Salva arquivo mestre único com timestamp para histórico
  await googleDriveService.uploadCustomBackup(fileName, payload);

  // 2. Salva o arquivo de ponte 'backup_${userId}.json' para restauração direta legada
  await googleDriveService.saveData('backups', `backup_${userId}.json`, payload.data);

  // 3. Atualiza estrutura visual organizada por pastas do paciente no Drive
  try {
    const rootFolderId = await googleDriveService.getOrCreateFolder('DentalApp_Backup_Estruturado');
    const patientsRootFolderId = await googleDriveService.getOrCreateFolder('Fichas_Pacientes', rootFolderId);
    
    const patientsArr = payload.data['patients'] || [];
    const evolutionsArr = payload.data['clinical_evolutions'] || [];
    const appointmentsArr = payload.data['appointments'] || [];
    const filesArr = payload.data['files'] || [];

    for (const patient of patientsArr.slice(0, 50)) { // Limite protetivo para requisições
      const patientFolderId = await googleDriveService.getOrCreateFolder(patient.name || `Paciente_${patient.id}`, patientsRootFolderId);
      const patientEvolutions = evolutionsArr.filter((evo: any) => evo.patientId === patient.id);
      const patientAppointments = appointmentsArr.filter((app: any) => app.patientId === patient.id);
      const patientFiles = filesArr.filter((f: any) => f.patientId === patient.id);

      await googleDriveService.saveFileInFolder(patientFolderId, 'ficha_cadastral.json', {
        id: patient.id,
        nome: patient.name,
        nascimento: patient.dob,
        telefone: patient.phone,
        email: patient.email,
        cpf: patient.cpf,
        alergias: patient.allergies,
        antecedentes_anamnese: patient.anamnesis ? (typeof patient.anamnesis === 'string' ? JSON.parse(patient.anamnesis) : patient.anamnesis) : null,
        odontograma: patient.odontogram ? (typeof patient.odontogram === 'string' ? JSON.parse(patient.odontogram) : patient.odontogram) : null,
        proposta_tratamento: patient.treatmentProposals ? (typeof patient.treatmentProposals === 'string' ? JSON.parse(patient.treatmentProposals) : patient.treatmentProposals) : null,
        criado_em: patient.createdAt
      });

      if (patientEvolutions.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'evolucao_clinica.json', patientEvolutions);
      }
      if (patientAppointments.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'historico_consultas.json', patientAppointments);
      }
      if (patientFiles.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'arquivos_anexos.json', patientFiles);
      }
    }
  } catch (err) {
    console.warn('Erro ao salvar estrutura categorizada de pastas no Drive:', err);
  }

  // Grava também snapshot local como redundância instantânea
  try {
    await offlineQueueService.saveLocalSnapshot({
      name: `Backup em Nuvem (Google Drive)`,
      isAuto: false,
      data: payload.data,
      patientCount: payload.metadata.counts['patients'] || 0,
      appointmentCount: payload.metadata.counts['appointments'] || 0,
      totalDocuments: payload.metadata.totalRecords
    });
  } catch (e) {
    console.warn('Erro no snapshot local auxiliar:', e);
  }

  return true;
};

export const restoreFromDrive = async (userId: string, fileId?: string, mode: 'merge' | 'replace' = 'merge'): Promise<boolean> => {
  let rawData: any;

  if (fileId) {
    rawData = await googleDriveService.downloadBackup(fileId);
  } else {
    rawData = await googleDriveService.getData('backups', `backup_${userId}.json`);
  }

  if (!rawData) return false;

  const validation = validateBackupFile(typeof rawData === 'string' ? rawData : JSON.stringify(rawData));
  if (!validation.isValid || !validation.parsedData) {
    throw new Error(validation.error || 'Arquivo do Drive corrompido');
  }

  const result = await restoreFromBackupData(validation.parsedData, mode);
  return result.success;
};

// -------------------------------------------------------------
// 7. AUTO-BACKUP SCHEDULER & SETTINGS
// -------------------------------------------------------------

const AUTO_BACKUP_STORAGE_KEY = 'odonto_auto_backup_config';

export const getAutoBackupConfig = (): AutoBackupConfig => {
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    enabled: true,
    frequency: 'daily',
    destination: 'local',
    lastRunAt: null
  };
};

export const saveAutoBackupConfig = (config: AutoBackupConfig): void => {
  localStorage.setItem(AUTO_BACKUP_STORAGE_KEY, JSON.stringify(config));
};

export const checkAndRunAutoBackup = async (userId?: string): Promise<boolean> => {
  const config = getAutoBackupConfig();
  if (!config.enabled) return false;

  const now = new Date();
  const lastRun = config.lastRunAt ? new Date(config.lastRunAt) : null;

  let shouldRun = false;

  if (!lastRun) {
    shouldRun = true;
  } else {
    const diffHours = (now.getTime() - lastRun.getTime()) / (1000 * 60 * 60);
    if (config.frequency === 'daily' && diffHours >= 24) {
      shouldRun = true;
    } else if (config.frequency === 'weekly' && diffHours >= 168) {
      shouldRun = true;
    }
  }

  if (!shouldRun) return false;

  try {
    // 1. Executa snapshot local no IndexedDB
    await createLocalSnapshotNow(userId, `Backup Automático (${config.frequency === 'daily' ? 'Diário' : 'Semanal'})`, true);

    // 2. Se configurado para Drive e logado
    if ((config.destination === 'drive' || config.destination === 'both') && userId && googleDriveService.isDriveConnected()) {
      await backupToDrive(userId);
    }

    config.lastRunAt = now.toISOString();
    saveAutoBackupConfig(config);
    return true;
  } catch (err) {
    console.warn('Erro ao executar rotina de backup automático:', err);
    return false;
  }
};
