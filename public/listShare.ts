// Encodes/decodes a dynamic list's formula (op + sources: ListRef[]) into a compact,
// human-readable URL grammar, so it can be opened by someone with none of it in their own
// storage, with real nesting (a `user` source whose own list is itself a dynamic combine). A
// comparison is one over players' Owned lists (playerKeys.ts's isComparison).
//
// Grammar:
//   formula ::= op ":(" source (";" source)* ")"
//   source  ::= "o:" accountId | "w:" accountId | "b:" bundleId | "d:" name | "p:" name | "r" | "g:" formula
// `op` is a bare CombineOp string. Parens make a `g:` group's extent unambiguous at any depth —
// unlike a flat separator, nothing stops a source from itself being a `g:...` group, so this
// isn't capped at one level of nesting (that cap, in listLabels.ts's createDefaultNaming, guards
// label *length* only — listResolve.ts already resolves arbitrarily deep). `:;(),` are legal
// unencoded in a URI query component, so a formula reads as plain text in the address bar; only
// each leaf payload is escaped (escapeLeaf), since a developer's or publisher's name can contain
// a character the grammar itself uses.
//
// A `user` source can't travel as a bare listId (meaningless in someone else's storage) — encode
// inlines it into a `g:` group built from that list's own op/sources instead, recursing the same
// way listResolve.ts's resolveRef does for a `user` ref, with the same visited-set cycle backstop.
// Decode does the reverse: each `g:` group becomes a synthetic in-memory GameList (id "shared:0",
// "shared:1", ...) collected into a Map, referenced from its parent as an ordinary
// `{ kind: 'user', listId }` — so resolveListWithSources/listLabels.ts need no changes at all,
// only a ListResolveFetchers.getList/ListNaming.list that check this map first.
import type { CombineOp, GameList, ListRef } from './types.ts';
import { isCombineOp } from './combine.ts';
import { urlWithParams } from './urlState.ts';

const MAX_DEPTH = 50; // mirrors listResolve.ts's own backstop — not expected to bite in practice

export interface EncodableList {
  op?: CombineOp;
  sources?: ListRef[];
}

export type EncodeFailureReason = 'manual-source' | 'ranked-source' | 'cycle-or-too-deep' | 'empty';

export type EncodeResult = { ok: true; formula: string } | { ok: false; reason: EncodeFailureReason };

// ── Encode ───────────────────────────────────────────────────────────────────────────────────

export function encodeListFormula(list: EncodableList, getList: (id: string) => GameList | undefined): EncodeResult {
  try {
    const formula = encodeFormula(list.op ?? 'union', list.sources ?? [], getList, new Set(), 0);
    return { ok: true, formula };
  } catch (err) {
    if (err instanceof EncodeError) return { ok: false, reason: err.reason };
    throw err;
  }
}

class EncodeError extends Error {
  reason: EncodeFailureReason;
  constructor(reason: EncodeFailureReason) {
    super(reason);
    this.reason = reason;
  }
}

function encodeFormula(
  op: CombineOp,
  sources: ListRef[],
  getList: (id: string) => GameList | undefined,
  visited: Set<string>,
  depth: number,
): string {
  if (depth > MAX_DEPTH) throw new EncodeError('cycle-or-too-deep');
  if (!sources.length) throw new EncodeError('empty');
  const encoded = sources.map((ref) => encodeSource(ref, getList, visited, depth));
  return `${op}:(${encoded.join(';')})`;
}

// encodeURIComponent leaves `(` and `)` alone, which would end a `g:` group early.
function escapeLeaf(value = ''): string {
  return encodeURIComponent(value).replaceAll('(', '%28').replaceAll(')', '%29');
}

function encodeSource(
  ref: ListRef,
  getList: (id: string) => GameList | undefined,
  visited: Set<string>,
  depth: number,
): string {
  switch (ref.kind) {
    case 'account-owned':
      return `o:${escapeLeaf(ref.accountId)}`;
    case 'account-wishlist':
      return `w:${escapeLeaf(ref.accountId)}`;
    case 'bundle':
      return `b:${escapeLeaf(ref.bundleId)}`;
    case 'developer':
      return `d:${escapeLeaf(ref.name)}`;
    case 'publisher':
      return `p:${escapeLeaf(ref.name)}`;
    case 'recent-games':
      return 'r';
    case 'game-pass':
      return 'x';
    case 'user': {
      const listId = ref.listId;
      if (!listId || visited.has(listId)) throw new EncodeError('cycle-or-too-deep');
      const found = getList(listId);
      if (!found) throw new EncodeError('cycle-or-too-deep'); // dangling — nothing to inline
      if (found.kind === 'ranked') throw new EncodeError('ranked-source'); // an order has no token in the grammar
      if (found.kind !== 'dynamic') throw new EncodeError('manual-source');
      const nextVisited = new Set(visited);
      nextVisited.add(listId);
      const inner = encodeFormula(found.op ?? 'union', found.sources ?? [], getList, nextVisited, depth + 1);
      return `g:${inner}`;
    }
    default:
      throw new EncodeError('cycle-or-too-deep');
  }
}

// ── Decode ───────────────────────────────────────────────────────────────────────────────────

export interface DecodedFormula {
  op: CombineOp;
  sources: ListRef[];
  // Every inlined `g:` group, keyed by the synthetic listId its `user` ListRef points at —
  // ListResolveFetchers.getList/ListNaming.list should check this before falling back to the
  // real store.
  synthetic: Map<string, GameList>;
}

export function decodeListFormula(raw: string): DecodedFormula | null {
  try {
    const synthetic = new Map<string, GameList>();
    let nextId = 0;
    const makeId = () => `shared:${nextId++}`;
    const { op, sources } = parseFormula(raw, synthetic, makeId);
    return { op, sources, synthetic };
  } catch {
    return null;
  }
}

// Splits a `source (";" source)*` list on top-level `;` only — one not inside a nested `g:(...)`.
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ';' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

function parseFormula(
  raw: string,
  synthetic: Map<string, GameList>,
  makeId: () => string,
): { op: CombineOp; sources: ListRef[] } {
  const colon = raw.indexOf(':(');
  if (colon === -1) throw new Error('malformed formula');
  const op = raw.slice(0, colon);
  if (!isCombineOp(op)) throw new Error('unknown op');
  // Some chat apps leave the last `)` out of the link.
  const body = raw.slice(colon + 2, raw.endsWith(')') ? -1 : undefined);
  const sources = splitTopLevel(body).map((tok) => parseSource(tok, synthetic, makeId));
  if (!sources.length) throw new Error('empty formula');
  return { op, sources };
}

// A dynamic list that lives only in memory — a shared formula, or one of its nested groups.
export function inMemoryDynamicList(op: CombineOp, sources: ListRef[]): GameList {
  return { id: '', parentId: null, order: 0, createdAt: 0, updatedAt: 0, kind: 'dynamic', op, sources };
}

function parseSource(token: string, synthetic: Map<string, GameList>, makeId: () => string): ListRef {
  if (token === 'r') return { kind: 'recent-games' };
  if (token === 'x') return { kind: 'game-pass' };
  if (token.startsWith('o:')) return { kind: 'account-owned', accountId: decodeURIComponent(token.slice(2)) };
  if (token.startsWith('w:')) return { kind: 'account-wishlist', accountId: decodeURIComponent(token.slice(2)) };
  if (token.startsWith('b:')) return { kind: 'bundle', bundleId: decodeURIComponent(token.slice(2)) };
  if (token.startsWith('d:')) return { kind: 'developer', name: decodeURIComponent(token.slice(2)) };
  if (token.startsWith('p:')) return { kind: 'publisher', name: decodeURIComponent(token.slice(2)) };
  if (token.startsWith('g:')) {
    const { op, sources } = parseFormula(token.slice(2), synthetic, makeId);
    const id = makeId();
    synthetic.set(id, { ...inMemoryDynamicList(op, sources), id });
    return { kind: 'user', listId: id };
  }
  throw new Error(`unknown source token: ${token}`);
}

// ── URL ──────────────────────────────────────────────────────────────────────────────────────

export const SHARED_LIST_PATH = '/lists/shared';

// The route reads `?f=` through URLSearchParams (one decode), so the leaves' `%` escapes are
// escaped again; the sub-delims `:;(),` stay readable. `'` is written `%27`, as browsers re-encode it.
export function shareListUrl(formula: string): string {
  return `${SHARED_LIST_PATH}?f=${formula.replaceAll('%', '%25').replaceAll("'", '%27')}`;
}

// A comparison's list. `keep`: a query string whose other params (a shared `tv`, an open `game`) carry over.
export function comparisonUrl(op: CombineOp, accountIds: string[], keep = ''): string {
  const params = new URLSearchParams(keep);
  params.delete('u');
  params.delete('op');
  params.set('f', `${op}:(${accountIds.map((id) => `o:${escapeLeaf(id)}`).join(';')})`);
  return urlWithParams(params, SHARED_LIST_PATH);
}
