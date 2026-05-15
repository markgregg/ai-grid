import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  useRef,
  useState,
} from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  ModuleRegistry,
  type ColDef,
} from "ag-grid-community";
import styles from "./AiGrid.module.css";

ModuleRegistry.registerModules([AllCommunityModule]);

// ── Internal AI icon ─────────────────────────────────────────────────────────

function AiIconSvg(): JSX.Element {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2 L8.9 6.1 L13 7 L8.9 7.9 L8 12 L7.1 7.9 L3 7 L7.1 6.1 Z" />
      <path d="M12.5 1 L12.85 2.65 L14.5 3 L12.85 3.35 L12.5 5 L12.15 3.35 L10.5 3 L12.15 2.65 Z" />
      <circle cx="3.5" cy="13" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AiGridProps {
  /** The chat completions endpoint URL (e.g. https://openrouter.ai/api/v1/chat/completions). */
  chatUrl: string;
  /** Bearer API key sent in the Authorization header. */
  apiKey: string;
  /** Model name passed in the request body. Defaults to "gpt-3.5-turbo". */
  model?: string;
  /** Optional CSS class added to the root element. */
  className?: string;
  /** Color scheme override. Defaults to "auto" (follows OS preference). */
  colorScheme?: "light" | "dark" | "auto";
  /** Placeholder text shown in the prompt input. */
  placeholder?: string;
}

interface GridState {
  columnDefs: ColDef[];
  rowData: Record<string, unknown>[];
}

// ── CSV helpers ───────────────────────────────────────────────────────────────

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (const char of line) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/** Given text that may start with a label line (e.g. "column definitions:"),
 *  skips any non-CSV prose lines and returns the raw CSV content underneath.
 *  Returns null when no CSV-looking content is found. */
function extractCsvFromSection(text: string): string | null {
  const lines = text.split("\n");
  // Find first line that looks like CSV (contains a comma and isn't just a label)
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.includes(",") && !line.endsWith(":") && line !== "") {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) return null;
  return lines.slice(startIdx).join("\n").trim();
}

/** Extract [dataCsv, colDefCsv | null] from the model response.
 *
 *  Priority order:
 *  1. Structured delimiters: RowData:<START>…<END> / Column Definitions<START>…<END>
 *  2. Two or more markdown code fences → first = data, second = col defs.
 *  3. One code fence (data) + a "column def" labelled plain-text section.
 *  4. No fences: split on "column def" label → before = data, after = col defs.
 *  5. Fallback: two blank-line-separated blocks that contain commas.
 */
function extractCSVBlocks(text: string): [string, string | null] {
  // Normalise literal \n escape sequences the model may emit.
  const normalised = text.replace(/\\n/g, "\n");

  // ── Strategy 1a: <START>…<END> delimiter format ──────────────────────────
  const rowDataDelimMatch = normalised.match(/RowData\s*:\s*<START>([\s\S]*?)<END>/i);
  const colDefDelimMatch = normalised.match(/Column\s+Definitions?\s*<START>([\s\S]*?)<END>/i);
  if (rowDataDelimMatch) {
    return [rowDataDelimMatch[1].trim(), colDefDelimMatch ? colDefDelimMatch[1].trim() : null];
  }

  // ── Strategy 1b: RowData: label — content runs to Column Definitions or EOF
  // Handles: "RowData:\n<csv rows>\n\nColumn Definitions:\n<csv rows>"
  const rowDataLabelMatch = normalised.match(
    /RowData\s*:\s*\n([\s\S]*?)(?=\n\s*\nColumn\s+Def|\nColumn\s+Def|$)/i,
  );
  const colDefLabelMatch = normalised.match(
    /Column\s+Definitions?\s*:\s*\n([\s\S]+)/i,
  );
  if (rowDataLabelMatch) {
    return [
      rowDataLabelMatch[1].trim(),
      colDefLabelMatch ? colDefLabelMatch[1].trim() : null,
    ];
  }

  // ── Strategy 2: collect all code-fenced blocks ──────────────────────────
  const fenceMatches = [...normalised.matchAll(/```(?:csv|CSV)?\s*\n([\s\S]*?)```/g)];
  if (fenceMatches.length >= 2) {
    return [fenceMatches[0][1].trim(), fenceMatches[1][1].trim()];
  }

  // ── Strategy 3: one fence + a labelled plain-text col-def section ───────
  if (fenceMatches.length === 1) {
    const withoutFence = normalised.replace(/```[\s\S]*?```/, "").trim();
    const colDefSectionMatch = withoutFence.match(
      /column\s+def(?:initions?)?[^\n]*\n([\s\S]+)/i,
    );
    if (colDefSectionMatch) {
      const colDefCsv = extractCsvFromSection(colDefSectionMatch[1]);
      return [fenceMatches[0][1].trim(), colDefCsv];
    }
    return [fenceMatches[0][1].trim(), null];
  }

  // ── Strategy 4: no fences — split on a "column def" label ───────────────
  // extractCsvFromSection strips any leading label lines (e.g. "RowData:") so
  // they never end up as the first header row of the data CSV.
  const colDefLabelIdx = normalised.search(/column\s+def(?:initions?)?/i);
  if (colDefLabelIdx !== -1) {
    const dataPart = normalised.slice(0, colDefLabelIdx).trim();
    const defPart = normalised.slice(colDefLabelIdx);
    const colDefSectionMatch = defPart.match(
      /column\s+def(?:initions?)?[^\n]*\n([\s\S]+)/i,
    );
    const colDefCsv = colDefSectionMatch
      ? extractCsvFromSection(colDefSectionMatch[1])
      : null;

    const dataBlock = extractCsvFromSection(dataPart) ?? dataPart;

    return [dataBlock, colDefCsv];
  }

  // ── Strategy 5: blind split on blank lines ───────────────────────────────
  const blocks = normalised
    .trim()
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter((b) => b.includes(","));
  return blocks.length >= 2
    ? [blocks[0], blocks[1]]
    : [blocks[0] ?? normalised.trim(), null];
}

function normaliseKey(s: string): string {
  return s.toLowerCase().replace(/[\s_\-]/g, "");
}

interface ColMeta {
  columnType: string;
  dataType: string;
  currencySymbol: string;
}

/** Values the model uses to mean "no currency" — treat as empty. */
const NO_CURRENCY_VALUES = new Set(["n/a", "na", "none", "null", "-", ""]);

/** Sentinel strings that represent a missing/null value in typed columns. */
const NULL_SENTINELS = new Set(["n/a", "na", "none", "null", "-", ""]);

/** Broad data-type categories derived from the model's "data type" field. */
const NUMERIC_TYPES = new Set(["integer", "int", "numeric", "decimal", "float", "double", "number"]);
const DATE_TYPES = new Set(["date", "datetime"]);
const BOOL_TYPES = new Set(["boolean", "bool"]);

/** Coerce a raw CSV string to the appropriate JS type for ag-grid.
 *  Null-sentinel values (N/A, none, etc.) become null for all typed columns. */
function coerceValue(raw: string, dataType: string): unknown {
  const dt = normaliseKey(dataType);
  if (NUMERIC_TYPES.has(dt)) {
    if (NULL_SENTINELS.has(raw.trim().toLowerCase())) return null;
    const n = Number(raw.replace(/,/g, ""));
    return isNaN(n) ? null : n;
  }
  if (BOOL_TYPES.has(dt)) {
    if (NULL_SENTINELS.has(raw.trim().toLowerCase())) return null;
    const lower = raw.trim().toLowerCase();
    if (lower === "true" || lower === "yes" || lower === "1") return true;
    if (lower === "false" || lower === "no" || lower === "0") return false;
    return null;
  }
  if (DATE_TYPES.has(dt)) {
    if (NULL_SENTINELS.has(raw.trim().toLowerCase())) return null;
    return raw.trim();
  }
  return raw; // string / categorical — keep as-is
}

/** Build a colName→dataType map from the column-definitions CSV.
 *  Both the original name and its normalised form are stored as keys.
 *  When the model omits a header row and goes straight to data, falls back to
 *  the fixed column order the prompt requests: name=0, dataType=1. */
function extractDataTypeMap(defCsv: string): Map<string, string> {
  const lines = defCsv.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 1) return new Map();

  const hdrs = parseCSVLine(lines[0]).map(normaliseKey);
  const nameIdx = hdrs.findIndex(
    (h) => h === "name" || h === "columnname" || (h.startsWith("column") && h.includes("name")),
  );
  const dtIdx = hdrs.findIndex(
    (h) => h === "datatype" || h === "type" || (h.includes("data") && h.includes("type")),
  );

  // If both name and data-type columns were found in the first row it's a real
  // header row → skip it.  Otherwise assume fixed order (name=0, dataType=1)
  // and treat every row as data.
  const hasRealHeader = nameIdx !== -1 && dtIdx !== -1;
  const effectiveNameIdx = hasRealHeader ? nameIdx : 0;
  const effectiveDtIdx   = hasRealHeader ? dtIdx   : 1;
  const dataStart        = hasRealHeader ? 1        : 0;

  const map = new Map<string, string>();
  for (const line of lines.slice(dataStart)) {
    const vals = parseCSVLine(line);
    const colName = vals[effectiveNameIdx]?.trim();
    const dt = vals[effectiveDtIdx]?.trim() ?? "";
    if (colName) {
      map.set(colName, dt);
      map.set(normaliseKey(colName), dt);
    }
  }
  return map;
}

// ── Cell formatters ───────────────────────────────────────────────────────────

type ValueParams = { value: unknown };

/** Numeric value with optional currency prefix, e.g. $1,234.56 or 1,234 for integers. */
function fmtValue(currency: string, decimals: number) {
  return ({ value }: ValueParams): string => {
    const num = Number(value);
    if (value == null || value === "" || isNaN(num)) return String(value ?? "");
    const formatted = num.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return currency ? `${currency}${formatted}` : formatted;
  };
}

/** Plain percentage, e.g. 12.34% */
function fmtPercentage({ value }: ValueParams): string {
  const num = Number(value);
  if (value == null || value === "" || isNaN(num)) return String(value ?? "");
  return `${num.toFixed(2)}%`;
}

/** Signed percentage change with explicit + prefix, e.g. +3.50% / -1.20% */
function fmtPercentageChange({ value }: ValueParams): string {
  const num = Number(value);
  if (value == null || value === "" || isNaN(num)) return String(value ?? "");
  const sign = num >= 0 ? "+" : "";
  return `${sign}${num.toFixed(2)}%`;
}

/** Signed value change with optional currency prefix, e.g. +$1,200.00 / -$800.00 */
function fmtValueChange(currency: string, decimals: number) {
  return ({ value }: ValueParams): string => {
    const num = Number(value);
    if (value == null || value === "" || isNaN(num)) return String(value ?? "");
    const sign = num >= 0 ? "+" : "-";
    const abs = Math.abs(num).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return `${sign}${currency}${abs}`;
  };
}

/** Red/green/black cell style: positive → green, negative → red, zero → black. */
function changeColStyle({ value }: ValueParams): { color: string; fontWeight: number } | undefined {
  const num = Number(value);
  if (isNaN(num)) return undefined;
  const color = num > 0 ? "#16a34a" : num < 0 ? "#dc2626" : "#000000";
  return { color, fontWeight: 500 };
}

// ── ColDef builder ────────────────────────────────────────────────────────────

function buildColDefFromMeta(name: string, meta: ColMeta): ColDef {
  const base: ColDef = {
    field: name,
    headerName: name,
    sortable: true,
    filter: true,
    resizable: true,
    flex: 1,
    minWidth: 100,
  };

  const colType = normaliseKey(meta.columnType);
  const dt = normaliseKey(meta.dataType);
  const rawCurrency = meta.currencySymbol.trim();
  const currency = NO_CURRENCY_VALUES.has(rawCurrency.toLowerCase()) ? "" : rawCurrency;
  const decimals = (dt === "integer" || dt === "int") ? 0 : 2;

  // Apply ag-grid filter type and column type from the data type.
  // valueGetter coerces to the correct JS type so sort/filter always works,
  // even when rowData values arrive as strings.
  if (NUMERIC_TYPES.has(dt)) {
    base.filter = "agNumberColumnFilter";
    base.type = "numericColumn";
    base.valueGetter = ({ data }) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const raw = data?.[name] as unknown;
      if (raw == null || raw === "") return null;
      const sentinel = String(raw).trim().toLowerCase();
      if (NULL_SENTINELS.has(sentinel)) return null;
      const n = Number(String(raw).replace(/,/g, ""));
      return isNaN(n) ? null : n;
    };
  } else if (DATE_TYPES.has(dt)) {
    base.filter = "agDateColumnFilter";
  } else if (BOOL_TYPES.has(dt)) {
    base.valueGetter = ({ data }) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const raw = data?.[name] as unknown;
      if (raw == null || raw === "") return null;
      if (typeof raw === "boolean") return raw;
      const sentinel = String(raw).trim().toLowerCase();
      if (NULL_SENTINELS.has(sentinel)) return null;
      if (sentinel === "true" || sentinel === "yes" || sentinel === "1") return true;
      if (sentinel === "false" || sentinel === "no" || sentinel === "0") return false;
      return null;
    };
    base.valueFormatter = ({ value }: ValueParams) =>
      value == null ? "" : value ? "Yes" : "No";
  }

  // Override/extend with measure-type formatting.
  switch (colType) {
    case "value":
      base.type = "numericColumn";
      base.valueFormatter = fmtValue(currency, decimals);
      base.cellStyle = changeColStyle;
      break;
    case "percentage":
    case "percent":
      base.type = "numericColumn";
      base.valueFormatter = fmtPercentage;
      break;
    case "percentagechange":
    case "percentchange":
      base.type = "numericColumn";
      base.valueFormatter = fmtPercentageChange;
      base.cellStyle = changeColStyle;
      break;
    case "valuechange":
      base.type = "numericColumn";
      base.valueFormatter = fmtValueChange(currency, decimals);
      base.cellStyle = changeColStyle;
      break;
  }

  return base;
}

function defaultColDefs(headers: string[]): ColDef[] {
  return headers.map((h) => ({
    field: h,
    headerName: h,
    sortable: true,
    filter: true,
    resizable: true,
    flex: 1,
    minWidth: 100,
  }));
}

/** Parse the column-definitions CSV produced by the model.
 *  Expected headers (case/separator insensitive):
 *    column_name, data_type, column_type, currency_symbol
 *  When the model omits a header row, falls back to fixed positional order:
 *    0=name, 1=data type, 2=column type, 3=currency symbol  */
function parseColDefs(defCsv: string, dataHeaders: string[]): ColDef[] {
  const lines = defCsv
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 1) return defaultColDefs(dataHeaders);

  const defHeaders = parseCSVLine(lines[0]).map(normaliseKey);

  const nameIdx = defHeaders.findIndex(
    (h) => h === "name" || h === "columnname" || (h.startsWith("column") && h.includes("name")),
  );
  const typeIdx = defHeaders.findIndex(
    (h) => h === "columntype" || h === "coltype" || (h.includes("column") && h.includes("type")),
  );
  const dataTypeIdx = defHeaders.findIndex(
    (h) => h === "datatype" || h === "type" || (h.includes("data") && h.includes("type")),
  );
  const currencyIdx = defHeaders.findIndex((h) => h.includes("currency"));

  // Decide whether line 0 is a real header or the first data row.
  // A real header must have at least nameIdx resolved AND at least one of the
  // type columns resolved.  Otherwise fall back to fixed positional order.
  const hasRealHeader = nameIdx !== -1 && (typeIdx !== -1 || dataTypeIdx !== -1);
  const effectiveNameIdx     = hasRealHeader ? nameIdx     : 0;
  const effectiveDataTypeIdx = hasRealHeader ? dataTypeIdx : 1;
  const effectiveTypeIdx     = hasRealHeader ? typeIdx     : 2;
  const effectiveCurrencyIdx = hasRealHeader ? currencyIdx : 3;
  const dataStart            = hasRealHeader ? 1           : 0;

  const metaMap = new Map<string, ColMeta>();
  for (const line of lines.slice(dataStart)) {
    const vals = parseCSVLine(line);
    const colName = vals[effectiveNameIdx]?.trim();
    if (!colName) continue;
    metaMap.set(colName, {
      columnType: effectiveTypeIdx !== -1 ? (vals[effectiveTypeIdx] ?? "") : "",
      dataType: effectiveDataTypeIdx !== -1 ? (vals[effectiveDataTypeIdx] ?? "") : "",
      currencySymbol: effectiveCurrencyIdx !== -1 ? (vals[effectiveCurrencyIdx] ?? "") : "",
    });
  }

  // Build defs in data-header order; fuzzy-match col-def names to data headers
  // (e.g. "YoY Change %" vs "YoY Change (%)") by normalising both sides.
  const normMetaMap = new Map<string, ColMeta>();
  for (const [k, v] of metaMap) {
    normMetaMap.set(normaliseKey(k), v);
  }

  return dataHeaders.map((h) => {
    const meta = metaMap.get(h) ?? normMetaMap.get(normaliseKey(h));
    if (!meta) return { field: h, headerName: h, sortable: true, filter: true, resizable: true, flex: 1, minWidth: 100 };
    return buildColDefFromMeta(h, meta);
  });
}

function csvToGrid(rawText: string): GridState {
  const [dataCsv, defCsv] = extractCSVBlocks(rawText);

  const lines = dataCsv
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error(
      "Response did not contain recognisable CSV data. Try rephrasing your prompt.",
    );
  }

  const rawHeaders = parseCSVLine(lines[0]);
  // Build an index list of non-empty headers to ignore trailing/blank columns.
  const headerEntries: Array<{ name: string; idx: number }> = rawHeaders
    .map((h, i) => ({ name: h, idx: i }))
    .filter((e) => e.name !== "");

  if (headerEntries.length === 0) {
    throw new Error("CSV response has no headers.");
  }

  const headers = headerEntries.map((e) => e.name);

  // Build a data-type map so values can be coerced before passing to ag-grid.
  const dataTypeMap = defCsv ? extractDataTypeMap(defCsv) : new Map<string, string>();

  const rowData: Record<string, unknown>[] = lines.slice(1).map((line) => {
    const values = parseCSVLine(line);
    const row: Record<string, unknown> = {};
    headerEntries.forEach(({ name, idx }) => {
      const raw = values[idx] ?? "";
      const dt = dataTypeMap.get(name) ?? dataTypeMap.get(normaliseKey(name)) ?? "";
      row[name] = coerceValue(raw, dt);
    });
    return row;
  });

  const columnDefs = defCsv
    ? parseColDefs(defCsv, headers)
    : defaultColDefs(headers);

  return { columnDefs, rowData };
}

// ── Component ─────────────────────────────────────────────────────────────────

export function AiGrid({
  chatUrl,
  apiKey,
  model = "gpt-3.5-turbo",
  className,
  colorScheme = "auto",
  placeholder = "Ask a question to generate data…",
}: AiGridProps): JSX.Element {
  const [prompt, setPrompt] = useState("");
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [grid, setGrid] = useState<GridState | null>(null);
  const [gridKey, setGridKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function autoResizeTextarea(): void {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  async function submitPrompt(): Promise<void> {
    const trimmed = prompt.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);

    try {
      const fullPrompt = `${trimmed} in csv a format that is easy to parse, number fields should be unformatted and integer or decimal. Enclose string values in quotation marks. The response should provide two csv tables. The first is the data and is called RowData. The second should be called column definitions. It should include column names, data types (text, boolean, date, datetime, integer, decimal), and column type, currency symbol if applicable (this can only a currency symbol like $, £. Show unit types in the column header). Column type indicates which columns are value, percentages, percentage change, or value change. An Example: RowData:<START>continent, country, 2019 gdp, 2020 gdp, yoy change (%)\nAfrica, Nigeria, 450000000000, 400000000000, -11.1<END>Column Definitions<START>name, data type, column type, currency symbol\ncontinent, string, categorical, N/A\ncountry, string, categorical, N/A\n2019 GDP, decimal, value, $\n2020 GDP, decimal, value, $\nyoy change $, decimal, percentage change, $<END>`;

      const response = await fetch(chatUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: fullPrompt }],
        }),
      });

      if (!response.ok) {
        throw new Error(
          `Request failed: ${response.status} ${response.statusText}`,
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };

      if (data.error?.message) {
        throw new Error(data.error.message);
      }

      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("No content in response.");
      }

      const result = csvToGrid(content);
      setGrid(result);
      setGridKey((k) => k + 1);
      setFocused(false);
      textareaRef.current?.blur();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Request failed. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleChange(e: ChangeEvent<HTMLTextAreaElement>): void {
    setPrompt(e.target.value);
    autoResizeTextarea();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt();
    }
    if (e.key === "Escape") {
      setFocused(false);
      textareaRef.current?.blur();
    }
  }

  function handleBlurCapture(e: FocusEvent<HTMLDivElement>): void {
    const next = e.relatedTarget as Node | null;
    if (!e.currentTarget.contains(next)) {
      setFocused(false);
    }
  }

  function clearPrompt(): void {
    setPrompt("");
    const el = textareaRef.current;
    if (el) {
      el.style.height = "";
      el.focus();
    }
  }

  const isExpanded = focused || loading;

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-color-scheme={colorScheme}
    >
      {/* ── Prompt input ────────────────────────────────────────────────── */}
      <div
        className={[
          styles.inputWrapper,
          isExpanded ? styles.expanded : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div
          className={styles.frameWrap}
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={handleBlurCapture}
        >
          <div className={styles.frame}>
            {/* Left icon: spinner while loading, AI icon otherwise */}
            <div className={styles.leftIcon} aria-hidden="true">
              {loading ? (
                <span className={styles.spinner} aria-label="Processing…" />
              ) : (
                <AiIconSvg />
              )}
            </div>

            {/* Multi-line prompt textarea */}
            <textarea
              ref={textareaRef}
              className={styles.input}
              value={prompt}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              rows={1}
              disabled={loading}
              aria-label="AI grid prompt"
            />

            {/* Clear button — only shown when there is text and not loading */}
            {prompt && !loading && (
              <button
                type="button"
                className={styles.clear}
                aria-label="Clear prompt"
                onClick={clearPrompt}
              >
                ×
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Content area: grid / error / empty state ─────────────────────── */}
      <div className={styles.gridArea}>
        {error ? (
          <div className={styles.errorState}>
            <span className={styles.errorIcon} aria-hidden="true">
              ⚠
            </span>
            <p className={styles.errorText}>{error}</p>
          </div>
        ) : grid ? (
          <div className="ag-theme-alpine" style={{ height: "100%", width: "100%" }}>
            <AgGridReact key={gridKey} columnDefs={grid.columnDefs} rowData={grid.rowData} />
          </div>
        ) : (
          <div className={styles.emptyState} aria-label="No data">
            <AiIconSvg />
            <p>Enter a prompt above to generate data</p>
          </div>
        )}
      </div>
    </div>
  );
}
