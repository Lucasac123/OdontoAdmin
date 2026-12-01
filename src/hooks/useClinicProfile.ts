import { useState, useEffect, createContext, useContext } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';

export interface ClinicProfile {
  clinicName: string;
  clinicType: 'consultorio' | 'clinica';
  dentistName: string;
  cro: string;
  cpfCnpj: string;
  specialty: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  epao: string;
  responsibleTechnician: string;
  logoUrl: string | null;
}

const ClinicProfileOverrideContext = createContext<Partial<ClinicProfile> | null>(null);

export const ClinicProfileOverrideProvider = ClinicProfileOverrideContext.Provider;

const buildDefaultProfile = (override?: Partial<ClinicProfile> | null, raw?: any): ClinicProfile => {
  const clinicType: 'consultorio' | 'clinica' =
    override?.clinicType || raw?.type === 'clinica' ? 'clinica' : 'consultorio';

  const storedLogo =
    typeof window !== 'undefined' ? window.localStorage.getItem('customLogo') : null;

  return {
    clinicName:
      override?.clinicName ||
      raw?.clinicName ||
      (clinicType === 'clinica' ? 'Clínica Odontológica' : 'Consultório Odontológico'),
    clinicType,
    dentistName:
      override?.dentistName ||
      raw?.name ||
      auth.currentUser?.displayName ||
      'Cirurgião(ã)-Dentista',
    cro: override?.cro || raw?.cro || '',
    cpfCnpj: override?.cpfCnpj || raw?.cpfCnpj || '',
    specialty: override?.specialty || raw?.specialty || 'Cirurgião-Dentista',
    address: override?.address || raw?.address || '',
    city: override?.city || raw?.city || '',
    phone: override?.phone || raw?.phone || '',
    email: override?.email || raw?.email || auth.currentUser?.email || '',
    epao: override?.epao || raw?.epao || '',
    responsibleTechnician:
      override?.responsibleTechnician || raw?.responsibleTechnician || '',
    logoUrl:
      override?.logoUrl !== undefined
        ? override.logoUrl
        : raw?.customLogo || storedLogo || null,
  };
};

export function useClinicProfile(override?: Partial<ClinicProfile>): ClinicProfile {
  const contextOverride = useContext(ClinicProfileOverrideContext);
  const [firestoreData, setFirestoreData] = useState<any>(null);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const userRef = doc(db, 'users', uid);
    const unsub = onSnapshot(
      userRef,
      (snapshot) => {
        if (snapshot.exists()) {
          setFirestoreData(snapshot.data());
        }
      },
      () => {
        // Silently ignore snapshot errors when offline/unauthenticated
      }
    );
    return () => unsub();
  }, []);

  const mergedOverride: Partial<ClinicProfile> | null =
    contextOverride || override
      ? { ...contextOverride, ...override }
      : null;

  return buildDefaultProfile(mergedOverride, firestoreData);
}
