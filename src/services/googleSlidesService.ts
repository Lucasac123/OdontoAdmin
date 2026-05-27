import { getDriveAccessToken } from './googleDriveService';

export interface TreatmentProcedureInput {
  name: string;
  tooth?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface TreatmentProposalInput {
  title: string;
  procedures: TreatmentProcedureInput[];
  totalValue: number;
  createdAt: string;
}

export const googleSlidesService = {
  /**
   * Cria uma apresentação de no Google Slides com os detalhes do Caso Clínico / Tipo de Tratamento.
   */
  createTreatmentPresentation: async (
    patientName: string,
    categoryName: string,
    proposals: TreatmentProposalInput[]
  ): Promise<string> => {
    const token = await getDriveAccessToken();
    if (!token) {
      throw new Error('Não autenticado no Google. Por favor, conecte-se para prosseguir.');
    }

    // 1. Cria a apresentação vazia
    const createResponse = await fetch('https://slides.googleapis.com/v1/presentations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: `Planejamento Clínico - ${patientName} - ${categoryName}`,
      }),
    });

    if (!createResponse.ok) {
      const errorText = await createResponse.text();
      throw new Error(`Erro ao criar apresentação no Slides: ${createResponse.status} - ${errorText}`);
    }

    const presentation = await createResponse.json();
    const presentationId = presentation.presentationId;

    // Obter o ID da primeira página (slide de capa padrão) criada pelo Google
    const defaultSlideId = presentation.slides?.[0]?.objectId;

    // 2. Prepara a lista de ações em batch para construir os slides customizados
    const requests: any[] = [];
    let objectIdCounter = 1;
    const getUniqueId = (prefix: string) => `${prefix}_${Date.now()}_${objectIdCounter++}`;

    // USAR SLIDE PADRÃO COMO CAPA (ou criar um novo e excluir o padrão)
    const coverSlideId = defaultSlideId || 'cover_slide';
    
    // Se o slide original existia, vamos atualizá-lo e torná-lo um slide em branco ou estilizado.
    // Primeiro limpamos ou apenas criamos novas formas em cima dele
    // Vamos colorir o fundo do Cover Slide
    requests.push({
      updatePageProperties: {
        objectId: coverSlideId,
        pageProperties: {
          pageBackgroundFill: {
            solidFill: {
              color: {
                rgbColor: { red: 0.98, green: 0.98, blue: 0.99 },
              },
            },
          },
        },
        fields: 'pageBackgroundFill.solidFill.color',
      },
    });

    // Criar faixa estética decorativa escura ou em azul índigo na lateral esquerda
    const coverSidebarId = getUniqueId('cover_sidebar');
    requests.push({
      createShape: {
        objectId: coverSidebarId,
        shapeType: 'RECTANGLE',
        elementProperties: {
          pageId: coverSlideId,
          size: {
            width: { magnitude: 400000, unit: 'EMU' },
            height: { magnitude: 5143500, unit: 'EMU' },
          },
          transform: {
            scaleX: 1,
            scaleY: 1,
            translateX: 0,
            translateY: 0,
            unit: 'EMU',
          },
        },
      },
    });
    // Colorir de Índigo
    requests.push({
      updateShapeProperties: {
        objectId: coverSidebarId,
        shapeProperties: {
          shapeBackgroundFill: {
            solidFill: {
              color: {
                rgbColor: { red: 0.31, green: 0.27, blue: 0.9 },
              },
            },
          },
          outline: {
            outlineFill: {
              solidFill: {
                color: {
                  rgbColor: { red: 0.31, green: 0.27, blue: 0.9 },
                },
              },
            },
          },
        },
        fields: 'shapeBackgroundFill.solidFill.color,outline.outlineFill.solidFill.color',
      },
    });

    // Título Principal da Capa
    const coverTitleId = getUniqueId('cover_title');
    requests.push({
      createShape: {
        objectId: coverTitleId,
        shapeType: 'TEXT_BOX',
        elementProperties: {
          pageId: coverSlideId,
          size: {
            width: { magnitude: 7500000, unit: 'EMU' },
            height: { magnitude: 1800000, unit: 'EMU' },
          },
          transform: {
            scaleX: 1,
            scaleY: 1,
            translateX: 800000,
            translateY: 1000000,
            unit: 'EMU',
          },
        },
      },
    });
    requests.push({
      insertText: {
        objectId: coverTitleId,
        insertionIndex: 0,
        text: 'Planejamento e Propostas de Tratamento',
      },
    });
    requests.push({
      updateTextStyle: {
        objectId: coverTitleId,
        textRange: { type: 'ALL' },
        style: {
          fontSize: { magnitude: 32, unit: 'PT' },
          bold: true,
          fontFamily: 'Helvetica',
          foregroundColor: {
            opaqueColor: {
              rgbColor: { red: 0.1, green: 0.1, blue: 0.15 },
            },
          },
        },
        fields: 'fontSize,bold,fontFamily,foregroundColor',
      },
    });

    // Subtítulo da Capa
    const coverSubtitleId = getUniqueId('cover_sub');
    const formattedDate = new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    requests.push({
      createShape: {
        objectId: coverSubtitleId,
        shapeType: 'TEXT_BOX',
        elementProperties: {
          pageId: coverSlideId,
          size: {
            width: { magnitude: 7500000, unit: 'EMU' },
            height: { magnitude: 1800000, unit: 'EMU' },
          },
          transform: {
            scaleX: 1,
            scaleY: 1,
            translateX: 800000,
            translateY: 2500000,
            unit: 'EMU',
          },
        },
      },
    });
    requests.push({
      insertText: {
        objectId: coverSubtitleId,
        insertionIndex: 0,
        text: `Caso Clínico: ${categoryName}\nPaciente: ${patientName}\nData: ${formattedDate}\nClínica Odontológica Integrada`,
      },
    });
    requests.push({
      updateTextStyle: {
        objectId: coverSubtitleId,
        textRange: { type: 'ALL' },
        style: {
          fontSize: { magnitude: 14, unit: 'PT' },
          fontFamily: 'Helvetica',
          foregroundColor: {
            opaqueColor: {
              rgbColor: { red: 0.4, green: 0.45, blue: 0.5 },
            },
          },
        },
        fields: 'fontSize,fontFamily,foregroundColor',
      },
    });


    // 3. Adiciona um slide para cada plano de tratamento (proposta)
    proposals.forEach((proposal, index) => {
      const slideId = getUniqueId(`slide_${index}`);
      
      // Criar o slide
      requests.push({
        createSlide: {
          objectId: slideId,
          slideLayoutReference: {
            predefinedLayout: 'BLANK',
          },
        },
      });

      // Mudar fundo do slide
      requests.push({
        updatePageProperties: {
          objectId: slideId,
          pageProperties: {
            pageBackgroundFill: {
              solidFill: {
                color: {
                  rgbColor: { red: 0.97, green: 0.98, blue: 0.99 },
                },
              },
            },
          },
          fields: 'pageBackgroundFill.solidFill.color',
        },
      });

      // Criar Bento Card principal branco flutuante no centro
      const whiteCardId = getUniqueId('white_card');
      requests.push({
        createShape: {
          objectId: whiteCardId,
          shapeType: 'ROUNDED_RECTANGLE',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 8144000, unit: 'EMU' },
              height: { magnitude: 4143000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 500000,
              translateY: 500000,
              unit: 'EMU',
            },
          },
        },
      });
      // Estilizar o Bento Card
      requests.push({
        updateShapeProperties: {
          objectId: whiteCardId,
          shapeProperties: {
            shapeBackgroundFill: {
              solidFill: {
                color: {
                  rgbColor: { red: 1, green: 1, blue: 1 },
                },
              },
            },
            outline: {
              outlineFill: {
                solidFill: {
                  color: {
                    rgbColor: { red: 0.9, green: 0.92, blue: 0.95 },
                  },
                },
              },
              weight: { magnitude: 1, unit: 'PT' },
            },
          },
          fields: 'shapeBackgroundFill.solidFill.color,outline.outlineFill.solidFill.color,outline.weight',
        },
      });

      // Título do Plano (Ex: Plano Alternativo)
      const titleId = getUniqueId('plan_title');
      requests.push({
        createShape: {
          objectId: titleId,
          shapeType: 'TEXT_BOX',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 7544000, unit: 'EMU' },
              height: { magnitude: 600000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 800000,
              translateY: 700000,
              unit: 'EMU',
            },
          },
        },
      });
      requests.push({
        insertText: {
          objectId: titleId,
          insertionIndex: 0,
          text: proposal.title,
        },
      });
      requests.push({
        updateTextStyle: {
          objectId: titleId,
          textRange: { type: 'ALL' },
          style: {
            fontSize: { magnitude: 24, unit: 'PT' },
            bold: true,
            fontFamily: 'Helvetica',
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.1, green: 0.1, blue: 0.15 },
              },
            },
          },
          fields: 'fontSize,bold,fontFamily,foregroundColor',
        },
      });

      // Detalhes extras abaixo do título
      const detailId = getUniqueId('plan_detail');
      const planDateFormatted = new Date(proposal.createdAt).toLocaleDateString('pt-BR');
      requests.push({
        createShape: {
          objectId: detailId,
          shapeType: 'TEXT_BOX',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 7544000, unit: 'EMU' },
              height: { magnitude: 300000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 800000,
              translateY: 1300000,
              unit: 'EMU',
            },
          },
        },
      });
      requests.push({
        insertText: {
          objectId: detailId,
          insertionIndex: 0,
          text: `Proposta sugerida em ${planDateFormatted}  |  ${proposal.procedures.length} procedimentos clínicos incluídos`,
        },
      });
      requests.push({
        updateTextStyle: {
          objectId: detailId,
          textRange: { type: 'ALL' },
          style: {
            fontSize: { magnitude: 11, unit: 'PT' },
            fontFamily: 'Helvetica',
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.45, green: 0.48, blue: 0.52 },
              },
            },
          },
          fields: 'fontSize,fontFamily,foregroundColor',
        },
      });

      // Coluna da Esquerda: Lista de Procedimentos
      const proceduresTextId = getUniqueId('proc_list');
      requests.push({
        createShape: {
          objectId: proceduresTextId,
          shapeType: 'TEXT_BOX',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 4400000, unit: 'EMU' },
              height: { magnitude: 2500000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 800000,
              translateY: 1800000,
              unit: 'EMU',
            },
          },
        },
      });

      // Construir texto refinado de procedimentos
      let procString = 'Procedimentos a serem realizados:\n\n';
      const maxProceduresToShow = 8;
      const filteredProc = proposal.procedures.slice(0, maxProceduresToShow);
      filteredProc.forEach((p) => {
        const toothInfo = p.tooth ? ` (Dente ${p.tooth})` : '';
        const qtyInfo = p.quantity > 1 ? ` [Qtd: ${p.quantity}]` : '';
        procString += `• ${p.name}${toothInfo}${qtyInfo}\n`;
      });

      if (proposal.procedures.length > maxProceduresToShow) {
        procString += `• E mais +${proposal.procedures.length - maxProceduresToShow} procedimentos...`;
      }

      requests.push({
        insertText: {
          objectId: proceduresTextId,
          insertionIndex: 0,
          text: procString,
        },
      });
      requests.push({
        updateTextStyle: {
          objectId: proceduresTextId,
          textRange: { type: 'ALL' },
          style: {
            fontSize: { magnitude: 12, unit: 'PT' },
            fontFamily: 'Helvetica',
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.2, green: 0.22, blue: 0.25 },
              },
            },
          },
          fields: 'fontSize,fontFamily,foregroundColor',
        },
      });

      // Coluna da Direita: Card de destaque com Valor Total em Índigo Claro
      const valueCardId = getUniqueId('val_card');
      requests.push({
        createShape: {
          objectId: valueCardId,
          shapeType: 'ROUNDED_RECTANGLE',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 2800000, unit: 'EMU' },
              height: { magnitude: 2200000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 5400000,
              translateY: 1800000,
              unit: 'EMU',
            },
          },
        },
      });
      requests.push({
        updateShapeProperties: {
          objectId: valueCardId,
          shapeProperties: {
            shapeBackgroundFill: {
              solidFill: {
                color: {
                  rgbColor: { red: 0.95, green: 0.95, blue: 0.99 },
                },
              },
            },
            outline: {
              outlineFill: {
                solidFill: {
                  color: {
                    rgbColor: { red: 0.85, green: 0.85, blue: 0.95 },
                  },
                },
              },
              weight: { magnitude: 1.5, unit: 'PT' },
            },
          },
          fields: 'shapeBackgroundFill.solidFill.color,outline.outlineFill.solidFill.color,outline.weight',
        },
      });

      // Texto de Investimento
      const valueTextId = getUniqueId('val_text');
      requests.push({
        createShape: {
          objectId: valueTextId,
          shapeType: 'TEXT_BOX',
          elementProperties: {
            pageId: slideId,
            size: {
              width: { magnitude: 2600000, unit: 'EMU' },
              height: { magnitude: 1800000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 5500000,
              translateY: 2000000,
              unit: 'EMU',
            },
          },
        },
      });

      const formattedValPr = new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      }).format(proposal.totalValue);

      requests.push({
        insertText: {
          objectId: valueTextId,
          insertionIndex: 0,
          text: `INVESTIMENTO ESTIMADO\n\n${formattedValPr}\n\n*Condições facilitadas`,
        },
      });
      requests.push({
        updateTextStyle: {
          objectId: valueTextId,
          textRange: { type: 'ALL' },
          style: {
            fontSize: { magnitude: 11, unit: 'PT' },
            fontFamily: 'Helvetica',
            bold: true,
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.31, green: 0.27, blue: 0.9 },
              },
            },
          },
          fields: 'fontSize,fontFamily,bold,foregroundColor',
        },
      });
      // Deixar o número maior e em destaque
      requests.push({
        updateTextStyle: {
          objectId: valueTextId,
          textRange: {
            startIndex: 'INVESTIMENTO ESTIMADO'.length + 2,
            endIndex: 'INVESTIMENTO ESTIMADO'.length + 2 + formattedValPr.length,
            type: 'FIXED_RANGE',
          },
          style: {
            fontSize: { magnitude: 24, unit: 'PT' },
            bold: true,
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.15, green: 0.12, blue: 0.65 },
              },
            },
          },
          fields: 'fontSize,bold,foregroundColor',
        },
      });
      // Deixar o rodapé menor
      requests.push({
        updateTextStyle: {
          objectId: valueTextId,
          textRange: {
            startIndex: 'INVESTIMENTO ESTIMADO'.length + 2 + formattedValPr.length + 1,
            type: 'FROM_START_INDEX',
          },
          style: {
            fontSize: { magnitude: 9, unit: 'PT' },
            bold: false,
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.5, green: 0.52, blue: 0.58 },
              },
            },
          },
          fields: 'fontSize,bold,foregroundColor',
        },
      });
      // Centralizar texto de investimento
      requests.push({
        updateParagraphStyle: {
          objectId: valueTextId,
          style: { alignment: 'CENTER' },
          fields: 'alignment',
        },
      });
    });


    // 4. Slide final: Tabela comparativa bento-style de todas as propostas!
    if (proposals.length > 0) {
      const compareSlideId = getUniqueId('slide_compare');
      
      requests.push({
        createSlide: {
          objectId: compareSlideId,
          slideLayoutReference: {
            predefinedLayout: 'BLANK',
          },
        },
      });

      // Mudar fundo do slide comparativo
      requests.push({
        updatePageProperties: {
          objectId: compareSlideId,
          pageProperties: {
            pageBackgroundFill: {
              solidFill: {
                color: {
                  rgbColor: { red: 0.97, green: 0.98, blue: 0.99 },
                },
              },
            },
          },
          fields: 'pageBackgroundFill.solidFill.color',
        },
      });

      // Título do Comparativo
      const compareTitleId = getUniqueId('compare_title');
      requests.push({
        createShape: {
          objectId: compareTitleId,
          shapeType: 'TEXT_BOX',
          elementProperties: {
            pageId: compareSlideId,
            size: {
              width: { magnitude: 8144000, unit: 'EMU' },
              height: { magnitude: 500000, unit: 'EMU' },
            },
            transform: {
              scaleX: 1,
              scaleY: 1,
              translateX: 500000,
              translateY: 400000,
              unit: 'EMU',
            },
          },
        },
      });
      requests.push({
        insertText: {
          objectId: compareTitleId,
          insertionIndex: 0,
          text: `Quadro Comparativo de Opções de Tratamento`,
        },
      });
      requests.push({
        updateTextStyle: {
          objectId: compareTitleId,
          textRange: { type: 'ALL' },
          style: {
            fontSize: { magnitude: 20, unit: 'PT' },
            bold: true,
            fontFamily: 'Helvetica',
            foregroundColor: {
              opaqueColor: {
                rgbColor: { red: 0.1, green: 0.1, blue: 0.15 },
              },
            },
          },
          fields: 'fontSize,bold,fontFamily,foregroundColor',
        },
      });

      // Determina as colunas para desenhar de acordo com número de propostas (até 3 colunas)
      const maxCols = Math.min(proposals.length, 3);
      const totalWidthEMU = 8144000;
      const spacingEMU = 200000;
      const cardHeightEMU = 3500000;
      const startYEMU = 1100000;

      // Cálculo de largura por coluna
      const cardWidthEMU = Math.floor((totalWidthEMU - (spacingEMU * (maxCols - 1))) / maxCols);

      for (let i = 0; i < maxCols; i++) {
        const proposal = proposals[i];
        const startXEMU = 500000 + i * (cardWidthEMU + spacingEMU);

        // Criar bento-card para a coluna
        const colCardId = getUniqueId(`col_card_${i}`);
        requests.push({
          createShape: {
            objectId: colCardId,
            shapeType: 'ROUNDED_RECTANGLE',
            elementProperties: {
              pageId: compareSlideId,
              size: {
                width: { magnitude: cardWidthEMU, unit: 'EMU' },
                height: { magnitude: cardHeightEMU, unit: 'EMU' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: startXEMU,
                translateY: startYEMU,
                unit: 'EMU',
              },
            },
          },
        });

        // Cor de destaque se for selecionado/principal ou estilo limpo padrão
        const isFirst = i === 0;
        const bgRed = isFirst ? 0.98 : 1.0;
        const bgGreen = isFirst ? 0.98 : 1.0;
        const bgBlue = isFirst ? 1.0 : 1.0;
        
        requests.push({
          updateShapeProperties: {
            objectId: colCardId,
            shapeProperties: {
              shapeBackgroundFill: {
                solidFill: {
                  color: {
                    rgbColor: { red: bgRed, green: bgGreen, blue: bgBlue },
                  },
                },
              },
              outline: {
                outlineFill: {
                  solidFill: {
                    color: {
                      rgbColor: isFirst ? { red: 0.31, green: 0.27, blue: 0.9 } : { red: 0.88, green: 0.9, blue: 0.93 },
                    },
                  },
                },
                weight: { magnitude: isFirst ? 2 : 1, unit: 'PT' },
              },
            },
            fields: 'shapeBackgroundFill.solidFill.color,outline.outlineFill.solidFill.color,outline.weight',
          },
        });

        // Título da Coluna (Nome da Proposta)
        const colTitleId = getUniqueId(`col_title_${i}`);
        requests.push({
          createShape: {
            objectId: colTitleId,
            shapeType: 'TEXT_BOX',
            elementProperties: {
              pageId: compareSlideId,
              size: {
                width: { magnitude: cardWidthEMU - 200000, unit: 'EMU' },
                height: { magnitude: 400000, unit: 'EMU' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: startXEMU + 100000,
                translateY: startYEMU + 150000,
                unit: 'EMU',
              },
            },
          },
        });
        requests.push({
          insertText: {
            objectId: colTitleId,
            insertionIndex: 0,
            text: proposal.title,
          },
        });
        requests.push({
          updateTextStyle: {
            objectId: colTitleId,
            textRange: { type: 'ALL' },
            style: {
              fontSize: { magnitude: 14, unit: 'PT' },
              bold: true,
              fontFamily: 'Helvetica',
              foregroundColor: {
                opaqueColor: {
                  rgbColor: isFirst ? { red: 0.31, green: 0.27, blue: 0.9 } : { red: 0.1, green: 0.1, blue: 0.15 },
                },
              },
            },
            fields: 'fontSize,bold,fontFamily,foregroundColor',
          },
        });
        requests.push({
          updateParagraphStyle: {
            objectId: colTitleId,
            style: { alignment: 'CENTER' },
            fields: 'alignment',
          },
        });

        // Lista de procedimentos (menor)
        const colProcId = getUniqueId(`col_proc_${i}`);
        requests.push({
          createShape: {
            objectId: colProcId,
            shapeType: 'TEXT_BOX',
            elementProperties: {
              pageId: compareSlideId,
              size: {
                width: { magnitude: cardWidthEMU - 200000, unit: 'EMU' },
                height: { magnitude: 1800000, unit: 'EMU' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: startXEMU + 100000,
                translateY: startYEMU + 650000,
                unit: 'EMU',
              },
            },
          },
        });

        let colProcStr = '';
        proposal.procedures.forEach((p, pIdx) => {
          if (pIdx < 7) {
            colProcStr += `• ${p.name}\n`;
          }
        });
        if (proposal.procedures.length > 7) {
          colProcStr += `• (+ ${proposal.procedures.length - 7} itens)\n`;
        }

        requests.push({
          insertText: {
            objectId: colProcId,
            insertionIndex: 0,
            text: colProcStr || 'Sem procedimentos listados.',
          },
        });
        requests.push({
          updateTextStyle: {
            objectId: colProcId,
            textRange: { type: 'ALL' },
            style: {
              fontSize: { magnitude: 9.5, unit: 'PT' },
              fontFamily: 'Helvetica',
              foregroundColor: {
                opaqueColor: {
                  rgbColor: { red: 0.25, green: 0.27, blue: 0.3 },
                },
              },
            },
            fields: 'fontSize,fontFamily,foregroundColor',
          },
        });

        // Preço destacado na parte inferior da coluna
        const colPriceId = getUniqueId(`col_price_${i}`);
        requests.push({
          createShape: {
            objectId: colPriceId,
            shapeType: 'TEXT_BOX',
            elementProperties: {
              pageId: compareSlideId,
              size: {
                width: { magnitude: cardWidthEMU - 200000, unit: 'EMU' },
                height: { magnitude: 500000, unit: 'EMU' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: startXEMU + 100000,
                translateY: startYEMU + 2800000,
                unit: 'EMU',
              },
            },
          },
        });

        const formattedPrice = new Intl.NumberFormat('pt-BR', {
          style: 'currency',
          currency: 'BRL',
        }).format(proposal.totalValue);

        requests.push({
          insertText: {
            objectId: colPriceId,
            insertionIndex: 0,
            text: formattedPrice,
          },
        });
        requests.push({
          updateTextStyle: {
            objectId: colPriceId,
            textRange: { type: 'ALL' },
            style: {
              fontSize: { magnitude: 18, unit: 'PT' },
              bold: true,
              fontFamily: 'Helvetica',
              foregroundColor: {
                opaqueColor: {
                  rgbColor: { red: 0.15, green: 0.12, blue: 0.65 },
                },
              },
            },
            fields: 'fontSize,bold,fontFamily,foregroundColor',
          },
        });
        requests.push({
          updateParagraphStyle: {
            objectId: colPriceId,
            style: { alignment: 'CENTER' },
            fields: 'alignment',
          },
        });
      }
    }

    // 5. Envia todas as atualizações no lote
    const updateResponse = await fetch(`https://slides.googleapis.com/v1/presentations/${presentationId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests,
      }),
    });

    if (!updateResponse.ok) {
      const errorText = await updateResponse.text();
      throw new Error(`Erro ao estruturar slides da apresentação: ${updateResponse.status} - ${errorText}`);
    }

    return presentationId;
  },
};
