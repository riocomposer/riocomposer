import type { Infer } from "./schema";
import { schema } from "./schema-builder";

// =============================================================================
// SERIES DATA (for Line, Bar, Area charts)
// =============================================================================

/**
 * Configuration for series charts.
 * Defines which data keys represent the series and their display properties.
 */
export const seriesConfigSchema = schema.object({
  /** The data key field names that represent numeric series (e.g., ["desktop", "mobile"]) */
  keys: schema.array(schema.string()),
  /** Optional labels for each key (e.g., { desktop: "Desktop Users" }) */
  labels: schema.object({}).optional(),
  /** Optional colors for each key (e.g., { desktop: "var(--chart1)" }) */
  colors: schema.object({}).optional(),
});

/**
 * A single data point in a series chart.
 * The 'category' is the x-axis label (e.g., "January", "Q1", "2024-01").
 * Additional numeric fields are the data series values (e.g., desktop: 186, mobile: 80).
 *
 * Uses .catchall(schema.number()) to allow dynamic numeric fields beyond 'category'.
 */
export const seriesDataPointSchema = schema
  .object({
    category: schema.string(),
  })
  .catchall(schema.number());

/**
 * Complete series data response from an endpoint.
 * Used for Line, Bar, and Area charts.
 */
export const seriesDataSchema = schema.object({
  type: schema.string(), // "series"
  config: seriesConfigSchema,
  data: schema.array(seriesDataPointSchema),
});

export type SeriesConfig = Infer<typeof seriesConfigSchema>;
// The schema uses .catchall(schema.number()) for runtime validation of dynamic fields.
// TypeScript type is manually extended with Record<string, number> for type safety.
export type SeriesDataPoint = Infer<typeof seriesDataPointSchema> &
  Record<string, number>;
export type SeriesData = {
  type: "series";
  config: SeriesConfig;
  data: SeriesDataPoint[];
};

// =============================================================================
// PROPORTIONAL DATA (for Pie, Donut charts)
// =============================================================================

/**
 * A single segment in a proportional chart.
 * Note: Colors are automatically assigned by the frontend based on index.
 */
export const proportionalDataItemSchema = schema.object({
  label: schema.string(),
  value: schema.number(),
});

/**
 * Complete proportional data response from an endpoint.
 * Used for Pie and Donut charts.
 */
export const proportionalDataSchema = schema.object({
  type: schema.string(), // "proportional"
  data: schema.array(proportionalDataItemSchema),
});

export type ProportionalDataItem = Infer<typeof proportionalDataItemSchema>;
export type ProportionalData = {
  type: "proportional";
  data: Array<ProportionalDataItem & { fill?: string }>;
};

// =============================================================================
// KPI DATA (single value display)
// =============================================================================

/**
 * KPI/stat widget data for displaying a single metric.
 */
export const kpiDataSchema = schema.object({
  type: schema.string(), // "kpi"
  value: schema.string(),
  label: schema.string().optional(),
  trend: schema.string().optional(),
  trendDirection: schema.string().optional(), // "up" | "down" | "neutral"
});

export type KpiData = {
  type: "kpi";
  value: string;
  label?: string;
  trend?: string;
  trendDirection?: "up" | "down" | "neutral";
};

// =============================================================================
// TABLE DATA (rows of data)
// =============================================================================

/**
 * Column definition for table widgets.
 */
export const tableColumnSchema = schema.object({
  key: schema.string(),
  label: schema.string(),
  width: schema.string().optional(),
});

/**
 * Complete table data response from an endpoint.
 * Uses passthrough() for rows to allow any properties in the row objects.
 */
export const tableDataSchema = schema.object({
  type: schema.string(), // "table"
  columns: schema.array(tableColumnSchema),
  rows: schema.array(schema.object({}).passthrough()), // Record<string, unknown>[]
});

export type TableColumn = Infer<typeof tableColumnSchema>;
export type TableData = {
  type: "table";
  columns: TableColumn[];
  rows: Record<string, unknown>[];
};

// =============================================================================
// WIDGET DATA UNION
// =============================================================================

/**
 * Union of all possible widget data types.
 */
export type WidgetData = SeriesData | ProportionalData | KpiData | TableData;

/**
 * Widget data type discriminator.
 */
export type WidgetDataType = "series" | "proportional" | "kpi" | "table";
