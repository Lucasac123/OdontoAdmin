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
  socialName?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  healthInsurance?: string;
  healthInsuranceNumber?: string;
  neighborhood?: string;
  asaScore?: 'ASA I' | 'ASA II' | 'ASA III' | 'ASA IV';
  tcleStatus?: 'nao_impresso' | 'nao_assinado' | 'assinado';
  tcleSignedAt?: string;
  tcleSignatureUrl?: string;
  anamnesis?: string; // JSON string
  odontogram?: string; // JSON string
  periogram?: string; // JSON string
  periograms?: string; // JSON string of { id: string; date: string; data: Record<number, ToothData> }[]
  treatmentProposals?: string; // JSON string of TreatmentProposal[]
  treatmentCategories?: string; // JSON string of { name: string; createdAt: string }[]
  marketingOptOut?: boolean;
  marketingOptOutAt?: string;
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
  confirmationStatus?: 'pending' | 'reminded' | 'confirmed';
  reminderSentAt?: string;
  confirmedAt?: string;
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
  dueDate?: string;
  paidAt?: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  category?: string;
  paymentMethod?:
    | 'money'
    | 'card'
    | 'credit_card'
    | 'debit_card'
    | 'pix'
    | 'boleto'
    | 'transfer'
    | 'insurance'
    | 'other';
  percentages?: string; // JSON string
  receiptUrl?: string;
  receiptNumber?: string;
  payerName?: string;
  payerCpf?: string;
  paymentStatus?: 'pago' | 'pendente';
  /** Explicit fiscal classification (module in preparation). Absent = legacy entry, shown as unclassified for review — never classified silently. */
  taxClassification?: 'taxable' | 'non_taxable' | 'deductible' | 'non_deductible';
  /** Linked fiscal document (receipt/invoice) reference, when informed. */
  fiscalDocumentRef?: string;
  responsibleDentistId?: string;
  grossAmount?: number;
  feePercent?: number;
  feeAmount?: number;
  netAmount?: number;
  labCostDeduction?: number;
  installmentNumber?: number;
  totalInstallments?: number;
  installmentGroupId?: string;
  proposalId?: string;
  procedureId?: string;
  labJobId?: string;
  fixedExpenseId?: string;
  commissionSettled?: boolean;
  repasseMode?: CommissionMode;
  repasseMonth?: string;
  repasseFixedAmount?: number;
  createdAt: string;
  updatedAt?: string;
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
  type: 'email' | 'whatsapp' | 'all';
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
  pinned?: boolean;
  completed?: boolean;
  createdAt: string;
  updatedAt?: string;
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
  fixedAmount?: number;
  distributionPercentage?: number;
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
  dosesPerUnit?: number;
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

export type LabJobStatus = 'Planejado' | 'Em Confecção' | 'Em Prova' | 'Recebido' | 'Instalado';

export interface LabJobStatusEvent {
  status: LabJobStatus;
  date: string;
  note?: string;
}

export interface LabJob {
  id: string;
  dentistId: string;
  patientId: string;
  patientName: string;
  patientPhone?: string;
  prosthesisType: string;
  category?: string;
  teeth?: string;
  material?: string;
  shade?: string;
  substrateShade?: string;
  deliveryMethod?: 'fisico' | 'digital';
  trialStage?: string;
  labId?: string;
  labName: string;
  labPhone?: string;
  sendDate: string;
  expectedDate: string;
  receivedDate?: string;
  installedDate?: string;
  status: LabJobStatus;
  statusHistory?: LabJobStatusEvent[];
  cost: number;
  paymentStatus?: 'pendente' | 'pago';
  paidAt?: string;
  dueDate?: string;
  paymentMethod?: Finance['paymentMethod'];
  financeId?: string;
  financeExpenseId?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LabPartner {
  id: string;
  dentistId: string;
  name: string;
  technicianName?: string;
  phone?: string;
  email?: string;
  address?: string;
  defaultTurnaroundDays?: number;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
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
  history?: { date: string; value: number }[];
  createdAt: string;
  updatedAt: string;
}

export interface ProcedureTemplate {
  id: string;
  dentistId: string;
  name: string;
  materials: {
    inventoryItemId: string;
    name: string;
    quantity: number;
    unitCost: number;
    dosesPerUnit?: number;
    packageCost?: number;
  }[];
  durationMinutes: number;
  sessionsCount?: number;
  biosafetyKitId?: string;
  biosafetyCostPerSession?: number;
  labCost?: number;
  commissionPercent?: number;
  taxesPercent: number;
  cardFeePercent: number;
  profitMarginPercent: number;
  difficultyPercent: number;
  finalPrice: number;
  finalPriceWithDifficulty: number;
  chargedPrice?: number;
  createdAt: string;
  updatedAt: string;
}

export type CommissionMode =
  | 'production'
  | 'fixed'
  | 'mixed'
  | 'global_split'
  | 'percentage_split';

export interface SplitCategory {
  id: string;
  name: string;
  percentage: number;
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
  occupancyRate?: number;
  numberOfChairs?: number;
  includeEquipmentDepreciation?: boolean;
  equipmentLifespanYears?: number;
  includeVacationReserve?: boolean;
  defaultBiosafetyKitId?: string;
  defaultBiosafetyCostPerSession?: number;
  assetsValue?: number;
  valuationStartDate?: string;
  valuationMultiple?: number;
  splits?: SplitCategory[];
  commissionMode?: CommissionMode;
  nextReceiptNumber?: number;
  receiptYear?: number;
  updatedAt: string;
}

export type MarketingTemplateCategory =
  | 'birthdays'
  | 'preventive'
  | 'inactive'
  | 'confirmation'
  | 'reschedule'
  | 'postop'
  | 'budget'
  | 'custom';

export type MarketingSegmentFilter =
  | 'birthdays'
  | 'preventive'
  | 'inactive'
  | 'budget'
  | 'cancelled'
  | 'postop';

export interface MarketingMessageTemplate {
  id: string;
  name: string;
  category: MarketingTemplateCategory;
  content: string;
  isSystem?: boolean;
  updatedAt: string;
}

export type MarketingOrigin = 'campaign' | 'studio' | 'automation' | 'organic';

export interface MarketingContactLog {
  id: string;
  patientId: string;
  patientName: string;
  templateId?: string;
  templateName?: string;
  category: MarketingTemplateCategory;
  channel: 'whatsapp' | 'copy';
  messagePreview: string;
  sentAt: string;
  origin?: MarketingOrigin;
  sourceProjectId?: string;
  sourceLabel?: string;
}

export type WhatsAppProviderType = 'meta' | 'evolution' | 'zapi';

export type WhatsAppBotBookingMode =
  | 'auto_schedule'
  | 'pending_confirmation'
  | 'info_only';

export interface WhatsAppDaySchedule {
  enabled: boolean;
  start: string;
  end: string;
  lunchStart?: string;
  lunchEnd?: string;
}

export interface WhatsAppRemindersConfig {
  enabled: boolean;
  hoursBefore: number;
  messageTemplate: string;
  metaTemplateName?: string;
  metaTemplateLanguage?: string;
}

export interface WhatsAppAutomationsConfig {
  birthdaysEnabled: boolean;
  preventiveEnabled: boolean;
  preventiveMonths: 4 | 6 | 12;
  postOpEnabled: boolean;
  rescheduleEnabled: boolean;
  approvalMode: 'review_queue' | 'auto_send';
  lastRunDate?: string;
}

export interface WhatsAppBotConfig {
  enabled: boolean;
  provider: WhatsAppProviderType;
  bookingMode: WhatsAppBotBookingMode;
  defaultDentistId?: string;
  appointmentDurationMinutes: number;
  slotIntervalMinutes: number;
  advanceBookingDays: number;
  timezone: string;
  workingHours: Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', WhatsAppDaySchedule>;
  welcomeMessage: string;
  clinicInfo: string;
  handoffKeywords: string[];
  webhookSecret?: string;
  reminders?: WhatsAppRemindersConfig;
  automations?: WhatsAppAutomationsConfig;
  updatedAt: string;
}

export interface WhatsAppConversationMessage {
  id: string;
  role: 'patient' | 'assistant' | 'human';
  text: string;
  timestamp: string;
  toolUsed?: string;
}

export type WhatsAppConversationStatus =
  | 'ai_active'
  | 'human_handoff'
  | 'scheduled';

export interface WhatsAppConversation {
  id: string;
  dentistId: string;
  phone: string;
  patientId?: string;
  patientName: string;
  status: WhatsAppConversationStatus;
  handoffReason?: string;
  lastAppointmentId?: string;
  lastMessageText: string;
  lastMessageAt: string;
  origin?: MarketingOrigin;
  sourceProjectId?: string;
  sourceLabel?: string;
  messages: WhatsAppConversationMessage[];
  updatedAt: string;
}
