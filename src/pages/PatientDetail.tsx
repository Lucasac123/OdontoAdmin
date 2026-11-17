import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { Patient, Dentist } from '../types';
import { ArrowLeft, User, FileText, FileImage, ClipboardList, Pill, DollarSign, Activity, UserCircle, Ruler } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import { AnamnesisTab } from '../components/patient/AnamnesisTab';
import { OdontogramTab } from '../components/patient/OdontogramTab';
import { PeriogramTab } from '../components/patient/PeriogramTab';
import { PrescriptionTab } from '../components/patient/PrescriptionTab';
import { FilesTab } from '../components/patient/FilesTab';
import { TreatmentPlanTab } from '../components/patient/TreatmentPlanTab';
import { PersonalInfoTab } from '../components/patient/PersonalInfoTab';
import { PaymentsTab } from '../components/patient/PaymentsTab';
import { ClinicalEvolutionTab } from '../components/patient/ClinicalEvolutionTab';
import { ConsentFormsTab } from '../components/patient/ConsentFormsTab';
import { LabJobsTab } from '../components/patient/LabJobsTab';
import { PatientPrintModal } from '../components/patient/PatientPrintModal';
import { PatientClinicalBanner } from '../components/patient/PatientClinicalBanner';
import { FileSignature, Briefcase, Microscope, Printer, Scan, Bot } from 'lucide-react';

export const PatientDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [dentist, setDentist] = useState<Dentist | null>(null);
  const [activeTab, setActiveTab] = useState('personal');
  const [direction, setDirection] = useState(0);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [customDocumentToPrint, setCustomDocumentToPrint] = useState<{title: string, content: string, type: string} | undefined>(undefined);

  useEffect(() => {
    if (!id) return;

    const unsubscribe = onSnapshot(doc(db, 'patients', id), (docSnap) => {
      if (docSnap.exists()) {
        const patientData = { id: docSnap.id, ...docSnap.data() } as Patient;
        setPatient(patientData);
      } else {
        navigate('/patients');
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `patients/${id}`);
    });

    return () => unsubscribe();
  }, [id, navigate]);

  useEffect(() => {
    if (!patient?.responsibleDentistId) {
      setDentist(null);
      return;
    }

    const unsubscribe = onSnapshot(doc(db, 'dentists', patient.responsibleDentistId), (dentistSnap) => {
      if (dentistSnap.exists()) {
        setDentist({ id: dentistSnap.id, ...dentistSnap.data() } as Dentist);
      } else {
        setDentist(null);
      }
    }, (error) => {
      console.error("Error fetching responsible dentist:", error);
    });

    return () => unsubscribe();
  }, [patient?.responsibleDentistId]);

  const tabsRef = React.useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!tabsRef.current) return;
    setIsDragging(false);
    const startX = e.pageX - tabsRef.current.offsetLeft;
    const scrollLeft = tabsRef.current.scrollLeft;
    
    const onMouseMove = (e: MouseEvent) => {
      if (!tabsRef.current) return;
      const x = e.pageX - tabsRef.current.offsetLeft;
      const walk = (x - startX) * 2;
      if (Math.abs(walk) > 10) {
        setIsDragging(true);
      }
      tabsRef.current.scrollLeft = scrollLeft - walk;
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      // Wait a tiny bit to reset dragging to prevent click firing
      setTimeout(() => setIsDragging(false), 50);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    // We let native scroll handle touch, but we need to track it to prevent click if moved
    const startX = e.touches[0].pageX;
    const startY = e.touches[0].pageY;
    
    const onTouchMove = (e: TouchEvent) => {
      const x = e.touches[0].pageX;
      const y = e.touches[0].pageY;
      if (Math.abs(x - startX) > 10 || Math.abs(y - startY) > 10) {
        setIsDragging(true);
      }
    };

    const onTouchEnd = () => {
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      setTimeout(() => setIsDragging(false), 50);
    };

    document.addEventListener('touchmove', onTouchMove);
    document.addEventListener('touchend', onTouchEnd);
  };

  if (!patient) return <div className="p-8 text-center text-zinc-500">Carregando...</div>;

  const tabs = [
    { id: 'personal', label: 'Dados Pessoais', icon: User, component: PersonalInfoTab },
    { id: 'anamnesis', label: 'Anamnese', icon: FileText, component: AnamnesisTab },
    { id: 'evolution', label: 'Evolução Clínica', icon: Activity, component: ClinicalEvolutionTab },
    { id: 'odontogram', label: 'Odontograma', icon: ClipboardList, component: OdontogramTab },
    { id: 'periogram', label: 'Periograma', icon: Ruler, component: PeriogramTab },
    { id: 'prescription', label: 'Receituário', icon: Pill, component: PrescriptionTab },
    { id: 'consent', label: 'Termos (TCLE)', icon: FileSignature, component: ConsentFormsTab },
    { id: 'files', label: 'Arquivos', icon: FileImage, component: FilesTab },
    { id: 'treatment', label: 'Plano de Tratamento', icon: ClipboardList, component: TreatmentPlanTab },
    { id: 'lab', label: 'Laboratório', icon: Microscope, component: LabJobsTab },
    { id: 'payments', label: 'Pagamentos', icon: DollarSign, component: PaymentsTab },
  ];

  const handleTabChange = (tabId: string) => {
    const currentIndex = tabs.findIndex(t => t.id === activeTab);
    const nextIndex = tabs.findIndex(t => t.id === tabId);
    setDirection(nextIndex > currentIndex ? 1 : -1);
    setActiveTab(tabId);
  };

  const ActiveComponent = tabs.find(t => t.id === activeTab)?.component || AnamnesisTab;

  return (
    <motion.div 
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div className="flex items-center gap-4">
        <button 
          onClick={() => navigate('/patients')}
          className="p-2 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 transition-colors"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-text-primary tracking-tight">{patient.name}</h1>
          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 mt-1">
            <p className="text-sm text-text-secondary">
              Cadastrado em {new Date(patient.createdAt).toLocaleDateString()}
            </p>
            <div className="hidden sm:block w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <div className="flex items-center gap-1.5 text-sm text-text-secondary">
              <UserCircle className="w-4 h-4" />
              <span>{dentist ? dentist.name : 'Sem filiação a dentista específico'}</span>
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => navigate(`/ai-assistant?patientId=${patient.id}`)}
            className="flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 px-3.5 py-2 rounded-xl transition-all font-medium text-sm border border-indigo-200 dark:border-indigo-800 shadow-xs cursor-pointer"
            title="Tirar dúvidas e cruzar informações clínicas deste paciente com IA"
          >
            <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span className="hidden sm:inline">Consultar IA</span>
          </button>
          <button
            onClick={() => navigate(`/ai-assistant?mode=image_analysis&patientId=${patient.id}`)}
            className="flex items-center gap-2 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white px-3.5 py-2 rounded-xl transition-all font-medium text-sm shadow-sm hover:shadow active:scale-[0.99] cursor-pointer"
            title="Abrir exame e análise radiográfica deste paciente com IA"
          >
            <Scan className="w-4 h-4" />
            <span className="hidden sm:inline">Análise Radiográfica IA</span>
          </button>
          <button
            onClick={() => setIsPrintModalOpen(true)}
            className="flex items-center gap-2 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-4 py-2 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors font-medium text-sm shadow-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Imprimir Prontuário</span>
          </button>
        </div>
      </div>

      {/* Banner Permanente de Alertas Clínicos e Identificação */}
      <PatientClinicalBanner patient={patient} onNavigateTab={handleTabChange} />

      <div className="bg-surface rounded-2xl shadow-premium border border-zinc-200 dark:border-zinc-800 overflow-hidden text-sm">
        <div className="border-b border-zinc-200 dark:border-zinc-800">
          <div 
            ref={tabsRef}
            onMouseDown={handleMouseDown}
            onTouchStart={handleTouchStart}
            className={`flex overflow-x-auto hide-scrollbar md:justify-start ${isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
          >
            {tabs.map((tab) => (
              <motion.button
                key={tab.id}
                whileHover={{ backgroundColor: 'rgba(0,0,0,0.02)' }}
                whileTap={{ scale: 0.98 }}
                onClick={() => !isDragging && handleTabChange(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 md:px-6 md:py-4 text-sm font-medium whitespace-nowrap transition-colors relative flex-shrink-0 ${
                  activeTab === tab.id 
                    ? 'text-indigo-600 dark:text-indigo-400' 
                    : 'text-text-secondary hover:text-text-primary hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                <tab.icon className="w-4 h-4" />
                {tab.label}
                {activeTab === tab.id && (
                  <motion.div 
                    layoutId="activeTab"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400"
                  />
                )}
              </motion.button>
            ))}
          </div>
        </div>
        
        <div className="p-4 md:p-6 min-h-[400px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, x: direction * 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -direction * 10 }}
              transition={{ duration: 0.15 }}
            >
              <ActiveComponent 
                patient={patient} 
                {...({ onOpenPrintModal: (doc: any) => {
                  setCustomDocumentToPrint(doc);
                  setIsPrintModalOpen(true);
                } } as any)} 
              />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <PatientPrintModal 
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        patient={patient}
        preSelectedTab={activeTab}
        customDocument={customDocumentToPrint}
      />
    </motion.div>
  );
};

export default PatientDetail;
