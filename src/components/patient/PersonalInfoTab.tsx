import React, { useState, useEffect, useRef } from 'react';
import { doc, updateDoc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../../firebase';
import { Patient, Dentist } from '../../types';
import { 
  Save, Loader2, User, Mail, Briefcase, CreditCard, MapPin, 
  Phone, Calendar, Users, Stethoscope, MessageCircle, UserCircle, 
  Search, ShieldCheck, HeartHandshake, CheckCircle2, AlertCircle
} from 'lucide-react';
import { useSync } from '../../context/SyncContext';

export const PersonalInfoTab: React.FC<{ patient: Patient }> = ({ patient }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [isSearchingCep, setIsSearchingCep] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);
  const { addSyncTask } = useSync();
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [cpfError, setCpfError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: patient.name || '',
    socialName: patient.socialName || '',
    email: patient.email || '',
    phone: patient.phone || '',
    dob: patient.dob || '',
    profession: patient.profession || '',
    maritalStatus: patient.maritalStatus || '',
    cpf: patient.cpf || '',
    rg: patient.rg || '',
    issuingBody: patient.issuingBody || '',
    legalRepresentative: patient.legalRepresentative || '',
    address: patient.address || '',
    neighborhood: patient.neighborhood || '',
    city: patient.city || '',
    state: patient.state || '',
    zipCode: patient.zipCode || '',
    source: patient.source || '',
    status: patient.status || 'Controlado',
    responsibleDentistId: patient.responsibleDentistId || '',
    sex: patient.sex || '',
    nationality: patient.nationality || 'Brasileira',
    placeOfBirth: patient.placeOfBirth || '',
    emergencyContactName: patient.emergencyContactName || '',
    emergencyContactPhone: patient.emergencyContactPhone || '',
    emergencyContactRelation: patient.emergencyContactRelation || '',
    healthInsurance: patient.healthInsurance || '',
    healthInsuranceNumber: patient.healthInsuranceNumber || '',
    legalRepDetails: patient.legalRepDetails || JSON.stringify({ name: '', relation: '', cpf: '', rg: '', issuingBody: '', maritalStatus: '' }),
    spouseDetails: patient.spouseDetails || JSON.stringify({ name: '', cpf: '', rg: '', issuingBody: '' }),
    referenceDoctor: patient.referenceDoctor || JSON.stringify({ name: '', phone: '' }),
    previousDentist: patient.previousDentist || JSON.stringify({ name: '', date: '' }),
    appointmentPreference: patient.appointmentPreference || JSON.stringify({ date: '', period: '' }),
    marketingOptOut: Boolean(patient.marketingOptOut),
    marketingOptOutAt: patient.marketingOptOutAt || '',
  });

  const [legalRep, setLegalRep] = useState(JSON.parse(patient.legalRepDetails || '{"name":"","relation":"","cpf":"","rg":"","issuingBody":"","maritalStatus":""}'));
  const [spouse, setSpouse] = useState(JSON.parse(patient.spouseDetails || '{"name":"","cpf":"","rg":"","issuingBody":""}'));
  const [refDoctor, setRefDoctor] = useState(JSON.parse(patient.referenceDoctor || '{"name":"","phone":""}'));
  const [prevDentist, setPrevDentist] = useState(JSON.parse(patient.previousDentist || '{"name":"","date":""}'));
  const [apptPref, setApptPref] = useState(JSON.parse(patient.appointmentPreference || '{"date":"","period":""}'));

  const dataRef = useRef({ formData, legalRep, spouse, refDoctor, prevDentist, apptPref });
  const initialDataRef = useRef({ 
    formData: { ...formData }, 
    legalRep: { ...legalRep }, 
    spouse: { ...spouse }, 
    refDoctor: { ...refDoctor }, 
    prevDentist: { ...prevDentist }, 
    apptPref: { ...apptPref } 
  });

  useEffect(() => {
    dataRef.current = { formData, legalRep, spouse, refDoctor, prevDentist, apptPref };
  }, [formData, legalRep, spouse, refDoctor, prevDentist, apptPref]);

  useEffect(() => {
    if (!auth.currentUser) return;

    const qDentists = query(
      collection(db, 'dentists'),
      where('dentistId', '==', auth.currentUser.uid)
    );
    const unsubscribeDentists = onSnapshot(qDentists, (snapshot) => {
      const dentistsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Dentist[];
      setDentists(dentistsData);
    });

    return () => unsubscribeDentists();
  }, []);

  const formatCPF = (value: string) => {
    const digits = value.replace(/\D/g, '');
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})/, '$1-$2')
      .replace(/(-\d{2})\d+?$/, '$1');
  };

  const formatCEP = (value: string) => {
    const digits = value.replace(/\D/g, '');
    return digits.replace(/^(\d{5})(\d)/, '$1-$2').slice(0, 9);
  };

  const formatPhone = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (digits.length <= 10) {
      return digits.replace(/^(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
    }
    return digits.replace(/^(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').slice(0, 15);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    
    let finalValue = value;
    if (name === 'cpf') {
      finalValue = formatCPF(value);
    } else if (name === 'zipCode') {
      finalValue = formatCEP(value);
    } else if (name === 'phone' || name === 'emergencyContactPhone') {
      finalValue = formatPhone(value);
    }

    setFormData(prev => ({ ...prev, [name]: finalValue }));
    
    if (name === 'email' && emailError) {
      setEmailError(null);
    }
    if (name === 'cpf' && cpfError) {
      setCpfError(null);
    }
    if (name === 'zipCode' && cepError) {
      setCepError(null);
    }

    // Auto-search CEP if 8 digits
    if (name === 'zipCode') {
      const cleanCep = value.replace(/\D/g, '');
      if (cleanCep.length === 8) {
        handleSearchCep(cleanCep);
      }
    }
  };

  // ViaCEP integration
  const handleSearchCep = async (cleanCepParam?: string) => {
    const cleanCep = cleanCepParam || formData.zipCode.replace(/\D/g, '');
    if (cleanCep.length !== 8) {
      setCepError('CEP deve conter 8 dígitos.');
      return;
    }

    setIsSearchingCep(true);
    setCepError(null);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
      const data = await res.json();
      if (data.erro) {
        setCepError('CEP não encontrado na base dos Correios.');
      } else {
        setFormData(prev => ({
          ...prev,
          address: data.logradouro ? `${data.logradouro}` : prev.address,
          neighborhood: data.bairro || prev.neighborhood,
          city: data.localidade || prev.city,
          state: data.uf || prev.state
        }));
      }
    } catch {
      setCepError('Erro de conexão ao buscar o CEP.');
    } finally {
      setIsSearchingCep(false);
    }
  };

  const validateEmail = (email: string) => {
    if (!email) return true;
    const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return re.test(email);
  };

  const validateCPF = (cpf: string) => {
    if (!cpf) return true;
    const digits = cpf.replace(/\D/g, '');
    if (digits.length !== 11) return false;
    if (/^(\d)\1{10}$/.test(digits)) return false;
    let sum = 0;
    let remainder;
    for (let i = 1; i <= 9; i++) sum = sum + parseInt(digits.substring(i - 1, i)) * (11 - i);
    remainder = (sum * 10) % 11;
    if ((remainder === 10) || (remainder === 11)) remainder = 0;
    if (remainder !== parseInt(digits.substring(9, 10))) return false;
    sum = 0;
    for (let i = 1; i <= 10; i++) sum = sum + parseInt(digits.substring(i - 1, i)) * (12 - i);
    remainder = (sum * 10) % 11;
    if ((remainder === 10) || (remainder === 11)) remainder = 0;
    if (remainder !== parseInt(digits.substring(10, 11))) return false;
    return true;
  };

  useEffect(() => {
    return () => {
      const hasChanged = 
        JSON.stringify(dataRef.current.formData) !== JSON.stringify(initialDataRef.current.formData) ||
        JSON.stringify(dataRef.current.legalRep) !== JSON.stringify(initialDataRef.current.legalRep) ||
        JSON.stringify(dataRef.current.spouse) !== JSON.stringify(initialDataRef.current.spouse) ||
        JSON.stringify(dataRef.current.refDoctor) !== JSON.stringify(initialDataRef.current.refDoctor) ||
        JSON.stringify(dataRef.current.prevDentist) !== JSON.stringify(initialDataRef.current.prevDentist) ||
        JSON.stringify(dataRef.current.apptPref) !== JSON.stringify(initialDataRef.current.apptPref);

      if (hasChanged) {
        handleSave(true, dataRef.current);
      }
    };
  }, []);

  const handleSave = async (silent = false, customData?: any) => {
    const dataToSave = customData || { formData, legalRep, spouse, refDoctor, prevDentist, apptPref };
    let hasError = false;

    if (!validateEmail(dataToSave.formData.email)) {
      if (!silent) setEmailError('Por favor, insira um e-mail válido.');
      hasError = true;
    }

    if (!validateCPF(dataToSave.formData.cpf)) {
      if (!silent) setCpfError('Por favor, insira um CPF válido no formato 000.000.000-00.');
      hasError = true;
    }

    if (hasError) return;

    if (!silent) setIsSaving(true);
    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      ...dataToSave.formData,
      legalRepDetails: JSON.stringify(dataToSave.legalRep),
      spouseDetails: JSON.stringify(dataToSave.spouse),
      referenceDoctor: JSON.stringify(dataToSave.refDoctor),
      previousDentist: JSON.stringify(dataToSave.prevDentist),
      appointmentPreference: JSON.stringify(dataToSave.apptPref),
      updatedAt: new Date().toISOString()
    }).catch(error => {
      if (!silent) handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    }).finally(() => {
      if (!silent) setIsSaving(false);
    });

    addSyncTask(savePromise);
    initialDataRef.current = {
      formData: { ...dataToSave.formData },
      legalRep: { ...dataToSave.legalRep },
      spouse: { ...dataToSave.spouse },
      refDoctor: { ...dataToSave.refDoctor },
      prevDentist: { ...dataToSave.prevDentist },
      apptPref: { ...dataToSave.apptPref }
    };
  };

  // Completeness calculation
  const essentialFields = [
    { key: 'name', label: 'Nome' },
    { key: 'phone', label: 'Telefone' },
    { key: 'dob', label: 'Data de Nascimento' },
    { key: 'cpf', label: 'CPF' },
    { key: 'address', label: 'Endereço' },
    { key: 'zipCode', label: 'CEP' },
    { key: 'emergencyContactPhone', label: 'Contato de Emergência' }
  ];

  const filledCount = essentialFields.filter(f => Boolean((formData as any)[f.key])).length;
  const completenessPercent = Math.round((filledCount / essentialFields.length) * 100);
  const pendingFields = essentialFields.filter(f => !Boolean((formData as any)[f.key]));

  return (
    <div className="space-y-6">
      {/* Header with Save and Completeness */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-800/40 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-text-primary">Ficha Cadastral e Dados Pessoais</h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">
              {completenessPercent}% Completo
            </span>
          </div>
          {pendingFields.length > 0 ? (
            <p className="text-xs text-text-secondary mt-1">
              Campos essenciais pendentes: <span className="text-amber-600 dark:text-amber-400 font-medium">{pendingFields.map(p => p.label).join(', ')}</span>
            </p>
          ) : (
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Cadastro essencial 100% preenchido
            </p>
          )}
        </div>

        <button
          onClick={() => handleSave(false)}
          disabled={isSaving}
          className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-medium transition-colors shadow-sm disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{isSaving ? 'Salvando...' : 'Salvar Dados'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Section 1: Basic Identity */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-2">
            <User className="w-4 h-4" /> Identificação Básica
          </h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Nome Completo *</label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                required
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Nome Social / Como prefere ser chamado(a)</label>
              <input
                type="text"
                name="socialName"
                value={formData.socialName}
                onChange={handleChange}
                placeholder="Ex: Luc, Mari..."
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Data de Nascimento</label>
                <input
                  type="date"
                  name="dob"
                  value={formData.dob}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Sexo / Gênero</label>
                <select
                  name="sex"
                  value={formData.sex}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                >
                  <option value="">Selecione...</option>
                  <option value="Feminino">Feminino</option>
                  <option value="Masculino">Masculino</option>
                  <option value="Outro">Outro</option>
                  <option value="Prefiro não informar">Prefiro não informar</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Estado Civil</label>
                <select
                  name="maritalStatus"
                  value={formData.maritalStatus}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                >
                  <option value="">Selecione...</option>
                  <option value="Solteiro(a)">Solteiro(a)</option>
                  <option value="Casado(a)">Casado(a)</option>
                  <option value="Divorciado(a)">Divorciado(a)</option>
                  <option value="Viúvo(a)">Viúvo(a)</option>
                  <option value="União Estável">União Estável</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Status na Clínica</label>
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-medium"
                >
                  <option value="Controlado">Controlado</option>
                  <option value="Em Tratamento">Em Tratamento</option>
                  <option value="Inativo">Inativo</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Dentista Responsável</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <UserCircle className="h-4 w-4 text-zinc-400" />
                </div>
                <select
                  name="responsibleDentistId"
                  value={formData.responsibleDentistId}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl pl-9 pr-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                >
                  <option value="">Sem filiação a dentista específico</option>
                  {dentists.map(d => (
                    <option key={d.id} value={d.id}>{d.name} {d.cro ? `(CRO: ${d.cro})` : ''}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Contact & Health Insurance */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-2">
            <Mail className="w-4 h-4" /> Contato & Convênio
          </h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Telefone / WhatsApp *</label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="(00) 00000-0000"
                  className="flex-1 bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
                {formData.phone && (
                  <a
                    href={`https://wa.me/55${formData.phone.replace(/\D/g, '')}?text=Olá%20${encodeURIComponent(formData.name.split(' ')[0])},%20tudo%20bem?`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center px-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl transition-colors"
                    title="Enviar WhatsApp"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">E-mail</label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="paciente@exemplo.com"
                className={`w-full bg-surface border ${emailError ? 'border-red-500 focus:ring-red-500' : 'border-zinc-200 dark:border-zinc-800 focus:ring-indigo-500'} rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 outline-none text-sm`}
              />
              {emailError && <p className="mt-1 text-xs text-red-500">{emailError}</p>}
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Profissão / Ocupação</label>
              <input
                type="text"
                name="profession"
                value={formData.profession}
                onChange={handleChange}
                placeholder="Ex: Engenheiro, Professor..."
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-zinc-100 dark:border-zinc-800">
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Plano / Convênio</label>
                <input
                  type="text"
                  name="healthInsurance"
                  value={formData.healthInsurance}
                  onChange={handleChange}
                  placeholder="Ex: Amil, Unimed, Particular"
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Nº Carteirinha</label>
                <input
                  type="text"
                  name="healthInsuranceNumber"
                  value={formData.healthInsuranceNumber}
                  onChange={handleChange}
                  placeholder="Número do convênio"
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">Origem / Como nos conheceu</label>
              <input
                type="text"
                name="source"
                value={formData.source}
                onChange={handleChange}
                placeholder="Ex: Indicação de amigo, Instagram, Google..."
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Documents & Emergency Contact */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-2">
            <CreditCard className="w-4 h-4" /> Documentos & Emergência
          </h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">CPF</label>
              <input
                type="text"
                name="cpf"
                value={formData.cpf}
                onChange={handleChange}
                placeholder="000.000.000-00"
                maxLength={14}
                className={`w-full bg-surface border ${cpfError ? 'border-red-500 focus:ring-red-500' : 'border-zinc-200 dark:border-zinc-800 focus:ring-indigo-500'} rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 outline-none text-sm`}
              />
              {cpfError && <p className="mt-1 text-xs text-red-500">{cpfError}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">RG</label>
                <input
                  type="text"
                  name="rg"
                  value={formData.rg}
                  onChange={handleChange}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Órgão Emissor</label>
                <input
                  type="text"
                  name="issuingBody"
                  value={formData.issuingBody}
                  onChange={handleChange}
                  placeholder="SSP/SP"
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>
            </div>

            {/* Emergency Contact Block */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              <span className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <HeartHandshake className="w-3.5 h-3.5" /> Contato de Emergência
              </span>

              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">Nome do Contato</label>
                <input
                  type="text"
                  name="emergencyContactName"
                  value={formData.emergencyContactName}
                  onChange={handleChange}
                  placeholder="Ex: Maria (Esposa), Carlos (Pai)..."
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1">Telefone Contato</label>
                  <input
                    type="tel"
                    name="emergencyContactPhone"
                    value={formData.emergencyContactPhone}
                    onChange={handleChange}
                    placeholder="(00) 00000-0000"
                    className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1">Grau de Parentesco</label>
                  <input
                    type="text"
                    name="emergencyContactRelation"
                    value={formData.emergencyContactRelation}
                    onChange={handleChange}
                    placeholder="Ex: Cônjuge, Mãe..."
                    className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 4: Address with Auto-CEP */}
        <div className="md:col-span-2 lg:col-span-3 space-y-4 pt-2 border-t border-zinc-150 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-2">
              <MapPin className="w-4 h-4" /> Endereço Residencial (com Busca Automática de CEP)
            </h3>
            {isSearchingCep && (
              <span className="text-xs text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Buscando nos Correios...
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-text-secondary mb-1">CEP (Busca Automática)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  name="zipCode"
                  value={formData.zipCode}
                  onChange={handleChange}
                  placeholder="00000-000"
                  maxLength={9}
                  className="flex-1 bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                />
                <button
                  type="button"
                  onClick={() => handleSearchCep()}
                  disabled={isSearchingCep}
                  className="px-3 py-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl hover:bg-indigo-100 transition-colors text-xs font-semibold flex items-center gap-1"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Buscar</span>
                </button>
              </div>
              {cepError && <p className="mt-1 text-xs text-rose-500">{cepError}</p>}
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-text-secondary mb-1">Logradouro e Número</label>
              <input
                type="text"
                name="address"
                value={formData.address}
                onChange={handleChange}
                placeholder="Rua, Av., Número, Bloco, Apto"
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div className="md:col-span-1">
              <label className="block text-xs font-medium text-text-secondary mb-1">Bairro</label>
              <input
                type="text"
                name="neighborhood"
                value={formData.neighborhood}
                onChange={handleChange}
                placeholder="Bairro"
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-text-secondary mb-1">Cidade</label>
              <input
                type="text"
                name="city"
                value={formData.city}
                onChange={handleChange}
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-text-secondary mb-1">Estado (UF)</label>
              <input
                type="text"
                name="state"
                value={formData.state}
                onChange={handleChange}
                maxLength={2}
                placeholder="SP"
                className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-sm uppercase"
              />
            </div>
          </div>
        </div>

        {/* Section 5: References & Legal details */}
        <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-zinc-150 dark:border-zinc-800">
          {/* Reference Doctor */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
              <Stethoscope className="w-3.5 h-3.5" /> Médico Assistente de Referência
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Nome do Médico</label>
                <input
                  type="text"
                  value={refDoctor.name}
                  onChange={(e) => setRefDoctor({ ...refDoctor, name: e.target.value })}
                  placeholder="Dr(a). Cardiologista..."
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Telefone do Médico</label>
                <input
                  type="tel"
                  value={refDoctor.phone}
                  onChange={(e) => setRefDoctor({ ...refDoctor, phone: formatPhone(e.target.value) })}
                  placeholder="(00) 0000-0000"
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-xs"
                />
              </div>
            </div>
          </div>

          {/* Appointment Preference */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" /> Preferência de Agendamento
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Melhor Dia</label>
                <select
                  value={apptPref.date}
                  onChange={(e) => setApptPref({ ...apptPref, date: e.target.value })}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-xs"
                >
                  <option value="">Selecione...</option>
                  <option value="Segunda">Segunda-feira</option>
                  <option value="Terça">Terça-feira</option>
                  <option value="Quarta">Quarta-feira</option>
                  <option value="Quinta">Quinta-feira</option>
                  <option value="Sexta">Sexta-feira</option>
                  <option value="Sábado">Sábado</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Melhor Período</label>
                <select
                  value={apptPref.period}
                  onChange={(e) => setApptPref({ ...apptPref, period: e.target.value })}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none text-xs"
                >
                  <option value="">Selecione...</option>
                  <option value="Manhã">Manhã</option>
                  <option value="Tarde">Tarde</option>
                  <option value="Noite">Noite</option>
                </select>
              </div>
            </div>
          </div>

          {/* LGPD Communication Preference */}
          <div className="md:col-span-2 pt-3 border-t border-zinc-150 dark:border-zinc-800">
            <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5 mb-3">
              <ShieldCheck className="w-3.5 h-3.5" /> Comunicação e Privacidade (LGPD)
            </h3>
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-surface border border-zinc-200 dark:border-zinc-800 cursor-pointer hover:border-indigo-400 transition-colors">
              <input
                type="checkbox"
                checked={!formData.marketingOptOut}
                onChange={(e) => {
                  const optOut = !e.target.checked;
                  setFormData((prev) => ({
                    ...prev,
                    marketingOptOut: optOut,
                    marketingOptOutAt: optOut ? new Date().toISOString() : '',
                  }));
                }}
                className="mt-0.5 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
              />
              <div>
                <span className="text-sm font-semibold text-text-primary block">
                  Aceita receber mensagens de relacionamento e lembretes (WhatsApp)
                </span>
                <span className="text-xs text-text-secondary block mt-0.5">
                  Quando desmarcado, o paciente é ocultado das campanhas de Marketing e Relacionamento em conformidade com a LGPD.
                </span>
              </div>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
