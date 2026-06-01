import { read, utils } from 'xlsx';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const SOURCE_URL = process.env.PENSION_SOURCE_URL;

export async function GET() {
  try {
    if (!SOURCE_URL) {
      return jsonError(
        'Missing PENSION_SOURCE_URL. Add your OneDrive Excel sharing link as a Vercel Environment Variable.',
        500
      );
    }

    const workbookBuffer = await fetchWorkbook(SOURCE_URL);
    const workbook = read(workbookBuffer, { type: 'array', cellDates: true });
    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
      return jsonError('The workbook does not contain any sheets.', 422);
    }

    const worksheet = workbook.Sheets[sheetName];
    const rawRows = utils.sheet_to_json(worksheet, { defval: null, raw: false });

    if (!rawRows.length) {
      return jsonError(`The first sheet, "${sheetName}", does not contain any rows.`, 422);
    }

    const { rows, mapping, warnings } = normaliseRows(rawRows);

    if (!rows.length) {
      return jsonError(
        'I could not identify usable pension rows. Make sure the sheet has a date/month column and at least one numeric pension value/balance column.',
        422,
        { detectedColumns: Object.keys(rawRows[0] || {}) }
      );
    }

    const latest = rows[rows.length - 1];
    const previous = rows.length > 1 ? rows[rows.length - 2] : null;

    const monthlyChange = previous ? latest.value - previous.value : 0;
    const totalGrowth = latest.growth ?? (latest.contributions != null ? latest.value - latest.contributions : null);
    const growthPercent = totalGrowth != null && latest.contributions
      ? (totalGrowth / latest.contributions) * 100
      : null;

    return Response.json(
      {
        meta: {
          source: 'OneDrive Excel',
          sheetName,
          rowCount: rows.length,
          lastUpdatedFromSource: new Date().toISOString(),
          mapping,
          warnings
        },
        summary: {
          latestDate: latest.dateLabel,
          latestValue: roundCurrency(latest.value),
          monthlyChange: roundCurrency(monthlyChange),
          totalContributions: latest.contributions != null ? roundCurrency(latest.contributions) : null,
          totalGrowth: totalGrowth != null ? roundCurrency(totalGrowth) : null,
          growthPercent: growthPercent != null ? roundPercent(growthPercent) : null
        },
        rows: rows.map((row) => ({
          ...row,
          value: roundCurrency(row.value),
          contributions: row.contributions != null ? roundCurrency(row.contributions) : null,
          growth: row.growth != null ? roundCurrency(row.growth) : null
        }))
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0'
        }
      }
    );
  } catch (error) {
    return jsonError(error.message || 'Unexpected error while loading the pension workbook.', 500);
  }
}

async function fetchWorkbook(sourceUrl) {
  const candidates = getCandidateUrls(sourceUrl);
  const errors = [];

  for (const url of candidates) {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        redirect: 'follow',
        headers: {
          'User-Agent': 'pension-tracker/1.0',
          'Accept': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*'
        }
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok) {
        errors.push(`${response.status} from ${shortUrl(url)}`);
        continue;
      }

      const arrayBuffer = await response.arrayBuffer();
      const firstBytes = new Uint8Array(arrayBuffer.slice(0, 8));
      const looksLikeZipXlsx = firstBytes[0] === 0x50 && firstBytes[1] === 0x4b;
      const looksLikeHtml = contentType.includes('text/html') || startsWithHtml(firstBytes);

      if (looksLikeHtml && !looksLikeZipXlsx) {
        errors.push(`HTML page returned from ${shortUrl(url)} instead of an Excel file`);
        continue;
      }

      return arrayBuffer;
    } catch (error) {
      errors.push(`${shortUrl(url)}: ${error.message}`);
    }
  }

  throw new Error(
    `Could not download the Excel workbook from OneDrive. Tried ${candidates.length} URL pattern(s). Details: ${errors.join('; ')}. If this is a work SharePoint/OneDrive file, use a public download link or add Microsoft Graph authentication.`
  );
}

function getCandidateUrls(sourceUrl) {
  const urls = new Set();
  urls.add(sourceUrl);

  try {
    const url = new URL(sourceUrl);
    const withDownload = new URL(sourceUrl);
    withDownload.searchParams.set('download', '1');
    urls.add(withDownload.toString());

    if (url.hostname.includes('1drv.ms') || url.hostname.includes('onedrive.live.com')) {
      const encoded = base64UrlEncode(sourceUrl);
      urls.add(`https://api.onedrive.com/v1.0/shares/u!${encoded}/root/content`);
    }
  } catch {
    // The source URL will fail later with a clearer fetch error.
  }

  return [...urls];
}

function base64UrlEncode(value) {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\//g, '_')
    .replace(/\+/g, '-');
}

function normaliseRows(rawRows) {
  const columns = Object.keys(rawRows[0] || {});
  const lowered = columns.map((column) => ({ original: column, normalised: normaliseHeader(column) }));

  const dateKey = pickColumn(lowered, [
    ['date'], ['month'], ['period'], ['snapshot'], ['recorded'], ['asof'], ['as', 'at']
  ]);

  const valueKey = pickColumn(lowered, [
    ['current', 'value'], ['pension', 'value'], ['pension', 'pot'], ['pot'], ['balance'], ['fund', 'value'], ['total', 'value'], ['value']
  ], ['growth', 'return', 'gain', 'contribution', 'employee', 'employer', 'company']);

  const contributionKey = pickColumn(lowered, [
    ['total', 'contribution'], ['total', 'paid'], ['contributions'], ['contribution'], ['paid', 'in'], ['employee', 'employer']
  ], ['growth', 'return', 'gain']);

  const employeeKey = pickColumn(lowered, [['employee'], ['personal']], ['growth', 'return', 'gain']);
  const employerKey = pickColumn(lowered, [['employer'], ['company']], ['growth', 'return', 'gain']);

  const growthKey = pickColumn(lowered, [
    ['growth'], ['return'], ['gain'], ['profit'], ['loss'], ['investment', 'return']
  ]);

  const warnings = [];
  if (!dateKey) warnings.push('No date/month column was detected, so the dashboard is using row order.');
  if (!contributionKey && !(employeeKey && employerKey)) warnings.push('No total contribution column was detected. Growth will only show if a growth/return column exists.');
  if (!growthKey) warnings.push('No growth column was detected. If contributions are available, growth is calculated as value minus contributions.');

  const rows = rawRows
    .map((raw, index) => {
      const date = dateKey ? parseDate(raw[dateKey]) : null;
      const value = parseNumber(valueKey ? raw[valueKey] : firstNumericValue(raw, [dateKey, contributionKey, growthKey]));

      let contributions = contributionKey ? parseNumber(raw[contributionKey]) : null;
      if (contributions == null && employeeKey && employerKey) {
        const employee = parseNumber(raw[employeeKey]);
        const employer = parseNumber(raw[employerKey]);
        if (employee != null || employer != null) contributions = (employee || 0) + (employer || 0);
      }

      const growth = growthKey ? parseNumber(raw[growthKey]) : (contributions != null && value != null ? value - contributions : null);

      if (value == null) return null;

      return {
        index,
        date: date ? date.toISOString() : null,
        dateLabel: date ? formatDate(date) : `Row ${index + 1}`,
        value,
        contributions,
        growth
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (!a.date || !b.date) return a.index - b.index;
      return new Date(a.date) - new Date(b.date);
    });

  return {
    rows,
    mapping: {
      date: dateKey,
      value: valueKey,
      contributions: contributionKey || (employeeKey && employerKey ? `${employeeKey} + ${employerKey}` : null),
      growth: growthKey || 'calculated where possible'
    },
    warnings
  };
}

function pickColumn(columns, requiredWordSets, excludedWords = []) {
  const excluded = excludedWords.map(normaliseHeader);
  for (const words of requiredWordSets) {
    const normalisedWords = words.map(normaliseHeader);
    const found = columns.find(({ normalised }) => {
      const hasRequired = normalisedWords.every((word) => normalised.includes(word));
      const hasExcluded = excluded.some((word) => word && normalised.includes(word));
      return hasRequired && !hasExcluded;
    });
    if (found) return found.original;
  }
  return null;
}

function normaliseHeader(header) {
  return String(header || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function parseNumber(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value).trim();
  if (!text) return null;

  const isNegative = /^\(.*\)$/.test(text) || text.includes('-');
  const cleaned = text.replace(/[£$€,%\s()]/g, '').replace(/−/g, '-');
  const number = Number(cleaned);
  if (!Number.isFinite(number)) return null;
  return isNegative && number > 0 ? -number : number;
}

function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.valueOf())) return value;

  if (typeof value === 'number' && value > 20000) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86400000);
  }

  const text = String(value).trim();
  if (!text) return null;

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.valueOf())) return parsed;

  const monthYear = text.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (monthYear) {
    const date = new Date(`${monthYear[1]} 1, ${monthYear[2]}`);
    return Number.isNaN(date.valueOf()) ? null : date;
  }

  return null;
}

function firstNumericValue(row, ignoredKeys = []) {
  const ignored = new Set(ignoredKeys.filter(Boolean));
  for (const [key, value] of Object.entries(row)) {
    if (ignored.has(key)) continue;
    const number = parseNumber(value);
    if (number != null) return value;
  }
  return null;
}

function formatDate(date) {
  return new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function roundCurrency(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function roundPercent(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function startsWithHtml(bytes) {
  const sample = Buffer.from(bytes).toString('utf8').toLowerCase();
  return sample.includes('<!doctype') || sample.includes('<html');
}

function shortUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname.slice(0, 32)}...`;
  } catch {
    return String(url).slice(0, 40);
  }
}

function jsonError(message, status = 500, extra = {}) {
  return Response.json(
    { error: message, ...extra },
    {
      status,
      headers: {
        'Cache-Control': 'no-store, max-age=0'
      }
    }
  );
}
