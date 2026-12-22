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

// Words of the photo grouped into lines, in the same shape the PDF reader makes.
export async function readLines(blob) {
  const T = await loadTesseract();
  const worker = await T.createWorker('eng', 1, {
    workerPath: `${DIR}worker.min.js`, corePath: DIR, langPath: DIR, gzip: true, cacheMethod: 'none',
  });
  try {
    const { data } = await worker.recognize(blob, {}, { blocks: true });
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
      if (last && Math.abs(last.y - l.y) < 12) last.tokens.push(...l.tokens);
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
