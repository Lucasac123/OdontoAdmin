import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence, sendEmailVerification, updateProfile, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import {
  auth,
  db,
  googleProvider,
  getDocFromCache,
  firebaseOAuthClientId,
  ensureFirestoreConnected,
  pauseFirestoreNetwork,
  isBrowserOnline,
  isTransientFirebaseNetworkError,
} from '../firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { showToast } from './ToastContext';
import { UserGender, normalizeUserGender } from '../utils/userGender';
import {
  GCAL_REDIRECT_PENDING_KEY,
  setGoogleCalendarAccessToken,
} from '../services/googleCalendarService';

export interface AuthErrorState {
  code: string;
  message: string;
  domain?: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isSigningIn: boolean;
  firestoreError: string | null;
  authError: AuthErrorState | null;
  clearAuthError: () => void;
  signIn: () => Promise<void>;
  signInWithEmail: (e: string, p: string, rememberMe?: boolean) => Promise<void>;
  signUpWithEmail: (e: string, p: string, name: string, phone: string, birthDate: string, cro: string, gender?: UserGender | '') => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);

  const clearAuthError = () => setAuthError(null);

  useEffect(() => {
    let active = true;

    if (Capacitor.isNativePlatform() && firebaseOAuthClientId) {
      GoogleAuth.initialize({
        clientId: firebaseOAuthClientId,
        scopes: ['profile', 'email', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/calendar.events'],
        grantOfflineAccess: true,
      });
    }

    // Handle Google redirect result (skip when explicitly offline to avoid auth/network-request-failed)
    if (isBrowserOnline()) {
      getRedirectResult(auth).then(async (result) => {
        if (!active || !result) return;
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential && credential.accessToken) {
          sessionStorage.setItem('gdrive_access_token', credential.accessToken);
          try {
            if (sessionStorage.getItem(GCAL_REDIRECT_PENDING_KEY) === '1') {
              sessionStorage.removeItem(GCAL_REDIRECT_PENDING_KEY);
              setGoogleCalendarAccessToken(credential.accessToken);
            }
          } catch {
            // Ignore storage errors
          }
        }

        try {
          const networkReady = await ensureFirestoreConnected(result.user);
          if (!networkReady) return;
          const userRef = doc(db, 'users', result.user.uid);
          const userSnap = await getDoc(userRef);
          if (!userSnap.exists()) {
            await setDoc(userRef, {
              uid: result.user.uid,
              email: result.user.email,
              name: result.user.displayName || 'Dentist',
              role: 'dentist',
              createdAt: new Date().toISOString()
            });
          }
        } catch (err) {
          if (!isTransientFirebaseNetworkError(err)) {
            console.error("Error creating user document after Google sign in:", err);
          }
        }
      }).catch((error) => {
        if (!isTransientFirebaseNetworkError(error)) {
          console.error("Redirect result error:", error);
        }
      });
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;

      if (!currentUser) {
        setUser(null);
        setLoading(false);
        setFirestoreError(null);
        if (isBrowserOnline()) {
          void ensureFirestoreConnected(null);
        }
        return;
      }

      // Warm up / verify Firebase Auth token BEFORE exposing `user` to downstream Firestore
      // onSnapshot listeners. If offline or token endpoint fails with auth/network-request-failed,
      // Firestore pauses network cleanly and serves data from persistent IndexedDB cache.
      const networkReady = await ensureFirestoreConnected(currentUser);
      if (!active) return;

      setUser(currentUser);
      setLoading(false);

      try {
        const userRef = doc(db, 'users', currentUser.uid);

        try {
          const cachedSnap = await getDocFromCache(userRef);
          if (cachedSnap.exists()) {
            setFirestoreError(null);
            return;
          }
        } catch {
          // Ignore cache miss
        }

        if (!networkReady) {
          setFirestoreError(null);
          return;
        }

        const fetchUserDoc = async (retries = 2, delay = 1000): Promise<any> => {
          try {
            return await getDoc(userRef);
          } catch (error: any) {
            if (retries > 0 && isTransientFirebaseNetworkError(error) && isBrowserOnline()) {
              await new Promise(resolve => setTimeout(resolve, delay));
              return fetchUserDoc(retries - 1, delay * 2);
            }
            throw error;
          }
        };

        await fetchUserDoc();
        if (active) setFirestoreError(null);
      } catch (error: any) {
        if (isTransientFirebaseNetworkError(error)) {
          void pauseFirestoreNetwork(isBrowserOnline());
          if (active) setFirestoreError(null);
        } else {
          console.error("Firestore user sync error:", error.code, error.message);
          if (active) setFirestoreError(error.message);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = async () => {
    // ... rest of the code
    try {
      setIsSigningIn(true);
      setAuthError(null);

      
      if (Capacitor.isNativePlatform()) {
        const googleUser = await GoogleAuth.signIn();
        if (googleUser.authentication.accessToken) {
          sessionStorage.setItem('gdrive_access_token', googleUser.authentication.accessToken);
        }
        const credential = GoogleAuthProvider.credential(googleUser.authentication.idToken);
        const result = await signInWithCredential(auth, credential);

        // Create user document if it doesn't exist (native only; web handled by getRedirectResult)
        try {
          const userRef = doc(db, 'users', result.user.uid);
          const userSnap = await getDoc(userRef);
          if (!userSnap.exists()) {
            await setDoc(userRef, {
              uid: result.user.uid,
              email: result.user.email,
              name: result.user.displayName || 'Dentist',
              role: 'dentist',
              createdAt: new Date().toISOString()
            });
          }
        } catch (firestoreError) {
          console.error("Error creating user document after Google sign in:", firestoreError);
        }
      } else {
        // Web: use popup (avoids storage partitioning and missing-initial-state errors)
        let result;
        try {
          result = await signInWithPopup(auth, googleProvider);
        } catch (popupErr: any) {
          if (popupErr.code === 'auth/popup-blocked') {
            await signInWithRedirect(auth, googleProvider);
            return;
          }
          throw popupErr;
        }

        if (result) {
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential && credential.accessToken) {
            sessionStorage.setItem('gdrive_access_token', credential.accessToken);
          }

          try {
            const userRef = doc(db, 'users', result.user.uid);
            const userSnap = await getDoc(userRef);
            if (!userSnap.exists()) {
              await setDoc(userRef, {
                uid: result.user.uid,
                email: result.user.email,
                name: result.user.displayName || 'Dentist',
                role: 'dentist',
                createdAt: new Date().toISOString()
              });
            }
          } catch (firestoreError) {
            console.error("Error creating user document after Google sign in:", firestoreError);
          }
        }
      }
    } catch (error: any) {
      if (error.code === 'auth/popup-closed-by-user' || error.message?.includes('cancel')) {
        return;
      }

      const errorMsg = error.message || '';
      const errorCode = error.code || 'unknown';

      if (errorCode === 'auth/network-request-failed') {
        const msg = 'Sem conexão estável com a internet no momento. Verifique sua rede e tente novamente.';
        setAuthError({ code: errorCode, message: msg });
        showToast(msg);
      } else if (errorCode === 'auth/unauthorized-domain') {
        const currentDomain = window.location.hostname;
        console.warn(`Firebase Auth unauthorized domain: ${currentDomain}`);
        setAuthError({
          code: errorCode,
          domain: currentDomain,
          message: `O domínio "${currentDomain}" ainda não está autorizado para Login com Google no projeto Firebase.`,
        });
        showToast(`Domínio "${currentDomain}" não autorizado no Console do Firebase.`);
      } else if (Capacitor.isNativePlatform()) {
        console.error("Error signing in:", error);
        setAuthError({
          code: errorCode,
          message: `Erro no Google Login (Android): ${errorMsg} (${errorCode})`,
        });
        showToast(`Erro no Google Login (Android):\n${errorMsg}\n\nCódigo: ${errorCode}\n\nIsso geralmente acontece quando o SHA-1 não está cadastrado no Firebase ou o Web Client ID está incorreto.`);
      } else {
        console.warn("Error signing in:", errorCode, errorMsg);
        setAuthError({
          code: errorCode,
          message: `Não foi possível entrar com o Google (${errorCode}).`,
        });
        showToast(`Erro ao entrar: ${error.message}`);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const signInWithEmail = async (email: string, pass: string, rememberMe: boolean = true) => {
    try {
      setIsSigningIn(true);
      setAuthError(null);
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const userCred = await signInWithEmailAndPassword(auth, email, pass);
      
      if (!userCred.user.emailVerified) {
        try {
          await sendEmailVerification(userCred.user);
          showToast('Seu e-mail ainda não foi verificado. Um novo link de verificação foi enviado para sua caixa de entrada (ou spam). Clique nele antes de entrar.');
        } catch (verifyError) {
          showToast('Seu e-mail ainda não foi verificado. Por favor, acesse sua caixa de entrada (ou spam) e clique no link de verificação antes de entrar.');
        }
        await signOut(auth);
        return;
      }
    } catch (error: any) {
      const errorCode = error.code || 'unknown';
      if (errorCode === 'auth/network-request-failed') {
        const msg = 'Sem conexão estável com a internet no momento. Verifique sua rede e tente novamente.';
        setAuthError({ code: errorCode, message: msg });
        showToast(msg);
      } else if (errorCode === 'auth/operation-not-allowed') {
        console.warn("Email/password sign-in not enabled in Firebase.");
        const msg = 'O login com E-mail/Senha não está ativado no seu projeto Firebase.';
        setAuthError({ code: errorCode, message: msg });
        showToast('O login com E-mail/Senha não está ativado no seu projeto Firebase.\n\nPara ativar:\n1. Acesse o Console do Firebase\n2. Vá em Authentication > Sign-in method\n3. Ative o provedor "E-mail/senha".');
      } else if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/user-not-found' || errorCode === 'auth/wrong-password') {
        console.warn("Invalid email/password credentials.");
        const msg = 'O e-mail ou a senha estão incorretos. Verifique seus dados ou clique em "Esqueci minha senha".';
        setAuthError({ code: errorCode, message: msg });
        showToast('O e-mail ou a senha estão incorretos.');
      } else if (errorCode === 'auth/invalid-email') {
        console.warn("Invalid email format.");
        setAuthError({ code: errorCode, message: 'O formato do e-mail é inválido.' });
        showToast('O formato do e-mail é inválido.');
      } else if (errorCode === 'auth/too-many-requests') {
        console.warn("Too many sign-in attempts.");
        const msg = 'Muitas tentativas seguidas. Aguarde alguns minutos ou redefina sua senha.';
        setAuthError({ code: errorCode, message: msg });
        showToast(msg);
      } else {
        console.warn("Error signing in with Email:", errorCode, error.message);
        setAuthError({ code: errorCode, message: `Erro ao entrar: ${error.message}` });
        showToast(`Erro ao entrar: ${error.message}`);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const signUpWithEmail = async (email: string, pass: string, name: string, phone: string, birthDate: string, cro: string, gender?: UserGender | '') => {
    const selectedGender = normalizeUserGender(gender);
    try {
      setIsSigningIn(true);
      const userCred = await createUserWithEmailAndPassword(auth, email, pass);
      
      // Update the user's profile with their name
      await updateProfile(userCred.user, {
        displayName: name
      });

      // Create the user document in Firestore with the additional fields
      const userRef = doc(db, 'users', userCred.user.uid);
      await setDoc(userRef, {
        uid: userCred.user.uid,
        email: email,
        name: name,
        phone: phone,
        birthDate: birthDate,
        cro: cro || '',
        ...(selectedGender ? { gender: selectedGender } : {}),
        role: 'dentist',
        createdAt: new Date().toISOString()
      });
      
      try {
        await sendEmailVerification(userCred.user);
      } catch (verifyError) {
        console.error("Error sending verification email:", verifyError);
      }
    } catch (error: any) {
      console.error("Error signing up with Email:", error);
      if (error.code === 'auth/operation-not-allowed') {
        showToast('O login com E-mail/Senha não está ativado no seu projeto Firebase.\n\nPara ativar:\n1. Acesse o Console do Firebase\n2. Vá em Authentication > Sign-in method\n3. Ative o provedor "E-mail/senha".');
      } else if (error.code === 'auth/email-already-in-use') {
        showToast('Este e-mail já está em uso por outra conta. Tente fazer login ou recupere sua senha.');
      } else if (error.code === 'auth/weak-password') {
        showToast('A senha é muito fraca. Escolha uma senha com pelo menos 6 caracteres.');
      } else if (error.code === 'auth/invalid-email') {
        showToast('O formato do e-mail é inválido.');
      } else if (error.code === 'auth/error-code:-26') {
        showToast('Erro de segurança ou configuração no Firebase (código -26). Tente usar uma senha mais forte (com letras, números e símbolos) ou verifique as configurações de proteção do seu projeto Firebase.');
      } else {
        showToast(`Erro ao criar conta: ${error.message}`);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const logOut = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Error signing out", error);
    }
  };

  const resetPassword = async (email: string) => {
    try {
      setIsSigningIn(true);
      await sendPasswordResetEmail(auth, email);
      showToast('E-mail de recuperação enviado! Verifique sua caixa de entrada.');
    } catch (error: any) {
      console.error("Error resetting password:", error);
      if (error.code === 'auth/invalid-email') {
        showToast('O formato do e-mail é inválido.');
      } else if (error.code === 'auth/user-not-found') {
        showToast('Não encontramos nenhuma conta com este e-mail.');
      } else {
        showToast(`Erro ao tentar recuperar a senha: ${error.message}`);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, isSigningIn, firestoreError, authError, clearAuthError, signIn, signInWithEmail, signUpWithEmail, resetPassword, logOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
