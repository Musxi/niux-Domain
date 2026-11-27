/**
 * UTF-8 BOM CSV Exporter with RFC 4180 quoting and spreadsheet formula-injection protection.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

const escapeCsvCell = (raw: unknown): string => {
  if (raw === null || raw === undefined) return '""';
  let str = String(raw);
  // Prevent spreadsheet formula injection when exported files are opened in Excel / WPS
  if (FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
};

export interface CsvColumn<T> {
  header: string;
  accessor: (row: T) => unknown;
}

export function buildCsvContent<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) => columns.map((c) => escapeCsvCell(c.accessor(row))).join(','));
  // Prepend UTF-8 BOM (\uFEFF) so Excel on Windows renders Chinese characters cleanly
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsv<T>(filename: string, rows: T[], columns: CsvColumn<T>[]): void {
  const csv = buildCsvContent(rows, columns);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.href = url;
  link.setAttribute('download', safeName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
