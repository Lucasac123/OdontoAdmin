import { Capacitor } from '@capacitor/core';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { getAuth, signInWithPopup, signInWithRedirect, GoogleAuthProvider } from 'firebase/auth';

export const getDriveAccessToken = async (): Promise<string | null> => {
  return new Promise(async (resolve, reject) => {
    const token = sessionStorage.getItem('gdrive_access_token') || sessionStorage.getItem('gcalendar_access_token');
    if (token) {
      resolve(token);
      return;
    }

    if (Capacitor.isNativePlatform()) {
      try {
        const googleUser = await GoogleAuth.signIn();
        if (googleUser.authentication.accessToken) {
          sessionStorage.setItem('gdrive_access_token', googleUser.authentication.accessToken);
          resolve(googleUser.authentication.accessToken);
        } else {
          resolve(null);
        }
      } catch (error) {
        console.error('Error getting Drive token natively:', error);
        reject(error);
      }
      return;
    }

    // Web Platform - Use Firebase Auth to avoid redirect_uri_mismatch
    try {
      const auth = getAuth();
      const provider = new GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/calendar.events');
      provider.addScope('https://www.googleapis.com/auth/gmail.send');
      provider.addScope('https://www.googleapis.com/auth/contacts');
      provider.addScope('https://www.googleapis.com/auth/drive.file');
      provider.addScope('https://www.googleapis.com/auth/drive.readonly');
      // Removed Google Keep scope to fix invalid_scope error during OAuth
      provider.addScope('https://www.googleapis.com/auth/presentations');
      provider.setCustomParameters({
        prompt: 'consent'
      });
      
      let result;
      try {
        result = await signInWithPopup(auth, provider);
      } catch (popupError: any) {
        if (popupError.code === 'auth/popup-blocked' || popupError.message?.includes('popup-blocked')) {
          console.warn('Popup blocked, falling back to signInWithRedirect...');
          await signInWithRedirect(auth, provider);
          // O navegador vai recarregar para o login do Google,
          // então rejeitamos a promise silenciosamente
          reject(new Error('redirecting_to_google'));
          return;
        }
        throw popupError;
      }

      const credential = GoogleAuthProvider.credentialFromResult(result);
      
      if (credential && credential.accessToken) {
        sessionStorage.setItem('gdrive_access_token', credential.accessToken);
        resolve(credential.accessToken);
      } else {
        resolve(null);
      }
    } catch (error) {
      console.error('Error getting Drive token via Firebase:', error);
      reject(error);
    }
  });
};
