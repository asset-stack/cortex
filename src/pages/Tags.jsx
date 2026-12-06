// Tags (docs/PHASE2.md §52): every tag on a task you can see, and one tag's tasks across boards, open first. A task
// opens on its own board (one home, §17); the list never shows a board you can't see (src/lib/tags.js).
import { Tag } from 'lucide-react';
import { useStore } from '@/data/store';
import { PRIORITY } from '@/data/boards';
import { boardHref } from '@/lib/boards';
import { whereOf } from '@/lib/work';
import { allTags, tagKey, tasksWithTag } from '@/lib/tags';
import { shortDate } from '@/lib/format';
import { AvatarStack, PageHeader } from '@/components/ui';
import { tagHref } from '@/components/board/TagsEditor';
import { cn } from '@/lib/cn';

export default function Tags({ sub = '' }) {
  const { state } = useStore();
  const tags = allTags(state);
  const wanted = sub; // the router has decoded it
  const current = tags.find((t) => tagKey(t.tag) === tagKey(wanted)) || (!wanted ? tags[0] : null);
  const rows = current ? tasksWithTag(state, current.tag) : [];
  return (
    <div>
      <PageHeader title="Tags" />
      {!tags.length ? (
        <p className="mt-6 dim">No tags yet. Add one to a task from its Tags column or its drawer.</p>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[240px_1fr]">
          <nav aria-label="Tags" className="flex min-w-0 gap-1.5 overflow-x-auto scroll-thin pb-1 lg:flex-col lg:overflow-visible">
            {tags.map((t) => {
              const on = current && tagKey(t.tag) === tagKey(current.tag);
              return (
                <a key={t.tag} href={tagHref(t.tag)} aria-current={on ? 'page' : undefined}
                  className={cn('flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-[13.5px] font-semibold lg:rounded-xl', on ? 'chip-on' : 'chip')}>
                  <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{t.tag}</span>
                  <span className={cn('tnum', on ? '' : 'dimmer')}>{t.open}</span>
                </a>
              );
            })}
          </nav>
          <section className="min-w-0 rounded-[24px] glass glass-rim p-5">
            {!current ? <p className="dim">No task you can see has this tag.</p> : (
              <>
                <h2 className="text-[18px] font-bold">{current.tag}<span className="ml-2 text-[13px] font-semibold dimmer">{current.open} open · {current.total} in all</span></h2>
                <ul className="mt-3 flex flex-col gap-1">
                  {rows.map(({ item, board }) => (
                    <li key={item.id}>
                      <a href={boardHref(board, item.id)} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/5">
                        <AvatarStack userIds={item.values.people} size={24} max={1} label="Owner" />
                        <span className="min-w-0 flex-1">
                          <span className={cn('block break-words font-semibold', item.done && 'line-through opacity-60')}>{item.name.trim() || 'Untitled task'}</span>
                          <span className="block truncate text-[12.5px] dimmer">
                            {whereOf(state, board, item).join(' › ')}{item.values.due ? ` · ${shortDate(item.values.due)}` : ''}{item.values.status ? ` · ${item.values.status}` : ''}
                          </span>
                        </span>
                        {PRIORITY[item.values.priority] && !item.done && (
                          <span className="pill !h-[22px] shrink-0 !px-2 !text-[11px]" style={{ backgroundColor: PRIORITY[item.values.priority] }}>
                            <span className="sr-only">Priority: </span>{item.values.priority}
                          </span>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
