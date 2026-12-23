import { useState } from 'react';
import { Download, Loader2, Printer } from 'lucide-react';
import { downloadReportCardPdf, printReportCard } from '../../lib/reportCardPdf';

// Download / print buttons for the report card shown on the page.
const ReportCardActions = ({ showPrint = true, size = '' }: { showPrint?: boolean; size?: '' | 'sm' }) => {
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      console.error('Report card export failed', err);
      alert(`Could not create the report card file. ${err instanceof Error ? err.message : 'Please try again.'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
      <button type="button" className={`btn btn-primary ${size}`} disabled={busy} onClick={() => run(downloadReportCardPdf)}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {busy ? 'Preparing PDF...' : 'Download as PDF'}
      </button>
      {showPrint && (
        <button type="button" className={`btn btn-outline ${size}`} disabled={busy} onClick={() => run(printReportCard)}>
          <Printer size={16} /> Print
        </button>
      )}
    </div>
  );
};

export default ReportCardActions;
