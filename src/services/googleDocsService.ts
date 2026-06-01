import { getDriveAccessToken } from './googleDriveService';

export const googleDocsService = {
  /**
   * Envia um arquivo .docx para o Google Drive convertendo-o para o Google Docs,
   * exporta-o em formato PDF em seguida, e opcionalmente limpa o arquivo convertido.
   */
  convertDocxToPdf: async (file: File): Promise<Blob> => {
    const token = await getDriveAccessToken();
    if (!token) {
      throw new Error('Não autenticado no Google. Por favor, conecte-se para prosseguir.');
    }

    const metadata = {
      name: file.name.replace(/\.[^/.]+$/, ""), // Remove a extensão do arquivo
      mimeType: 'application/vnd.google-apps.document', // Formato nativo do Google Docs para conversão!
    };

    const boundary = '-------docx_to_pdf_conversion_boundary_';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const closeDelim = "\r\n--" + boundary + "--";

    // Lê os bytes do arquivo
    const arrayBuffer = await file.arrayBuffer();
    const fileBytes = new Uint8Array(arrayBuffer);

    // Constrói os delimitadores
    const part1 = delimiter + 
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' + 
      JSON.stringify(metadata) + 
      delimiter + 
      'Content-Type: ' + (file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') + '\r\n\r\n';

    // Cria as partes do Blob para envio multipart multipart/related
    const headerBlob = new Blob([part1], { type: 'text/plain' });
    const fileBlob = new Blob([fileBytes], { type: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const footerBlob = new Blob([closeDelim], { type: 'text/plain' });

    const multipartBlob = new Blob([headerBlob, fileBlob, footerBlob], {
      type: `multipart/related; boundary=${boundary}`
    });

    const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBlob
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Erro ao enviar arquivo para o Google Drive: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const docId = data.id;

    if (!docId) {
      throw new Error('Falha ao obter ID do documento convertido.');
    }

    // 2. Exporta o Google Doc em PDF
    const exportResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${docId}/export?mimeType=application/pdf`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!exportResponse.ok) {
      const errorText = await exportResponse.text();
      throw new Error(`Erro ao exportar PDF do Google Docs: ${exportResponse.status} - ${errorText}`);
    }

    const pdfBlob = await exportResponse.blob();

    // 3. Deleta o documento temporário para manter o Drive organizado
    try {
      await fetch(`https://www.googleapis.com/drive/v3/files/${docId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
    } catch (cleanupError) {
      console.warn('Erro ao deletar documento temporário do Google Drive:', cleanupError);
    }

    return pdfBlob;
  },

  /**
   * Exporta texto livre formatado para o Google Docs e gera o PDF correspondente de impressão.
   */
  exportTextToPdf: async (title: string, text: string): Promise<Blob> => {
    const token = await getDriveAccessToken();
    if (!token) {
      throw new Error('Não autenticado no Google. Por favor, conecte-se para prosseguir.');
    }

    const metadata = {
      name: title,
      mimeType: 'application/vnd.google-apps.document',
    };

    const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'multipart/related; boundary=foo'
      },
      body: '--foo\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--foo\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + text + '\r\n--foo--'
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Erro ao criar documento para PDF: ${errText}`);
    }

    const data = await response.json();
    const docId = data.id;

    const exportResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${docId}/export?mimeType=application/pdf`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!exportResponse.ok) {
      throw new Error('Erro ao exportar o PDF do Google Docs.');
    }

    const pdfBlob = await exportResponse.blob();

    // Limpeza
    try {
      await fetch(`https://www.googleapis.com/drive/v3/files/${docId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (_) {}

    return pdfBlob;
  }
};
