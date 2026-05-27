export interface Patient {
  id: string;
  dentistId: string;
  responsibleDentistId?: string;
  name: string;
  dob?: string;
  phone?: string;
  email?: string;
  profession?: string;
  maritalStatus?: string;
  cpf?: string;
  rg?: string;
  issuingBody?: string;
  sex?: string;
  nationality?: string;
  placeOfBirth?: string;
  legalRepresentative?: string;
  legalRepDetails?: string; // JSON string
  spouseDetails?: string; // JSON string
  referenceDoctor?: string; // JSON string
  mainComplaint?: string; // JSON string
  allergies?: string;
  previousDentist?: string; // JSON string
  appointmentPreference?: string; // JSON string
  address?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  source?: string;
  status?: 'Controlado' | 'Inativo' | 'Em Tratamento';
  tcleStatus?: 'nao_impresso' | 'nao_assinado' | 'assinado';
  tcleSignedAt?: string;
  tcleSignatureUrl?: string;
  anamnesis?: string; // JSON string
  odontogram?: string; // JSON string
  periogram?: string; // JSON string
  periograms?: string; // JSON string of { id: string; date: string; data: Record<number, ToothData> }[]
  treatmentProposals?: string; // JSON string of TreatmentProposal[]
  treatmentCategories?: string; // JSON string of { name: string; createdAt: string }[]
  createdAt: string;
  updatedAt?: string;
}

export interface TreatmentProcedure {
  id: string;
  name: string;
  tooth?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  status: 'realizado' | 'não_realizado';
  executionDate?: string;
  paymentStatus: 'pago' | 'pendente';
  templateId?: string;
}

export interface TreatmentProposal {
  id: string;
  title: string;
  procedures: TreatmentProcedure[];
  totalValue: number;
  status: 'proposed' | 'selected' | 'rejected';
  createdAt: string;
  category?: string;
}

export interface Appointment {
  id: string;
  dentistId: string; // Tenant/Owner ID
  responsibleDentistId: string; // The dentist performing the appointment
  patientId: string;
  patientName?: string;
  date: string;
  duration?: number;
  notes?: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  googleCalendarLink?: string;
  googleCalendarEventId?: string;
  createdAt: string;
}

export interface DocumentTemplate {
  id: string;
  dentistId: string;
  title: string;
  type: 'prescription' | 'certificate' | 'attendance' | 'referral' | 'postop' | 'tcle' | 'image-release' | 'laudo' | 'exame';
  content: string;
  createdAt: string;
}

export interface Finance {
  id: string;
  dentistId: string;
  patientId?: string; // Optional, only for patient-related income
  date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  paymentMethod?: 'money' | 'card' | 'pix' | 'transfer' | 'other';
  percentages?: string; // JSON string
  receiptUrl?: string;
  paymentStatus?: 'pago' | 'pendente';
  createdAt: string;
}

export interface FileRecord {
  id: string;
  dentistId: string;
  patientId: string;
  name: string;
  url: string;
  type: 'extraoral' | 'intraoral' | 'xray' | 'tomography' | 'consent' | 'audio' | 'other';
  uploadedAt: string;
  expiresAt?: string;
  isLink?: boolean;
}

export interface NotificationSettings {
  id?: string;
  dentistId: string;
  enabled: boolean;
  type: 'sms' | 'email' | 'whatsapp' | 'both' | 'all';
  hoursBefore: number | '';
  messageTemplate: string;
  senderEmail?: string;
  senderName?: string;
  updatedAt: string;
}

export interface QuickNote {
  id: string;
  dentistId: string;
  content: string;
  createdAt: string;
}

export interface TrashItem {
  id: string;
  dentistId: string;
  originalCollection: string;
  originalId: string;
  data: any;
  displayName?: string;
  deletedAt: string;
}

export interface Dentist {
  id: string;
  dentistId: string; // The owner/tenant ID
  name: string;
  cro?: string;
  specialty?: string;
  phone?: string;
  email?: string;
  commissionPercentage?: number;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  dentistId: string;
  name: string;
  brand?: string;
  reference?: string;
  quantity: number;
  minQuantity: number;
  unit: string;
  price?: number;
  category: string;
  kitId?: string;
  notes?: string;
  /** Se true, o item NÃO é subtraído do estoque ao realizar um procedimento (ex: instrumental) */
  isReusable?: boolean;
  implantSpec?: {
    manufacturer?: string;
    diameter?: string;
    length?: string;
    platform?: string;
    connection?: string;
  };
  resinSpec?: {
    shade?: string;
    opacity?: string;
    system?: string;
    colorSystem?: string;
  };
  endoSpec?: {
    fileType?: string;       // 'manual' | 'reciprocating' | 'rotary'
    fileSystem?: string;     // 'ProTaper Gold', 'WaveOne Gold', 'K-File', etc.
    caliber?: string;        // '15', '20', '25', etc.
    length?: string;         // '21mm', '25mm', '31mm'
    taper?: string;          // '2%', '4%', '6%', 'Variable'
    manufacturer?: string;
  };
  surgicalSpec?: {
    sutureType?: string;     // 'Nylon', 'Catgut', 'Vicryl', 'Seda'
    sutureSize?: string;     // '3-0', '4-0', '5-0'
    anestheticType?: string; // 'Mepivacaína', 'Lidocaína', etc.
    anestheticConc?: string; // '2%', '3%'
  };
  perioSpec?: {
    materialType?: string;   // 'Membrana', 'Enxerto ósseo', 'Barreira'
    graftOrigin?: string;    // 'Xenógeno', 'Alógeno', 'Sintético'
  };
  prostheticsSpec?: {
    type?: string;           // 'Provisório', 'Definitivo', 'Faceta', etc.
    material?: string;       // 'Zircônia', 'Emax', 'Metalocerâmica', etc.
    cementType?: string;
  };
  updatedAt: string;
}

export interface InventoryKit {
  id: string;
  dentistId: string;
  name: string;
  icon: string;
  color: string;
  description?: string;
  createdAt: string;
}

export interface LabJob {
  id: string;
  dentistId: string;
  patientId: string;
  patientName: string;
  prosthesisType: string;
  labName: string;
  labPhone?: string;
  sendDate: string;
  expectedDate: string;
  status: 'Planejado' | 'Em Confecção' | 'Recebido' | 'Instalado';
  cost: number;
  notes?: string;
  createdAt: string;
}

export interface CRMDeal {
  id: string;
  dentistId: string;
  patientId: string;
  patientName: string;
  title: string;
  value: number;
  status: 'negotiation' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface FixedExpense {
  id: string;
  dentistId: string;
  name: string;
  costType?: 'fixed' | 'variable';
  minValue: number;
  maxValue: number;
  periodicity: 'monthly' | 'yearly' | 'weekly' | 'one-time';
  createdAt: string;
  updatedAt: string;
}

export interface ProcedureTemplate {
  id: string;
  dentistId: string;
  name: string;
  materials: { inventoryItemId: string; name: string; quantity: number; unitCost: number }[];
  durationMinutes: number;
  taxesPercent: number;
  cardFeePercent: number;
  profitMarginPercent: number;
  difficultyPercent: number;
  finalPrice: number;
  finalPriceWithDifficulty: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicSettings {
  id?: string;
  dentistId: string;
  clinicName?: string;
  type: 'clinica' | 'consultorio';
  address?: string;
  cro?: string;
  epao?: string; // only if clinical
  responsibleTechnician?: string; // only if clinical
  workHoursPerDay: number;
  workDaysPerWeek: number;
  assetsValue?: number;
  updatedAt: string;
}
