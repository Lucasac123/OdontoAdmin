# Plano de Implementação: Reformulação Completa da Ficha do Paciente, Protocolos Clínicos e Impressão A4 Real

## 1. Visão Geral e Objetivos do Projeto

A ficha do paciente da plataforma OdontoCloud é o coração da rotina clínica. Atualmente, o fluxo apresenta fragmentação entre as abas, preenchimento manual repetitivo de dados cadastrais, ausência de busca rápida de protocolos clínicos e termos pré-formatados, e um sistema de impressão que não oferece visualização em folha A4 real nem controle preciso de vias.

Este projeto irá estruturar:
1. **Banner Permanente de Alertas Clínicos e Identificação**: Visível em todas as abas no topo da ficha com status sistêmico, alergias críticas e autopreenchimento contextual sincronizado em tempo real.
2. **Reestruturação e Eliminação de Redundâncias Aba por Aba**:
   - **Dados Pessoais**: Enriquecimento com contatos de emergência, convênio, nome social e preenchimento de endereço automático via CEP.
   - **Anamnese Estruturada**: Classificação sistêmica, cálculo automático da escala ASA (I a IV), alertas de interações anestésicas e histórico de revisão.
   - **Odontograma & Periograma Integrados**: Procedimentos planejados geram itens automáticos no Plano de Tratamento e Termos de Consentimento específicos dos dentes.
   - **Plano de Tratamento & Evolução Clínica**: Modelos rápidos de evolução (SOAP), vinculação financeira direta e histórico com assinatura.
   - **Receituário Inteligente com Biblioteca de Protocolos**: Catálogo completo com busca instantânea por especialidade (Cirurgia, Endodontia, Periodontia, Odontopediatria, etc.), calculadora de doses e tubetes anestésicos, e controle automático de 2 vias.
   - **Termos de Consentimento (TCLE) & Documentos**: Catálogo de termos específicos por procedimento, preenchimento de variáveis com dados da ficha e assinatura digital/física.
3. **Novo Motor de Pré-visualização e Impressão A4 Real**:
   - Preview fiel em folha A4 (210 x 297 mm) com margens milimétricas e paginação real ("Página 1 de X").
   - Seletor flexível de vias: 1ª via (Paciente), 2ª via (Farmácia / Retenção), Ambas em folhas separadas ou 2 vias na mesma página A4.
   - Layout gráfico refinado, tipografia elegante e timbrado customizável da clínica e do dentista.

---

## 2. Arquitetura e Estrutura de Componentes

### 2.1. Novo Banner Permanente de Alertas Clínicos
- **Arquivo**: `src/components/patient/PatientClinicalBanner.tsx`
- **Inserção**: No topo de `src/pages/PatientDetail.tsx`, logo abaixo do título e visível permanentemente antes das abas.
- **Informações em Destaque**:
  - Alertas Críticos (Badge vermelho pulsante): Alergias medicamentosas (Penicilina, Dipirona, AINEs, Látex), cardiopatias de alto risco, uso de anticoagulantes, gravidez/lactação.
  - Alertas de Atenção (Badge amarelo/âmbar): Hipertensão, Diabetes, Asma, Tabagismo.
  - Indicador de Classificação de Risco Cirúrgico ASA (ASA I: Normal, ASA II: Doença sistêmica leve, ASA III: Doença sistêmica grave, ASA IV: Ameaça à vida).
  - Ação rápida: Botão "Editar Alertas" que abre drawer/modal imediato para ajustar dados da anamnese sem sair da aba atual.

### 2.2. Otimização de Cada Aba da Ficha

| Aba | O que será eliminado (Redundâncias) | O que será adicionado / Otimizado | Integração com o resto do App |
|---|---|---|---|
| **Dados Pessoais** (`PersonalInfoTab.tsx`) | Remoção de campos médicos genéricos duplicados com a Anamnese. | Busca de CEP instantânea (ViaCEP), contato de emergência (Nome, Parentesco, Telefone), nome social, plano/convênio e número da carteirinha, indicador de completude cadastral (%). | Atualiza o paciente no Firestore e reflete imediatamente no cabeçalho e timbrado de documentos. |
| **Anamnese** (`AnamnesisTab.tsx`) | Caixas de texto soltas e perguntas desorganizadas. | Organização por blocos sistêmicos (Cardiovascular, Alergias, Medicações Contínuas, Hematologia, Hábitos). Cálculo automático do escore ASA. Tagging de alertas que alimentam o banner superior. | Gera alertas que bloqueiam/avisam sobre anestésicos ou medicamentos contraindicados nas prescrições. |
| **Odontograma & Periograma** (`OdontogramTab.tsx` / `PeriogramTab.tsx`) | Digitação manual de tratamentos sem vínculo com o orçamento. | Sincronização em 1 clique: selecionar dentes e procedimentos gera rascunho de Plano de Tratamento e Termo de Consentimento. Indicação visual no dente caso haja bolsa periodontal profunda (>4mm). | Alimenta `TreatmentPlanTab` e `ConsentFormsTab` com dentes e procedimentos mapeados. |
| **Plano de Tratamento** (`TreatmentPlanTab.tsx`) | Falta de status claro de aprovação e parcelamento. | Linha do tempo de etapas (Planejado, Aprovado, Em Execução, Concluído). Geração imediata de cobranças em `finances`. | Vincula itens finalizados diretamente à evolução clínica e recibos de pagamento. |
| **Evolução Clínica** (`ClinicalEvolutionTab.tsx`) | Textos soltos sem padronização técnica. | Roteiro estruturado SOAP (Subjetivo, Objetivo, Avaliação, Plano) + atalhos rápidos de procedimentos ("Exodontia sem intercorrências", "Profilaxia e raspagem", etc.). | Vinculação com o dentista executor e status do plano de tratamento. |
| **Receituário** (`PrescriptionTab.tsx`) | Digitação manual demorada de posologias e medicamentos. | **Biblioteca de Protocolos Clínicos com busca instantânea por Especialidade**: Analgésicos, AINEs, Corticoides, Antibióticos, Profilaxia de Endocardite, Urgências, Odontopediatria. Calculadora de dosagem pediátrica e tubetes anestésicos. Detecção automática de receita em 2 vias. | Histórico de receitas salvas do paciente com reemissão rápida. |
| **Termos de Consentimento (TCLE)** (`ConsentFormsTab.tsx`) | Templates estáticos genéricos com placeholders não substituídos. | Biblioteca completa de TCLEs específicos por procedimento: Implante, Cirurgia de Terceiros Molares, Endodontia, Ortodontia, Clareamento, Harmonização, Anestesia. Preenchimento automático de dados, dentes e riscos. Assinatura touch/caneta digital. | Arquiva termo assinado na aba Arquivos (`FilesTab`) e libera marcação de consentimento. |
| **Laboratório, Arquivos & Pagamentos** | Visualização fragmentada. | Histórico centralizado com status de entregas de prótese, anexos radiográficos e extrato financeiro. | Integração total com módulo financeiro e agenda. |

---

## 3. Biblioteca Completa de Protocolos Clínicos & TCLEs

### 3.1. Catálogo Clínico de Prescrições (`src/data/clinicalProtocols.ts`)
Será criado um catálogo especializado e estruturado com busca rápida por:
1. **Profilaxia Antibiótica para Prevenção de Endocardite Infecciosa** (Diretriz AHA/SBC):
   - Não alérgicos a penicilinas: Amoxicilina 2g via oral 1h antes do procedimento (Crianças: 50mg/kg).
   - Alérgicos a penicilinas: Azitromicina 500mg (Crianças: 15mg/kg) ou Cefalexina 2g.
2. **Cirurgia Oral Menor / Exodontias (Inclusos e Molares)**:
   - Pré-operatório: Dexametasona 4mg a 8mg dose única 1h antes.
   - Pós-operatório: Analgesia combinada (Dipirona 1g ou Paracetamol 750mg + Ibuprofeno 600mg ou Nimesulida 100mg) + Bochecho com Clorexidina 0,12%.
   - Casos com infecção ativa: Amoxicilina + Clavulanato 875/125mg ou Clindamicina 300mg.
3. **Endodontia (Pulpites e Abscessos Agudos)**:
   - Controle de dor inflamatória pulpar, abcessos periapicais com disseminação sistêmica.
4. **Periodontia**:
   - Tratamento adjuvante para periodontite agressiva/severa (Amoxicilina 500mg + Metronidazol 400mg).
5. **Odontopediatria**:
   - Doses ajustadas automaticamente por faixa de peso corporal (kg).
6. **Suporte a Medicamentos de Controle Especial / 2 Vias**:
   - Identificação automática com tarja "Controle Especial (2 Vias Obrigatórias)" para opioides (Tramadol, Codeína) e ansiolíticos (Midazolam, Diazepam).

### 3.2. Catálogo de Termos de Consentimento Livre e Esclarecido (TCLE)
Modelos jurídicos odontológicos completos com substituição de variáveis (`[Nome]`, `[CPF]`, `[Procedimento]`, `[Dentes]`, `[Riscos]`, `[Recomendações]`):
- TCLE Cirurgia de Terceiros Molares (Inclusos/Impactados - riscos de parestesia do nervo lingual/alveolar inferior).
- TCLE Implantes Dentários e Enxertos Ósseos.
- TCLE Tratamento Endodôntico (Canal).
- TCLE Ortodontia e Alinhadores.
- TCLE Prótese Dentária e Reabilitação Oral.
- TCLE Clareamento Dental (Sensibilidade e resultados biológicos).
- TCLE Harmonização Orofacial (Toxina Botulínica e Preenchedores).
- TCLE Autorização de Imagem e Documentação Radiográfica.

---

## 4. Sistema de Pré-Visualização e Impressão A4 Real

### 4.1. Componente `src/components/patient/PatientPrintModal.tsx` Reformulado
- **Preview em Folha A4 Real (WYSIWYG)**:
  - Canvas que simula a folha A4 com proporção exata `aspect-[210/297]`, fundo branco papel, sombra de documento e réguas discretas de margem.
  - Zoom interativo (75%, 100%, Ajustar à tela) e troca de páginas (ex: "Página 1 de 2").
  - Quebra de página controlada no CSS (`page-break-after: always;` e `break-inside: avoid;`).
- **Seletor de Vias Dinâmico**:
  - `1ª Via - Paciente`: Via original destinada ao paciente.
  - `2ª Via - Farmácia / Retenção`: Via com carimbo regulamentar para arquivamento ou retenção pela farmácia.
  - `2 Vias (Páginas Separadas)`: Imprime as duas vias em folhas completas sequenciais.
  - `2 Vias na Mesma Folha (A4 Meio a Meio)`: Formato compacto popular em consultórios, dividindo a folha A4 em duas metades com picote visual para economia de papel.
- **Configurações Rápidas de Impressão**:
  - Opção de incluir/ocultar timbrado/logo da clínica (útil para quem já usa receituário pré-impresso).
  - Opção de exibir ou ocultar linhas de assinatura (Dentista com CRO e/ou Paciente).
  - Data atual personalizável.
  - Botão de exportação direta para **PDF** ou acionamento nativo de impressão do navegador (`window.print()`).

---

## 5. Fases de Execução

### Fase 1: Banner de Alertas Clínicos & Autopreenchimento Cruzado
- Criar `src/components/patient/PatientClinicalBanner.tsx`.
- Integrar no cabeçalho de `PatientDetail.tsx`.
- Conectar a leitura das variáveis de saúde da Anamnese e Dados Pessoais com sincronização em tempo real.

### Fase 2: Otimização e Limpeza das Abas da Ficha
- Atualizar `PersonalInfoTab.tsx` com consulta de CEP automática (ViaCEP), contato de emergência e convênio.
- Atualizar `AnamnesisTab.tsx` com estratificação por sistemas, cálculo da escala ASA e tags de alerta.
- Conectar `OdontogramTab.tsx` e `PeriogramTab.tsx` para permitir transferir procedimentos e dentes direto para o Plano de Tratamento e Termos.
- Padronizar `ClinicalEvolutionTab.tsx` com modelos SOAP rápidos.

### Fase 3: Biblioteca de Protocolos Clínicos e Termos com Busca Rápida
- Criar `src/data/clinicalProtocols.ts` e `src/data/consentTemplates.ts`.
- Criar modal de busca e inserção rápida com filtro por especialidade e busca instantânea em `PrescriptionTab.tsx` e `ConsentFormsTab.tsx`.
- Incluir calculadoras de posologia por peso e tubetes anestésicos diretamente acessíveis no painel lateral de prescrição.

### Fase 4: Motor de Impressão em Folha A4 Real com Paginação e Vias
- Modernizar `PatientPrintModal.tsx` e `PatientPrintView.tsx`.
- Implementar folha A4 visual real com paginação e layout gráfico profissional.
- Implementar o seletor de vias (1 via, 2 vias separadas, 2 vias na mesma folha).
- Validar layout para impressão e exportação limpa sem elementos de interface gráfica (no-print).

### Fase 5: Testes de Validação, Linting e Compilação
- Garantir 0 erros de TypeScript e Lint.
- Compilar o aplicativo via `compile_applet`.
- Validar em múltiplos tamanhos de tela (desktop, tablet e mobile).

---

## 6. Critérios de Sucesso e Aceitação
- Banner clínico permanente visível e funcional em qualquer aba do paciente.
- Preenchimento rápido sem redigitação de informações já cadastradas.
- Busca instantânea de protocolos clínicos por especialidade com dosagem automática na prescrição.
- Pré-visualização em folha A4 realista e impressão perfeita em 1 ou 2 vias.
- Construção 100% limpa sem quebra de funcionalidades pré-existentes.
