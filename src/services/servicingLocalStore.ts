import type {
  ServicingCategory,
  ServicingDiscountType,
  ServicingModelKit,
  ServicingSlotConfig,
} from '../utils/servicingEngine';
import { slugifyModelKey } from '../utils/servicingEngine';

const LOCAL_SAVED_KITS_KEY = 'nitol_servicing_saved_kits_v1';
const LOCAL_DRAFTS_KEY = 'nitol_servicing_drafts_v1';

const VALID_CATEGORIES = new Set<ServicingCategory>([
  'engine_oil',
  'oil_filter',
  'fuel_filter',
  'air_filter',
  'extra',
]);

function clampStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function sanitizeSlot(slot: ServicingSlotConfig, idx: number): ServicingSlotConfig {
  const category: ServicingCategory = VALID_CATEGORIES.has(slot.category)
    ? slot.category
    : 'extra';
  const discountType: ServicingDiscountType =
    slot.discountType === 'amount' ? 'amount' : 'percent';
  const qty = Number.isFinite(slot.qty) && slot.qty >= 0 ? Math.min(999, slot.qty) : 1;
  const discountValue =
    Number.isFinite(slot.discountValue) && slot.discountValue >= 0
      ? discountType === 'percent'
        ? Math.min(100, slot.discountValue)
        : Math.min(1000000, slot.discountValue)
      : 0;

  return {
    id: clampStr(slot.id || `${category}_${idx + 1}`, 60),
    category,
    label: clampStr(slot.label || `Part ${idx + 1}`, 60),
    itemCode: clampStr(slot.itemCode, 60),
    description: clampStr(slot.description, 160),
    qty,
    discountType,
    discountValue,
  };
}

function readKitsFromStorage(key: string): Record<string, ServicingModelKit> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ServicingModelKit & { updatedAt?: string | null }>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ServicingModelKit> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || !Array.isArray(v.slots)) continue;
      out[k] = {
        modelKey: clampStr(v.modelKey || k, 120),
        modelName: clampStr(v.modelName, 120),
        labourAmt: Math.max(0, Number(v.labourAmt ?? 0) || 0),
        notes: clampStr(v.notes, 400),
        slots: v.slots.slice(0, 24).map((s, idx) => sanitizeSlot(s, idx)),
        updatedAt: v.updatedAt ? new Date(v.updatedAt) : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeKitsToStorage(key: string, kits: Record<string, ServicingModelKit>): void {
  try {
    localStorage.setItem(key, JSON.stringify(kits));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSavedServicingKits(): Record<string, ServicingModelKit> {
  return readKitsFromStorage(LOCAL_SAVED_KITS_KEY);
}

export async function saveServicingModelKit(
  kit: Omit<ServicingModelKit, 'updatedAt'>
): Promise<ServicingModelKit> {
  const safeKey = slugifyModelKey(kit.modelKey || kit.modelName);
  const safeName = clampStr(kit.modelName, 120);
  const saved: ServicingModelKit = {
    modelKey: safeKey,
    modelName: safeName,
    labourAmt:
      Number.isFinite(kit.labourAmt) && kit.labourAmt >= 0
        ? Math.min(1000000, kit.labourAmt)
        : 0,
    notes: clampStr(kit.notes, 400),
    slots: kit.slots.slice(0, 24).map((s, idx) => sanitizeSlot(s, idx)),
    updatedAt: new Date(),
  };

  const current = readKitsFromStorage(LOCAL_SAVED_KITS_KEY);
  current[safeKey] = saved;
  writeKitsToStorage(LOCAL_SAVED_KITS_KEY, current);
  return saved;
}

export async function deleteServicingModelKit(modelKey: string): Promise<void> {
  const safeKey = slugifyModelKey(modelKey);
  const current = readKitsFromStorage(LOCAL_SAVED_KITS_KEY);
  delete current[safeKey];
  writeKitsToStorage(LOCAL_SAVED_KITS_KEY, current);
}

export function loadLocalServicingDrafts(): Record<string, ServicingModelKit> {
  return readKitsFromStorage(LOCAL_DRAFTS_KEY);
}

export function saveLocalServicingDrafts(drafts: Record<string, ServicingModelKit>): void {
  writeKitsToStorage(LOCAL_DRAFTS_KEY, drafts);
}
