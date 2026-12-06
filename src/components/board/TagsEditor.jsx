// A task's tags (docs/PHASE2.md §52): chips that open the Tags page, and (with edit) an add box suggesting the tags
// already in use, plus removing one. Saved through the board's updateItem (boardValues cleans them).
import { useMemo, useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';
import { useStore } from '@/data/store';
import { Popover } from '@/components/ui';
import { TAG_MAX, TAGS_PER_TASK, allTags, cleanTags, tagKey } from '@/lib/tags';
import { cn } from '@/lib/cn';

export const tagHref = (tag) => `#/tags/${encodeURIComponent(tag)}`;

export default function TagsEditor({ value, onChange, readOnly = false, label = 'Tags', compact = false }) {
  const { state } = useStore();
  const tags = cleanTags(value);
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const known = useMemo(() => (open ? allTags(state).map((x) => x.tag) : []), [open, state]);
  const have = new Set(tags.map(tagKey));
  const q = tagKey(text);
  const suggestions = known.filter((t) => !have.has(tagKey(t)) && (!q || tagKey(t).includes(q))).slice(0, 8);
  const add = (t) => {
    const next = cleanTags([...tags, t]);
    if (next.length !== tags.length) onChange(next);
    setText('');
  };
  const remove = (t) => onChange(tags.filter((x) => x !== t));
  return (
    <div className={cn('flex flex-wrap items-center gap-1', compact && 'justify-center')}>
      {tags.map((t) => (
        <span key={t} className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-white/10 pl-2 pr-0.5 text-[12px] font-semibold">
          <a href={tagHref(t)} className="truncate py-0.5 hover:underline" title={`Every task tagged ${t}`}>{t}</a>
          {!readOnly && (
            <button type="button" onClick={() => remove(t)} aria-label={`Remove tag ${t}`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/15">
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {readOnly && <span className="w-1.5" />}
        </span>
      ))}
      {!readOnly && tags.length < TAGS_PER_TASK && (
        <button type="button" ref={setAnchor} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Add a tag to ${label}`}
          className={cn('inline-grid place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white', tags.length ? 'h-6 w-6' : 'h-7 px-2 text-[12px]')}>
          {tags.length ? <Plus className="h-3.5 w-3.5" aria-hidden="true" /> : <span className="inline-flex items-center gap-1"><Tag className="h-3.5 w-3.5" aria-hidden="true" />Tag</span>}
        </button>
      )}
      {readOnly && !tags.length && !compact && <span className="dimmer">None</span>}
      <Popover anchor={anchor} open={open} onClose={() => { setOpen(false); setText(''); }} width={240}>
        <form className="p-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(text); }}>
          <input className="field !h-9" autoFocus value={text} maxLength={TAG_MAX} onChange={(e) => setText(e.target.value)} placeholder="Add a tag" aria-label="New tag" />
          {suggestions.length > 0 && (
            <ul className="mt-1.5 flex flex-col">
              {suggestions.map((t) => (
                <li key={t}>
                  <button type="button" onClick={() => add(t)} className="w-full rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-white/10">{t}</button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </Popover>
    </div>
  );
}
