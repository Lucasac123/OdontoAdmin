import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Folder,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { InventoryItem, InventoryKit } from '../../types';
import {
  DENTAL_BRANDS,
  INVENTORY_CATEGORY_IDS,
  INVENTORY_UNITS,
  InventoryCategoryId,
  QUICK_PROCEDURE_SUGGESTIONS,
} from '../../data/inventoryCatalog';
import {
  AiBrandProfile,
  AiDraftItem,
  AiGeneratedKitResult,
  AiKitScope,
  DuplicateAction,
  formatFriendlyAiError,
  generateProcedureKitWithAI,
  sanitizeNumber,
} from '../../services/inventoryAiService';

export interface SmartSaveSummary {
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  kitName?: string;
}

interface SmartInventoryPanelProps {
  existingItems: InventoryItem[];
  existingKits: InventoryKit[];
  onClose: () => void;
  onSuccess: (summary: SmartSaveSummary) => void;
}

type SaveDestination = 'new_kit' | 'existing_kit' | 'no_kit';
type StockMode = 'zero_planning' | 'add_stock';

const SCOPE_OPTIONS: Array<{ id: AiKitScope; label: string; hint: string }> = [
  { id: 'consumables', label: 'Somente Consumíveis', hint: 'Descartáveis e insumos' },
  {
    id: 'consumables_and_instruments',
    label: 'Consumíveis + Instrumentais',
    hint: 'Inclui brocas e instrumentais',
  },
  { id: 'complete', label: 'Completo (+ Patrimônio)', hint: 'Inclui equipamentos' },
];

const BRAND_PROFILE_OPTIONS: Array<{ id: AiBrandProfile; label: string }> = [
  { id: 'economy', label: 'Custo-benefício' },
  { id: 'clinical', label: 'Padrão Clínico' },
  { id: 'premium', label: 'Premium' },
];

const formatBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

function getSpecBadges(item: AiDraftItem): string[] {
  const badges: string[] = [];
  if (item.implantSpec?.diameter || item.implantSpec?.length) {
    badges.push(
      `Ø ${item.implantSpec.diameter || '?'}×${item.implantSpec.length || '?'}mm${
        item.implantSpec.connection ? ` (${item.implantSpec.connection})` : ''
      }`
    );
  }
  if (item.resinSpec?.shade) {
    badges.push(
      `Cor ${item.resinSpec.shade}${item.resinSpec.opacity ? ` • ${item.resinSpec.opacity}` : ''}`
    );
  }
  if (item.endoSpec?.fileSystem || item.endoSpec?.caliber) {
    badges.push(
      [item.endoSpec.fileSystem, item.endoSpec.caliber ? `#${item.endoSpec.caliber}` : '', item.endoSpec.length]
        .filter(Boolean)
        .join(' • ')
    );
  }
  if (item.surgicalSpec?.sutureType) {
    badges.push(`Sutura ${item.surgicalSpec.sutureType} ${item.surgicalSpec.sutureSize || ''}`.trim());
  }
  if (item.surgicalSpec?.anestheticType) {
    badges.push(
      `${item.surgicalSpec.anestheticType} ${item.surgicalSpec.anestheticConc || ''}`.trim()
    );
  }
  if (item.perioSpec?.materialType) {
    badges.push(
      `${item.perioSpec.materialType}${item.perioSpec.graftOrigin ? ` (${item.perioSpec.graftOrigin})` : ''}`
    );
  }
  if (item.prostheticsSpec?.type) {
    badges.push(
      [item.prostheticsSpec.type, item.prostheticsSpec.material].filter(Boolean).join(' • ')
    );
  }
  return badges;
}

export const SmartInventoryPanel: React.FC<SmartInventoryPanelProps> = ({
  existingItems,
  existingKits,
  onClose,
  onSuccess,
}) => {
  const [procedure, setProcedure] = useState('');
  const [scope, setScope] = useState<AiKitScope>('consumables');
  const [brandProfile, setBrandProfile] = useState<AiBrandProfile>('clinical');
  const [useWebSearch, setUseWebSearch] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [generatedKit, setGeneratedKit] = useState<AiGeneratedKitResult | null>(null);
  const [saveDestination, setSaveDestination] = useState<SaveDestination>('new_kit');
  const [selectedExistingKitId, setSelectedExistingKitId] = useState('');
  const [stockMode, setStockMode] = useState<StockMode>('zero_planning');

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSeconds(0);
      return;
    }
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isGenerating]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (existingKits.length > 0 && !selectedExistingKitId) {
      setSelectedExistingKitId(existingKits[0].id);
    }
  }, [existingKits, selectedExistingKitId]);

  const handleGenerate = async () => {
    if (!procedure.trim() || isGenerating) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsGenerating(true);
    setErrorMessage(null);
    setSaveError(null);
    setGeneratedKit(null);

    try {
      const result = await generateProcedureKitWithAI({
        procedure,
        scope,
        brandProfile,
        useWebSearch,
        existingItems,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;
      setGeneratedKit(result);
      setSaveDestination('new_kit');
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError' || err?.code === 'ABORTED') {
        return;
      }
      setErrorMessage(formatFriendlyAiError(err));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsGenerating(false);
    }
  };

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
  };

  const updateDraftItem = <K extends keyof AiDraftItem>(
    id: string,
    field: K,
    value: AiDraftItem[K]
  ) => {
    setGeneratedKit((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
      };
    });
  };

  const removeDraftItem = (id: string) => {
    setGeneratedKit((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.filter((item) => item.id !== id),
      };
    });
  };

  const addEmptyDraftItem = () => {
    setGeneratedKit((prev) => {
      if (!prev) return prev;
      const newItem: AiDraftItem = {
        id: `ai-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selected: true,
        name: '',
        brand: '',
        category: 'Outros',
        unit: 'unidade',
        price: 0,
        quantity: 1,
        minQuantity: 1,
        isReusable: false,
        notes: '',
        duplicateAction: 'create_new',
      };
      return { ...prev, items: [...prev.items, newItem] };
    });
  };

  const handleToggleAll = (checked: boolean) => {
    setGeneratedKit((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) => ({ ...item, selected: checked })),
      };
    });
  };

  const applyBulkDuplicateAction = (action: DuplicateAction) => {
    setGeneratedKit((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) =>
          item.matchedItemId ? { ...item, duplicateAction: action } : item
        ),
      };
    });
  };

  const reviewStats = useMemo(() => {
    const items = generatedKit?.items || [];
    let consumablesCost = 0;
    let instrumentsCost = 0;
    let assetsCost = 0;
    let createCount = 0;
    let restockCount = 0;
    let skipCount = 0;
    let duplicateCount = 0;
    let selectedCount = 0;

    for (const item of items) {
      if (item.matchedItemId) duplicateCount++;
      if (item.selected) selectedCount++;

      const willSkip = !item.selected || (item.matchedItemId && item.duplicateAction === 'skip');
      if (willSkip) {
        skipCount++;
        continue;
      }

      if (item.matchedItemId && item.duplicateAction === 'restock') {
        restockCount++;
      } else {
        createCount++;
      }

      const lineTotal = (Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1);
      if (item.category === 'Patrimônio') {
        assetsCost += lineTotal;
      } else if (item.isReusable || item.category === 'Instrumental') {
        instrumentsCost += lineTotal;
      } else {
        consumablesCost += lineTotal;
      }
    }

    return {
      totalItems: items.length,
      selectedCount,
      allSelected: items.length > 0 && selectedCount === items.length,
      duplicateCount,
      createCount,
      restockCount,
      skipCount,
      consumablesCost,
      instrumentsCost,
      assetsCost,
      totalSelectedCost: consumablesCost + instrumentsCost + assetsCost,
    };
  }, [generatedKit]);

  const handleSave = async () => {
    if (!auth.currentUser || !generatedKit) return;

    if (saveDestination === 'new_kit' && !generatedKit.kitName.trim()) {
      setSaveError('Informe um nome para o novo kit.');
      return;
    }

    if (saveDestination === 'existing_kit' && !selectedExistingKitId) {
      setSaveError('Selecione um kit existente de destino.');
      return;
    }

    const activeItems = generatedKit.items.filter(
      (item) => item.selected && !(item.matchedItemId && item.duplicateAction === 'skip')
    );

    if (activeItems.length === 0) {
      setSaveError(
        'Nenhum item ativo para salvar. Selecione itens ou altere a ação dos duplicados para "Somar/Atualizar" ou "Criar novo".'
      );
      return;
    }

    const invalidEmptyName = activeItems.some((item) => !item.name.trim());
    if (invalidEmptyName) {
      setSaveError('Preencha o nome de todos os itens selecionados antes de salvar.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    const uid = auth.currentUser.uid;
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    let targetKitId = '';
    let savedKitName: string | undefined;

    if (saveDestination === 'new_kit') {
      const kitRef = doc(collection(db, 'inventoryKits'));
      targetKitId = kitRef.id;
      savedKitName = generatedKit.kitName.trim();
      batch.set(kitRef, {
        dentistId: uid,
        name: savedKitName,
        icon: generatedKit.icon.trim() || '',
        color: '#9a4a17',
        description: generatedKit.description.trim(),
        createdAt: now,
      });
    } else if (saveDestination === 'existing_kit') {
      targetKitId = selectedExistingKitId;
      savedKitName = existingKits.find((k) => k.id === selectedExistingKitId)?.name;
    }

    let createdCount = 0;
    let updatedCount = 0;
    const skippedCount = generatedKit.items.length - activeItems.length;

    for (const item of activeItems) {
      const safeQty = Math.max(0, Math.round(sanitizeNumber(item.quantity, 1, 0)));
      const safeMinQty = Math.max(0, Math.round(sanitizeNumber(item.minQuantity, 1, 0)));
      const safePrice = Number(sanitizeNumber(item.price, 0, 0).toFixed(2));

      if (item.matchedItemId && item.duplicateAction === 'restock') {
        const existing = existingItems.find((e) => e.id === item.matchedItemId);
        const updatePayload: Record<string, any> = { updatedAt: now };

        if (stockMode === 'add_stock') {
          updatePayload.quantity = (existing?.quantity ?? 0) + safeQty;
        }
        if (targetKitId) {
          updatePayload.kitId = targetKitId;
        }
        if ((!existing?.price || existing.price === 0) && safePrice > 0) {
          updatePayload.price = safePrice;
        }

        batch.update(doc(db, 'inventory', item.matchedItemId), updatePayload);
        updatedCount++;
      } else {
        const itemRef = doc(collection(db, 'inventory'));
        const initialQuantity = stockMode === 'add_stock' ? safeQty : 0;

        batch.set(itemRef, {
          dentistId: uid,
          name: item.name.trim(),
          brand: item.brand.trim(),
          reference: '',
          quantity: initialQuantity,
          minQuantity: safeMinQty,
          unit: item.unit || 'unidade',
          price: safePrice,
          category: item.category,
          kitId: targetKitId,
          notes: item.notes.trim() || 'Gerado via Preenchimento Inteligente',
          isReusable: Boolean(item.isReusable),
          ...(item.implantSpec ? { implantSpec: item.implantSpec } : {}),
          ...(item.resinSpec ? { resinSpec: item.resinSpec } : {}),
          ...(item.endoSpec ? { endoSpec: item.endoSpec } : {}),
          ...(item.surgicalSpec ? { surgicalSpec: item.surgicalSpec } : {}),
          ...(item.perioSpec ? { perioSpec: item.perioSpec } : {}),
          ...(item.prostheticsSpec ? { prostheticsSpec: item.prostheticsSpec } : {}),
          updatedAt: now,
        });
        createdCount++;
      }
    }

    try {
      await batch.commit();
      setGeneratedKit(null);
      setProcedure('');
      onSuccess({
        createdCount,
        updatedCount,
        skippedCount,
        kitName: savedKitName,
      });
    } catch (err: any) {
      console.error('Erro ao salvar kit inteligente:', err);
      setSaveError(
        err?.message || 'Não foi possível salvar os itens no estoque. Tente novamente.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="bg-indigo-50/50 dark:bg-indigo-500/5 p-5 md:p-6 rounded-3xl border border-indigo-100 dark:border-indigo-500/15 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-indigo-950 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-2">
            <Zap className="w-4 h-4 fill-indigo-500 text-indigo-500" />
            Preenchimento Inteligente
          </h3>
          <p className="text-xs text-text-secondary mt-1">
            Informe o procedimento, ajuste escopo e perfil de marcas, e revise tudo com detecção de duplicados antes de salvar.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="self-start sm:self-auto text-xs font-bold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 px-2.5 py-1 rounded-lg hover:bg-indigo-100/60 dark:hover:bg-indigo-500/10 transition-colors"
        >
          Ocultar Painel
        </button>
      </div>

      {/* Prompt Input & Quick Chips */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            placeholder="Ex: Implante Carga Imediata, Restauração Classe II..."
            value={procedure}
            onChange={(e) => setProcedure(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleGenerate();
              }
            }}
            disabled={isGenerating}
            className="flex-1 px-4 py-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl focus:ring-2 focus:ring-indigo-500 text-sm text-text-primary shadow-sm outline-none disabled:opacity-60"
          />
          {isGenerating ? (
            <div className="flex items-center gap-2">
              <div className="px-4 py-2.5 bg-indigo-600/90 text-white text-sm font-bold rounded-xl flex items-center gap-2 whitespace-nowrap">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {useWebSearch ? 'Pesquisando nas dentais...' : 'Consultando IA...'}{' '}
                  {elapsedSeconds > 0 ? `(${elapsedSeconds}s)` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancelGeneration}
                className="px-3 py-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-text-secondary hover:text-rose-600 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
              >
                <X size={14} /> Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!procedure.trim()}
              className="px-5 py-2.5 bg-indigo-600 text-white text-sm font-bold rounded-xl shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Search size={16} /> Gerar Kit
            </button>
          )}
        </div>

        {/* Quick Procedure Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary mr-1">
            Sugestões:
          </span>
          {QUICK_PROCEDURE_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={isGenerating}
              onClick={() => setProcedure(suggestion)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors border ${
                procedure === suggestion
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-text-secondary hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              {suggestion}
            </button>
          ))}
        </div>

        {/* Scope, Brand Profile & Web Search Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
          <div className="lg:col-span-5 bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary mb-2">
              Escopo dos Itens
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setScope(opt.id)}
                  title={opt.hint}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                    scope === opt.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4 bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary mb-2">
              Perfil de Marcas
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BRAND_PROFILE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setBrandProfile(opt.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                    brandProfile === opt.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3 bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-3 flex flex-col justify-between">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useWebSearch}
                disabled={isGenerating}
                onChange={(e) => setUseWebSearch(e.target.checked)}
                className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-zinc-300 focus:ring-indigo-500"
              />
              <div>
                <span className="text-xs font-bold text-text-primary flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-indigo-500" />
                  Pesquisar preços na web
                </span>
                <p className="text-[10px] text-text-secondary leading-tight mt-0.5">
                  Usa Google Search via Gemini (mais lento; desligado = estimativa rápida).
                </p>
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Inline Error Banner */}
      {errorMessage && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!procedure.trim() || isGenerating}
            className="self-start sm:self-auto px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors shrink-0"
          >
            <RefreshCw size={12} /> Tentar novamente
          </button>
        </div>
      )}

      {/* Review & Deduplication Panel (Block B) */}
      {generatedKit && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm p-4 md:p-5 space-y-4"
        >
          {/* Destination & Stock Mode Controls */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div className="xl:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
                  Destino:
                </span>
                <button
                  type="button"
                  onClick={() => setSaveDestination('new_kit')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                    saveDestination === 'new_kit'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary'
                  }`}
                >
                  Criar novo kit
                </button>
                <button
                  type="button"
                  disabled={existingKits.length === 0}
                  onClick={() => setSaveDestination('existing_kit')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors disabled:opacity-40 ${
                    saveDestination === 'existing_kit'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary'
                  }`}
                >
                  Kit existente
                </button>
                <button
                  type="button"
                  onClick={() => setSaveDestination('no_kit')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                    saveDestination === 'no_kit'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary'
                  }`}
                >
                  Sem kit (só estoque)
                </button>
              </div>

              {saveDestination === 'new_kit' && (
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={generatedKit.icon}
                    onChange={(e) =>
                      setGeneratedKit({ ...generatedKit, icon: e.target.value })
                    }
                    aria-label="Ícone do kit"
                    className="col-span-2 sm:col-span-1 px-2 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-center text-base"
                  />
                  <input
                    type="text"
                    value={generatedKit.kitName}
                    onChange={(e) =>
                      setGeneratedKit({ ...generatedKit, kitName: e.target.value })
                    }
                    placeholder="Nome do Kit"
                    className="col-span-10 sm:col-span-5 px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-sm font-bold text-text-primary"
                  />
                  <input
                    type="text"
                    value={generatedKit.description}
                    onChange={(e) =>
                      setGeneratedKit({ ...generatedKit, description: e.target.value })
                    }
                    placeholder="Descrição do kit (opcional)"
                    className="col-span-12 sm:col-span-6 px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs text-text-secondary"
                  />
                </div>
              )}

              {saveDestination === 'existing_kit' && (
                <select
                  value={selectedExistingKitId}
                  onChange={(e) => setSelectedExistingKitId(e.target.value)}
                  className="w-full sm:max-w-sm px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-sm text-text-primary"
                >
                  {existingKits.map((kit) => (
                    <option key={kit.id} value={kit.id}>
                      {kit.icon} {kit.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Stock Entry Mode + Cost Summary */}
            <div className="xl:col-span-5 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary block">
                  Modo de Entrada no Estoque:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setStockMode('zero_planning')}
                    className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                      stockMode === 'zero_planning'
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-200'
                        : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-text-secondary'
                    }`}
                  >
                    <p className="text-xs font-bold">Planejamento (Qtd = 0)</p>
                    <p className="text-[10px] opacity-80">Lista de compras sem inflar saldo</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockMode('add_stock')}
                    className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                      stockMode === 'add_stock'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                        : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-text-secondary'
                    }`}
                  >
                    <p className="text-xs font-bold">Dar entrada no estoque</p>
                    <p className="text-[10px] opacity-80">Grava/soma as quantidades abaixo</p>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Cost Breakdown & Transparency Badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/70 dark:border-zinc-800 rounded-2xl p-3.5">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                  Consumíveis
                </p>
                <p className="text-sm font-semibold text-text-primary">
                  {formatBRL(reviewStats.consumablesCost)}
                </p>
              </div>
              {reviewStats.instrumentsCost > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                    Instrumentais
                  </p>
                  <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatBRL(reviewStats.instrumentsCost)}
                  </p>
                </div>
              )}
              {reviewStats.assetsCost > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                    Patrimônio
                  </p>
                  <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                    {formatBRL(reviewStats.assetsCost)}
                  </p>
                </div>
              )}
              <div className="pl-3 border-l border-zinc-200 dark:border-zinc-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                  Total Selecionado
                </p>
                <p className="text-lg font-semibold text-indigo-600 dark:text-indigo-400">
                  {formatBRL(reviewStats.totalSelectedCost)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  generatedKit.usedWebSearch
                    ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
                }`}
              >
                {generatedKit.usedWebSearch ? (
                  <>
                    <Globe size={12} /> Pesquisa Web
                  </>
                ) : (
                  <>
                    <Sparkles size={12} /> Estimativa IA
                  </>
                )}
              </span>
              {generatedKit.modelUsed && (
                <span className="text-[10px] font-mono tabular-nums text-text-secondary px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  {generatedKit.modelUsed}
                </span>
              )}
            </div>
          </div>

          {/* Grounding Sources */}
          {generatedKit.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
              <span className="font-bold uppercase tracking-wider text-[10px]">Fontes:</span>
              {generatedKit.sources.slice(0, 5).map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors max-w-[220px] truncate"
                  title={src.title}
                >
                  <ExternalLink size={10} className="shrink-0" />
                  <span className="truncate">{src.title}</span>
                </a>
              ))}
            </div>
          )}

          {/* Duplicate Detection Bar */}
          {reviewStats.duplicateCount > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {reviewStats.duplicateCount}{' '}
                  {reviewStats.duplicateCount === 1
                    ? 'item já existe no seu estoque.'
                    : 'itens já existem no seu estoque.'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyBulkDuplicateAction('skip')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-700 text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 transition-colors"
                >
                  Pular duplicados
                </button>
                <button
                  type="button"
                  onClick={() => applyBulkDuplicateAction('restock')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors"
                >
                  Atualizar / Somar existentes
                </button>
                <button
                  type="button"
                  onClick={() => applyBulkDuplicateAction('create_new')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-700 text-[11px] font-bold text-text-secondary hover:text-text-primary transition-colors"
                >
                  Criar novos mesmo assim
                </button>
              </div>
            </div>
          )}

          <datalist id="smart-dental-brands">
            {DENTAL_BRANDS.map((brand) => (
              <option key={brand} value={brand} />
            ))}
          </datalist>

          {/* Editable Review Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 dark:bg-zinc-950 text-text-secondary text-[11px] uppercase tracking-wider font-bold">
                <tr>
                  <th className="p-2.5 rounded-tl-xl w-8">
                    <input
                      type="checkbox"
                      checked={reviewStats.allSelected}
                      onChange={(e) => handleToggleAll(e.target.checked)}
                      aria-label="Selecionar todos os itens"
                      className="w-4 h-4 text-indigo-600 rounded border-zinc-300"
                    />
                  </th>
                  <th className="p-2.5 min-w-[240px]">Material / Marca</th>
                  <th className="p-2.5 min-w-[140px]">Categoria</th>
                  <th className="p-2.5 min-w-[115px]">Tipo</th>
                  <th className="p-2.5 min-w-[110px]">Unidade</th>
                  <th className="p-2.5 min-w-[115px]">Preço Unit.</th>
                  <th className="p-2.5 w-20">Qtd</th>
                  <th className="p-2.5 w-20">Mín</th>
                  <th className="p-2.5 rounded-tr-xl w-10 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {generatedKit.items.map((item) => {
                  const isSkipped =
                    !item.selected || (Boolean(item.matchedItemId) && item.duplicateAction === 'skip');
                  const specBadges = getSpecBadges(item);

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isSkipped
                          ? 'opacity-50 bg-zinc-50/60 dark:bg-zinc-950/40'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <td className="p-2 align-top pt-3">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(e) => updateDraftItem(item.id, 'selected', e.target.checked)}
                          aria-label={`Selecionar ${item.name || 'item'}`}
                          className="w-4 h-4 text-indigo-600 rounded border-zinc-300"
                        />
                      </td>

                      <td className="p-2 align-top space-y-1.5">
                        <input
                          type="text"
                          value={item.name}
                          placeholder="Nome do material"
                          onChange={(e) => updateDraftItem(item.id, 'name', e.target.value)}
                          className="w-full bg-transparent border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 focus:border-indigo-500 focus:bg-white dark:focus:bg-zinc-950 text-sm font-semibold px-2 py-1 rounded-lg outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 px-2">
                          <input
                            type="text"
                            list="smart-dental-brands"
                            value={item.brand}
                            placeholder="Marca..."
                            onChange={(e) => updateDraftItem(item.id, 'brand', e.target.value)}
                            className="w-32 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-[11px] px-2 py-0.5 rounded-md outline-none"
                          />
                          {specBadges.map((badge) => (
                            <span
                              key={badge}
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                            >
                              {badge}
                            </span>
                          ))}
                        </div>

                        {item.matchedItemId && (
                          <div className="flex flex-wrap items-center gap-1.5 px-2 pt-0.5">
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                              title={`Correspondente: ${item.matchedItemName}`}
                            >
                              Já no estoque ({item.matchedItemQuantity ?? 0} un.)
                            </span>
                            <select
                              value={item.duplicateAction}
                              onChange={(e) =>
                                updateDraftItem(
                                  item.id,
                                  'duplicateAction',
                                  e.target.value as DuplicateAction
                                )
                              }
                              className="text-[11px] font-bold bg-white dark:bg-zinc-950 border border-amber-300 dark:border-amber-700 rounded-md px-1.5 py-0.5 text-text-primary outline-none"
                            >
                              <option value="skip">Pular (não duplicar)</option>
                              <option value="restock">
                                {stockMode === 'add_stock'
                                  ? 'Somar ao estoque existente'
                                  : 'Vincular ao kit sem somar'}
                              </option>
                              <option value="create_new">Criar item separado</option>
                            </select>
                          </div>
                        )}
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <select
                          value={item.category}
                          onChange={(e) => {
                            const nextCat = e.target.value as InventoryCategoryId;
                            updateDraftItem(item.id, 'category', nextCat);
                            if (nextCat === 'Instrumental' || nextCat === 'Patrimônio') {
                              updateDraftItem(item.id, 'isReusable', true);
                            }
                          }}
                          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-xs px-2 py-1.5 rounded-lg outline-none"
                        >
                          {INVENTORY_CATEGORY_IDS.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <button
                          type="button"
                          onClick={() => updateDraftItem(item.id, 'isReusable', !item.isReusable)}
                          className={`w-full px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                            item.isReusable
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                              : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-text-secondary'
                          }`}
                        >
                          {item.isReusable ? 'Reutilizável' : 'Consumível'}
                        </button>
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <select
                          value={item.unit}
                          onChange={(e) => updateDraftItem(item.id, 'unit', e.target.value)}
                          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-xs px-2 py-1.5 rounded-lg outline-none"
                        >
                          {INVENTORY_UNITS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <div className="relative">
                          <span className="absolute left-2 top-1.5 text-text-secondary text-xs">
                            R$
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.price}
                            onChange={(e) =>
                              updateDraftItem(
                                item.id,
                                'price',
                                sanitizeNumber(e.target.value, 0, 0)
                              )
                            }
                            className="w-24 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-xs pl-7 pr-2 py-1.5 rounded-lg outline-none"
                          />
                        </div>
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <input
                          type="number"
                          min="0"
                          value={item.quantity}
                          onChange={(e) =>
                            updateDraftItem(
                              item.id,
                              'quantity',
                              Math.round(sanitizeNumber(e.target.value, 0, 0))
                            )
                          }
                          className="w-16 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-xs px-2 py-1.5 rounded-lg outline-none text-center"
                        />
                      </td>

                      <td className="p-2 align-top pt-2.5">
                        <input
                          type="number"
                          min="0"
                          value={item.minQuantity}
                          onChange={(e) =>
                            updateDraftItem(
                              item.id,
                              'minQuantity',
                              Math.round(sanitizeNumber(e.target.value, 0, 0))
                            )
                          }
                          className="w-16 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 text-xs px-2 py-1.5 rounded-lg outline-none text-center"
                        />
                      </td>

                      <td className="p-2 align-top pt-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => removeDraftItem(item.id)}
                          aria-label={`Remover ${item.name || 'item'}`}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-lg transition-colors"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {saveError && (
            <div className="p-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-xl flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={addEmptyDraftItem}
                className="text-indigo-600 dark:text-indigo-400 text-xs font-bold hover:underline flex items-center gap-1"
              >
                <Plus size={14} /> Adicionar Item
              </button>
              <span className="text-[11px] text-text-secondary">
                Resumo: <strong>Criar {reviewStats.createCount}</strong> •{' '}
                <strong>Atualizar {reviewStats.restockCount}</strong> •{' '}
                <span>Ignorar {reviewStats.skipCount}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || reviewStats.createCount + reviewStats.restockCount === 0}
              className="px-6 py-2.5 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-bold rounded-xl hover:bg-zinc-800 dark:hover:bg-zinc-100 transition-colors flex items-center justify-center gap-2 text-sm shadow-md disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Folder size={16} />
                  <span>Confirmar e Salvar</span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
};
