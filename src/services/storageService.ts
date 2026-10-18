import { doc, getDoc, setDoc, getDocFromCache } from 'firebase/firestore';
import { db } from '../firebase';
import { googleDriveService } from './googleDriveService';

// Interface para padronizar as operações
export interface DataService {
  getData: (collection: string, id: string) => Promise<any>;
  saveData: (collection: string, id: string, data: any) => Promise<void>;
}

// Sanitiza objetos para o Firestore removendo chaves com valor undefined
export function sanitizeFirestoreData(data: any): any {
  if (data === undefined) return null;
  if (data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(sanitizeFirestoreData);
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      clean[key] = sanitizeFirestoreData(value);
    }
  }
  return clean;
}

// Implementação Firebase
const firebaseService: DataService = {
  getData: async (collection, id) => {
    const docRef = doc(db, collection, id);
    try {
      const snap = await getDoc(docRef);
      return snap.exists() ? snap.data() : null;
    } catch (e) {
      try {
        const snap = await getDocFromCache(docRef);
        return snap.exists() ? snap.data() : null;
      } catch (cacheError) {
        console.warn("Could not get document from server or cache", cacheError);
        return null;
      }
    }
  },
  saveData: async (collection, id, data) => {
    const docRef = doc(db, collection, id);
    const cleanedData = sanitizeFirestoreData(data);
    await setDoc(docRef, cleanedData, { merge: true });
  }
};

// Implementação LocalStorage
const localStorageService: DataService = {
  getData: async (collection, id) => {
    const data = localStorage.getItem(`${collection}_${id}`);
    return data ? JSON.parse(data) : null;
  },
  saveData: async (collection, id, data) => {
    localStorage.setItem(`${collection}_${id}`, JSON.stringify(data));
  }
};

// Função principal que retorna o serviço correto
export const getDataService = (location: 'local' | 'drive' | 'firebase'): DataService => {
  switch (location) {
    case 'local': return localStorageService;
    case 'drive': return googleDriveService;
    case 'firebase': return firebaseService;
    default: return firebaseService;
  }
};
