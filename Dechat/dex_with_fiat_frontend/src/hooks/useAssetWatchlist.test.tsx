import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASSET_WATCHLIST_STORAGE_KEY,
  ASSET_WATCHLIST_VERSION,
  decodeAssetWatchlist,
  MAX_PINNED_ASSETS,
} from '@/lib/assetWatchlist';
import { useAssetWatchlist } from './useAssetWatchlist';

const ISSUER = `G${'A'.repeat(55)}`;
const xlm = { type: 'native' as const, code: 'XLM', issuer: null };
const usd = { type: 'credit_alphanum4' as const, code: 'USD', issuer: ISSUER };
const eur = { type: 'credit_alphanum4' as const, code: 'EUR', issuer: ISSUER };

describe('useAssetWatchlist', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts with an empty state and stores ordered pins', async () => {
    const { result } = renderHook(() => useAssetWatchlist());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    expect(result.current.assets).toEqual([]);

    act(() => {
      expect(result.current.addAsset(xlm)).toBe('added');
      expect(result.current.addAsset(usd)).toBe('added');
    });
    act(() => {
      expect(result.current.moveAsset('USD:' + ISSUER, 'up')).toBe(true);
    });

    expect(result.current.assets).toEqual([usd, xlm]);
    expect(
      JSON.parse(localStorage.getItem(ASSET_WATCHLIST_STORAGE_KEY) ?? ''),
    ).toEqual({
      version: ASSET_WATCHLIST_VERSION,
      assets: [usd, xlm],
    });
  });

  it('migrates valid entries from the previous unversioned schema', async () => {
    localStorage.setItem(
      ASSET_WATCHLIST_STORAGE_KEY,
      JSON.stringify([{ id: 'legacy-eur', asset: eur }, { ...xlm }]),
    );

    const { result } = renderHook(() => useAssetWatchlist());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    expect(result.current.assets).toEqual([eur, xlm]);
    expect(
      JSON.parse(localStorage.getItem(ASSET_WATCHLIST_STORAGE_KEY) ?? ''),
    ).toEqual({
      version: ASSET_WATCHLIST_VERSION,
      assets: [eur, xlm],
    });
  });

  it('migrates a version-zero record and drops invalid entries safely', () => {
    const decoded = decodeAssetWatchlist(
      JSON.stringify({
        version: 0,
        assets: [usd, { type: 'credit_alphanum4', code: 'INVALID!' }, eur],
      }),
    );

    expect(decoded).toEqual({
      assets: [usd, eur],
      migrated: true,
      corrupted: true,
    });
  });

  it('recovers corrupted JSON as an empty list and replaces it with a valid record', async () => {
    localStorage.setItem(ASSET_WATCHLIST_STORAGE_KEY, '{not json');

    const { result } = renderHook(() => useAssetWatchlist());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    expect(result.current.assets).toEqual([]);
    expect(result.current.storageError).toBeNull();
    expect(result.current.recoveryNotice).toMatch(
      /invalid or excess saved pins/i,
    );
    expect(
      JSON.parse(localStorage.getItem(ASSET_WATCHLIST_STORAGE_KEY) ?? ''),
    ).toEqual({
      version: ASSET_WATCHLIST_VERSION,
      assets: [],
    });
  });

  it('bounds loaded records and rejects pins beyond the limit', async () => {
    const assets = Array.from(
      { length: MAX_PINNED_ASSETS + 1 },
      (_, index) => ({
        type: 'credit_alphanum4' as const,
        code: `A${index}`,
        issuer: ISSUER,
      }),
    );
    localStorage.setItem(
      ASSET_WATCHLIST_STORAGE_KEY,
      JSON.stringify({ version: ASSET_WATCHLIST_VERSION, assets }),
    );

    const { result } = renderHook(() => useAssetWatchlist());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    expect(result.current.assets).toHaveLength(MAX_PINNED_ASSETS);
    expect(result.current.addAsset({ ...eur, code: 'ZED' })).toBe(
      'limit-reached',
    );
    expect(
      JSON.parse(localStorage.getItem(ASSET_WATCHLIST_STORAGE_KEY) ?? '')
        .assets,
    ).toHaveLength(MAX_PINNED_ASSETS);
  });
});
