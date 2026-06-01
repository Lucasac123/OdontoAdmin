import { collection, getDocs, writeBatch, doc, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { googleDriveService } from './googleDriveService';

const COLLECTIONS = [
  'patients',
  'dentists',
  'appointments',
  'finances',
  'inventory',
  'clinicSettings',
  'quickNotes',
  'crm_deals',
  'lab_jobs',
  'files',
  'clinical_evolutions',
  'procedure_templates',
  'notificationSettings',
  'fixed_expenses',
  'documentTemplates'
];

export const backupToDrive = async (userId: string): Promise<boolean> => {
  const backupData: Record<string, any[]> = {};

  // 1. Coleta todos os dados do Firestore organizados em arrays
  for (const collName of COLLECTIONS) {
    try {
      let q;
      if (collName === 'procedure_templates' || collName === 'documentTemplates') {
        q = query(collection(db, collName), where('dentistId', '==', userId));
      } else {
        q = query(collection(db, collName), where('dentistId', '==', userId));
      }
      
      const querySnapshot = await getDocs(q);
      backupData[collName] = querySnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));
    } catch (collError) {
      console.warn(`Não foi possível realizar backup da coleção ${collName}:`, collError);
    }
  }

  // Especial: Backup do perfil do usuário
  try {
    const userDoc = await getDocs(query(collection(db, 'users'), where('__name__', '==', userId)));
    if (!userDoc.empty) {
      backupData['users'] = userDoc.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));
    }
  } catch (userError) {
    console.warn('Não foi possível realizar backup do perfil do usuário:', userError);
  }

  // 2. Salva o arquivo mestre consolidado de Backup (necessário para a restauração rápida via app)
  await googleDriveService.saveData('backups', `backup_${userId}.json`, backupData);

  // 3. Cria a estrutura categorizada e legível no Google Drive para navegação manual do usuário
  try {
    const rootFolderId = await googleDriveService.getOrCreateFolder('DentalApp_Backup_Estruturado');

    // Categoria: Fichas de Pacientes
    const patientsRootFolderId = await googleDriveService.getOrCreateFolder('Fichas_Pacientes', rootFolderId);
    
    const patientsArr = backupData['patients'] || [];
    const evolutionsArr = backupData['clinical_evolutions'] || [];
    const appointmentsArr = backupData['appointments'] || [];
    const filesArr = backupData['files'] || [];

    for (const patient of patientsArr) {
      // Cria a pasta individual do paciente
      const patientFolderId = await googleDriveService.getOrCreateFolder(patient.name || `Paciente_${patient.id}`, patientsRootFolderId);

      // Filtra e agrupa dados clínicos específicos deste paciente
      const patientEvolutions = evolutionsArr.filter((evo: any) => evo.patientId === patient.id);
      const patientAppointments = appointmentsArr.filter((app: any) => app.patientId === patient.id);
      const patientFiles = filesArr.filter((f: any) => f.patientId === patient.id);

      // Salva arquivos individuais para navegação direta do cirurgião no Drive
      await googleDriveService.saveFileInFolder(patientFolderId, 'ficha_cadastral.json', {
        id: patient.id,
        nome: patient.name,
        nascimento: patient.dob,
        telefone: patient.phone,
        email: patient.email,
        cpf: patient.cpf,
        rg: patient.rg,
        endereco: patient.address,
        cidade: patient.city,
        estado: patient.state,
        cep: patient.zipCode,
        alergias: patient.allergies,
        antecedentes_anamnese: patient.anamnesis ? JSON.parse(patient.anamnesis) : null,
        odontograma: patient.odontogram ? JSON.parse(patient.odontogram) : null,
        proposta_tratamento: patient.treatmentProposals ? JSON.parse(patient.treatmentProposals) : null,
        criado_em: patient.createdAt
      });

      if (patientEvolutions.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'evolucao_clinica.json', patientEvolutions);
      }
      if (patientAppointments.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'histórico_consultas.json', patientAppointments);
      }
      if (patientFiles.length > 0) {
        await googleDriveService.saveFileInFolder(patientFolderId, 'arquivos_anexos.json', patientFiles.map((f: any) => ({
          nome: f.name,
          categoria: f.type,
          url_anexo: f.url,
          enviado_em: f.uploadedAt
        })));
      }
    }

    // Categoria: Módulo Financeiro
    const financesFolderId = await googleDriveService.getOrCreateFolder('Modulo_Financeiro', rootFolderId);
    if (backupData['finances'] && backupData['finances'].length > 0) {
      await googleDriveService.saveFileInFolder(financesFolderId, 'transacoes_valores.json', backupData['finances']);
    }
    if (backupData['fixed_expenses'] && backupData['fixed_expenses'].length > 0) {
      await googleDriveService.saveFileInFolder(financesFolderId, 'despesas_fixas.json', backupData['fixed_expenses']);
    }

    // Categoria: Estoque e Insumos
    const inventoryFolderId = await googleDriveService.getOrCreateFolder('Modulo_Estoque', rootFolderId);
    if (backupData['inventory'] && backupData['inventory'].length > 0) {
      await googleDriveService.saveFileInFolder(inventoryFolderId, 'inventario.json', backupData['inventory']);
    }
    if (backupData['procedure_templates'] && backupData['procedure_templates'].length > 0) {
      await googleDriveService.saveFileInFolder(inventoryFolderId, 'modelos_procedimentos.json', backupData['procedure_templates']);
    }

    // Categoria: Próteses e Laboratórios
    const labsFolderId = await googleDriveService.getOrCreateFolder('Modulo_Laboratorios', rootFolderId);
    if (backupData['lab_jobs'] && backupData['lab_jobs'].length > 0) {
      await googleDriveService.saveFileInFolder(labsFolderId, 'trabalhos_proteticos.json', backupData['lab_jobs']);
    }

    // Categoria: Administrativo e Modelos
    const adminFolderId = await googleDriveService.getOrCreateFolder('Modulo_Clinica_Geral', rootFolderId);
    if (backupData['clinicSettings'] && backupData['clinicSettings'].length > 0) {
      await googleDriveService.saveFileInFolder(adminFolderId, 'configuracoes_clinicas.json', backupData['clinicSettings']);
    }
    if (backupData['documentTemplates'] && backupData['documentTemplates'].length > 0) {
      await googleDriveService.saveFileInFolder(adminFolderId, 'modelos_documentos.json', backupData['documentTemplates']);
    }
    if (backupData['quickNotes'] && backupData['quickNotes'].length > 0) {
      await googleDriveService.saveFileInFolder(adminFolderId, 'notas_rapidas.json', backupData['quickNotes']);
    }

  } catch (err) {
    console.warn('Erro ao construir backup categorizado:', err);
    // Retorna true pois o backup consolidado principal mestre do aplicativo foi gravado com sucesso.
  }

  return true;
};

export const restoreFromDrive = async (userId: string): Promise<boolean> => {
  const backupData = await googleDriveService.getData('backups', `backup_${userId}.json`);
  if (!backupData) return false;

  const batch = writeBatch(db);

  for (const collName of COLLECTIONS) {
    if (backupData[collName] && Array.isArray(backupData[collName])) {
      for (const item of backupData[collName]) {
        const { id, ...data } = item;
        const docRef = doc(db, collName, id);
        batch.set(docRef, data, { merge: true });
      }
    }
  }

  await batch.commit();
  return true;
};
