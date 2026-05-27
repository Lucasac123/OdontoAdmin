import { getDriveAccessToken } from './googleDriveService';

declare global {
  interface Window {
    gapi: any;
    google: any;
  }
}

export const googlePickerService = {
  loadPicker: (): Promise<void> => {
    return new Promise((resolve) => {
      if (window.gapi && window.gapi.picker) {
        resolve();
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://apis.google.com/js/api.js';
      script.onload = () => {
        window.gapi.load('picker', { callback: resolve });
      };
      document.body.appendChild(script);
    });
  },

  openPicker: async (onSelect: (file: any) => void): Promise<void> => {
    await googlePickerService.loadPicker();
    const token = await getDriveAccessToken();
    
    if (!token) {
      throw new Error('Não autenticado no Google Drive. Por favor, conecte-se para prosseguir.');
    }

    const apiKey = import.meta.env.VITE_GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error('Chave de API do Google não configurada (VITE_GOOGLE_API_KEY).');
    }

    const view = new window.google.picker.DocsView(window.google.picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);

    const picker = new window.google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setCallback((data: any) => {
        if (data.action === window.google.picker.Action.PICKED) {
          const file = data.docs[0];
          onSelect(file);
        }
      })
      .build();

    picker.setVisible(true);
  }
};
