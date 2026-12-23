// R's random pick through a list, owning what is left to pick of each.

function shuffle(arr: { appid: number }[]) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const randomQueues = new Map<string, { appid: number }[]>(); // queueKey → remaining shuffled games

// Picks the next game from a shuffle bag scoped to queueKey (e.g. a group key,
// or a fixed constant for a page with only one list) so repeated picks cycle
// through every item before repeating. The bag is rebuilt when exhausted or
// when `list` no longer matches what's left in it (e.g. after filtering).
export function pickRandomFrom(list: { appid: number }[], queueKey: string, currentAppid: number) {
  if (!list.length) return null;
  let queue = randomQueues.get(queueKey) || [];
  const ids = new Set(list.map((g) => g.appid));
  const queueValid = queue.length > 0 && queue.every((g) => ids.has(g.appid));
  if (!queueValid) {
    const remaining = shuffle(list).filter((g) => g.appid !== currentAppid);
    queue = remaining.length ? remaining : shuffle(list);
  }
  const pick = queue.shift();
  randomQueues.set(queueKey, queue);
  return pick;
}

export function clearRandomQueue(queueKey: string) {
  randomQueues.delete(queueKey);
}

export function clearAllRandomQueues() {
  randomQueues.clear();
}
