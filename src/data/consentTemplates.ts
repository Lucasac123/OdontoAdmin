export interface ConsentTemplate {
  id: string;
  category: string;
  title: string;
  shortDesc: string;
  generateText: (patientName: string, cpf: string, rg: string, dentistName: string, clinicName: string, teeth?: string) => string;
}

const formatDentistTitle = (
  dentistName: string,
  fallback = 'Cirurgião-Dentista Responsável'
): string => {
  const trimmed = (dentistName || '').trim();
  if (!trimmed) return `Dr(a). ${fallback}`;
  const clean = trimmed.replace(/^dr(?:\(a\)|a)?\.?\s+/i, '').trim();
  return `Dr(a). ${clean || fallback}`;
};

export const CONSENT_TEMPLATES: ConsentTemplate[] = [
  {
    id: 'tcle-geral',
    category: 'Geral',
    title: 'TCLE - Tratamento Odontológico Geral',
    shortDesc: 'Termo padrão para anamnese, diagnóstico e plano de tratamento clínico geral.',
    generateText: (patientName, cpf, rg, dentistName, clinicName) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO (TCLE) - TRATAMENTO ODONTOLÓGICO

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, declaro que autorizo o(a) ${formatDentistTitle(dentistName)} e a equipe da clínica ${clinicName || 'responsável pelo atendimento'} a realizarem os procedimentos diagnósticos e terapêuticos constantes em meu Plano de Tratamento.

DECLARAÇÕES DO PACIENTE:
1. Recebi explicações claras e compreensíveis sobre o diagnóstico de minha saúde bucal, as opções de tratamento disponíveis, prognósticos, riscos e benefícios de cada conduta.
2. Fui informado(a) que a Odontologia é uma ciência que visa a saúde e reabilitação, sujeita a variações biológicas individuais, não podendo o profissional garantir resultados estéticos e funcionais sem minha estrita colaboração nos cuidados diários.
3. Comprometo-me a seguir as orientações profissionais sobre higienização bucal, uso de medicações prescritas, e a comparecer com assiduidade às consultas agendadas e sessões de manutenção preventiva.
4. Confirmo que todas as informações prestadas por mim na Anamnese Médica (alergias, medicações em uso contínuo, doenças pré-existentes, gravidez, hábitos) são verdadeiras e completas.
5. Autorizo a realização de anestesia local com anestésicos devidamente indicados pelo profissional para meu controle de dor e conforto.

Declaro que tive tempo hábil para sanar quaisquer dúvidas antes de assinar este termo.`
  },

  {
    id: 'tcle-cirurgia-sisos',
    category: 'Cirurgia',
    title: 'TCLE - Exodontia de Terceiros Molares (Sisos Inclusos/Impactados)',
    shortDesc: 'Termo cirúrgico detalhando riscos de osteotomia, odontosecção e parestesia nervosa.',
    generateText: (patientName, cpf, rg, dentistName, clinicName, teeth) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - EXODONTIA DE TERCEIROS MOLARES

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo o(a) ${formatDentistTitle(dentistName)} a realizar o procedimento cirúrgico de remoção dos dentes terceiros molares ("sisos"): ${teeth || '[Especificar elementos: ex: 18, 28, 38, 48]'}.

INFORMAÇÕES E ESCLARECIMENTOS ESPECÍFICOS SOBRE O PROCEDIMENTO:
1. NATUREZA DA CIRURGIA: Fui esclarecido(a) de que a extração poderá requerer incisão gengival, remoção de tecido ósseo alveolar (osteotomia), divisão do elemento dental (odontosecção) e sutura cirúrgica sob anestesia local.
2. RISCOS INERENTES E COMPLICAÇÕES POTENCIAIS:
   a) Dor, edema (inchaço facial) e hematomas (manchas roxas), normais no processo inflamatório reparacional;
   b) Trismo (dificuldade temporária para abertura da boca);
   c) Parestesia ou disestesia (perda temporária ou raramente permanente de sensibilidade táctil no lábio inferior, queixo ou metade da língua), decorrente da proximidade anatômica das raízes com os nervos Alveolar Inferior e Lingual;
   d) Comunicação buco-sinusal nos dentes superiores devido à proximidade com o Seio Maxilar;
   e) Alveolite (inflamação óssea dolorosa caso o coágulo seja deslocado por bochechos ou fumo precoce);
   f) Fratura radicular de ápices muito curvos ou anquilosados, podendo o cirurgião optar por sepultamento caso a remoção traga riscos nervosos maiores.
3. ORIENTAÇÕES PÓS-OPERATÓRIAS:
   Recebi instruções por escrito sobre: repouso físico por 48-72h, alimentação líquida/pastosa fria, aplicação de gelo nas primeiras 24 horas, não fumar, não cuspir e tomar pontualmente os medicamentos prescritos.

Compreendi todas as explicações e autorizo a execução do procedimento cirúrgico.`
  },

  {
    id: 'tcle-implante',
    category: 'Implantodontia',
    title: 'TCLE - Implantes Osseointegráveis e Enxertos Ósseos',
    shortDesc: 'Termo para instalação cirúrgica de implantes de titânio, biomateriais e cicatrização.',
    generateText: (patientName, cpf, rg, dentistName, clinicName, teeth) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - IMPLANTES DENTÁRIOS E BIOMATERIAIS

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo o(a) ${formatDentistTitle(dentistName)} a realizar a instalação cirúrgica de implantes dentários e, se necessário, procedimentos regenerativos (enxerto ósseo e membranas biológicas) na(s) região(ões): ${teeth || '[Região / Elementos planejados]'}.

ESCLARECIMENTOS IMPORTANTES:
1. OSSEOINTEGRAÇÃO: Os implantes necessitam de um período de cicatrização biológica (osseointegração de 2 a 6 meses, a depender da densidade óssea e estabilidade primária) antes da colocação das próteses definitivas.
2. ÍNDICE DE SUCESSO E FATORES DE RISCO: A literatura aponta índices de sucesso superiores a 95%, todavia, a não-integração do implante pode ocorrer por fatores biológicos do organismo, infecções precoces, fumo (tabagismo prejudica a vascularização e integração), diabetes não compensado, osteoporose ou bruxismo não controlado.
3. SEGUNDO TEMPO CIRÚRGICO: Salvo casos de carga imediata planejada, será necessária uma reabertura cirúrgica menor para colocação de cicatrizadores protéticos antes das moldagens.
4. MANUTENÇÃO PERI-IMPLANTAR: Comprometo-me a realizar visitas semestrais para profilaxia e controle radiográfico, ciente de que a falta de higiene pode causar Mucosite e Peri-implantite, levando à perda do implante.`
  },

  {
    id: 'tcle-endodontia',
    category: 'Endodontia',
    title: 'TCLE - Tratamento e Retratamento Endodôntico (Canal)',
    shortDesc: 'Termo informando etapas de instrumentação, obturação e necessidade de restauração pós-canal.',
    generateText: (patientName, cpf, rg, dentistName, clinicName, teeth) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - TRATAMENTO DE CANAL (ENDODONTIA)

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo o(a) ${formatDentistTitle(dentistName)} a realizar o tratamento / retratamento endodôntico no(s) dente(s): ${teeth || '[Especificar elemento(s)]'}.

ESCLARECIMENTOS CLÍNICOS:
1. OBJETIVO DO TRATAMENTO: Visa a desinfecção, modelagem e obturação tridimensional do sistema de canais radiculares para eliminação de infecção e preservação do dente na arcada.
2. POSSÍVEIS INTERCORRÊNCIAS: Fui informado(a) de que canais atrésicos, curvos ou calcificados podem apresentar dificuldades técnicas como fratura instrumental de limas, perfurações radiculares acidentais ou extravasamento de cimento obturador.
3. SINTOMATOLOGIA PÓS-OPERATÓRIA: Pode ocorrer sensibilidade ou dor leve a moderada na mastigação durante as primeiras 48 a 72 horas, sendo controlada por medicação analgésica e anti-inflamatória prescrita.
4. RESTAURAÇÃO DEFINITIVA: Estou CIENTE de que o dente tratado endodonticamente necessita obrigatoriamente de RESTAURAÇÃO DEFINITIVA ou COROA PROTÉTICA em prazo curto, pois o curativo provisório não impede infiltração bacteriana e o dente despolpado torna-se mais frágil a fraturas ósseas/radiculares irreparáveis.`
  },

  {
    id: 'tcle-clareamento',
    category: 'Dentística',
    title: 'TCLE - Clareamento Dental (Consultório e Caseiro)',
    shortDesc: 'Termo informando sobre sensibilidade dental transitória, dieta e limitações de restaurações.',
    generateText: (patientName, cpf, rg, dentistName, clinicName) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - CLAREAMENTO DENTAL

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, concordo em realizar o clareamento dental sob supervisão profissional.

ORIENTAÇÕES E LIMITAÇÕES BIOLÓGICAS:
1. SENSIBILIDADE DENTINÁRIA: É frequente e esperada uma sensibilidade térmica passageira durante o tratamento, que cessa após o término das aplicações.
2. RESTAURAÇÕES E PRÓTESES EXISTENTES: Fui alertado(a) de que os agentes clareadores (Peróxido de Hidrogênio / Carbamida) NÃO clareiam resinas, cerâmicas ou coroas protéticas. Eventuais restaurações estéticas deverão ser trocadas após 14 dias do término do clareamento para harmonização da cor.
3. RESTRIÇÕES DE DIETA: Recomenda-se moderação no consumo de alimentos e bebidas com corantes intensos (café, vinho tinto, refrigerantes escuros, açaí, molho de tomate) e tabaco durante o tratamento para não comprometer a eficácia do resultado.
4. RESPOSTA BIOLÓGICA INDIVIDUAL: O grau de clareamento depende da estrutura genética do esmalte e da causa do escurecimento, não havendo garantia de um tom pré-determinado de branco absoluto.`
  },

  {
    id: 'tcle-ortodontia',
    category: 'Ortodontia',
    title: 'TCLE - Tratamento Ortodôntico (Aparelho Fixo / Alinhadores)',
    shortDesc: 'Termo descrevendo prazos estimados, cooperação no uso de elásticos/alinhadores e contenção.',
    generateText: (patientName, cpf, rg, dentistName, clinicName) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - TRATAMENTO ORTODÔNTICO

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo o início do meu tratamento ortodôntico.

DECLARO ESTAR CIENTE DE QUE:
1. O tempo de tratamento informado é uma estimativa, dependendo da resposta biológica individual e da minha estrita cooperação (uso de elásticos, uso correto dos alinhadores e assiduidade às manutenções).
2. Cuidados com a higiene bucal devem ser redobrados para prevenir o aparecimento de manchas brancas desmineralizantes (cáries incipientes) e gengivite.
3. Quebra frequente de peças ou atraso no uso dos aparelhos atrasa a conclusão do tratamento.
4. FASE DE CONTENÇÃO: Ao final do tratamento ativo, é INDISPENSÁVEL o uso de contenções ortodônticas (fixas e móveis) para estabilização dos dentes em sua nova posição. A não utilização das contenções poderá acarretar recidiva (movimentação indesejada dos dentes).`
  },

  {
    id: 'tcle-harmonizacao',
    category: 'Harmonização',
    title: 'TCLE - Harmonização Orofacial (Toxina Botulínica e Preenchedores)',
    shortDesc: 'Termo detalhando aplicação de toxina botulínica e ácido hialurônico para fins funcionais e estéticos.',
    generateText: (patientName, cpf, rg, dentistName, clinicName) => `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO - HARMONIZAÇÃO OROFACIAL (HOF)

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo a realização de procedimentos de Harmonização Orofacial com Toxina Botulínica e/ou Preenchedor de Ácido Hialurônico.

ESCLARECIMENTOS SOBRE O PROCEDIMENTO:
1. DURABILIDADE: Os efeitos da toxina botulínica iniciam-se em 48-72h, com pico em 15 dias e duração média de 3 a 5 meses. Preenchedores reabsorvíveis de ácido hialurônico têm duração de 8 a 18 meses a depender da área e metabolismo individual.
2. REAÇÕES ADVERSAS POSSÍVEIS: Podem ocorrer pequenos hematomas (equimoses) nos pontos de punção, edema local, assimetrias leves corrigíveis na consulta de revisão (15 a 21 dias), cefaleia leve e sensação de peso temporário.
3. CUIDADOS PÓS-APLICAÇÃO: Não massagear a região tratada nas primeiras 24 horas, não realizar atividade física vigorosa no mesmo dia, não abaixar a cabeça bruscamente por 4 horas após toxina, e usar protetor solar.`
  },

  {
    id: 'tcle-uso-imagem',
    category: 'Imagem & Marketing',
    title: 'Autorização de Uso de Imagem e Documentação Odontológica',
    shortDesc: 'Termo autorizando registro fotográfico para prontuário, publicações científicas ou redes sociais.',
    generateText: (patientName, cpf, rg, dentistName, clinicName) => `AUTORIZAÇÃO DE USO DE IMAGEM E DADOS CLÍNICOS

Eu, ${patientName}, portador(a) do CPF nº ${cpf || '_________________'} e RG nº ${rg || '_________________'}, autorizo o(a) ${formatDentistTitle(dentistName, 'Cirurgião-Dentista')} e a clínica ${clinicName || 'responsável pelo atendimento'} a capturarem e utilizarem registros fotográficos, radiografias e filmagens de minha face e cavidade bucal realizadas durante meu acompanhamento odontológico.

FINALIDADES AUTORIZADAS:
[ X ] Prontuário odontológico e documentação técnico-científica legal;
[ X ] Apresentação em congressos, conferências e publicações acadêmicas;
[ X ] Divulgação institucional e informativa em mídias sociais e website da clínica (vedada exposição que fira minha honra ou intimidade de modo pejorativo).

A presente autorização é concedida a título gratuito, em conformidade com as diretrizes éticas do Conselho Federal de Odontologia (CFO) e a Lei Geral de Proteção de Dados (LGPD - Lei 13.709/2018).`
  }
];
