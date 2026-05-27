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
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google');

    const response = await fetch('https://keep.googleapis.com/v1/notes', {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error('Acesso ao Google Keep negado. Certifique-se de que a API está ativada no seu projeto do Google Cloud.');
      }
      throw new Error(`Erro ao buscar notas do Keep: ${response.status}`);
    }

    const data = await response.json();
    return data.notes || [];
  },

  createNote: async (content: string, title?: string): Promise<KeepNote> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google');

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
      throw new Error(`Erro ao criar nota no Keep: ${response.status}`);
    }

    return await response.json();
  },

  deleteNote: async (name: string): Promise<void> => {
    const token = await getDriveAccessToken();
    if (!token) throw new Error('Não autenticado no Google');

    const response = await fetch(`https://keep.googleapis.com/v1/${name}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      throw new Error(`Erro ao excluir nota do Keep: ${response.status}`);
    }
  }
};
