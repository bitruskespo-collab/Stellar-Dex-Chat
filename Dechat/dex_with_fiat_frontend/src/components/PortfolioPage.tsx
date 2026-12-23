'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Asset } from '@stellar/stellar-sdk';
import { useStellarWallet } from '@/contexts/StellarWalletContext';
import { useAssetWatchlist } from '@/hooks/useAssetWatchlist';
import { usePortfolio } from '@/hooks/usePortfolio';
import { getAssetWatchlistId, type WatchableAsset } from '@/lib/assetWatchlist';
import { formatAssetName } from '@/lib/sdex';

export default function PortfolioPage() {
  const { connection, connect } = useStellarWallet();
  const {
    assets: pinnedAssets,
    isLoaded: watchlistLoaded,
    storageError,
    recoveryNotice,
    addAsset,
    removeAsset,
    moveAsset,
  } = useAssetWatchlist();
  const [assetCode, setAssetCode] = useState('');
  const [assetIssuer, setAssetIssuer] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const portfolio = usePortfolio(
    connection.isConnected ? connection.address : '',
    connection.network,
    connection.networkPassphrase,
  );

  const handleBalancePinToggle = (asset: WatchableAsset, pinned: boolean) => {
    if (pinned) {
      removeAsset(getAssetWatchlistId(asset));
      setFormError(null);
      return;
    }

    const result = addAsset(asset);
    setFormError(
      result === 'limit-reached'
        ? 'The watchlist is full. Remove an asset before adding another.'
        : result === 'storage-error'
          ? 'The asset could not be saved to this browser profile.'
          : null,
    );
  };

  const handlePinAsset = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = assetCode.trim();
    const issuer = assetIssuer.trim();
    let asset: WatchableAsset;

    if (code === 'XLM' && !issuer) {
      asset = { type: 'native', code: 'XLM', issuer: null };
    } else {
      if (!/^[A-Za-z0-9]{1,12}$/.test(code) || !issuer) {
        setFormError(
          'Enter an asset code and its Stellar issuer, or XLM without an issuer.',
        );
        return;
      }
      try {
        new Asset(code, issuer);
      } catch {
        setFormError('Enter a valid Stellar asset code and issuer address.');
        return;
      }
      asset = {
        type: code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12',
        code,
        issuer,
      };
    }

    const result = addAsset(asset);
    if (result === 'added') {
      setAssetCode('');
      setAssetIssuer('');
      setFormError(null);
    } else if (result === 'already-pinned') {
      setFormError('That asset is already pinned.');
    } else if (result === 'limit-reached') {
      setFormError(
        'The watchlist is full. Remove an asset before adding another.',
      );
    } else {
      setFormError('The asset could not be saved to this browser profile.');
    }
  };

  const pinOrder = new Map(
    pinnedAssets.map((asset, index) => [getAssetWatchlistId(asset), index]),
  );
  const orderedBalances =
    portfolio.status === 'available'
      ? [...portfolio.balances].sort((left, right) => {
          const leftOrder = pinOrder.get(getAssetWatchlistId(left.asset));
          const rightOrder = pinOrder.get(getAssetWatchlistId(right.asset));
          return (
            (leftOrder ?? Number.MAX_SAFE_INTEGER) -
            (rightOrder ?? Number.MAX_SAFE_INTEGER)
          );
        })
      : [];

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-sky-300">Stellar account</p>
            <h1 className="text-3xl font-semibold">Portfolio</h1>
          </div>
          <nav aria-label="Account tools" className="flex gap-4 text-sm">
            <Link className="text-sky-300 hover:underline" href="/offers">
              SDEX offers
            </Link>
            <Link className="text-sky-300 hover:underline" href="/chat">
              Chat
            </Link>
          </nav>
        </header>

        <section
          aria-labelledby="pinned-assets-heading"
          className="mb-6 rounded-xl border border-slate-700 bg-slate-900 p-5"
        >
          <h2 className="mb-1 text-xl font-semibold" id="pinned-assets-heading">
            Pinned assets
          </h2>
          <p className="mb-4 text-sm text-slate-400">
            Pins and order are saved in this browser profile and are independent
            of your wallet balances.
          </p>
          <form
            className="mb-4 grid gap-3 sm:grid-cols-[1fr_2fr_auto]"
            onSubmit={handlePinAsset}
          >
            <label className="sr-only" htmlFor="pinned-asset-code">
              Asset code
            </label>
            <input
              autoComplete="off"
              className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2"
              id="pinned-asset-code"
              maxLength={12}
              onChange={(event) => setAssetCode(event.target.value)}
              placeholder="Asset code (e.g. XLM)"
              value={assetCode}
            />
            <label className="sr-only" htmlFor="pinned-asset-issuer">
              Stellar issuer address
            </label>
            <input
              autoComplete="off"
              className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2"
              id="pinned-asset-issuer"
              onChange={(event) => setAssetIssuer(event.target.value)}
              placeholder="Issuer address (leave empty for XLM)"
              value={assetIssuer}
            />
            <button
              className="rounded-lg bg-sky-600 px-4 py-2 font-medium hover:bg-sky-500 disabled:opacity-50"
              disabled={!watchlistLoaded}
              type="submit"
            >
              Pin asset
            </button>
          </form>
          {formError && (
            <p className="mb-3 text-sm text-amber-300" role="alert">
              {formError}
            </p>
          )}
          {storageError && (
            <p className="mb-3 text-sm text-red-300" role="alert">
              Asset pins could not be loaded or saved: {storageError}
            </p>
          )}
          {recoveryNotice && (
            <p className="mb-3 text-sm text-amber-300" role="status">
              {recoveryNotice}
            </p>
          )}
          {pinnedAssets.length === 0 ? (
            <p className="text-sm text-slate-400">
              No pinned assets. You can pin assets even when they are not held
              in your wallet.
            </p>
          ) : (
            <ol
              aria-label="Pinned asset order"
              className="divide-y divide-slate-700"
            >
              {pinnedAssets.map((asset, index) => {
                const id = getAssetWatchlistId(asset);
                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                    key={id}
                  >
                    <span className="min-w-0 break-all font-medium">
                      {formatAssetName(asset)}
                      {asset.type !== 'native' && (
                        <span className="ml-2 text-xs text-slate-400">
                          {asset.issuer}
                        </span>
                      )}
                    </span>
                    <div className="flex gap-2">
                      <button
                        aria-label={`Move ${formatAssetName(asset)} up`}
                        className="rounded border border-slate-600 px-2 py-1 text-sm hover:bg-slate-800 disabled:opacity-40"
                        disabled={!watchlistLoaded || index === 0}
                        onClick={() => moveAsset(id, 'up')}
                        type="button"
                      >
                        Up
                      </button>
                      <button
                        aria-label={`Move ${formatAssetName(asset)} down`}
                        className="rounded border border-slate-600 px-2 py-1 text-sm hover:bg-slate-800 disabled:opacity-40"
                        disabled={
                          !watchlistLoaded || index === pinnedAssets.length - 1
                        }
                        onClick={() => moveAsset(id, 'down')}
                        type="button"
                      >
                        Down
                      </button>
                      <button
                        aria-label={`Unpin ${formatAssetName(asset)}`}
                        className="rounded border border-slate-600 px-2 py-1 text-sm text-red-300 hover:bg-slate-800"
                        disabled={!watchlistLoaded}
                        onClick={() => removeAsset(id)}
                        type="button"
                      >
                        Unpin
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {!connection.isConnected ? (
          <section className="rounded-xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4">
              Connect Freighter to view balances for your pinned assets.
            </p>
            <button
              className="rounded-lg bg-sky-600 px-4 py-2 font-medium hover:bg-sky-500"
              onClick={() => void connect()}
              type="button"
            >
              Connect Freighter
            </button>
          </section>
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <p className="break-all text-sm text-slate-400">
                {connection.address} · {connection.network}
              </p>
              <button
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-800 disabled:opacity-50"
                disabled={portfolio.status === 'loading'}
                onClick={portfolio.refresh}
                type="button"
              >
                Refresh balances
              </button>
            </div>
            {portfolio.status === 'idle' || portfolio.status === 'loading' ? (
              <p role="status">Loading account balances…</p>
            ) : portfolio.status === 'unavailable' ? (
              <p
                className="rounded-lg border border-red-800 bg-red-950 p-4 text-red-200"
                role="alert"
              >
                Portfolio data is unavailable: {portfolio.error}
              </p>
            ) : portfolio.status === 'available' &&
              portfolio.balances.length === 0 ? (
              <p className="rounded-xl border border-slate-700 bg-slate-900 p-6 text-slate-300">
                No balances were returned for this account on{' '}
                {connection.network}.
              </p>
            ) : (
              <section className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] text-left text-sm">
                    <thead className="bg-slate-800 text-xs uppercase text-slate-300">
                      <tr>
                        <th className="px-4 py-3">Asset</th>
                        <th className="px-4 py-3">Watchlist</th>
                        <th className="px-4 py-3">Raw balance</th>
                        <th className="px-4 py-3">Display precision</th>
                        <th className="px-4 py-3">Valuation (USD)</th>
                        <th className="px-4 py-3">Valuation timestamp</th>
                        <th className="px-4 py-3">Freshness</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700">
                      {orderedBalances.map((balance) => {
                        const id = getAssetWatchlistId(balance.asset);
                        const pinned = pinnedAssets.some(
                          (asset) => getAssetWatchlistId(asset) === id,
                        );
                        return (
                          <tr key={id}>
                            <td className="max-w-72 break-all px-4 py-3 font-medium">
                              {formatAssetName(balance.asset)}
                            </td>
                            <td className="px-4 py-3">
                              <button
                                className="rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-800 disabled:opacity-50"
                                disabled={!watchlistLoaded}
                                onClick={() =>
                                  handleBalancePinToggle(balance.asset, pinned)
                                }
                                type="button"
                              >
                                {pinned ? 'Unpin' : 'Pin'}
                              </button>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono">
                              {balance.rawBalance}
                            </td>
                            <td className="px-4 py-3">
                              {balance.displayPrecision} decimal places
                            </td>
                            <td className="px-4 py-3">
                              {balance.valuation === null
                                ? 'Unavailable'
                                : new Intl.NumberFormat('en-US', {
                                    style: 'currency',
                                    currency: balance.valuationCurrency,
                                  }).format(balance.valuation)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-300">
                              {balance.valuationTimestamp ? (
                                <time dateTime={balance.valuationTimestamp}>
                                  {new Date(
                                    balance.valuationTimestamp,
                                  ).toLocaleString()}
                                </time>
                              ) : (
                                'Unavailable'
                              )}
                            </td>
                            <td className="px-4 py-3 capitalize">
                              {balance.freshness}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-slate-700 px-4 py-3 text-xs text-slate-400">
                  Balances are read from the selected Stellar network. Live USD
                  valuations are currently available only for native XLM;
                  trustline symbols are not treated as verified assets.
                  Unavailable prices do not change balances or imply zero value.
                </p>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
