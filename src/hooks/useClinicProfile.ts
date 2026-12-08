import { useState, useEffect, createContext, useContext } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { ThemeContext } from '../context/ThemeContext';
import { UserGender, normalizeUserGender } from '../utils/userGender';

export interface ClinicProfile {
  clinicName: string;
  clinicType: 'consultorio' | 'clinica';
  dentistName: string;
  gender?: UserGender | '';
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
  horizontalLogoUrl?: string | null;
  pdfWatermarkEnabled?: boolean;
}

const ClinicProfileOverrideContext = createContext<Partial<ClinicProfile> | null>(null);

export const ClinicProfileOverrideProvider = ClinicProfileOverrideContext.Provider;

const buildDefaultProfile = (
  override?: Partial<ClinicProfile> | null,
  raw?: any,
  themeCtx?: {
    customLogo?: string | null;
    customLogoHorizontal?: string | null;
    pdfWatermarkEnabled?: boolean;
  }
): ClinicProfile => {
  const clinicType: 'consultorio' | 'clinica' =
    override?.clinicType || raw?.type === 'clinica' ? 'clinica' : 'consultorio';

  const storedLogo =
    typeof window !== 'undefined' ? window.localStorage.getItem('customLogo') : null;
  const storedHorizontal =
    typeof window !== 'undefined' ? window.localStorage.getItem('customLogoHorizontal') : null;
  const storedWatermark =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('pdfWatermarkEnabled') === 'true'
      : false;

  const resolvedLogo =
    override?.logoUrl !== undefined
      ? override.logoUrl
      : themeCtx?.customLogo !== undefined
        ? themeCtx.customLogo
        : raw?.customLogo !== undefined
          ? raw.customLogo
          : storedLogo || null;

  const resolvedHorizontalLogo =
    override?.horizontalLogoUrl !== undefined
      ? override.horizontalLogoUrl
      : themeCtx?.customLogoHorizontal !== undefined
        ? themeCtx.customLogoHorizontal
        : raw?.customLogoHorizontal !== undefined
          ? raw.customLogoHorizontal
          : storedHorizontal || null;

  const resolvedWatermark =
    override?.pdfWatermarkEnabled !== undefined
      ? override.pdfWatermarkEnabled
      : themeCtx?.pdfWatermarkEnabled !== undefined
        ? themeCtx.pdfWatermarkEnabled
        : typeof raw?.pdfWatermarkEnabled === 'boolean'
          ? raw.pdfWatermarkEnabled
          : storedWatermark;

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
    gender: normalizeUserGender(override?.gender ?? raw?.gender),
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
    logoUrl: resolvedLogo,
    horizontalLogoUrl: resolvedHorizontalLogo,
    pdfWatermarkEnabled: resolvedWatermark,
  };
};

export function useClinicProfile(override?: Partial<ClinicProfile>): ClinicProfile {
  const contextOverride = useContext(ClinicProfileOverrideContext);
  const themeContext = useContext(ThemeContext);
  const [uid, setUid] = useState<string | null>(() => auth.currentUser?.uid ?? null);
  const [firestoreData, setFirestoreData] = useState<any>(null);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      setUid(currentUser?.uid ?? null);
      if (!currentUser) {
        setFirestoreData(null);
      }
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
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
  }, [uid]);

  const mergedOverride: Partial<ClinicProfile> | null =
    contextOverride || override
      ? { ...contextOverride, ...override }
      : null;

  return buildDefaultProfile(mergedOverride, firestoreData, themeContext);
}
