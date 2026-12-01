import React from 'react';
import { Dentist, Finance } from '../../types';
import { Plus, TrendingUp, TrendingDown, CheckCircle2, Clock, UserCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FINANCE_EXPENSE_CATEGORIES,
  FINANCE_INCOME_CATEGORIES,
} from '../../utils/financeUtils';

export interface AddFinanceFormState {
  description: string;
  amount: string;
  type: 'income' | 'expense';
  date: string;
  dueDate: string;
  patientId: string;
  paymentMethod: NonNullable<Finance['paymentMethod']>;
  paymentStatus: 'pago' | 'pendente';
  category: string;
  payerName: string;
  payerCpf: string;
  feePercent: string;
  responsibleDentistId: string;
}

interface AddFinanceFormProps {
  isAdding: boolean;
  setIsAdding: (isAdding: boolean) => void;
  newFinance: AddFinanceFormState;
  setNewFinance: React.Dispatch<React.SetStateAction<AddFinanceFormState>>;
  patients: Record<string, { name: string; cpf?: string; payerName?: string; payerCpf?: string } | string>;
  dentists?: Dentist[];
  splits: any[];
  handleAdd: (e: React.FormEvent) => void;
  editingFinance?: Finance | null;
  onCancelEdit?: () => void;
  onOpenNew?: () => void;
}

export const AddFinanceForm: React.FC<AddFinanceFormProps> = ({
  isAdding,
  setIsAdding,
  newFinance,
  setNewFinance,
  patients,
  dentists = [],
  handleAdd,
  editingFinance,
  onCancelEdit,
  onOpenNew,
}) => {
  const categories =
    newFinance.type === 'income'
      ? FINANCE_INCOME_CATEGORIES
      : FINANCE_EXPENSE_CATEGORIES;

  const handleClose = () => {
    setIsAdding(false);
    if (onCancelEdit) onCancelEdit();
  };

  const handlePatientSelect = (patientId: string) => {
    const entry = patientId ? patients[patientId] : undefined;
    if (entry && typeof entry === 'object') {
      setNewFinance(prev => ({
        ...prev,
        patientId,
        payerName: entry.payerName || '',
        payerCpf: entry.payerCpf || '',
      }));
    } else {
      setNewFinance(prev => ({
        ...prev,
        patientId,
        payerName: '',
        payerCpf: '',
      }));
    }
  };

  return (
    <div className="w-full sm:w-auto">
      <button
        onClick={() => {
          if (onOpenNew) onOpenNew();
          else setIsAdding(true);
        }}
        className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-6 py-2.5 rounded-2xl hover:bg-indigo-700 transition-colors font-bold shadow-md dark:shadow-none active:scale-95 w-full sm:w-auto max-w-full whitespace-nowrap"
      >
        <Plus className="w-5 h-5" />
        Novo Lançamento
      </button>

      <AnimatePresence>
        {isAdding && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-zinc-950/40 backdrop-blur-sm"
              onClick={handleClose}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-lg bg-surface shadow-2xl rounded-[32px] border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-8 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-xl font-bold text-text-primary tracking-tight">
                    {editingFinance ? 'Editar Lançamento' : 'Novo Lançamento'}
                  </h3>
                  <p className="text-xs text-text-secondary mt-1">
                    {editingFinance
                      ? 'Atualize os dados da movimentação financeira'
                      : 'Registre uma nova movimentação financeira'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-full transition-colors text-text-secondary"
                >
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>

              <form onSubmit={handleAdd} className="p-8 space-y-5 overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Tipo de Lançamento
                    </label>
                    <div className="flex bg-zinc-100 dark:bg-zinc-900 p-1.5 rounded-2xl border border-zinc-200 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() =>
                          setNewFinance(prev => ({
                            ...prev,
                            type: 'income',
                            category: FINANCE_INCOME_CATEGORIES[0],
                          }))
                        }
                        className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-semibold uppercase tracking-normal transition-colors ${
                          newFinance.type === 'income'
                            ? 'bg-surface text-emerald-600 shadow-sm'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        <TrendingUp className="w-4 h-4" />
                        Receita
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNewFinance(prev => ({
                            ...prev,
                            type: 'expense',
                            category: FINANCE_EXPENSE_CATEGORIES[0],
                          }))
                        }
                        className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-semibold uppercase tracking-normal transition-colors ${
                          newFinance.type === 'expense'
                            ? 'bg-surface text-red-600 shadow-sm'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        <TrendingDown className="w-4 h-4" />
                        Despesa
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Situação do Pagamento
                    </label>
                    <div className="flex bg-zinc-100 dark:bg-zinc-900 p-1.5 rounded-2xl border border-zinc-200 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() =>
                          setNewFinance(prev => ({ ...prev, paymentStatus: 'pago' }))
                        }
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-normal transition-colors ${
                          newFinance.paymentStatus === 'pago'
                            ? 'bg-surface text-emerald-600 shadow-sm'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {newFinance.type === 'income' ? 'Recebido (Pago)' : 'Pago'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNewFinance(prev => ({ ...prev, paymentStatus: 'pendente' }))
                        }
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-normal transition-colors ${
                          newFinance.paymentStatus === 'pendente'
                            ? 'bg-surface text-amber-600 shadow-sm'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        <Clock className="w-4 h-4" />
                        {newFinance.type === 'income' ? 'A Receber' : 'A Pagar'}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Descrição
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={
                        newFinance.type === 'income'
                          ? 'Ex: Restauração Dente 16'
                          : 'Ex: Dental / Aluguel / Protético'
                      }
                      value={newFinance.description}
                      onChange={e =>
                        setNewFinance(prev => ({ ...prev, description: e.target.value }))
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-5 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors placeholder:text-text-secondary/30"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Valor
                    </label>
                    <div className="relative group">
                      <span className="absolute left-5 top-1/2 -translate-y-1/2 text-text-secondary font-semibold text-sm group-focus-within:text-indigo-500 transition-colors">
                        R$
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder="0,00"
                        value={newFinance.amount}
                        onChange={e =>
                          setNewFinance(prev => ({ ...prev, amount: e.target.value }))
                        }
                        className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl pl-12 pr-5 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors font-semibold text-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      {newFinance.paymentStatus === 'pendente'
                        ? 'Data de Emissão'
                        : 'Data do Pagamento'}
                    </label>
                    <input
                      type="date"
                      required
                      value={newFinance.date}
                      onChange={e =>
                        setNewFinance(prev => ({ ...prev, date: e.target.value }))
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-5 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors cursor-pointer"
                    />
                  </div>

                  {newFinance.paymentStatus === 'pendente' && (
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                        Data de Vencimento
                      </label>
                      <input
                        type="date"
                        required
                        value={newFinance.dueDate || newFinance.date}
                        onChange={e =>
                          setNewFinance(prev => ({ ...prev, dueDate: e.target.value }))
                        }
                        className="w-full bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-2xl px-5 py-3.5 text-text-primary focus:ring-2 focus:ring-amber-500 outline-none transition-colors cursor-pointer"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Categoria
                    </label>
                    <select
                      value={newFinance.category}
                      onChange={e =>
                        setNewFinance(prev => ({ ...prev, category: e.target.value }))
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors cursor-pointer font-semibold text-sm"
                    >
                      {categories.map(cat => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                      Forma de Pagamento
                    </label>
                    <select
                      value={newFinance.paymentMethod}
                      onChange={e =>
                        setNewFinance(prev => ({
                          ...prev,
                          paymentMethod: e.target.value as any,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors cursor-pointer font-semibold text-sm"
                    >
                      <option value="pix">PIX</option>
                      <option value="money">Dinheiro</option>
                      <option value="credit_card">Cartão de Crédito</option>
                      <option value="debit_card">Cartão de Débito</option>
                      <option value="card">Cartão (Geral)</option>
                      <option value="boleto">Boleto</option>
                      <option value="transfer">Transferência</option>
                      <option value="insurance">Convênio</option>
                      <option value="other">Outro</option>
                    </select>
                  </div>

                  {newFinance.type === 'income' && (
                    <>
                      <div>
                        <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                          Taxa Maquininha (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          placeholder="0"
                          value={newFinance.feePercent}
                          onChange={e =>
                            setNewFinance(prev => ({ ...prev, feePercent: e.target.value }))
                          }
                          className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors text-sm font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                          Dentista Executor
                        </label>
                        <select
                          value={newFinance.responsibleDentistId}
                          onChange={e =>
                            setNewFinance(prev => ({
                              ...prev,
                              responsibleDentistId: e.target.value,
                            }))
                          }
                          className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors cursor-pointer font-semibold text-sm"
                        >
                          <option value="">Titular / Padrão</option>
                          {dentists.map(d => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-semibold text-text-secondary uppercase tracking-normal mb-2 ml-1">
                          Paciente (Opcional)
                        </label>
                        <select
                          value={newFinance.patientId}
                          onChange={e => handlePatientSelect(e.target.value)}
                          className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors cursor-pointer font-bold text-sm"
                        >
                          <option value="">Nenhum</option>
                          {Object.entries(patients).map(([id, entry]) => {
                            const label =
                              typeof entry === 'string' ? entry : entry.name;
                            return (
                              <option key={id} value={id}>
                                {label}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {newFinance.patientId && (
                        <div className="sm:col-span-2 p-4 bg-zinc-50 dark:bg-zinc-900/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-normal text-indigo-600 dark:text-indigo-400">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Responsável Financeiro / Pagador (IRPF - Opcional)</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              placeholder="Nome do pagador (se ≠ paciente)"
                              value={newFinance.payerName}
                              onChange={e =>
                                setNewFinance(prev => ({
                                  ...prev,
                                  payerName: e.target.value,
                                }))
                              }
                              className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-xs text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <input
                              type="text"
                              placeholder="CPF do pagador"
                              value={newFinance.payerCpf}
                              onChange={e =>
                                setNewFinance(prev => ({
                                  ...prev,
                                  payerCpf: e.target.value,
                                }))
                              }
                              className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-xs text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="flex gap-4 pt-4">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="flex-1 px-8 py-4 rounded-2xl text-text-secondary font-semibold uppercase tracking-normal text-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-[2] px-8 py-4 rounded-2xl bg-indigo-600 text-white font-semibold uppercase tracking-normal text-[10px] hover:bg-indigo-700 shadow-xl dark:shadow-none active:scale-95 transition-colors flex items-center justify-center gap-2"
                  >
                    {editingFinance ? 'Salvar Alterações' : 'Salvar Lançamento'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
