import { getDriveAccessToken } from './googleDriveService';

export interface KeepNote {
  name: string;
  title?: string;
  body: {
    text?: {
      text: string;
    };
    list?: {
      listItems: Array<{
        text: {
          text: string;
        };
        checked: boolean;
      }>;
    };
  };
}

export const googleKeepService = {
  listNotes: async (): Promise<KeepNote[]> => {
    try {
      const token = await getDriveAccessToken();
      if (!token) return [];

      const response = await fetch('https://keep.googleapis.com/v1/notes', {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        if (response.status === 403 || response.status === 404) {
          // Google Keep API is restricted to Google Workspace Enterprise accounts
          console.warn('Google Keep API indisponível para esta conta (requer Workspace Enterprise). Utilizando notas locais.');
          return [];
        }
        console.warn(`Keep API status: ${response.status}`);
        return [];
      }

      const data = await response.json();
      return data.notes || [];
    } catch (e) {
      console.warn('Google Keep não acessível:', e);
      return [];
    }
  },

  createNote: async (content: string, title?: string): Promise<KeepNote | null> => {
    try {
      const token = await getDriveAccessToken();
      if (!token) return null;

      const response = await fetch('https://keep.googleapis.com/v1/notes', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          title,
          body: {
            text: {
              text: content
            }
          }
        })
      });

      if (!response.ok) {
        console.warn(`Keep API status ao criar nota: ${response.status}`);
        return null;
      }

      return await response.json();
    } catch (e) {
      console.warn('Erro ao criar nota no Keep:', e);
      return null;
    }
  },

  deleteNote: async (name: string): Promise<void> => {
    try {
      const token = await getDriveAccessToken();
      if (!token) return;

      const response = await fetch(`https://keep.googleapis.com/v1/${name}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        console.warn(`Keep API status ao excluir nota: ${response.status}`);
      }
    } catch (e) {
      console.warn('Erro ao excluir nota no Keep:', e);
    }
  }
};
