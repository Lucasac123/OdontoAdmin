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

const getAppFolderId = async (token: string): Promise<string | null> => {
  let folderId = localStorage.getItem('gdrive_app_folder_id');
  if (folderId) return folderId;

  const query = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and name='DentalApp_Data' and trashed=false");
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  
  if (!response.ok) {
    if (response.status === 401) sessionStorage.removeItem('gdrive_access_token');
    return null;
  }

  const data = await response.json();
  if (data.files && data.files.length > 0) {
    folderId = data.files[0].id;
    localStorage.setItem('gdrive_app_folder_id', folderId!);
    return folderId;
  }

  // Create folder
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: 'DentalApp_Data',
      mimeType: 'application/vnd.google-apps.folder'
    })
  });

  if (createRes.ok) {
    const createData = await createRes.json();
    folderId = createData.id;
    localStorage.setItem('gdrive_app_folder_id', folderId!);
    return folderId;
  }

  return null;
};

const getFileId = async (token: string, folderId: string, fileName: string): Promise<string | null> => {
  const query = encodeURIComponent(`name='${fileName}' and '${folderId}' in parents and trashed=false`);
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.files && data.files.length > 0 ? data.files[0].id : null;
};

export const googleDriveService = {
  getData: async (collection: string, id: string) => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const folderId = await getAppFolderId(token);
    if (!folderId) throw new Error('Falha ao obter pasta do aplicativo no Google Drive');

    const fileName = `${collection}_${id}.json`;
    const fileId = await getFileId(token, folderId, fileName);
    
    if (!fileId) return null;

    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Google Drive API error: ${response.status} - ${errorText}`);
    }
    return await response.json();
  },
  
  saveData: async (collection: string, id: string, data: any) => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const folderId = await getAppFolderId(token);
    if (!folderId) throw new Error('Falha ao obter pasta do aplicativo no Google Drive');

    const fileName = `${collection}_${id}.json`;
    const fileId = await getFileId(token, folderId, fileName);
    
    const metadata = {
      name: fileName,
      mimeType: 'application/json',
      ...(fileId ? {} : { parents: [folderId] })
    };

    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(data) +
      close_delim;

    const url = fileId 
      ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const response = await fetch(url, {
      method: fileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartRequestBody
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Google Drive API error: ${response.status} - ${errorText}`);
    }
  },

  getOrCreateFolder: async (name: string, parentId?: string): Promise<string> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    let pId = parentId;
    if (!pId) {
      const appRootId = await getAppFolderId(token);
      if (!appRootId) throw new Error('Falha ao obter pasta do aplicativo no Google Drive');
      pId = appRootId;
    }

    const cleanName = name.replace(/'/g, "\\'");
    const query = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${cleanName}' and '${pId}' in parents and trashed=false`);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (response.ok) {
      const data = await response.json();
      if (data.files && data.files.length > 0) {
        return data.files[0].id;
      }
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [pId]
      })
    });

    if (!createRes.ok) {
      throw new Error(`Erro ao criar pasta: ${name}`);
    }

    const createData = await createRes.json();
    return createData.id;
  },

  saveFileInFolder: async (folderId: string, fileName: string, data: any): Promise<void> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const fileId = await getFileId(token, folderId, fileName);

    const metadata = {
      name: fileName,
      mimeType: 'application/json',
      ...(fileId ? {} : { parents: [folderId] })
    };

    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(data) +
      close_delim;

    const url = fileId 
      ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const response = await fetch(url, {
      method: fileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartRequestBody
    });

    if (!response.ok) {
      throw new Error(`Erro ao salvar arquivo ${fileName} na pasta`);
    }
  },

  uploadCustomBackup: async (fileName: string, data: any): Promise<{ id: string; name: string }> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const folderId = await getAppFolderId(token);
    if (!folderId) throw new Error('Falha ao obter pasta do aplicativo no Google Drive');

    const metadata = {
      name: fileName,
      mimeType: 'application/json',
      parents: [folderId]
    };

    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      'Content-Type: application/json\r\n\r\n' +
      JSON.stringify(data) +
      close_delim;

    const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartRequestBody
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Google Drive API error: ${response.status} - ${errorText}`);
    }

    const resJson = await response.json();
    return { id: resJson.id, name: fileName };
  },

  listBackups: async (): Promise<Array<{ id: string; name: string; size?: string; modifiedTime: string }>> => {
    const token = await getDriveAccessToken();
    if (!token) return [];

    const folderId = await getAppFolderId(token);
    if (!folderId) return [];

    const query = encodeURIComponent(`'${folderId}' in parents and trashed=false and (name contains 'backup' or name contains 'OdontoCloud')`);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,size,modifiedTime)&orderBy=modifiedTime desc&spaces=drive`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      if (response.status === 401) {
        sessionStorage.removeItem('gdrive_access_token');
      }
      return [];
    }

    const data = await response.json();
    return data.files || [];
  },

  downloadBackup: async (fileId: string): Promise<any> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Erro ao baixar arquivo do Drive: ${response.status} - ${errorText}`);
    }

    return await response.json();
  },

  deleteBackup: async (fileId: string): Promise<void> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google Drive');

    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok && response.status !== 404) {
      throw new Error(`Erro ao excluir arquivo do Drive: ${response.status}`);
    }
  },

  isDriveConnected: (): boolean => {
    return !!(sessionStorage.getItem('gdrive_access_token') || sessionStorage.getItem('gcalendar_access_token'));
  },

  disconnectDrive: (): void => {
    sessionStorage.removeItem('gdrive_access_token');
    sessionStorage.removeItem('gcalendar_access_token');
    localStorage.removeItem('gdrive_app_folder_id');
  }
};
