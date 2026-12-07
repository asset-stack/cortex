// The morning brief at the top of your own Dashboard (docs/PHASE2.md §34): what needs you today, in a few lines.
import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { useStore } from '@/data/store';
import { morningBrief } from '@/lib/brief';
import { readPref } from '@/data/store';
import { localYmd } from '@/lib/format';

const DOT = { urgent: '#e2445c', warn: '#f5a623', info: '#7b82ff' };

export default function Brief() {
  const { state } = useStore();
  const today = localYmd();
  const lines = useMemo(() => morningBrief(state, { today, snoozes: readPref(`deal-snooze:${state.me}`, {}) }), [state, today]);
  if (!lines.length) return null;
  return (
    <section aria-label="Today’s brief" className="mt-6 rounded-[18px] border border-[var(--line)] bg-[linear-gradient(135deg,rgba(91,99,246,.12),rgba(91,99,246,.02))] px-5 py-4">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold dim"><Sparkles className="h-4 w-4" aria-hidden="true" />Today</h2>
      <ul className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {lines.map((l) => (
          <li key={l.id} className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: DOT[l.tone] }} />
            <a href={l.href} className="truncate hover:underline">{l.text}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
