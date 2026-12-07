// A personal task order (0026, docs/PHASE2.md §55): the order someone keeps their own tasks in on their Dashboard,
// apart from the boards' order (which stays the board's, for everyone). One row per person, private (task_orders:
// user_id = auth.uid() ⇄ the store's setMyOrder, which writes only state.me's). Tasks it doesn't name (new ones) come
// first, in the board's order; the rest follow in the person's order.

export const ORDER_MAX = 2000;

/** The ids someone keeps their order in ([] for none). */
export const orderOf = (state, userId = state?.me) => (state?.taskOrders || []).find((o) => o.user === userId)?.items || [];

/** An order, cleaned: strings, no repeats, at most 2000 (the newest moves kept). */
export function cleanOrder(list) {
  const seen = new Set();
  const out = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x && !seen.has(x) && seen.add(x));
  return out.slice(Math.max(0, out.length - ORDER_MAX));
}

/** Items in the person's order: those it doesn't name first (as given), then the rest by their place in it. */
export function personalSorted(items, order) {
  const at = new Map(cleanOrder(order).map((id, i) => [id, i]));
  return items.map((it, i) => ({ it, i })).sort((a, b) => {
    const x = at.has(a.it.id) ? at.get(a.it.id) : -1;
    const y = at.has(b.it.id) ? at.get(b.it.id) : -1;
    return x - y || a.i - b.i;
  }).map((x) => x.it);
}

/** The order after moving `id` one place (dir -1 up, 1 down) among `shown` (a card's group, as shown): those ids go last
 *  in their new order, so they keep it among themselves. null when it can't move. */
export function movedOrder(order, shown, id, dir) {
  const at = shown.indexOf(id);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= shown.length) return null;
  const next = [...shown];
  [next[at], next[to]] = [next[to], next[at]];
  const these = new Set(next);
  return cleanOrder([...cleanOrder(order).filter((x) => !these.has(x)), ...next]);
}

/** The order without `ids` (a card back to its board's order). */
export const withoutIds = (order, ids) => { const drop = new Set(ids); return cleanOrder(order).filter((x) => !drop.has(x)); };
