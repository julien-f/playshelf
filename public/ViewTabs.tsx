// Owned/Wishlist's saved views (listViews.ts) as tabs of one list, with the active one's rename/delete.
import { For, Show, createEffect, type JSX } from 'solid-js';
import { useLocation, useNavigate } from '@solidjs/router';
import Ellipsis from 'lucide-solid/icons/ellipsis';
import Plus from 'lucide-solid/icons/plus';
import type { TableViewState } from '@vates/data-table-solid';
import {
  createFromTemplate,
  createListView,
  deleteListView,
  getListViews,
  renameListView,
  suggestedTemplates,
  type ViewKind,
} from './listViews.ts';
import { Popover, type PopoverApi } from './Popover.tsx';
import { focusFirst, focusVisible, type FocusCandidate } from './focusHandoff.ts';
import { urlWithParams, liveLocation } from './urlState.ts';
import { VIEW_PARAM } from './tableViewPrefs.ts';
import type { SavedView } from './types.ts';

// This page with `view` set (or cleared, for the whole list); a shared layout isn't carried over.
export function viewHref(location: { pathname: string; search: string }, id: string | null): string {
  const params = new URLSearchParams(location.search);
  params.delete(VIEW_PARAM);
  if (id) params.set('view', id);
  else params.delete('view');
  return urlWithParams(params, location.pathname);
}

export function ViewTabs(props: { kind: ViewKind; activeId: string | null }): JSX.Element {
  const location = useLocation();
  const href = (id: string | null) => viewHref(liveLocation(location), id);
  const views = () => getListViews(props.kind);
  let allTab!: HTMLAnchorElement;
  let nav: HTMLElement | undefined;
  // The row scrolls on a phone: keep the active tab (and its ⋯) in it, without scrolling the page.
  createEffect(() => {
    const active = props.activeId && views().length ? nav?.querySelector<HTMLElement>('[aria-current="page"]') : null;
    if (!nav || !active) return;
    const end = active.offsetLeft + active.offsetWidth + 40 - nav.clientWidth;
    nav.scrollLeft = Math.min(Math.max(nav.scrollLeft, end), active.offsetLeft);
  });
  return (
    <Show when={views().length}>
      <nav ref={nav} class="view-tabs" aria-label="Views">
        <a ref={allTab} href={href(null)} class="view-tab" aria-current={props.activeId ? undefined : 'page'}>
          All games
        </a>
        {/* By id: every write to the pref reads back new objects, which would remount the ⋯ that has focus. */}
        <For each={views().map((v) => v.id)}>
          {(id) => (
            <Show when={views().find((v) => v.id === id)}>
              {(view) => (
                <>
                  <a href={href(id)} class="view-tab" aria-current={id === props.activeId ? 'page' : undefined}>
                    {view().name}
                  </a>
                  <Show when={id === props.activeId}>
                    <ManageView
                      kind={props.kind}
                      view={view()}
                      // The last view gone takes the tabs with it.
                      fallback={[() => focusVisible(allTab), focusFirst(`#${NEW_VIEW_ID}`)]}
                    />
                  </Show>
                </>
              )}
            </Show>
          )}
        </For>
      </nav>
    </Show>
  );
}

function ManageView(props: { kind: ViewKind; view: SavedView; fallback: FocusCandidate[] }): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  let name!: HTMLInputElement;
  function rename(): void {
    const value = name.value.trim();
    if (value && value !== props.view.name) renameListView(props.kind, props.view.id, value);
    else name.value = props.view.name;
  }
  function remove(popover: PopoverApi): void {
    if (!window.confirm(`Delete the view "${props.view.name}"? The list itself stays.`)) return;
    void popover.close({
      change: async () => {
        deleteListView(props.kind, props.view.id);
        navigate(viewHref(liveLocation(location), null));
        await Promise.resolve(); // the tabs re-render a microtask later
      },
      fallback: props.fallback,
    });
  }
  return (
    <Popover
      id="view-manage-panel"
      class="icon-btn--ghost icon-btn--ghost-tab"
      label={`Manage ${props.view.name}`}
      title="Rename or delete this view"
      panelClass="view-menu-panel"
      trigger={<Ellipsis />}
    >
      {(popover) => (
        <>
          <form
            class="view-menu-form"
            onSubmit={(e) => {
              e.preventDefault();
              void popover.close({ change: rename });
            }}
          >
            <label class="view-menu-label" for="view-manage-name">
              View name
            </label>
            <input ref={name} id="view-manage-name" type="text" value={props.view.name} onChange={rename} />
          </form>
          <button type="button" class="menu-item menu-item--tree" onClick={() => remove(popover)}>
            Delete view
          </button>
        </>
      )}
    </Popover>
  );
}

const NEW_VIEW_ID = 'new-view-trigger';

// The hero's New view menu, beside Rank this list: the suggested views not created yet, or the table as it is now.
export function NewViewMenu(props: {
  kind: ViewKind;
  pricesShown: boolean;
  currentView: () => TableViewState;
  onCreated: (view: SavedView) => void;
}): JSX.Element {
  let name!: HTMLInputElement;
  const suggested = () => suggestedTemplates(props.kind, props.pricesShown);
  function opened(popover: PopoverApi, view: SavedView): void {
    void popover.close({ change: () => props.onCreated(view) });
  }
  return (
    <Popover
      id="new-view-panel"
      triggerId={NEW_VIEW_ID}
      class="btn"
      label="New view"
      title="Save a named view of this list"
      panelClass="view-menu-panel"
      trigger={
        <>
          <Plus />
          <span class="new-view-label"> New view</span>
        </>
      }
    >
      {(popover) => (
        <>
          <Show when={suggested().length}>
            <h2 class="rank-menu-heading">Suggested</h2>
            <For each={suggested()}>
              {(template) => (
                <button
                  type="button"
                  class="menu-item menu-item--tree"
                  onClick={() => opened(popover, createFromTemplate(template))}
                >
                  {template.name}
                </button>
              )}
            </For>
          </Show>
          <form
            class="view-menu-form"
            onSubmit={(e) => {
              e.preventDefault();
              const value = name.value.trim();
              if (!value) return name.focus();
              name.value = '';
              opened(popover, createListView(props.kind, value, props.currentView()));
            }}
          >
            <label class="view-menu-label" for="new-view-name">
              Save the table as it is now
            </label>
            <input ref={name} id="new-view-name" type="text" placeholder="View name" />
            <button type="submit" class="btn btn-primary">
              <Plus /> Save as view
            </button>
          </form>
        </>
      )}
    </Popover>
  );
}
