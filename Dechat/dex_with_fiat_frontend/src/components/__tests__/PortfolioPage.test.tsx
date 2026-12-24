import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const useStellarWallet = vi.hoisted(() => vi.fn());
const usePortfolio = vi.hoisted(() => vi.fn());

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/contexts/StellarWalletContext', () => ({ useStellarWallet }));
vi.mock('@/hooks/usePortfolio', () => ({ usePortfolio }));

import PortfolioPage from '../PortfolioPage';

const issuer = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const balances = [
  {
    asset: {
      type: 'native',
      code: 'XLM',
      issuer: null,
      precision: 7,
      balance: '1.0000000',
    },
    rawBalance: '1.0000000',
    displayPrecision: 7,
    valuationCurrency: 'USD',
    valuation: null,
    valuationTimestamp: null,
    freshness: 'unavailable',
  },
  {
    asset: {
      type: 'credit_alphanum4',
      code: 'USD',
      issuer,
      precision: 7,
      balance: '2.0000000',
    },
    rawBalance: '2.0000000',
    displayPrecision: 7,
    valuationCurrency: 'USD',
    valuation: null,
    valuationTimestamp: null,
    freshness: 'unavailable',
  },
];

describe('PortfolioPage asset pins', () => {
  beforeEach(() => {
    localStorage.clear();
    useStellarWallet.mockReturnValue({
      connection: {
        isConnected: false,
        address: '',
        network: 'TESTNET',
        networkPassphrase: 'test',
      },
      connect: vi.fn(),
    });
    usePortfolio.mockReturnValue({
      status: 'available',
      balances,
      error: null,
      refresh: vi.fn(),
    });
  });

  it('lets users pin an issued asset while disconnected from a wallet', async () => {
    render(<PortfolioPage />);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Pin asset' })).toBeEnabled(),
    );
    fireEvent.change(screen.getByLabelText('Asset code'), {
      target: { value: 'USD' },
    });
    fireEvent.change(screen.getByLabelText('Stellar issuer address'), {
      target: { value: issuer },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pin asset' }));

    expect(
      await screen.findByText(`USD (${issuer})`, { selector: 'span' }),
    ).toBeVisible();
    expect(
      screen.getByText(/Connect Freighter to view balances/),
    ).toBeVisible();
    expect(
      JSON.parse(localStorage.getItem('stellar_asset_watchlist') ?? ''),
    ).toEqual({
      version: 1,
      assets: [{ type: 'credit_alphanum4', code: 'USD', issuer }],
    });
  });

  it('moves pinned balance rows ahead of unpinned rows', async () => {
    useStellarWallet.mockReturnValue({
      connection: {
        isConnected: true,
        address: 'GACCOUNT',
        network: 'TESTNET',
        networkPassphrase: 'test',
      },
      connect: vi.fn(),
    });
    render(<PortfolioPage />);

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Pin' })[0]).toBeEnabled(),
    );
    const usdRow = screen.getByRole('row', { name: /^USD \(/ });
    fireEvent.click(within(usdRow).getByRole('button', { name: 'Pin' }));

    const rows = screen.getAllByRole('row');
    expect(within(rows[1]).getByText(`USD (${issuer})`)).toBeVisible();
    expect(within(rows[2]).getByText('XLM')).toBeVisible();
  });
});
