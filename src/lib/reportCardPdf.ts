// Turns the report card on screen into a one-page A4 PDF, or prints it.
//
// Both work on an off-screen copy at the card's natural width: the one on
// the page is shrunk to fit the screen (see ReportCard.tsx), and it sits
// inside the portal shell, which a printout must not include.

const A4 = { width: 210, height: 297 };
const MARGIN = 8; // mm
const RENDER_SCALE = 2.5; // sharp text when printed, still a small file

function findCard(): HTMLElement {
  const card = document.querySelector<HTMLElement>('.portal-content .report-card');
  if (!card) throw new Error('There is no report card on this page yet.');
  return card;
}

function mountCopy(card: HTMLElement, className: string) {
  const host = document.createElement('div');
  host.className = className;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.style.transform = 'none';
  host.appendChild(copy);
  document.body.appendChild(host);
  return { host, copy };
}

async function imagesReady(root: HTMLElement) {
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
}

export async function downloadReportCardPdf(): Promise<void> {
  const card = findCard();
  // Loaded on demand: most portal visits never export anything.
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);

  const { host, copy } = mountCopy(card, 'report-card-export-host');
  try {
    await imagesReady(copy);
    await document.fonts?.ready;
    const canvas = await html2canvas(copy, { scale: RENDER_SCALE, useCORS: true, backgroundColor: '#ffffff', logging: false });

    const maxW = A4.width - MARGIN * 2;
    const maxH = A4.height - MARGIN * 2;
    const fit = Math.min(maxW / canvas.width, maxH / canvas.height);
    const w = canvas.width * fit;
    const h = canvas.height * fit;

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (A4.width - w) / 2, MARGIN, w, h);
    pdf.save(`${card.dataset.fileName || 'Report Card'}.pdf`);
  } finally {
    host.remove();
  }
}

async function printCopy(source: HTMLElement, bodyClass: string): Promise<void> {
  const { host, copy } = mountCopy(source, 'report-card-print-host');
  await imagesReady(copy);
  document.body.classList.add(bodyClass);
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    document.body.classList.remove(bodyClass);
    host.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  // Phones can return from print() before the preview is drawn, and some
  // never fire afterprint, so this only sweeps up much later.
  setTimeout(cleanup, 60_000);
}

export const printReportCard = () => printCopy(findCard(), 'printing-report-card');

export async function printStudentRecord(): Promise<void> {
  const sheet = document.querySelector<HTMLElement>('.portal-content .student-record-sheet');
  if (sheet) await printCopy(sheet, 'printing-record');
}
