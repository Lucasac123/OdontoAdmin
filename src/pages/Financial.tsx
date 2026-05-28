import React, { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, addDoc, deleteDoc, doc, updateDoc, getDocs } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../firebase';
import { Finance } from '../types';
import { Plus, Trash2, DollarSign, TrendingUp, TrendingDown, PieChart, Edit2, Check, X, BarChart as BarChartIcon, User, Camera, Loader2, FileText, AlertTriangle, Building, Zap, Calendar, CheckCircle2, XCircle, Printer } from 'lucide-react';
import { AddFinanceForm } from '../components/patient/AddFinanceForm';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Patient, Dentist } from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { motion } from 'motion/react';
import { generateContent } from '../services/gemini';
import { useSync } from '../context/SyncContext';

interface SplitCategory {
  id: string;
  name: string;
  percentage: number;
}

export const Financial: React.FC = () => {
  const [finances, setFinances] = useState<Finance[]>([]);
  const [patients, setPatients] = useState<Record<string, { name: string, cpf?: string }>>({});
  const [isAdding, setIsAdding] = useState(false);
  const [newFinance, setNewFinance] = useState({
    description: '',
    amount: '',
    type: 'income' as 'income' | 'expense',
    date: new Date().toISOString().split('T')[0],
    patientId: '',
    paymentMethod: 'pix' as Finance['paymentMethod']
  });
  const [financeToDelete, setFinanceToDelete] = useState<Finance | null>(null);
  const [isSavingFinance, setIsSavingFinance] = useState(false);

  // Dynamic percentage splits
  const [splits, setSplits] = useState<SplitCategory[]>([
    { id: '1', name: 'Dentista', percentage: 50 },
    { id: '2', name: 'Clínica', percentage: 30 },
    { id: '3', name: 'Laboratório', percentage: 20 }
  ]);
  const [isAddingSplit, setIsAddingSplit] = useState(false);
  const [newSplit, setNewSplit] = useState({ name: '', percentage: '' as number | '' });
  const [editingSplitId, setEditingSplitId] = useState<string | null>(null);
  const [editSplitData, setEditSplitData] = useState({ name: '', percentage: '' as number | '' });

  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().substring(0, 7));
  const [valuationMode, setValuationMode] = useState<'monthly' | 'yearly'>('monthly');
  const { addSyncTask } = useSync();

  const [isScanning, setIsScanning] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleScanInvoice = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Data = (reader.result as string).split(',')[1];
        
        const response = await generateContent('gemini-2.5-flash', [
          {
            inlineData: {
              data: base64Data,
              mimeType: file.type
            }
          },
          {
            text: "Analise esta nota fiscal ou recibo. Extraia a descrição do item ou serviço, o valor total numérico, o tipo (income para receita/venda, expense para despesa/compra) e a data no formato YYYY-MM-DD. Retorne apenas o JSON."
          }
        ], {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              description: { type: "STRING", description: "Descrição curta do que foi pago ou recebido" },
              amount: { type: "NUMBER", description: "Valor total da nota" },
              type: { type: "STRING", description: "income ou expense" },
              date: { type: "STRING", description: "Data no formato YYYY-MM-DD" }
            },
            required: ["description", "amount", "type", "date"]
          }
        });

        // Use the .text property directly
        const text = response.text;
        if (text) {
          const data = JSON.parse(text);
          setNewFinance(prev => ({
            ...prev,
            description: data.description || '',
            amount: data.amount ? data.amount.toString() : '',
            type: (data.type === 'income' || data.type === 'expense') ? data.type : 'expense',
            date: data.date || new Date().toISOString().split('T')[0]
          }));
          setIsAdding(true);
        }
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error("Erro ao analisar nota fiscal:", error);
      alert("Não foi possível analisar a nota fiscal. Tente novamente.");
    } finally {
      setIsScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const [inventoryValue, setInventoryValue] = useState(0);
  const [inventoryAssetsValue, setInventoryAssetsValue] = useState(0);
  const [assetsValue, setAssetsValue] = useState(0);
  const [valuationStartDate, setValuationStartDate] = useState<string | null>(null);
  const [isEditingAssets, setIsEditingAssets] = useState(false);
  const [isEditingValuationDate, setIsEditingValuationDate] = useState(false);
  const [tempAssetsValue, setTempAssetsValue] = useState('');
  const [tempValuationDate, setTempValuationDate] = useState('');
  const [dentists, setDentists] = useState<Dentist[]>([]);

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'finances'),
      where('dentistId', '==', auth.currentUser.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Finance));
      data.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setFinances(data);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'finances'));

    // Fetch patients for mapping
    const patientsQuery = query(collection(db, 'patients'), where('dentistId', '==', auth.currentUser.uid));
    const unsubscribePatients = onSnapshot(patientsQuery, (snapshot) => {
      const map: Record<string, { name: string, cpf?: string }> = {};
      snapshot.docs.forEach(doc => {
        const data = doc.data();
        map[doc.id] = { name: data.name, cpf: data.cpf };
      });
      setPatients(map);
    });

    // Fetch inventory value
    const invQuery = query(collection(db, 'inventory'), where('dentistId', '==', auth.currentUser.uid));
    const unsubscribeInv = onSnapshot(invQuery, (snapshot) => {
      let consumo = 0;
      let patrimonio = 0;
      snapshot.docs.forEach(doc => {
        const item = doc.data();
        if (item.quantity && item.price) {
          // Robust comparison: normalize unicode and check case-insensitively
          // to handle any encoding differences in stored data
          const cat = (item.category || '').normalize('NFC').trim();
          const isPatrimonio = cat === 'Patrimônio' || 
                               cat.toLowerCase().includes('patrim') ||
                               cat === 'Patrimonio'; // without accent fallback
          if (isPatrimonio) {
            patrimonio += item.quantity * item.price;
          } else {
            consumo += item.quantity * item.price;
          }
        }
      });
      setInventoryValue(consumo);
      setInventoryAssetsValue(patrimonio);
    });

    // Fetch assets value
    const settingsQuery = query(collection(db, 'clinicSettings'), where('dentistId', '==', auth.currentUser.uid));
    const unsubscribeSettings = onSnapshot(settingsQuery, (snapshot) => {
      if (!snapshot.empty) {
        const data = snapshot.docs[0].data();
        setAssetsValue(data.assetsValue || 0);
        setValuationStartDate(data.valuationStartDate || null);
      }
    });

    // Fetch dentists
    const dentistsQuery = query(collection(db, 'dentists'), where('dentistId', '==', auth.currentUser.uid));
    const unsubscribeDentists = onSnapshot(dentistsQuery, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Dentist));
      // Sort alphabetically
      setDentists(docs.sort((a, b) => a.name.localeCompare(b.name)));
    });

    return () => {
      unsubscribe();
      unsubscribePatients();
      unsubscribeInv();
      unsubscribeSettings();
      unsubscribeDentists();
    };
  }, []);

  const handleSaveAssets = () => {
    if (!auth.currentUser) return;
    const val = parseFloat(tempAssetsValue);
    if (isNaN(val)) return;

    const settingsQuery = query(collection(db, 'clinicSettings'), where('dentistId', '==', auth.currentUser.uid));
    
    const savePromise = getDocs(settingsQuery).then(async (snapshot) => {
      if (snapshot.empty) {
        await addDoc(collection(db, 'clinicSettings'), {
          dentistId: auth.currentUser!.uid,
          assetsValue: val,
          workHoursPerDay: 8,
          workDaysPerWeek: 5,
          updatedAt: new Date().toISOString()
        });
      } else {
        await updateDoc(doc(db, 'clinicSettings', snapshot.docs[0].id), {
          assetsValue: val,
          updatedAt: new Date().toISOString()
        });
      }
    }).catch(error => {
      console.error("Error saving assets:", error);
    });

    addSyncTask(savePromise);
    setIsEditingAssets(false);
  };

  const handleSaveValuationDate = () => {
    if (!auth.currentUser) return;
    
    const settingsQuery = query(collection(db, 'clinicSettings'), where('dentistId', '==', auth.currentUser.uid));
    
    const savePromise = getDocs(settingsQuery).then(async (snapshot) => {
      if (snapshot.empty) {
        await addDoc(collection(db, 'clinicSettings'), {
          dentistId: auth.currentUser!.uid,
          valuationStartDate: tempValuationDate,
          updatedAt: new Date().toISOString()
        });
      } else {
        await updateDoc(doc(db, 'clinicSettings', snapshot.docs[0].id), {
          valuationStartDate: tempValuationDate,
          updatedAt: new Date().toISOString()
        });
      }
    }).catch(error => {
      console.error("Error saving valuation start date:", error);
    });

    addSyncTask(savePromise);
    setIsEditingValuationDate(false);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !newFinance.description || !newFinance.amount) return;

    const savePromise = addDoc(collection(db, 'finances'), {
      dentistId: auth.currentUser.uid,
      patientId: newFinance.type === 'income' ? (newFinance.patientId || null) : null,
      description: newFinance.description,
      amount: parseFloat(newFinance.amount),
      type: newFinance.type,
      paymentMethod: newFinance.type === 'income' ? newFinance.paymentMethod : null,
      date: new Date(newFinance.date).toISOString(),
      percentages: newFinance.type === 'income' ? JSON.stringify(splits) : null,
      createdAt: new Date().toISOString()
    }).catch(error => {
      handleFirestoreError(error, OperationType.CREATE, 'finances');
    });

    addSyncTask(savePromise);
    setIsAdding(false);
    setNewFinance({ 
      description: '', 
      amount: '', 
      type: 'income', 
      date: new Date().toISOString().split('T')[0],
      patientId: '',
      paymentMethod: 'pix'
    });
  };

  const togglePaymentStatus = async (finance: Finance) => {
    if (!auth.currentUser) return;
    try {
      const newStatus = finance.paymentStatus === 'pendente' ? 'pago' : 'pendente';
      const updatePromise = updateDoc(doc(db, 'finances', finance.id), { paymentStatus: newStatus })
        .catch(error => handleFirestoreError(error, OperationType.UPDATE, `finances/${finance.id}`));
      addSyncTask(updatePromise);
    } catch (error) {
      console.error("Erro ao atualizar status:", error);
    }
  };

  const handleDelete = async (finance: Finance) => {
    setFinanceToDelete(finance);
  };

  const confirmDelete = () => {
    if (!financeToDelete) return;
    
    const deletePromise = moveToTrash('finances', financeToDelete.id, financeToDelete).catch(error => {
      console.error("Erro ao excluir lançamento:", error);
      handleFirestoreError(error, OperationType.DELETE, `finances/${financeToDelete.id}`);
    });
    
    addSyncTask(deletePromise);
    setFinanceToDelete(null);
  };

  const handlePrintTaxReceipt = (finance: Finance) => {
    const patientName = finance.patientId && patients[finance.patientId] ? patients[finance.patientId].name : 'Paciente não identificado';
    const patientCpf = finance.patientId && patients[finance.patientId] && patients[finance.patientId].cpf ? patients[finance.patientId].cpf : '___________________';
    const amount = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(finance.amount);
    const date = new Date(finance.date).toLocaleDateString('pt-BR');
    const dentistName = auth.currentUser?.displayName || 'Cirurgião-Dentista';
    
    const receiptContent = `
      <div style="font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 40px; border: 1px solid #ccc;">
        <h1 style="text-align: center; color: #333; margin-bottom: 30px; text-transform: uppercase;">Recibo para Fins de Imposto de Renda</h1>
        
        <div style="margin-bottom: 40px;">
          <p style="font-size: 18px; line-height: 1.8; text-align: justify;">
            Recebi de <strong>${patientName}</strong>, inscrito(a) no CPF sob o nº <strong>${patientCpf}</strong>, 
            a importância de <strong>${amount}</strong>, 
            referente a prestação de serviços odontológicos (${finance.description}).
          </p>
        </div>

        <div style="margin-bottom: 60px;">
          <p style="font-size: 16px;">Para maior clareza, firmo o presente recibo.</p>
        </div>

        <div style="text-align: right;">
          <p style="font-size: 16px; margin-bottom: 60px;">Data: ${date}</p>
          <div style="border-top: 1px solid #000; width: 350px; margin-left: auto; padding-top: 10px; text-align: center;">
            <p style="margin: 0; font-weight: bold;">${dentistName}</p>
            <p style="margin: 5px 0 0 0; font-size: 14px;">CPF/CNPJ: ______________</p>
            <p style="margin: 5px 0 0 0; font-size: 14px;">CRO: ______________</p>
          </div>
        </div>
      </div>
    `;

    const iframe = document.createElement('iframe');

    iframe.style.position = 'absolute';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {

      doc.open();
      doc.write(`
        <html>
          <head>
            <title>Recibo IR - ${patientName}</title>
            <style>
              body { font-family: sans-serif; padding: 40px; }
            </style>
          </head>
          <body>
            ${receiptContent}
          </body>
        </html>
      `);
      doc.close();
      
      // Wait for content to load before printing
      setTimeout(() => {

        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        
        // Cleanup
        setTimeout(() => {

          document.body.removeChild(iframe);
        }, 2000); // Increased cleanup timeout
      }, 1000); // Increased print timeout
    } else {
      console.error('Could not access iframe document');
    }
  };

  const handlePrintTaxReport = () => {
    const dentistName = auth.currentUser?.displayName || 'Cirurgião-Dentista';
    const monthYearParts = selectedMonth.split('-');
    const dateObj = new Date(parseInt(monthYearParts[0]), parseInt(monthYearParts[1]) - 1, 1);
    const periodLabel = dateObj.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const capitalizedPeriodLabel = periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1);

    const incomes = financesInMonth.filter(f => f.type === 'income');
    const expenses = financesInMonth.filter(f => f.type === 'expense');

    const totalIncomeValue = incomes.reduce((acc, curr) => acc + curr.amount, 0);
    const totalExpenseValue = expenses.reduce((acc, curr) => acc + curr.amount, 0);
    const netIncomeValue = totalIncomeValue - totalExpenseValue;

    const formattedTotalIncome = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalIncomeValue);
    const formattedTotalExpense = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalExpenseValue);
    const formattedNetIncome = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(netIncomeValue);

    const receiptsRows = incomes.map(finance => {
      const patientName = finance.patientId && patients[finance.patientId] ? patients[finance.patientId].name : 'Paciente não identificado';
      const patientCpf = finance.patientId && patients[finance.patientId] && patients[finance.patientId].cpf ? patients[finance.patientId].cpf : 'Não cadastrado';
      const amountStr = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(finance.amount);
      const dateStr = new Date(finance.date).toLocaleDateString('pt-BR');
      return `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px;">${dateStr}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px;"><strong>${patientName}</strong></td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px;">${patientCpf}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px; color: #71717a;">${finance.description || 'Consulta Odontológica'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px; text-align: right; font-weight: bold; color: #10b981;">+ ${amountStr}</td>
        </tr>
      `;
    }).join('');

    const expensesRows = expenses.map(finance => {
      const amountStr = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(finance.amount);
      const dateStr = new Date(finance.date).toLocaleDateString('pt-BR');
      return `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px;">${dateStr}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px;"><strong>${finance.description}</strong></td>
          <td style="padding: 10px; border-bottom: 1px solid #e4e4e7; font-size: 13px; text-align: right; font-weight: bold; color: #ef4444;">- ${amountStr}</td>
        </tr>
      `;
    }).join('');

    const receiptsTableHTML = incomes.length > 0 ? `
      <h3 style="color: #1f2937; border-bottom: 2px solid #10b981; padding-bottom: 8px; margin-top: 30px; margin-bottom: 15px; font-size: 16px; text-transform: uppercase; letter-spacing: 0.5px;">Receitas Tributáveis (Carnê-Leão)</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 40px;">
        <thead>
          <tr style="background-color: #f4f4f5; text-align: left;">
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">Data</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">Paciente</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">CPF</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">Descrição</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a; text-align: right;">Valor</th>
          </tr>
        </thead>
        <tbody>
          ${receiptsRows}
        </tbody>
      </table>
    ` : `
      <div style="padding: 20px; background-color: #f9fafb; border: 1px dashed #e5e7eb; border-radius: 8px; text-align: center; margin-bottom: 30px; color: #6b7280; font-size: 14px;">
        Nenhuma receita tributável registrada para este período.
      </div>
    `;

    const expensesTableHTML = expenses.length > 0 ? `
      <h3 style="color: #1f2937; border-bottom: 2px solid #ef4444; padding-bottom: 8px; margin-top: 30px; margin-bottom: 15px; font-size: 16px; text-transform: uppercase; letter-spacing: 0.5px;">Despesa Operacional Dedutível (Livro Caixa)</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 40px;">
        <thead>
          <tr style="background-color: #f4f4f5; text-align: left;">
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">Data</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a;">Descrição da Despesa</th>
            <th style="padding: 12px 10px; border-bottom: 2px solid #e4e4e7; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #71717a; text-align: right;">Valor</th>
          </tr>
        </thead>
        <tbody>
          ${expensesRows}
        </tbody>
      </table>
    ` : `
      <div style="padding: 20px; background-color: #f9fafb; border: 1px dashed #e5e7eb; border-radius: 8px; text-align: center; margin-bottom: 30px; color: #6b7280; font-size: 14px;">
        Nenhuma despesa dedutível registrada para este período.
      </div>
    `;

    const reportContent = `
      <div style="font-family: Arial, sans-serif; max-width: 900px; margin: 0 auto; color: #1f2937; padding: 20px 10px;">
        <!-- Header -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #4f46e5; padding-bottom: 20px; margin-bottom: 30px;">
          <div>
            <h1 style="margin: 0; font-size: 24px; color: #4f46e5; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;">Relatório de Imposto de Renda</h1>
            <p style="margin: 5px 0 0 0; font-size: 14px; color: #4b5563; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px;">Livro Caixa & Carnê-Leão Odontológico</p>
          </div>
          <div style="text-align: right;">
            <p style="margin: 0; font-size: 14px; font-weight: bold; color: #4b5563;">Período de Referência</p>
            <p style="margin: 3px 0 0 0; font-size: 18px; font-weight: 900; color: #111827;">${capitalizedPeriodLabel}</p>
          </div>
        </div>

        <!-- Professional info -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 15px 20px; margin-bottom: 35px; display: flex; justify-content: space-between;">
          <div>
            <p style="margin: 0 0 5px 0; font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: bold; letter-spacing: 0.5px;">Profissional Solicitante</p>
            <p style="margin: 0; font-size: 16px; font-weight: bold; color: #1e293b;">${dentistName}</p>
          </div>
          <div style="text-align: right;">
            <p style="margin: 0 0 5px 0; font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: bold; letter-spacing: 0.5px;">Data de Emissão</p>
            <p style="margin: 0; font-size: 14px; font-weight: bold; color: #1e293b;">${new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
        </div>

        <!-- Financial Summary Dashboard -->
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; margin-bottom: 40px;">
          <!-- Card Total Receitas -->
          <div style="background-color: #ecfdf5; border: 1px solid #10b981; border-radius: 16px; padding: 20px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
            <p style="margin: 0 0 8px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #047857; letter-spacing: 1px;">(+) Total Receitas (Carnê-Leão)</p>
            <p style="margin: 0; font-size: 24px; font-weight: 900; color: #065f46;">${formattedTotalIncome}</p>
          </div>

          <!-- Card Total Despesas -->
          <div style="background-color: #fef2f2; border: 1px solid #f87171; border-radius: 16px; padding: 20px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
            <p style="margin: 0 0 8px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #b91c1c; letter-spacing: 1px;">(-) Deduções (Livro Caixa)</p>
            <p style="margin: 0; font-size: 24px; font-weight: 900; color: #991b1b;">${formattedTotalExpense}</p>
          </div>

          <!-- Card Saldo Liquido -->
          <div style="background-color: #f5f3ff; border: 1px solid #8b5cf6; border-radius: 16px; padding: 20px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
            <p style="margin: 0 0 8px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; color: #6d28d9; letter-spacing: 1px;">Rendimento Líquido Estimado</p>
            <p style="margin: 0; font-size: 24px; font-weight: 900; color: #5b21b6;">${formattedNetIncome}</p>
          </div>
        </div>

        <!-- Note/Instruction Box -->
        <div style="background-color: #fffbeb; border: 1px solid #fef3c7; border-left: 5px solid #d97706; border-radius: 8px; padding: 15px; margin-bottom: 35px; font-size: 12px; color: #92400e; line-height: 1.5; text-align: justify;">
          <strong>AVISO DE APOIO À DECLARAÇÃO:</strong> Este documento consolida os dados de receitas de pacientes (contendo nome e CPF correspondentes) e as despesas operacionais da clínica cadastradas no sistema. Ele serve como memória de cálculo e facilitador para o preenchimento do aplicativo <strong>Carnê-Leão Web</strong> da Receita Federal do Brasil do ano-calendário correspondente, sendo imprescindível a conferência dos documentos fiscais comprobatórios (recibos e notas fiscais) arquivados.
        </div>

        <!-- Tables Section -->
        ${receiptsTableHTML}
        
        ${expensesTableHTML}

        <!-- Footer stamp and signature -->
        <div style="margin-top: 60px; border-top: 1px solid #e4e4e7; padding-top: 30px; display: flex; justify-content: space-between; align-items: center;">
          <p style="margin: 0; font-size: 11px; color: #a1a1aa;">Gerado eletronicamente por OdontoAdmin</p>
          <div style="width: 250px; text-align: center;">
            <div style="border-top: 1px solid #71717a; margin-bottom: 5px; width: 100%;"></div>
            <p style="margin: 0; font-size: 12px; font-weight: bold; color: #3f3f46;">${dentistName}</p>
            <p style="margin: 2px 0 0 0; font-size: 10px; color: #71717a; text-transform: uppercase;">Cirurgião-Dentista Responsável</p>
          </div>
        </div>
      </div>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'absolute';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`
        <html>
          <head>
            <title>Relatório IRPF - ${capitalizedPeriodLabel} - ${dentistName}</title>
            <style>
              body { font-family: Arial, sans-serif; margin: 0; padding: 20px; background-color: #ffffff; }
              @media print {
                body { padding: 0; }
                @page { margin: 1.5cm; }
              }
            </style>
          </head>
          <body>
            ${reportContent}
          </body>
        </html>
      `);
      doc.close();

      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(iframe);
        }, 2000);
      }, 1000);
    } else {
      console.error('Não foi possível acessar o iframe para impressão');
    }
  };

  const financesInMonth = finances.filter(f => f.date.substring(0, 7) === selectedMonth);

  const totalIncome = financesInMonth.filter(f => f.type === 'income').reduce((acc, curr) => acc + curr.amount, 0);
  const totalExpense = financesInMonth.filter(f => f.type === 'expense').reduce((acc, curr) => acc + curr.amount, 0);
  const balance = totalIncome - totalExpense;

  const filteredFinances = financesInMonth.filter(f => {
    if (filter === 'all') return true;
    return f.type === filter;
  });

  const totalPercentage = splits.reduce((acc, curr) => acc + curr.percentage, 0);
  const totalDentistPercentage = dentists.reduce((acc, curr) => acc + (curr.commissionPercentage || 0), 0);

  const dentistSplit = splits.find(s => s.name.toLowerCase().includes('dentista') || s.name.toLowerCase().includes('dentistas') || s.id === '1');
  const amountForDentists = dentistSplit ? (totalIncome * dentistSplit.percentage) / 100 : totalIncome;

  // Process data for the chart
  const chartData = React.useMemo(() => {
    const months: { [key: string]: { name: string; income: number; expense: number } } = {};
    const last6Months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(`${selectedMonth}-01T12:00:00Z`);
      d.setMonth(d.getMonth() - i);
      return d.toISOString().substring(0, 7); // YYYY-MM
    }).reverse();

    last6Months.forEach(m => {
      const [year, month] = m.split('-');
      const monthName = new Date(parseInt(year), parseInt(month) - 1).toLocaleDateString('pt-BR', { month: 'short' });
      months[m] = { name: monthName, income: 0, expense: 0 };
    });

    finances.forEach(f => {
      const monthKey = f.date.substring(0, 7);
      if (months[monthKey]) {
        if (f.type === 'income') months[monthKey].income += f.amount;
        else months[monthKey].expense += f.amount;
      }
    });

    return Object.values(months);
  }, [finances, selectedMonth]);

  const handleAddSplit = () => {
    if (newSplit.name && newSplit.percentage !== '' && newSplit.percentage >= 0) {
      setSplits([...splits, { 
        id: Date.now().toString(), 
        name: newSplit.name, 
        percentage: Number(newSplit.percentage) 
      }]);
      setIsAddingSplit(false);
      setNewSplit({ name: '', percentage: 0 });
    }
  };

  const handleDeleteSplit = (id: string) => {
    setSplits(splits.filter(s => s.id !== id));
  };

  const startEditSplit = (split: SplitCategory) => {
    setEditingSplitId(split.id);
    setEditSplitData({ name: split.name, percentage: split.percentage });
  };

  const adjustTo100 = (id: string) => {
    const currentTotal = splits.reduce((acc, curr) => acc + curr.percentage, 0);
    const diff = 100 - currentTotal;
    setSplits(splits.map(s => s.id === id ? { ...s, percentage: Math.max(0, s.percentage + diff) } : s));
  };
  
  const handleAdjustDentistPercentage = async (id: string, newPercentage: number) => {
    setDentists(prev => prev.map(d => d.id === id ? { ...d, commissionPercentage: newPercentage } : d));
    const dentistRef = doc(db, 'dentists', id);
    // Don't await in UI loop to avoid lag, let it sync in bg
    addSyncTask(updateDoc(dentistRef, { commissionPercentage: newPercentage }).catch(console.error));
  };

  const adjustDentistTo100 = (id: string) => {
    const currentTotal = dentists.reduce((acc, curr) => acc + (curr.commissionPercentage || 0), 0);
    const targetDentist = dentists.find(d => d.id === id);
    if (targetDentist) {
      const diff = 100 - currentTotal;
      const newPercentage = Math.max(0, (targetDentist.commissionPercentage || 0) + diff);
      handleAdjustDentistPercentage(id, newPercentage);
    }
  };

  const saveEditSplit = () => {
    if (editingSplitId && editSplitData.name && editSplitData.percentage !== '' && editSplitData.percentage >= 0) {
      setSplits(splits.map(s => s.id === editingSplitId ? { 
        ...s, 
        name: editSplitData.name, 
        percentage: Number(editSplitData.percentage) 
      } : s));
      setEditingSplitId(null);
    }
  };

  const totalAllTimeIncome = finances.filter(f => f.type === 'income').reduce((acc, curr) => acc + curr.amount, 0);
  
  const firstFinanceDate = valuationStartDate ? new Date(valuationStartDate + '-01T12:00:00Z') : (finances.length > 0 ? new Date(finances[finances.length - 1].date) : new Date());
  const monthsSinceStart = Math.max(1, (new Date().getFullYear() - firstFinanceDate.getFullYear()) * 12 + (new Date().getMonth() - firstFinanceDate.getMonth()) + 1);
  const yearsSinceStart = Math.max(1, new Date().getFullYear() - firstFinanceDate.getFullYear() + 1);

  const averageMonthlyIncome = totalAllTimeIncome / monthsSinceStart;
  const averageYearlyIncome = totalAllTimeIncome / yearsSinceStart;

  const currentAverageIncome = valuationMode === 'monthly' ? averageMonthlyIncome : averageYearlyIncome;
  const companyValuation = currentAverageIncome + inventoryValue + assetsValue + inventoryAssetsValue;

  return (
    <div className="space-y-8 overflow-hidden">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-text-primary tracking-tight">Financeiro</h1>
          <p className="text-sm text-text-secondary mt-1">Gestão inteligente e transparente do seu consultório</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto flex-shrink-0">
          <div className="relative w-full sm:w-auto">
            <input 
              type="month" 
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-5 py-3 text-xs font-black uppercase tracking-widest text-text-primary focus:ring-2 focus:ring-indigo-500 w-full sm:w-auto appearance-none cursor-pointer shadow-sm transition-all hover:border-zinc-300 dark:hover:border-zinc-700"
            />
          </div>
          
          <div className="flex flex-wrap gap-3 w-full sm:w-auto">
            <input 
              type="file" 
              accept="image/*" 
              className="hidden" 
              ref={fileInputRef}
              onChange={handleScanInvoice}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isScanning}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-800 text-text-primary px-6 py-3 rounded-2xl hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-all text-[10px] font-black uppercase tracking-[0.2em] disabled:opacity-50 active:scale-95 border border-zinc-200 dark:border-zinc-800"
              title="Escanear Nota Fiscal com IA"
            >
              {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              <span>Escanear</span>
            </button>

            <button
              onClick={handlePrintTaxReport}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 px-6 py-3 rounded-2xl hover:bg-indigo-500/20 transition-all text-[10px] font-black uppercase tracking-[0.2em] active:scale-95"
              title="Imprimir Relatório de Imposto de Renda (Carnê-Leão & Livro Caixa)"
            >
              <Printer className="w-4 h-4" />
              <span>Imposto de Renda</span>
            </button>

            <AddFinanceForm
              isAdding={isAdding}
              setIsAdding={setIsAdding}
              newFinance={newFinance}
              setNewFinance={setNewFinance}
              patients={Object.fromEntries(Object.entries(patients).map(([id, p]: [string, any]) => [id, p.name]))}
              splits={splits}
              handleAdd={handleAdd}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-emerald-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <TrendingUp size={120} className="text-emerald-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-emerald-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-black text-text-secondary uppercase tracking-[0.2em]">Receitas</h3>
            </div>
            <p className="text-2xl sm:text-3xl lg:text-4xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalIncome)}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <span className="text-[10px] font-black px-2.5 py-1 bg-emerald-500/10 text-emerald-600 rounded-lg border border-emerald-500/20">+12.5%</span>
              <p className="text-[10px] text-text-secondary font-black uppercase tracking-widest">vs. mês anterior</p>
            </div>
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-red-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <TrendingDown size={120} className="text-red-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-red-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-red-500/10 flex items-center justify-center text-red-600 dark:text-red-400">
                <TrendingDown className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-black text-text-secondary uppercase tracking-[0.2em]">Despesas</h3>
            </div>
            <p className="text-2xl sm:text-3xl lg:text-4xl font-black text-red-600 dark:text-red-400 tracking-tight">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalExpense)}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <span className="text-[10px] font-black px-2.5 py-1 bg-red-500/10 text-red-600 rounded-lg border border-red-500/20">-4.2%</span>
              <p className="text-[10px] text-text-secondary font-black uppercase tracking-widest">vs. mês anterior</p>
            </div>
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-indigo-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <DollarSign size={120} className="text-indigo-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-indigo-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <DollarSign className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-black text-text-secondary uppercase tracking-[0.2em]">Saldo</h3>
            </div>
            <p className={`text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight ${balance >= 0 ? 'text-text-primary' : 'text-red-600 dark:text-red-400'}`}>
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(balance)}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${balance >= 0 ? 'bg-emerald-500' : 'bg-red-500'}`} />
              <p className="text-[10px] text-text-secondary font-black uppercase tracking-widest">Status da conta</p>
            </div>
          </div>
        </motion.div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 premium-card p-6 !translate-y-0 hover:!shadow-premium">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <BarChartIcon className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-black text-text-primary tracking-tight">Fluxo de Caixa</h3>
                <p className="text-[10px] text-text-secondary font-bold uppercase tracking-widest">Análise dos últimos 6 meses</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-emerald-500" />
                <span className="text-[10px] font-bold uppercase text-text-secondary tracking-wider">Receitas</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-500" />
                <span className="text-[10px] font-bold uppercase text-text-secondary tracking-wider">Despesas</span>
              </div>
            </div>
          </div>
          <div className="h-[300px] md:h-[400px] w-full min-h-[300px]">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="rgba(0,0,0,0.05)" />
                  <XAxis 
                    dataKey="name" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#71717a', fontSize: 10, fontWeight: 700 }}
                    dy={15}
                  />
                  <YAxis 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#71717a', fontSize: 10, fontWeight: 700 }}
                    tickFormatter={(value) => `${value >= 1000 ? (value/1000).toFixed(0) + 'k' : value}`}
                  />
                  <Tooltip 
                    cursor={{ fill: 'rgba(0,0,0,0.02)' }}
                    contentStyle={{ 
                      backgroundColor: 'var(--bg-surface)', 
                      border: '1px solid var(--border-zinc-200)', 
                      borderRadius: '20px',
                      boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      padding: '16px'
                    }}
                    itemStyle={{ padding: '4px 0' }}
                    formatter={(value: number) => [new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value), '']}
                  />
                  <Bar dataKey="income" name="Receitas" fill="#10b981" radius={[4, 4, 0, 0]} barSize={24} activeBar={{ fill: '#059669' }} />
                  <Bar dataKey="expense" name="Despesas" fill="#ef4444" radius={[4, 4, 0, 0]} barSize={24} activeBar={{ fill: '#dc2626' }} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-text-secondary">
                Nenhum dado disponível para o gráfico
              </div>
            )}
          </div>
        </div>

        <div className="premium-card p-8 !translate-y-0 hover:!shadow-premium flex flex-col h-full border-indigo-500/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Building className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-black text-text-primary tracking-tight">Avaliação do Consultório</h3>
                <p className="text-xs text-text-secondary font-bold uppercase tracking-widest">Valor estimado</p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
              {isEditingValuationDate ? (
                <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-lg">
                  <input
                    type="month"
                    value={tempValuationDate}
                    onChange={e => setTempValuationDate(e.target.value)}
                    className="bg-transparent border-none text-[10px] font-black uppercase outline-none text-text-primary"
                  />
                  <button onClick={handleSaveValuationDate} className="p-1 text-emerald-600 hover:bg-emerald-500/10 rounded">
                    <Check className="w-3 h-3" />
                  </button>
                  <button onClick={() => setIsEditingValuationDate(false)} className="p-1 text-text-secondary hover:bg-zinc-500/10 rounded">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => { setTempValuationDate(valuationStartDate || new Date().toISOString().substring(0, 7)); setIsEditingValuationDate(true); }}
                  className="p-2 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-text-secondary hover:text-indigo-600 transition-colors"
                  title="Configurar data de início para média"
                >
                  <Calendar className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setValuationMode(valuationMode === 'monthly' ? 'yearly' : 'monthly')}
                className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-[10px] font-black uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors"
              >
                {valuationMode === 'monthly' ? 'Mensal' : 'Anual'}
              </button>
            </div>
          </div>
          
          <div className="flex-1 flex flex-col justify-center">
            <p className="text-4xl font-black text-indigo-600 dark:text-indigo-400 tracking-tight mb-8 text-center">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(companyValuation)}
            </p>
            
            <div className="space-y-4">
              <div className="flex justify-between items-center p-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-widest">Rendimentos (Total)</span>
                <span className="font-black text-text-primary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalAllTimeIncome)}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-widest">Média ({valuationMode === 'monthly' ? 'Mensal' : 'Anual'})</span>
                <span className="font-black text-text-primary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(currentAverageIncome)}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-widest">Estoque de Consumo</span>
                <span className="font-black text-text-primary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(inventoryValue)}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800 group relative">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-widest" title="Soma dos ativos cadastrados no almoxarifado com os valores informados manualmente">Patrimônio Físico</span>
                {isEditingAssets ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={tempAssetsValue}
                      onChange={e => setTempAssetsValue(e.target.value)}
                      className="w-24 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 text-sm text-right outline-none focus:ring-2 focus:ring-indigo-500"
                      autoFocus
                      onKeyDown={e => e.key === 'Enter' && handleSaveAssets()}
                    />
                    <button onClick={handleSaveAssets} className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-md">
                      <Check className="w-4 h-4" />
                    </button>
                    <button onClick={() => setIsEditingAssets(false)} className="p-1 text-text-secondary hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-md">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="font-black text-text-primary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(assetsValue + inventoryAssetsValue)}</span>
                    <button 
                      onClick={() => { setTempAssetsValue(assetsValue.toString()); setIsEditingAssets(true); }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1 text-text-secondary hover:text-indigo-600 transition-all cursor-pointer bg-white dark:bg-zinc-800 rounded shadow-md border border-zinc-200 dark:border-zinc-700 z-10"
                      title="Forçar valor manual do Patrimônio (seus móveis e propriedades)"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 premium-card !translate-y-0 hover:!shadow-premium overflow-hidden flex flex-col">
          <div className="p-8 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-6 bg-zinc-50/30 dark:bg-zinc-900/10">
            <div>
              <h3 className="text-xl font-black text-text-primary tracking-tight">Histórico</h3>
              <p className="text-xs text-text-secondary font-bold uppercase tracking-widest">Movimentações detalhadas</p>
            </div>
            <div className="flex bg-zinc-100 dark:bg-zinc-800 p-1.5 rounded-2xl w-full sm:w-auto">
              <button
                onClick={() => setFilter('all')}
                className={`flex-1 sm:flex-none px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-[0.15em] transition-all ${filter === 'all' ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
              >
                Todos
              </button>
              <button
                onClick={() => setFilter('income')}
                className={`flex-1 sm:flex-none px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-[0.15em] transition-all ${filter === 'income' ? 'bg-surface text-emerald-600 dark:text-emerald-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
              >
                Receitas
              </button>
              <button
                onClick={() => setFilter('expense')}
                className={`flex-1 sm:flex-none px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-[0.15em] transition-all ${filter === 'expense' ? 'bg-surface text-red-600 dark:text-red-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
              >
                Despesas
              </button>
            </div>
          </div>
          
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead className="bg-zinc-50/50 dark:bg-zinc-900/50 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Descrição</th>
                  <th className="text-left py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Data</th>
                  <th className="text-left py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Paciente</th>
                  <th className="text-left py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Método</th>
                  <th className="text-right py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Valor</th>
                  <th className="text-right py-4 px-6 text-[10px] font-black text-text-secondary uppercase tracking-[0.2em]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filteredFinances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-20 text-center">
                      <div className="bg-zinc-50 dark:bg-zinc-900 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                        <DollarSign className="text-text-secondary opacity-20 w-8 h-8" />
                      </div>
                      <p className="text-text-secondary text-sm font-bold uppercase tracking-widest">Nenhum lançamento encontrado</p>
                    </td>
                  </tr>
                ) : (
                  filteredFinances.map(finance => (
                    <tr key={finance.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors group">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-4">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${finance.type === 'income' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600'}`}>
                            {finance.type === 'income' ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
                          </div>
                          <div className="flex flex-col gap-1 min-w-0">
                            <span className="font-bold text-text-primary text-sm whitespace-nowrap overflow-hidden text-ellipsis max-w-[200px]" title={finance.description}>{finance.description}</span>
                            {finance.type === 'income' && (
                              <span className={`w-fit px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${finance.paymentStatus === 'pendente' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                {finance.paymentStatus === 'pendente' ? 'Pendente' : 'Pago'}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-xs text-text-secondary font-medium">
                        {new Date(finance.date).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-4 px-6 text-sm">
                        {finance.patientId && patients[finance.patientId] ? (
                          <span className="flex items-center gap-2 text-text-primary font-medium text-xs">
                            <User className="w-4 h-4 text-text-secondary" />
                            {patients[finance.patientId].name}
                          </span>
                        ) : <span className="text-text-secondary opacity-50">-</span>}
                      </td>
                      <td className="py-4 px-6">
                        {finance.paymentMethod ? (
                          <span className="text-[10px] font-bold uppercase bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 rounded-md text-text-secondary tracking-wider">
                            {finance.paymentMethod}
                          </span>
                        ) : <span className="text-text-secondary opacity-50">-</span>}
                      </td>
                      <td className={`py-4 px-6 text-right font-black text-sm ${finance.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {finance.type === 'income' ? '+' : '-'} {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(finance.amount)}
                      </td>
                      <td className="py-4 px-6 text-right">
                        <div className="flex justify-end gap-2 transition-opacity">
                          {finance.type === 'income' && finance.paymentStatus === 'pendente' && (
                            <button onClick={() => togglePaymentStatus(finance)} className="p-2 text-text-secondary hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-lg transition-colors" title="Marcar como Pago">
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                          )}
                          {finance.type === 'income' && finance.paymentStatus !== 'pendente' && (
                            <button onClick={() => togglePaymentStatus(finance)} className="p-2 text-text-secondary hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded-lg transition-colors" title="Marcar como Pendente">
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                          {finance.type === 'income' && (
                            <button onClick={() => handlePrintTaxReceipt(finance)} className="p-2 text-text-secondary hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors" title="Emitir Recibo">
                              <FileText className="w-4 h-4" />
                            </button>
                          )}
                          <button onClick={() => handleDelete(finance)} className="p-2 text-text-secondary hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors" title="Excluir">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="sm:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredFinances.length === 0 ? (
              <div className="p-12 text-center text-text-secondary text-sm">Nenhum lançamento encontrado.</div>
            ) : (
              filteredFinances.map(finance => (
                <div key={finance.id} className="p-6 bg-zinc-50/50 dark:bg-zinc-800/10 hover:bg-zinc-100 dark:hover:bg-zinc-800/30 transition-all border-b border-border-subtle last:border-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${finance.type === 'income' ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'}`}>
                        {finance.type === 'income' ? <TrendingUp className="w-6 h-6" /> : <TrendingDown className="w-6 h-6" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-black text-text-primary leading-tight truncate">{finance.description}</p>
                        {finance.type === 'income' && (
                          <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${finance.paymentStatus === 'pendente' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {finance.paymentStatus === 'pendente' ? 'Pendente' : 'Pago'}
                          </span>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <p className="text-[10px] text-text-secondary uppercase font-black tracking-widest">{new Date(finance.date).toLocaleDateString('pt-BR')}</p>
                          {finance.paymentMethod && (
                            <>
                              <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                              <span className="text-[10px] font-black uppercase text-accent tracking-wider">{finance.paymentMethod}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-lg font-black tracking-tight ${finance.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {finance.type === 'income' ? '+' : '-'} {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(finance.amount)}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex items-center gap-2">
                      {finance.patientId && patients[finance.patientId] && (
                        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-3 py-1 rounded-full">
                          <User className="w-3 h-3" />
                          {patients[finance.patientId].name}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {finance.type === 'income' && finance.paymentStatus === 'pendente' && (
                        <button onClick={() => togglePaymentStatus(finance)} className="p-2.5 text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-1.5 font-bold text-xs" title="Marcar como Pago">
                          <CheckCircle2 className="w-4 h-4" /> Pago
                        </button>
                      )}
                      {finance.type === 'income' && finance.paymentStatus !== 'pendente' && (
                        <button onClick={() => togglePaymentStatus(finance)} className="p-2.5 text-amber-600 bg-amber-50 dark:bg-amber-500/10 rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-1.5 font-bold text-xs" title="Marcar como Pendente">
                          <XCircle className="w-4 h-4" /> Pendente
                        </button>
                      )}
                      {finance.type === 'income' && (
                        <button onClick={() => handlePrintTaxReceipt(finance)} className="p-2.5 text-text-secondary bg-zinc-100 dark:bg-zinc-800 rounded-xl active:scale-95 transition-transform" title="Emitir Recibo">
                          <FileText className="w-4 h-4" />
                        </button>
                      )}
                      <button onClick={() => handleDelete(finance)} className="p-2.5 text-red-500 bg-red-50 dark:bg-red-500/10 rounded-xl active:scale-95 transition-transform" title="Excluir">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex flex-col gap-8">
          <div className="bg-surface rounded-[32px] shadow-sm border border-zinc-200 dark:border-zinc-800 p-10 h-fit w-full overflow-hidden">
            <div className="flex items-center justify-between mb-10">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <PieChart className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-black text-text-primary tracking-tight">Divisão de ganhos</h3>
                <p className="text-xs text-text-secondary font-bold uppercase tracking-widest">Distribuição automática</p>
              </div>
            </div>
            <button
              onClick={() => setIsAddingSplit(true)}
              className="w-10 h-10 flex items-center justify-center text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-2xl transition-all active:scale-90 border border-zinc-200 dark:border-zinc-800"
              title="Adicionar categoria"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
          
          <div className="space-y-8 w-full">
            {isAddingSplit && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="p-6 bg-zinc-50 dark:bg-zinc-900/50 rounded-[24px] border border-zinc-200 dark:border-zinc-800 space-y-4 shadow-inner"
              >
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-text-secondary uppercase tracking-widest ml-1">Nome da Categoria</label>
                  <input
                    type="text"
                    placeholder="Ex: Marketing"
                    value={newSplit.name}
                    onChange={e => setNewSplit({...newSplit, name: e.target.value})}
                    className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-text-secondary uppercase tracking-widest ml-1">Porcentagem</label>
                  <div className="flex items-center gap-3">
                    <div className="relative flex-1">
                      <input
                        type="number"
                        placeholder="0"
                        value={newSplit.percentage}
                        onChange={e => setNewSplit({...newSplit, percentage: e.target.value === '' ? '' : Number(e.target.value)})}
                        className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-all font-bold"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 text-text-secondary text-xs font-black">%</span>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={handleAddSplit} className="w-11 h-11 flex items-center justify-center bg-emerald-500 text-white rounded-2xl hover:bg-emerald-600 transition-colors shadow-lg dark:shadow-none">
                        <Check className="w-5 h-5" />
                      </button>
                      <button onClick={() => setIsAddingSplit(false)} className="w-11 h-11 flex items-center justify-center bg-zinc-200 dark:bg-zinc-800 text-text-secondary rounded-2xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors">
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {splits.map(split => (
              <div key={split.id} className="group">
                {editingSplitId === split.id ? (
                  <div className="p-5 bg-zinc-50 dark:bg-zinc-900/50 rounded-[24px] border border-zinc-200 dark:border-zinc-800 space-y-4 shadow-inner">
                    <input
                      type="text"
                      value={editSplitData.name}
                      onChange={e => setEditSplitData({...editSplitData, name: e.target.value})}
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                    />
                    <div className="flex items-center gap-3">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          value={editSplitData.percentage}
                          onChange={e => setEditSplitData({...editSplitData, percentage: e.target.value === '' ? '' : Number(e.target.value)})}
                          className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-all font-bold"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-text-secondary text-xs font-black">%</span>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={saveEditSplit} className="w-10 h-10 flex items-center justify-center bg-emerald-500 text-white rounded-xl hover:bg-emerald-600 transition-colors">
                          <Check className="w-4 h-4" />
                        </button>
                        <button onClick={() => setEditingSplitId(null)} className="w-10 h-10 flex items-center justify-center bg-zinc-200 dark:bg-zinc-800 text-text-secondary rounded-xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex justify-between items-end">
                      <div className="space-y-1">
                        <span className="text-xs font-black text-text-secondary uppercase tracking-widest flex items-center gap-2">
                          {split.name}
                          <div className="hidden group-hover:flex items-center gap-1.5 ml-2">
                            <button onClick={() => startEditSplit(split)} className="p-1 text-text-secondary hover:text-indigo-600 transition-colors">
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => handleDeleteSplit(split.id)} className="p-1 text-text-secondary hover:text-red-600 transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </span>
                        <p className="text-lg font-black text-text-primary tracking-tight">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((totalIncome * split.percentage) / 100)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-3 py-1 rounded-xl">{split.percentage}%</span>
                        <button 
                          onClick={() => adjustTo100(split.id)}
                          className="p-1.5 text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-lg transition-all active:scale-90 border border-zinc-200 dark:border-zinc-800"
                          title="Ajustar para completar 100%"
                        >
                          <Zap className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="relative h-3 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden shadow-inner">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${split.percentage}%` }}
                        className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-light)] dark:to-[var(--accent-dark)] shadow-[0_0_10px_rgba(var(--accent-rgb),0.4)]"
                      />
                      <input 
                        type="range" 
                        min="0" 
                        max="100" 
                        value={split.percentage} 
                        onChange={(e) => {
                          setSplits(splits.map(s => s.id === split.id ? { ...s, percentage: parseInt(e.target.value) } : s));
                        }} 
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}

            <div className="pt-8 border-t border-zinc-100 dark:border-zinc-800">
              <div className={`flex items-center justify-center gap-3 px-6 py-4 rounded-[24px] text-[10px] font-black uppercase tracking-[0.2em] transition-all ${totalPercentage === 100 ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' : 'bg-red-500/10 text-red-600 border border-red-500/20 animate-pulse'}`}>
                {totalPercentage === 100 ? (
                  <Check className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
                Total: {totalPercentage}% 
                {totalPercentage !== 100 && <span className="ml-1 opacity-70">(Ajuste para 100%)</span>}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-surface rounded-[32px] shadow-sm border border-zinc-200 dark:border-zinc-800 p-10 h-fit w-full overflow-hidden">
          <div className="flex items-center justify-between mb-10">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <User className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-black text-text-primary tracking-tight">Repasse a Dentistas</h3>
                <p className="text-xs text-text-secondary font-bold uppercase tracking-widest">Divisão entre profissionais</p>
              </div>
            </div>
          </div>
          
          <div className="space-y-8 w-full">
            {dentists.length === 0 ? (
              <p className="text-sm text-text-secondary text-center py-4">Nenhum dentista cadastrado.</p>
            ) : (
              dentists.map(dentist => (
                <div key={dentist.id} className="group space-y-3">
                  <div className="flex justify-between items-end">
                    <div className="space-y-1">
                      <span className="text-xs font-black text-text-secondary uppercase tracking-widest flex items-center gap-2">
                        {dentist.name}
                      </span>
                      <p className="text-lg font-black text-text-primary tracking-tight">
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((amountForDentists * (dentist.commissionPercentage || 0)) / 100)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-3 py-1 rounded-xl">{dentist.commissionPercentage || 0}%</span>
                      <button 
                        onClick={() => adjustDentistTo100(dentist.id)}
                        className="p-1.5 text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-lg transition-all active:scale-90 border border-zinc-200 dark:border-zinc-800"
                        title="Ajustar para completar 100%"
                      >
                        <Zap className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="relative h-3 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden shadow-inner">
                    <motion.div 
                      initial={{ width: 0 }}
                      animate={{ width: `${dentist.commissionPercentage || 0}%` }}
                      className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-light)] dark:to-[var(--accent-dark)] shadow-[0_0_10px_rgba(var(--accent-rgb),0.4)]"
                    />
                    <input 
                      type="range" 
                      min="0" 
                      max="100" 
                      value={dentist.commissionPercentage || 0} 
                      onChange={(e) => handleAdjustDentistPercentage(dentist.id, parseInt(e.target.value))} 
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                    />
                  </div>
                </div>
              ))
            )}

            <div className="pt-8 border-t border-zinc-100 dark:border-zinc-800">
              <div className={`flex items-center justify-center gap-3 px-6 py-4 rounded-[24px] text-[10px] font-black uppercase tracking-[0.2em] transition-all ${totalDentistPercentage === 100 ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20' : 'bg-red-500/10 text-red-600 border border-red-500/20 animate-pulse'}`}>
                {totalDentistPercentage === 100 ? (
                  <Check className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
                Total: {totalDentistPercentage}% 
                {totalDentistPercentage !== 100 && <span className="ml-1 opacity-70">(Ajuste para 100%)</span>}
              </div>
            </div>
          </div>
        </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={!!financeToDelete}
        title="Excluir Lançamento"
        message="Tem certeza que deseja excluir este lançamento? Ele será movido para a lixeira."
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        onConfirm={confirmDelete}
        onCancel={() => setFinanceToDelete(null)}
        variant="danger"
      />
    </div>
  );
};

export default Financial;
