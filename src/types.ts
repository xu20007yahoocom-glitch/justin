export interface PriceHistoryPoint {
  timestamp: number;
  price: number;
}

/** 與既有 Yahoo 行情資料提供者相容的歷史價格點名稱。 */
export type HistoricalDataPoint = PriceHistoryPoint;

export type QuoteStatus = "ok" | "stale" | "unavailable";
export type PriceAdjustment = "split_adjusted_not_dividend_adjusted" | "unknown";

export interface StockQuote {
  symbol: string;
  companyName: string;
  status: QuoteStatus;
  source: string | null;
  unavailableReason: string | null;
  range: string;
  currency: string | null;
  priceAdjustment: PriceAdjustment;
  timezone: string | null;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  previousClose: number | null;
  rangeChange: number | null;
  rangeChangePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  marketTime: string | null;
  fetchedAt: string;
  lastSuccessAt: string | null;
  history: PriceHistoryPoint[];
}

export type Trend = "UP" | "DOWN" | "SIDEWAYS";
export type ConfidenceLevel = "high" | "medium" | "low";

export interface TechnicalIndicators {
  smaShort: number | null;
  smaLong: number | null;
  smaShortPeriod: number | null;
  smaLongPeriod: number | null;
  trend: Trend;
  momentumPercent: number | null;
  volatilityPercent: number | null;
  supportLevel: number | null;
  resistanceLevel: number | null;
  pricePositionInRange: number | null;
  volumeNote: string;
  historyPoints: number;
  dataSufficiency: ConfidenceLevel;
}

/** 僅使用產品需求指定的兩種可視信心標記。 */
export type DataConfidence =
  | "API 實測"
  | "AI 綜合判斷，非即時財報數據";

export type AnalysisSource =
  | "Finnhub Profile2"
  | "Finnhub Metric"
  | "Finnhub Financials Reported"
  | "Finnhub Revenue Breakdown"
  | "FMP Income Statement（年報／可能延遲）"
  | "Yahoo Finance"
  | "Gemini 推理"
  | "模擬分析 fallback"
  | "Unavailable";

export type MarketScope = "US" | "HK" | "CN" | "OTHER";

export type UnavailableReason =
  | "非美股，Finnhub Free 基本面未覆蓋"
  | "FINNHUB_API_KEY 未設定"
  | "Finnhub 端點權限不足"
  | "Finnhub 額度已達上限"
  | "Finnhub 回傳無此欄位"
  | "Finnhub 請求失敗"
  | "FMP_API_KEY 未設定"
  | "FMP 端點權限不足"
  | "FMP 額度已達上限"
  | "FMP 回傳無此欄位"
  | "FMP 請求失敗"
  | "公司未揭露業務營收拆分"
  | "尚無可用資料";

export interface SourceAttribution {
  dataConfidence: DataConfidence;
  source: AnalysisSource;
  endpoint: string | null;
  periodEnd: string | null;
  fetchedAt: string | null;
  isStale: boolean;
}

/**
 * 所有面板欄位均以這個 wrapper 表達來源。value 為 null 時，
 * UI 只能顯示「需查證」或「佔比未知」，不得臆造數字。
 */
export interface SourcedField<T> extends SourceAttribution {
  value: T | null;
  sourceField: string | null;
  unavailableReason: UnavailableReason | null;
}

export interface CompanyBackground {
  companyName: SourcedField<string>;
  industry: SourcedField<string>;
  marketCapitalization: SourcedField<number>;
  marketCapitalizationCurrency: SourcedField<string>;
  exchange: SourcedField<string>;
  ipoDate: SourcedField<string>;
  logoUrl: SourcedField<string>;
  country: SourcedField<string>;
  /** 僅是 AI 對已知事實的定性定位，禁止未支撐的精確財務數字。 */
  positioning: SourcedField<string>;
}

export type CatalystDirection = "正面" | "負面" | "中性" | "待驗證";

export interface Catalyst {
  title: SourcedField<string>;
  direction: SourcedField<CatalystDirection>;
  rationale: SourcedField<string>;
  evidence: SourcedField<string>;
}

export interface RevenueBusiness {
  name: SourcedField<string>;
  description: SourcedField<string>;
  revenueSharePercent: SourcedField<number>;
  revenueAmount: SourcedField<number>;
  revenueUnit: SourcedField<string>;
  axis: SourcedField<string>;
}

export interface Competitor {
  name: SourcedField<string>;
  comparison: SourcedField<string>;
}

export interface CompetitiveAdvantage {
  summary: SourcedField<string>;
  limitations: SourcedField<string>;
}

export interface FinancialMetricSet {
  pe: SourcedField<number>;
  pb: SourcedField<number>;
  eps: SourcedField<number>;
  roe: SourcedField<number>;
  grossMargin: SourcedField<number>;
  week52High: SourcedField<number>;
  week52Low: SourcedField<number>;
  revenue: SourcedField<number>;
  netIncome: SourcedField<number>;
}

/** 使用者要求的結構化分析主契約。 */
export interface StockAnalysis {
  schemaVersion: "1.0";
  symbol: string;
  finnhubSymbol: string | null;
  marketScope: MarketScope;
  generatedAt: string;
  companyBackground: CompanyBackground;
  oneLineSummary: SourcedField<string>;
  catalysts: Catalyst[];
  topRevenueBusinesses: RevenueBusiness[];
  competitors: Competitor[];
  competitiveAdvantage: CompetitiveAdvantage;
  financialMetrics: FinancialMetricSet;
}

export interface AnalysisNewsItem {
  title: string;
  source: string;
  sentiment: "positive" | "negative" | "neutral";
  url?: string;
}

export interface AnalysisSourceLink {
  title: string;
  uri: string;
}

/** 真实宏观数据的可点击来源，时间为该来源返回的观测／文章时间。 */
export type GlobalMacroProvider = "FRED" | "EIA" | "GDELT" | "USGS" | "Mining.com" | "BBC News" | "UN News" | "Federal Reserve" | "European Central Bank";

export interface GlobalMacroSource {
  provider: GlobalMacroProvider;
  title: string;
  url: string;
  dataTime: string | null;
}

/** 单条数据从不使用估算值或占位数字；不可用时 value 固定为“暂无可靠资料”。 */
export type GlobalMacroCacheStatus = "fresh" | "stale" | "stale_refreshing" | "stale_cooldown" | "unavailable_refreshing" | "unavailable_cooldown";

export interface GlobalMacroItem {
  label: string;
  value: string;
  unit: string | null;
  dataTime: string | null;
  source: GlobalMacroSource | null;
  note: string;
  /** Provider cache metadata; dataTime remains the source observation/article time. */
  cacheUpdatedAt?: string | null;
  cacheStatus?: GlobalMacroCacheStatus;
  available: boolean;
}

/** 五个真实数据板块之一，每项显示数据来源与数据时间。 */
/** 同一国家的多个宏观指标；每个条目独立保留单位、观测时间与来源。 */
export interface GlobalMacroCountryGroup {
  country: string;
  updatedAt: string | null;
  items: GlobalMacroItem[];
  available: boolean;
}

export interface GlobalMacroSection {
  title: string;
  summary: string;
  updatedAt: string | null;
  items: GlobalMacroItem[];
  /** 国家级板块使用；缺失时代表该板块仅含非分组项目。 */
  countries?: GlobalMacroCountryGroup[];
  sources: GlobalMacroSource[];
}

/** USGS 年度矿产数据的国家级条目。生产与储量的单位必须分别显示，避免跨矿产误读。 */
export interface CriticalMineralCountryStat {
  country: string;
  production: string | null;
  reserves: string | null;
}

/** 单一矿产的 USGS 年度静态数据；所有数字均为来源原文字符串，绝不转换或估算。 */
export interface CriticalMineralRecord {
  id: string;
  name: string;
  productionYear: string | null;
  reserveYear: string | null;
  productionUnit: string | null;
  reserveUnit: string | null;
  globalProduction: string | null;
  globalReserves: string | null;
  countries: CriticalMineralCountryStat[];
  source: GlobalMacroSource;
  note: string;
  available: boolean;
}

/** 关键矿产由 USGS 年度储量／产量与 Mining.com RSS 新闻两栏组成。 */
export interface CriticalMineralsSection {
  title: string;
  summary: string;
  updatedAt: string | null;
  minerals: CriticalMineralRecord[];
  news: GlobalMacroItem[];
  sources: GlobalMacroSource[];
}

export interface GlobalMacroReference {
  available: boolean;
  dataNature: "真实数据整理，非实时，定期更新";
  generatedAt: string;
  cachedAt: string | null;
  isStale: boolean;
  sources: GlobalMacroSource[];
  criticalMinerals: CriticalMineralsSection;
  preciousMetals: GlobalMacroSection;
  energyPrices: GlobalMacroSection;
  countryEnergy: GlobalMacroSection;
  centralBankRates: GlobalMacroSection;
  geopoliticalNews: GlobalMacroSection;
  unavailableReason: string | null;
}

/** 舊版推薦與技術面卡片仍可使用；新增欄位皆來自 StockAnalysis。 */
export interface AnalysisResult extends StockAnalysis {
  companyName: string;
  lastAnalyzed: string;
  recommendation: "BUY" | "HOLD" | "SELL" | "NEUTRAL";
  recommendationReason: string;
  confidenceLevel: ConfidenceLevel;
  dataLimitations: string[];
  technicalSummary: {
    trend: Trend;
    movingAverageNote: string;
    momentumNote: string;
    volumePriceNote: string;
    supportLevel: number | null;
    resistanceLevel: number | null;
    summary: string;
  };
  valuation: {
    assessment: "UNDERVALUED" | "FAIR" | "OVERVALUED" | "INSUFFICIENT_DATA";
    reasoning: string;
  };
  risks: string[];
  summary: string;
  outlook: string;
  recentNews: AnalysisNewsItem[];
  sources: AnalysisSourceLink[];
}

/** 相容現有 React 元件的 import 名稱。 */
export type AIAnalysisResult = AnalysisResult;

export interface AnalysisContext {
  quote: StockQuote;
  technicals: TechnicalIndicators;
  locale: string;
  marketScope: MarketScope;
  finnhubSymbol: string | null;
  finnhubSupported: boolean;
  companyBackgroundBase: CompanyBackground;
  financialMetrics: FinancialMetricSet;
  revenueBusinesses: RevenueBusiness[];
  unavailable: Array<{ field: string; reason: UnavailableReason }>;
  /** 僅在至少一個實測基本面欄位存在時為非 null。 */
  fundamentals: FinancialMetricSet | null;
  analystRatings: null;
}

/** 下列介面保留給既有引用，不用於新的結構化面板。 */
export interface FundamentalsData {
  peRatio: number | null;
  pbRatio: number | null;
  eps: number | null;
  roe: number | null;
  grossMarginPercent: number | null;
  revenueGrowthPercent: number | null;
  marketCap: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

export interface AnalystRatingsData {
  averageRating: string | null;
  priceTarget: number | null;
  numAnalysts: number | null;
  distribution: { buy: number | null; hold: number | null; sell: number | null };
}

export interface CompanyProfile {
  name: string | null;
  industry: string | null;
  exchange: string | null;
  ipoDate: string | null;
  marketCap: number | null;
  website: string | null;
}

export interface PortfolioItem {
  symbol: string;
  securityId?: string;
  exchange?: CompanyExchange;
  shares: number;
  /** 加權平均持有成本；與 PortfolioCalculator 的 persisted 資料格式一致。 */
  avgCost: number;
  /** 可選的自動停損觸發價格。 */
  stopLossPrice?: number;
  [key: string]: unknown;
}

export type CompanyExchange = "NASDAQ" | "NYSE" | "NYSE_AMERICAN";
export type CompanySecurityType = "common_stock" | "adr" | "unknown";

export interface CompanyDirectoryRecord {
  company: {
    id: string | null;
    name: string;
    summary: string | null;
    country: string | null;
    sector: string | null;
    industry: string | null;
    website: string | null;
  };
  security: {
    id: string;
    symbol: string;
    sourceSymbol: string;
    quoteSymbol: string | null;
    exchange: CompanyExchange;
    exchangeName: string;
    market: string | null;
    mic: string;
    type: CompanySecurityType;
    rawType: string | null;
    classificationBasis: string;
  };
  source: {
    name: "FinanceDatabase";
    version: string;
    updatedAt: string;
  };
}

export interface CompanyDirectoryExchangeStats {
  sourceRecords: number;
  activeRecords: number;
  delistedRecords: number;
  excludedRecords: number;
  importedRecords: number;
}

export interface CompanyDirectoryMetadata {
  source: "FinanceDatabase";
  sourceCommit: string;
  generatedAt: string;
  sourceRecordCount: number;
  activeRecordCount: number;
  delistedRecordCount: number;
  excludedRecordCount: number;
  duplicateRecordsRemoved: number;
  recordCount: number;
  exchangeStats: Record<CompanyExchange, CompanyDirectoryExchangeStats>;
  exchangeCounts: Record<CompanyExchange, number>;
  securityTypeCounts: Record<CompanySecurityType, number>;
  excludedByReason: Record<string, number>;
  sourceFieldAudit: {
    columns: string[];
    columnsByFile: Record<string, string[]>;
    securityTypeColumns: string[];
    etfFundIdentifierColumns: string[];
    listingStatusColumn: string | null;
    exchangeColumn: string | null;
    micColumn: string | null;
    marketColumn: string | null;
    fieldMappings: Record<string, string | null>;
  };
  exclusionAudit: {
    sourceIdentified: {
      delistedRecordCount: number;
      activeInstrumentRecordCount: number;
      byReason: Record<string, number>;
    };
    inferredByName: {
      recordCount: number;
      byReason: Record<string, number>;
      samples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
      possibleEquitySamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
      possibleEquityRecordCount: number;
      possibleMultipleClassSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
      possibleMultipleClassRecordCount: number;
    };
  };
  classificationBasisCounts: Record<string, number>;
  filteringRules: string[];
}

export interface CompanyDirectorySnapshot {
  metadata: CompanyDirectoryMetadata;
  records: CompanyDirectoryRecord[];
}

export interface CompanyDirectorySearchResponse {
  records: CompanyDirectoryRecord[];
  resultCount: number;
  page: number;
  pageSize: number;
  directoryCount: number;
  metadata: CompanyDirectoryMetadata;
  facets: {
    exchanges: CompanyExchange[];
    securityTypes: CompanySecurityType[];
    sectors: string[];
    industries: string[];
    hasUnclassifiedSector: boolean;
    hasUnclassifiedIndustry: boolean;
  };
}
