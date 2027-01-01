export type CanonicalItemName =
  | 'Engine Oil'
  | 'Air Filter (Primary)'
  | 'Air Filter (Secondary)'
  | 'Fuel Filter'
  | 'Oil Filter';

export type AceCategory = 'ACE' | 'Non ACE';

export type GoodwillGroupKey =
  | 'ace'
  | 'tata_intra'
  | '207_xenon'
  | 'non_ace_407_1109'
  | 'non_ace_above_1109'
  | 'bus';

export type ServiceBucket = 'free' | 'chargeable';

export interface ItemCatalogEntry {
  sl: string;
  itemCode: string;
  normalizedCode: string;
  description: string;
  rawItemName: string;
  canonicalName: CanonicalItemName | null;
  packSize: number;
  rawPackSize: string;
  unit: string;
}

export interface JobCardLookupEntry {
  sl: string;
  jobCardNo: string;
  normalizedJobCard: string;
  compactJobCard: string;
  serviceType: string;
  jobDate: string;
  isoDate?: string | null;
  customerName: string;
  model: string;
  vehRegNo: string;
  rawKm?: string;
  km?: number;
  engineNo?: string;
  chassisNo?: string;
  floorGroup?: string;
  closeStatus?: string;
  billStatus?: string;
  labourAmt?: number;
  spareAmt?: number;
}

export interface AceModelMappingEntry {
  sl: string;
  model: string;
  normalizedModel: string;
  compactModel: string;
  aceCategory: AceCategory | null;
  goodwillGroup?: GoodwillGroupKey | null;
  rawGoodwillGroup?: string;
}

export interface IssueRecord {
  id: string;
  sl: string;
  purchaseType: string;
  itemCode: string;
  normalizedCode: string;
  description: string;
  additionalDescription: string;
  group: string;
  jobCardNo: string;
  normalizedJobCard: string;
  rawIssueDate: string;
  issueDate: Date | null;
  isoDate: string | null;
  issueType: string;
  serviceBucket: ServiceBucket;
  rawQty: number;
  effectiveQty: number;
  packSizeApplied: number;
  unitPrice: number;
  amount: number;
  model: string;
  rawAceStatus: string;
  aceCategory: AceCategory | null;
  catalogMatch: ItemCatalogEntry | null;
  canonicalName: CanonicalItemName | null;
}

export interface BucketMetrics {
  qty: number;
  jobCardCount: number;
  jobCards: string[];
  lineCount: number;
}

export interface DeclarationRowMetrics {
  rowKey: string;
  slNo: string;
  itemName: CanonicalItemName;
  subLabel?: string;
  aceCategory?: AceCategory;
  measure: string;
  free: BucketMetrics;
  chargeable: BucketMetrics;
  totalQty: number;
  totalJobCardCount: number;
  totalJobCards: string[];
  totalAmount: number;
  unclassifiedAceCount: number;
}

export interface JobCardSummary {
  normalizedJobCard: string;
  jobCardNo: string;
  issueDates: string[];
  latestIsoDate: string;
  issueTypes: string[];
  models: string[];
  aceCategories: AceCategory[];
  hasFree: boolean;
  hasChargeable: boolean;
  totalOilLiters: number;
  totalFilterPieces: number;
  totalAmount: number;
  items: IssueRecord[];
}

export interface DeclarationNotes {
  declared: string;
  remarks: string;
}

export interface HeaderMatchStatus {
  tabName: string;
  headers: string[];
  rowCount: number;
  missingColumns: string[];
}

export interface ComputedReport {
  rows: {
    engineOilAce: DeclarationRowMetrics;
    engineOilNonAce: DeclarationRowMetrics;
    engineOilCombinedQty: number;
    engineOilTotalUniqueJobCards: number;
    airFilterPrimary: DeclarationRowMetrics;
    airFilterSecondary: DeclarationRowMetrics;
    fuelFilter: DeclarationRowMetrics;
    oilFilter: DeclarationRowMetrics;
  };
  orderedRows: DeclarationRowMetrics[];
  kpis: {
    uniqueJobCards: number;
    freeJobCards: number;
    chargeableJobCards: number;
    totalOilLiters: number;
    aceOilLiters: number;
    nonAceOilLiters: number;
    totalFiltersIssued: number;
    totalAmount: number;
    matchedLineItems: number;
    unmatchedIssueCodes: number;
    invalidDateRows: number;
  };
  matchedIssues: IssueRecord[];
  jobCards: JobCardSummary[];
  itemCodeUsage: Record<string, { qty: number; jobCardCount: number; lineCount: number }>;
  unmatchedCodesList: { code: string; description: string; count: number }[];
  lookupDiagnostics: {
    oilRowsTotal: number;
    jobCardsMatchedModel: number;
    modelsMatchedAce: number;
    unmatchedJobCards: { jobCardNo: string; count: number }[];
    unmatchedModels: { model: string; count: number }[];
  };
  dateBounds: { minIso: string | null; maxIso: string | null };
  issueReportTotalRows: number;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
}

export interface AppSettings {
  appsScriptUrl: string;
  spreadsheetInput: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  issueReportTab: string;
  itemListTab: string;
  openJobCardTab: string;
  aceMappingTab: string;
  currentStockTab: string;
  fleetCustomerTab?: string;
  revenueReportTab?: string;
  grvReceiptTab?: string;
  alternativeCodeTab?: string;
  modelPartsTab?: string;
  pcbuTab?: string;
  tongiStockTab?: string;
  tongiOpenJobCardTab?: string;
  tongiIssueReportTab?: string;
  workshopName: string;
  multiplyOilByPackSize: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

export type InventoryPriceSegment = 'mrp' | 'pts' | 'otc';

export type InventoryWindow = '12m' | '6m' | '3m' | '30d' | 'all';

export type InventoryStatus =
  | 'out_of_stock'
  | 'critical'
  | 'reorder'
  | 'healthy'
  | 'slow'
  | 'dead'
  | 'no_movement';

export type FmsClass = 'F' | 'M' | 'S' | 'N';

export type AbcClass = 'A' | 'B' | 'C' | 'N';

export type InventoryPurchaseTypeFilter = 'ALL' | 'FP' | 'LP';

export type InventoryItemScope = 'parts' | 'lubricant' | 'all';

export interface CurrentStockEntry {
  sl: string;
  itemCode: string;
  normalizedCode: string;
  alternatorItemCode: string;
  description: string;
  mrp: number;
  ptsOfferPrice: number;
  otcOfferPrice: number;
  type: string;
  fastLocal: string;
  qty: number;
  location: string;
  o2: string;
  group: string;
  cat: string;
  model: string;
  ob: string;
  spdStock: number;
  spdTr: number;
  kpWh: number;
  totalWarehouseStock: number;
}

export interface InventoryMonthlyPoint {
  monthKey: string; // YYYY-MM
  label: string;    // e.g. Dec 26
  qty: number;
  amount: number;
  uniqueJobCards: number;
}

export interface InventoryPartAnalytics {
  normalizedCode: string;
  itemCode: string;
  alternatorItemCode: string;
  description: string;
  model: string;
  type: string;
  fastLocal: string;
  group: string;
  cat: string;
  location: string;
  o2: string;
  inStockSheet: boolean;
  isLubricant: boolean;
  purchaseTypeLabel: string; // 'FP Items' | 'LP Items' | 'FP & LP' | ''
  mrp: number;
  ptsOfferPrice: number;
  otcOfferPrice: number;
  currentQty: number;
  ob: string;
  spdStock: number;
  spdTr: number;
  kpWh: number;
  totalWarehouseStock: number;
  issuedQtyInWindow: number;
  issuedValueInWindow: number;
  consumptionValueActive: number;
  issueLinesInWindow: number;
  uniqueJobCardsInWindow: number;
  hasEverIssued: boolean;
  everIssuedQty: number;
  lastIssuedIso: string | null;
  avgMonthlyQty: number;
  avgDailyQty: number;
  stockCoverDays: number | null; // null if no consumption (infinite cover)
  reorderLevelQty: number;
  recommendedMonthlyStock: number;
  recommendedOrderQty: number;
  status: InventoryStatus;
  fmsClass: FmsClass;
  abcClass: AbcClass;
  qtySharePct: number;
  valueSharePct: number;
  priorityTier: number;
  priorityRank: number;
  priorityReason: string;
  monthlySeries: InventoryMonthlyPoint[];
}

export interface InventoryCategoryBreakdown {
  name: string;
  skuCount: number;
  stockQty: number;
  issuedQty: number;
  reorderCount: number;
}

export interface InventoryClassSummary {
  key: string;
  label: string;
  skuCount: number;
  issuedQty: number;
  consumptionValue: number;
  stockQty: number;
  stockValue: number;
  reorderCount: number;
}

export interface InventoryReport {
  windowLabel: string;
  effectivePurchaseType: InventoryPurchaseTypeFilter;
  windowStartIso: string | null;
  windowEndIso: string | null;
  daysInWindow: number;
  monthsInWindow: number;
  actualMonthsInSheet: number;
  stockUpdatedAt: string;
  warehouseUpdatedAt: string;
  parts: InventoryPartAnalytics[];
  monthlyTotals: InventoryMonthlyPoint[];
  categoryBreakdown: InventoryCategoryBreakdown[];
  modelBreakdown: InventoryCategoryBreakdown[];
  fmsSummary: InventoryClassSummary[];
  abcSummary: InventoryClassSummary[];
  purchaseTypeSummary: InventoryClassSummary[];
  fmsAbcMatrix: Record<FmsClass, Record<AbcClass, number>>;
  kpis: {
    totalSkus: number;
    partsSkuCount: number;
    lubricantSkuCount: number;
    activeSkus: number;
    outOfStockCount: number;
    criticalCount: number;
    reorderCount: number;
    totalAlertCount: number;
    healthyCount: number;
    slowCount: number;
    deadStockCount: number;
    neverIssuedInStockCount: number;
    neverIssuedInStockUnits: number;
    neverIssuedInStockValueMrp: number;
    neverIssuedInStockValuePts: number;
    neverIssuedInStockValueOtc: number;
    neverIssuedAllTimeCount: number;
    totalStockUnits: number;
    totalWarehouseUnits: number;
    totalAvgMonthlyUnits: number;
    totalAvgDailyUnits: number;
    totalIssuedUnits: number;
    totalStockValueMrp: number;
    totalStockValuePts: number;
    totalStockValueOtc: number;
    totalWarehouseValueMrp: number;
    totalWarehouseValuePts: number;
    totalWarehouseValueOtc: number;
    orderBudgetMrp: number;
    orderBudgetPts: number;
    orderBudgetOtc: number;
    skusToOrderCount: number;
    totalRecommendedOrderUnits: number;
    totalIssuedAmount: number;
    fpIssuedQty: number;
    lpIssuedQty: number;
    fCount: number;
    mCount: number;
    sCount: number;
    aCount: number;
    bCount: number;
    cCount: number;
    excludedTransferRows: number;
    excludedTransferQty: number;
  };
}

export interface InventorySettings {
  window: InventoryWindow;
  priceSegment: InventoryPriceSegment;
  purchaseType: InventoryPurchaseTypeFilter;
  itemScope: InventoryItemScope;
  reorderCoverDays: number;
  targetStockMonths: number;
}

