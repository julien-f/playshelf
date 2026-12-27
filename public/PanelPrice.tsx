// The panel's Price card: the best deal, the lows, and the bundles and subscriptions the game is or was in.
import { createMemo, For, Match, Show, Switch, type JSX } from 'solid-js';
import { A } from '@solidjs/router';
import Package from 'lucide-solid/icons/package';
import Ticket from 'lucide-solid/icons/ticket';
import Wallet from 'lucide-solid/icons/wallet';
import { TIER_RANGE_TITLE } from './bundleData.ts';
import { bestPickRate, bundleUrgency, pickTiers } from './bundleRows.ts';
import { formatWithEstimate } from './currency.ts';
import { fmtDatePart, fmtDateTime } from './dateTime.ts';
import { PanelWideCard, SourceFailed, type PanelCardDef } from './panelCards.tsx';
import { isItadOff, offersRefusal, priceRefusal, type GameBundle } from './panelData.ts';
import { panelResources, shownValue } from './panelResources.ts';
import { groupPastBundles, pastBundlesSummary, priceSummary } from './panelSummaries.ts';
import { listPriced } from './priceLoading.ts';
import { currentRegion, regionCurrency } from './region.ts';
import type { PriceFields, ReadonlyGame } from './types.ts';
import {
  DEAL_RECORD_TIERS,
  dealRecordTier,
  formatDeal,
  formatMoney,
  refusalText,
  safeHref,
  scoreColor,
} from './utils.ts';

interface PriceProps {
  game: ReadonlyGame;
  // Prices the game's row again, when its list priced it; unset once that list's price lookup was refused.
  retryRowPrice?: () => void;
}

// A pick-and-mix bundle has no tier price; its best quantity rate stands in, as on its own page.
function bundleTierText(b: GameBundle): string {
  if (b.tierPrice != null && b.tierPriceMax != null)
    return `${formatMoney(b.tierPrice, b.tierCurrency)}–${formatMoney(b.tierPriceMax, b.tierCurrency)} tier`;
  if (b.tierPrice != null) return `${formatMoney(b.tierPrice, b.tierCurrency)} tier`;
  const region = regionCurrency();
  const rate = bestPickRate(pickTiers(b.pickAndMix, region));
  return rate ? `from ${formatWithEstimate(rate.amount, rate.currency, region, '/game')}` : 'Varies';
}

// The best deal, its discount off Steam Full Price, a link to its shop, and ITAD's page for the rest.
function PriceBody(props: PriceProps): JSX.Element {
  // The row's own fields when its list priced it, else this panel's lookup; undefined: not priced, nor going to be.
  const p = (): PriceFields | null | undefined => (listPriced(props.game) ? props.game : panelResources.price());
  // Narrowed to "has a price": `bestDealPrice` is nullable on the row shape, and everything
  // below (the amount, the record tier, the lows it's compared against) only exists when it isn't
  // null — one check here rather than a non-null assertion at each use.
  const deal = () => {
    const v = p();
    return v && v.bestDealPrice != null ? (v as PriceFields & { bestDealPrice: number }) : null;
  };
  // dealRecordTier (public/utils.ts) is the single shared source of this tier/color/icon logic.
  const rec = () => {
    const d = deal();
    return d ? dealRecordTier(d.bestDealPrice, d) : null;
  };
  const shopUrl = () => safeHref(deal()?.bestDealUrl);

  // Historical lows (all-time, 1 year, 3 months), those of the same amount as one.
  const lowGroups = createMemo(() => {
    const d = deal();
    const groups: { amount: number; tiers: (typeof DEAL_RECORD_TIERS)[number][] }[] = [];
    if (!d) return groups;
    for (const t of [...DEAL_RECORD_TIERS].reverse()) {
      const amount = d[t.low];
      if (amount == null || amount === d.bestDealPrice) continue;
      const last = groups[groups.length - 1];
      if (last && last.amount === amount) last.tiers.unshift(t);
      else groups.push({ amount, tiers: [t] });
    }
    return groups;
  });

  const line = () => {
    const d = deal()!;
    // A cut of 0 (no cheaper than Steam) shows no discount, like none. The whole line is the buy link.
    return (
      <>
        <span class="panel-price-amount" style={rec() ? { color: rec()!.color } : {}}>
          {formatDeal(d.bestDealPrice, d.priceCurrency)}
          {rec() ? ' ' + rec()!.icon : ''}
        </span>
        <Show when={rec()}>{(r) => <span style={{ color: r().color }}>{r().tooltipLabel}</span>}</Show>
        <Show when={d.bestDealCut}>
          <>
            <span class="panel-price-sep">·</span>
            <span class="panel-price-discount">-{d.bestDealCut}%</span>
          </>
        </Show>
        <Show when={d.bestDealShop}>
          <>
            <span class="panel-price-sep">·</span>
            <span class="panel-price-shop">
              {shopUrl() ? (d.bestDealPrice === 0 ? 'Get at ' : 'Buy at ') : 'at '}
              {d.bestDealShop}
              {shopUrl() ? ' ↗' : ''}
            </span>
          </>
        </Show>
      </>
    );
  };

  return (
    <>
      <Show
        when={deal()}
        fallback={
          <Switch fallback={<div class="panel-no-data">No pricing data available.</div>}>
            <Match when={p()?.pricesRefused}>
              <div class="panel-no-data">{refusalText()}</div>
            </Match>
            <Match when={p() === null || p()?.pricesFailed}>
              <Show
                when={priceRefusal(props.game.appid, currentRegion())}
                fallback={
                  <SourceFailed
                    message="IsThereAnyDeal didn't answer."
                    retry={listPriced(props.game) ? props.retryRowPrice : panelResources.retryPrice}
                  />
                }
              >
                {(refusal) => <div class="panel-no-data">{refusal()}</div>}
              </Show>
            </Match>
          </Switch>
        }
      >
        <Show
          when={shopUrl()}
          fallback={
            <div class="panel-price-line" title={deal()?.bestDealShop || undefined}>
              {line()}
            </div>
          }
        >
          {(url) => (
            <a
              class="panel-price-line panel-price-line--link"
              href={url()}
              target="_blank"
              rel="noopener"
              title={deal()?.bestDealShop || undefined}
            >
              {line()}
            </a>
          )}
        </Show>
        <Show when={lowGroups().length}>
          <div class="panel-price-lows">
            <For each={lowGroups()}>
              {({ amount, tiers }, i) => {
                const icons = tiers.map((t) => t.icon).join('');
                // "all-time / 1-year low" when two windows share the amount.
                const visibleLabel = `${tiers.map((t) => t.tooltipLabel.replace(/ low$/, '')).join(' / ')} low`;
                const lowColor = tiers[0].color; // rarest tier in the group leads the color too
                const money = () => formatMoney(amount, deal()?.priceCurrency ?? null);
                return (
                  <>
                    <Show when={i() > 0}>
                      <span class="panel-price-sep">·</span>
                    </Show>
                    <span class="panel-price-low" style={{ color: lowColor }}>
                      {visibleLabel} {money()} {icons}
                    </span>
                  </>
                );
              }}
            </For>
          </div>
        </Show>
      </Show>
      <PanelOfferLines game={props.game} />
      <a
        class="panel-card-link"
        href={`https://isthereanydeal.com/steam/app/${props.game.appid}`}
        target="_blank"
        rel="noopener"
      >
        IsThereAnyDeal ↗
      </a>
    </>
  );
}

export function PriceCard(props: PriceProps): JSX.Element {
  const price: PanelCardDef = {
    card: 'price',
    title: 'Price',
    icon: Wallet,
    summary: () =>
      props.game.loading
        ? priceSummary(undefined, undefined, false)
        : priceSummary(
            listPriced(props.game) ? props.game : shownValue(panelResources.price),
            shownValue(panelResources.offers),
            isItadOff(),
          ),
    body: <PriceBody game={props.game} retryRowPrice={props.retryRowPrice} />,
    sectionId: 'panel-section-price',
  };
  return <PanelWideCard def={price} />;
}

// An end date and how soon it is, colored like a bundle's: `verb` is "ends" or "leaves".
function UrgentDate(props: { verb: string; date: string }): JSX.Element {
  const urgency = () => bundleUrgency(props.date);
  return (
    <span
      style={
        urgency()?.tier === 'urgent'
          ? { color: scoreColor(20) }
          : urgency()?.tier === 'soon'
            ? { color: scoreColor(55) }
            : {}
      }
    >
      {props.verb} <time datetime={props.date}>{fmtDateTime(props.date)}</time>
      {urgency()?.label ? ` (${urgency()!.label})` : ''}
    </span>
  );
}

// The subscriptions and current bundles the open game is in, under the Price card's own lines.
// Nothing while loading or without ITAD (the price lines say that); no subscription is silent, most games have none.
function PanelOfferLines(props: { game: ReadonlyGame }): JSX.Element {
  const subscriptions = () => panelResources.offers()?.subscriptions ?? [];
  const bundles = () => panelResources.offers()?.bundles ?? [];
  return (
    <Show
      when={
        !panelResources.offers.loading &&
        panelResources.offers() !== undefined &&
        !(panelResources.offers() === null && isItadOff())
      }
    >
      <div class="panel-bundles">
        <Show when={panelResources.offers() === null}>
          <div class="panel-no-data">
            Bundles and subscriptions:{' '}
            {offersRefusal(props.game.appid, currentRegion()) ?? "IsThereAnyDeal didn't answer."}
          </div>
        </Show>
        <Show when={panelResources.offers()?.subscriptions === null}>
          <div class="panel-no-data">Subscriptions: IsThereAnyDeal didn't answer.</div>
        </Show>
        <Show when={subscriptions().length || bundles().length}>
          <ul class="panel-bundle-list" role="list">
            <For each={subscriptions()}>
              {(s) => (
                <li class="panel-bundle">
                  <span class="panel-bundle-title">
                    <Ticket /> In {s.name}
                  </span>
                  <Show when={s.leaving}>
                    <div class="panel-bundle-meta">
                      <UrgentDate verb="leaves" date={s.leaving!} />
                    </div>
                  </Show>
                </li>
              )}
            </For>
            <For each={bundles()}>
              {(b) => {
                const shopUrl = safeHref(b.url);
                return (
                  <li class="panel-bundle">
                    <A class="panel-bundle-title" href={`/lists/bundle/${b.id}`}>
                      <Package /> {b.title}
                    </A>
                    <div class="panel-bundle-meta">
                      <Show when={b.shop}>
                        <Show when={shopUrl} fallback={<span>{b.shop}</span>}>
                          <a href={shopUrl!} target="_blank" rel="noopener">
                            {b.shop} ↗
                          </a>
                        </Show>
                        <span class="panel-price-sep">·</span>
                      </Show>
                      <span title={b.tierPriceMax != null ? TIER_RANGE_TITLE : undefined}>{bundleTierText(b)}</span>
                      <Show when={b.expiry}>
                        <span class="panel-price-sep">·</span>
                        <UrgentDate verb="ends" date={b.expiry!} />
                      </Show>
                    </div>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
        <Show when={panelResources.offers()?.bundles.length === 0}>
          <div class="panel-no-data">Not in any current bundle.</div>
        </Show>
        <PanelPastBundles appid={props.game.appid} />
      </div>
    </Show>
  );
}

const HUMBLE_KEYS_URL = 'https://www.humblebundle.com/home/keys';

// The bundles the game was in, where a key bought long ago may wait: folded to one line. Another
// game's starts folded: the panel body is keyed on the game.
function PanelPastBundles(props: { appid: number }): JSX.Element {
  const past = () => panelResources.offers()?.pastBundles ?? [];
  return (
    <Show when={pastBundlesSummary(past())}>
      {(summary) => (
        <details class="panel-past-bundles">
          <summary>{summary()}</summary>
          <For each={groupPastBundles(past())}>
            {(group) => (
              <div class="panel-past-shop">
                <div class="panel-past-shop-name">
                  {group.shop ?? 'Unknown shop'}
                  <Show when={group.shop === 'Humble Bundle'}>
                    <span class="panel-price-sep">·</span>
                    <a href={HUMBLE_KEYS_URL} target="_blank" rel="noopener">
                      Search your keys ↗
                    </a>
                  </Show>
                </div>
                <ul class="panel-past-bundle-list" role="list">
                  <For each={group.bundles}>
                    {(b) => {
                      const shopUrl = safeHref(b.url);
                      return (
                        <li>
                          <A href={`/lists/bundle/${b.id}?from=${props.appid}`}>{b.title}</A>
                          <span class="panel-price-sep">·</span>
                          <time datetime={b.expiry} title={`Ended ${fmtDatePart(b.expiry)}`}>
                            {fmtDatePart(b.expiry).slice(0, 7)}
                          </time>
                          <Show when={shopUrl}>
                            <a
                              href={shopUrl!}
                              target="_blank"
                              rel="noopener"
                              aria-label={`${b.title} on ${group.shop ?? 'its shop'}`}
                            >
                              ↗
                            </a>
                          </Show>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </div>
            )}
          </For>
        </details>
      )}
    </Show>
  );
}
