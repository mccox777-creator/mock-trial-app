// Turning what organizers email (spreadsheets, Word files, PDFs, photos, CSV, pasted text) into something the
// results reader can look at. Spreadsheets and Word files are opened here with a small zip reader (they are zipped
// XML) and handed over as plain text; PDFs and photos go to the reader as they are.
import { unzipSync, strFromU8 } from 'fflate';

export type Part =
  | { kind: 'text'; name: string; text: string }
  | { kind: 'pdf'; name: string; base64: string }
  | { kind: 'image'; name: string; base64: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' }
  | { kind: 'skipped'; name: string; why: string };

/** Biggest file the reader takes (base64 grows it by a third; a request may carry 32 MB). */
const MAX_FILE = 10 * 1024 * 1024;
/** Text from one file beyond this is cut, so a huge spreadsheet can't run up the bill. */
export const MAX_TEXT = 60_000;

const IMAGE_TYPES: Record<string, 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'> = {
  'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp', 'image/gif': 'image/gif',
};

const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '');

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

/** "B12" -> column index 1. */
function colIndex(ref: string) {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Every sheet of an .xlsx workbook as CSV text, with the sheet names. */
export function xlsxToText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name.startsWith('xl/') && /\.(xml|rels)$/.test(f.name) && f.originalSize < 20_000_000 });
  const read = (p: string) => (files[p] ? strFromU8(files[p]) : '');
  const shared: string[] = [];
  for (const si of read('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    shared.push(unescapeXml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  }
  // Sheet names, in workbook order, mapped to their files through the workbook's relationships.
  const rels = new Map<string, string>();
  for (const m of read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) rels.set(m[1], m[2]);
  for (const m of read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g)) rels.set(m[2], m[1]);
  const sheets: { name: string; path: string }[] = [];
  for (const m of read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(m[0].match(/name="([^"]*)"/)?.[1] ?? 'Sheet');
    const rid = m[0].match(/r:id="([^"]*)"/)?.[1] ?? '';
    const target = (rels.get(rid) ?? '').replace(/^\/?xl\//, '');
    if (target) sheets.push({ name, path: `xl/${target}` });
  }
  if (!sheets.length) for (const p of Object.keys(files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).sort()) sheets.push({ name: p, path: p });

  const out: string[] = [];
  for (const s of sheets) {
    const rows: string[] = [];
    for (const row of read(s.path).match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
      const cells: string[] = [];
      for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
        const attrs = c.match(/^<c\b[^>]*/)?.[0] ?? '';
        const ref = attrs.match(/r="([A-Z]+)\d*"/)?.[1];
        const type = attrs.match(/t="([^"]+)"/)?.[1];
        let v = '';
        if (type === 'inlineStr') v = unescapeXml((c.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
        else {
          const raw = c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
          v = type === 's' ? shared[Number(raw)] ?? '' : unescapeXml(raw);
        }
        const at = ref ? colIndex(ref) : cells.length;
        while (cells.length < at) cells.push('');
        cells[at] = v.trim();
      }
      if (cells.some(Boolean)) rows.push(cells.map(csvCell).join(','));
    }
    if (rows.length) out.push(`## Sheet: ${s.name}\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}

/** The text of a .docx file, a paragraph per line, table cells separated by " | ". */
export function docxToText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : '';
  return unescapeXml(
    xml
      .replace(/<\/w:tc>/g, ' | ')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br\/>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** An email's HTML body as readable text (tables kept as rows with " | " between cells). */
export function htmlToText(html: string): string {
  return unescapeXml(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/(td|th)>/gi, ' | ')
      .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const cut = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n[... cut here: the file was longer]` : s);

/** One attachment, ready for the reader (or a note saying why it was left out). */
export function attachmentPart(name: string, mimeType: string, bytes: Uint8Array): Part {
  const e = ext(name);
  const type = mimeType.toLowerCase().split(';')[0].trim();
  if (bytes.length > MAX_FILE) return { kind: 'skipped', name, why: 'larger than 10 MB' };
  try {
    if (type === 'application/pdf' || e === 'pdf') return { kind: 'pdf', name, base64: toBase64(bytes) };
    if (IMAGE_TYPES[type] || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(e)) {
      const mediaType = IMAGE_TYPES[type] ?? IMAGE_TYPES[`image/${e === 'jpg' ? 'jpeg' : e}`];
      if (bytes.length > 5 * 1024 * 1024) return { kind: 'skipped', name, why: 'photo larger than 5 MB' };
      return { kind: 'image', name, base64: toBase64(bytes), mediaType };
    }
    if (e === 'xlsx' || e === 'xlsm' || type.includes('spreadsheetml')) return { kind: 'text', name, text: cut(xlsxToText(bytes)) };
    if (e === 'docx' || type.includes('wordprocessingml')) return { kind: 'text', name, text: cut(docxToText(bytes)) };
    if (['csv', 'tsv', 'txt', 'md'].includes(e) || type.startsWith('text/')) {
      const text = new TextDecoder().decode(bytes);
      return { kind: 'text', name, text: cut(type === 'text/html' || e === 'html' || e === 'htm' ? htmlToText(text) : text) };
    }
    if (e === 'xls' || e === 'doc') return { kind: 'skipped', name, why: 'older Excel/Word format; save as .xlsx, .docx or PDF' };
    if (e === 'numbers' || e === 'pages') return { kind: 'skipped', name, why: 'Apple Numbers/Pages file; export to Excel or PDF' };
  } catch {
    return { kind: 'skipped', name, why: 'could not be opened' };
  }
  return { kind: 'skipped', name, why: 'not a spreadsheet, document, PDF or photo' };
}
