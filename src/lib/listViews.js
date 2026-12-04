// Saved list views (0024, docs/PHASE2.md §47): each person's own named views of Contacts, Companies and Deals. Private,
// enforced twice: 0024's RLS (user_id = auth.uid(), admins too) ⇄ the store's view actions act only on state.me's.

export const LISTS = ['contacts', 'companies', 'deals'];
export const VIEW_NAME_MAX = 60;
export const VIEWS_PER_LIST = 20;

const str = (v) => String(v ?? '');

/** A view's name: one line, trimmed, at most VIEW_NAME_MAX; '' when blank. */
export const cleanViewName = (name) => str(name).replace(/\s+/g, ' ').trim().slice(0, VIEW_NAME_MAX);

/**
 * What a view keeps, in IndexTable's own terms: { view (a tab id), q, filters { id: value }, sort { id, dir },
 * columns [ids] }. Unknown keys go; blank filters go; at most 200 characters of search.
 */
export function cleanConfig(c = {}) {
  const filters = Object.fromEntries(Object.entries(c.filters || {}).filter(([k, v]) => k && v !== '' && v != null)
    .map(([k, v]) => [str(k).slice(0, 40), str(v).slice(0, 100)]));
  const sort = c.sort?.id ? { id: str(c.sort.id).slice(0, 40), dir: c.sort.dir === 'desc' ? 'desc' : 'asc' } : { id: '', dir: 'asc' };
  return {
    view: str(c.view).slice(0, 40), q: str(c.q).slice(0, 200), filters, sort,
    columns: [...new Set((Array.isArray(c.columns) ? c.columns : [...(c.columns || [])]).map((x) => str(x).slice(0, 40)))].sort(),
  };
}

const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
/** Whether two configs show the same list. */
export const sameConfig = (a, b) => stable(cleanConfig(a)) === stable(cleanConfig(b));

/** My saved views of `list`, in their order. */
export const viewsOf = (state, list) => (state?.listViews || []).filter((v) => v.user === state?.me && v.list === list)
  .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || str(a.createdAt).localeCompare(str(b.createdAt)));
