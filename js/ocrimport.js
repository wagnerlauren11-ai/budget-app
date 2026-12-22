// Read transactions from a photo or screenshot of a statement or banking app.
// Text is read on the device by Tesseract (js/vendor/ocr); nothing is uploaded.
import { parseStatementLines } from './pdfimport.js';

const DIR = new URL('./vendor/ocr/', import.meta.url).href;
let loading = null;

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  loading ||= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = `${DIR}tesseract.min.js`;
    sc.onload = () => resolve(window.Tesseract);
    sc.onerror = () => { loading = null; reject(new Error('The photo reader could not load. Check your connection and try again.')); };
    document.head.appendChild(sc);
  });
  return loading;
}

// Make a screenshot easier to read: bigger, dark text on white, and faint gray text darkened.
async function sharpen(blob) {
  const img = await createImageBitmap(blob);
  const scale = Math.min(3, Math.max(1, 1500 / img.width));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  const pic = g.getImageData(0, 0, c.width, c.height);
  const px = pic.data;
  const gray = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += gray(i);
  const dark = sum / (px.length / 4) < 128; // dark mode
  for (let i = 0; i < px.length; i += 4) {
    const v = dark ? 255 - gray(i) : gray(i);
    px[i] = px[i + 1] = px[i + 2] = Math.max(0, 255 - (255 - v) * 2.2);
  }
  g.putImageData(pic, 0, 0);
  return { canvas: c, scale };
}

// Words of the photo grouped into lines, in the same shape the PDF reader makes.
export async function readLines(blob, { enhance = false } = {}) {
  const { canvas, scale } = enhance ? await sharpen(blob) : { canvas: blob, scale: 1 };
  const T = await loadTesseract();
  const worker = await T.createWorker('eng', 1, {
    workerPath: `${DIR}worker.min.js`, corePath: DIR, langPath: DIR, gzip: true, cacheMethod: 'none',
  });
  try {
    // Pay pages are one column; reading them as one block keeps small lines from being skipped.
    if (enhance) await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const lines = [];
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        for (const l of p.lines || []) {
          const tokens = (l.words || []).filter((w) => w.text.trim())
            .map((w) => ({ t: w.text.trim(), x: (w.bbox.x0 + w.bbox.x1) / 2, l: w.bbox.x0, r: w.bbox.x1 }));
          if (tokens.length) lines.push({ page: 1, y: l.bbox.y0, h: l.bbox.y1 - l.bbox.y0, tokens });
        }
      }
    }
    // Some layouts put the amount in its own block: join words that sit on the same row.
    lines.sort((a, b) => a.y - b.y);
    const rows = [];
    for (const l of lines) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.y - l.y) < 12 * scale) last.tokens.push(...l.tokens);
      else rows.push({ ...l, tokens: [...l.tokens] });
    }
    return rows.map((r) => {
      r.tokens.sort((a, b) => a.x - b.x);
      return { page: 1, top: r.y, h: r.h || 20, tokens: r.tokens, text: r.tokens.map((t) => t.t).join(' ') };
    });
  } finally {
    await worker.terminate();
  }
}

export async function readStatementImage(blob) {
  const lines = await readLines(blob);
  return { ...parseStatementLines(lines, 'No text could be read from this photo. Try a sharper, straight-on picture or a screenshot.'), lines };
}
