// Settings → Export (admins, docs/PHASE2.md §33): everything Cortex holds that you can see, as one .xlsx: a sheet per table
// (src/lib/exportData.js), plus Outreach's sheet rows and Gmail threads and the Google Calendar meetings, read in full.
// write-excel-file loads only on demand, as pdf-lib does.
import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useStore } from '@/data/store';
import { exportSheets } from '@/lib/exportData';
import { localYmd } from '@/lib/format';

const FROM = '2000-01-01';
const PAGE = 500;

// Every row of a paged reader ({ ok, rows, more }), page by page; null rows and the error when a page fails.
async function readAll(read) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const r = await read(offset);
    if (!r?.ok) return { rows, error: r?.error || 'Request failed' };
    rows.push(...(r.rows || []));
    if (!r.more) return { rows, error: '' };
  }
}

export default function Export() {
  const { state, outreach, calendar, missing } = useStore();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { sheets, rows, notes: [string] }
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setDone(null);
    try {
      const today = localYmd();
      const notes = [];
      const emails = await readAll((offset) => outreach.emails({ mailbox: null, from: FROM, to: today, only: 'logged', limit: PAGE, offset }));
      const threads = await readAll((offset) => outreach.threads({ mailbox: null, from: FROM, to: today, only: 'sent', limit: PAGE, offset }));
      const meetings = await calendar.meetings(FROM, '2100-12-31').catch((e) => ({ ok: false, error: e?.message }));
      if (emails.error) notes.push(`Outreach emails: ${emails.error}`);
      if (threads.error) notes.push(`Gmail threads: ${threads.error}`);
      if (!meetings?.ok) notes.push(`Google meetings: ${meetings?.error || 'not read'}`);
      const sheets = exportSheets(state, {
        missing,
        extra: [
          { title: 'Outreach emails', rows: emails.rows },
          { title: 'Outreach Gmail threads', rows: threads.rows },
          { title: 'Google meetings', rows: meetings?.ok ? meetings.rows : [] },
        ],
      });
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets.map((x) => ({
        sheet: x.name,
        stickyRowsCount: 1,
        columns: x.columns.map((c) => ({ width: Math.min(60, Math.max(12, c.length + 2)) })),
        data: [x.columns.map((c) => ({ value: c, fontWeight: 'bold' })), ...x.rows],
      }))).toFile(`cortex-export-${today}.xlsx`);
      setDone({ sheets: sheets.length - 1, rows: sheets.slice(1).reduce((n, x) => n + x.rows.length, 0), notes });
    } catch (e) {
      setError(e?.message || 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[26px] glass glass-rim p-5 sm:p-6">
      <button type="button" onClick={run} disabled={busy} className="btn-primary inline-flex h-11 items-center gap-2 rounded-full px-5 font-semibold disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
        {busy ? 'Exporting' : 'Export all data'}
      </button>
      <div role="status" className="mt-3 text-[13px]">
        {done && <p className="font-semibold">Exported {done.rows.toLocaleString()} rows in {done.sheets} sheets.</p>}
        {done?.notes.map((n) => <p key={n} className="text-amber-200">{n}</p>)}
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-amber-200">{error}</p>}
    </div>
  );
}
