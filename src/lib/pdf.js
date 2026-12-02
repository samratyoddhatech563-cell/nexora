import { downloadBlob } from './util';

// Renders a document node to an image using the browser's own text engine,
// so Hindi and other Indian scripts come out exactly as on screen.
async function capture(node, pixelRatio) {
  const { toCanvas } = await import('html-to-image');
  if (document.fonts?.ready) await document.fonts.ready;
  const wrap = node.closest('[data-scaler]');
  const prev = wrap?.style.transform;
  if (wrap) wrap.style.transform = 'none';
  try {
    const opts = { pixelRatio, cacheBust: true, backgroundColor: '#ffffff' };
    // Safari sometimes skips images on the first pass; a warm-up render fixes it.
    if (/iPhone|iPad|Safari/.test(navigator.userAgent) && !/Chrome|Android/.test(navigator.userAgent)) await toCanvas(node, opts);
    return await toCanvas(node, opts);
  } finally {
    if (wrap) wrap.style.transform = prev;
  }
}

export async function savePNG(node, filename) {
  const canvas = await capture(node, 3);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  await downloadBlob(blob, filename);
}

// kind: 'a4' for letters, 'card' for CR80 ID cards (54 × 85.6 mm portrait)
export async function savePDF(node, filename, kind = 'a4') {
  const { jsPDF } = await import('jspdf');
  const canvas = await capture(node, kind === 'card' ? 4 : 2);
  const img = canvas.toDataURL('image/jpeg', 0.95);
  const pdf = kind === 'card'
    ? new jsPDF({ unit: 'mm', format: [54, 85.6], orientation: 'portrait' })
    : new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  pdf.addImage(img, 'JPEG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  await downloadBlob(pdf.output('blob'), filename);
}
