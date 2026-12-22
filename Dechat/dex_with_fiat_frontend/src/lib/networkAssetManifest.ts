/**
 * Network-aware asset compatibility manifest.
 *
 * Defines which assets are available on each supported Stellar network and
 * exposes validation helpers used before quote or transaction creation.
 */

export type StellarNetwork = 'mainnet' | 'testnet' | 'futurenet';

export interface AssetDescriptor {
  /** Canonical asset code, e.g. "XLM", "USDC". */
  code: string;
  /** Issuer account for non-native assets; omitted for native XLM. */
  issuer?: string;
  /** Human readable name used in UI messages. */
  name?: string;
}

export type CompatibilityStatus = 'compatible' | 'incompatible' | 'unknown-network';

export interface CompatibilityResult {
  status: CompatibilityStatus;
  /** Machine readable reason code. */
  reason: string;
  /** Human readable explanation suitable for display. */
  message: string;
  /** The network the asset was validated against. */
  network: string;
  /** The asset that was validated. */
  asset: AssetDescriptor;
}

export type RecoveryActionType = 'reselect-asset' | 'switch-network';

export interface RecoveryAction {
  type: RecoveryActionType;
  /** Short label for a button or link. */
  label: string;
  /** Human readable description of what the user should do. */
  description: string;
  /** Suggested network when the action is to switch networks. */
  suggestedNetwork?: StellarNetwork;
  /** Asset codes that are available on the current network, when relevant. */
  availableAssets?: string[];
}

export interface SelectionValidation {
  asset: AssetDescriptor;
  result: CompatibilityResult;
  recovery?: RecoveryAction;
}

const NATIVE_XLM: AssetDescriptor = { code: 'XLM', name: 'Stellar Lumens' };

/**
 * Per-network asset manifest. Keys are network identifiers, values are the
 * assets that are supported on that network.
 */
export const NETWORK_ASSET_MANIFEST: Record<StellarNetwork, AssetDescriptor[]> = {
  mainnet: [
    NATIVE_XLM,
    {
      code: 'USDC',
      issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
      name: 'USD Coin',
    },
    {
      code: 'EURC',
      issuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
      name: 'Euro Coin',
    },
  ],
  testnet: [
    NATIVE_XLM,
    {
      code: 'USDC',
      issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      name: 'USD Coin (Testnet)',
    },
  ],
  futurenet: [NATIVE_XLM],
};

const SUPPORTED_NETWORKS = Object.keys(NETWORK_ASSET_MANIFEST) as StellarNetwork[];

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function normalizeIssuer(issuer?: string): string | undefined {
  if (!issuer) return undefined;
  const trimmed = issuer.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function assetKey(asset: AssetDescriptor): string {
  const code = normalizeCode(asset.code);
  const issuer = normalizeIssuer(asset.issuer);
  return issuer ? `${code}:${issuer}` : code;
}

function isNative(asset: AssetDescriptor): boolean {
  return normalizeCode(asset.code) === 'XLM' && !normalizeIssuer(asset.issuer);
}

export function isSupportedNetwork(network: string): network is StellarNetwork {
  return (SUPPORTED_NETWORKS as string[]).includes(network);
}

export function getSupportedNetworks(): StellarNetwork[] {
  return [...SUPPORTED_NETWORKS];
}

export function getAssetsForNetwork(network: string): AssetDescriptor[] {
  if (!isSupportedNetwork(network)) return [];
  return NETWORK_ASSET_MANIFEST[network].map((asset) => ({ ...asset }));
}

export function getAvailableAssetCodes(network: string): string[] {
  return getAssetsForNetwork(network).map((asset) => asset.code);
}

/**
 * Returns true when the asset is listed in the manifest for the given network.
 * Native XLM is matched by code only; issued assets require an exact issuer match.
 */
export function isAssetSupportedOnNetwork(asset: AssetDescriptor, network: string): boolean {
  if (!isSupportedNetwork(network)) return false;
  if (!asset || typeof asset.code !== 'string' || asset.code.trim().length === 0) {
    return false;
  }

  const manifest = NETWORK_ASSET_MANIFEST[network];
  const candidateKey = assetKey(asset);

  return manifest.some((entry) => {
    if (isNative(entry) && isNative(asset)) return true;
    return assetKey(entry) === candidateKey;
  });
}

/**
 * Validates an asset against the manifest for the given network.
 */
export function validateAssetForNetwork(
  asset: AssetDescriptor,
  network: string,
): CompatibilityResult {
  const normalizedAsset: AssetDescriptor = {
    code: typeof asset?.code === 'string' ? normalizeCode(asset.code) : '',
    issuer: normalizeIssuer(asset?.issuer),
    name: asset?.name,
  };

  if (!isSupportedNetwork(network)) {
    return {
      status: 'unknown-network',
      reason: 'unknown-network',
      message: `Network "${network}" is not supported.`,
      network,
      asset: normalizedAsset,
    };
  }

  if (!normalizedAsset.code) {
    return {
      status: 'incompatible',
      reason: 'invalid-asset',
      message: 'Asset code is missing or invalid.',
      network,
      asset: normalizedAsset,
    };
  }

  if (isAssetSupportedOnNetwork(normalizedAsset, network)) {
    return {
      status: 'compatible',
      reason: 'supported',
      message: `${normalizedAsset.code} is available on ${network}.`,
      network,
      asset: normalizedAsset,
    };
  }

  const available = getAvailableAssetCodes(network);
  return {
    status: 'incompatible',
    reason: 'asset-not-on-network',
    message: `${normalizedAsset.code} is not available on ${network}. Available assets: ${available.join(', ')}.`,
    network,
    asset: normalizedAsset,
  };
}

/**
 * Builds a recovery action descriptor for an incompatible selection.
 * Prefers reselecting an asset on the current network; falls back to switching
 * networks when the asset exists on another supported network.
 */
export function buildRecoveryAction(
  asset: AssetDescriptor,
  network: string,
): RecoveryAction | undefined {
  const availableOnCurrent = getAvailableAssetCodes(network);

  if (availableOnCurrent.length > 0) {
    return {
      type: 'reselect-asset',
      label: 'Choose another asset',
      description: `Select an asset that is available on ${network}: ${availableOnCurrent.join(', ')}.`,
      availableAssets: availableOnCurrent,
    };
  }

  const alternativeNetwork = SUPPORTED_NETWORKS.find(
    (candidate) => candidate !== network && isAssetSupportedOnNetwork(asset, candidate),
  );

  if (alternativeNetwork) {
    return {
      type: 'switch-network',
      label: `Switch to ${alternativeNetwork}`,
      description: `${asset.code} is available on ${alternativeNetwork}. Switch networks to use it.`,
      suggestedNetwork: alternativeNetwork,
    };
  }

  return undefined;
}

/**
 * Validates a single selection and attaches a recovery action when incompatible.
 */
export function validateSelection(
  asset: AssetDescriptor,
  network: string,
): SelectionValidation {
  const result = validateAssetForNetwork(asset, network);
  if (result.status === 'compatible') {
    return { asset: result.asset, result };
  }
  return {
    asset: result.asset,
    result,
    recovery: buildRecoveryAction(result.asset, network),
  };
}

/**
 * Filters a list of selections, returning only those compatible with the network
 * along with the incompatible ones and their recovery actions.
 */
export function filterIncompatibleSelections<T extends { asset: AssetDescriptor }>(
  selections: T[],
  network: string,
): {
  compatible: T[];
  incompatible: Array<{ selection: T; validation: SelectionValidation }>;
} {
  const compatible: T[] = [];
  const incompatible: Array<{ selection: T; validation: SelectionValidation }> = [];

  for (const selection of selections) {
    const validation = validateSelection(selection.asset, network);
    if (validation.result.status === 'compatible') {
      compatible.push(selection);
    } else {
      incompatible.push({ selection, validation });
    }
  }

  return { compatible, incompatible };
}

/**
 * Convenience helper: returns the subset of assets compatible with the network.
 */
export function filterCompatibleAssets(
  assets: AssetDescriptor[],
  network: string,
): AssetDescriptor[] {
  return assets.filter((asset) => isAssetSupportedOnNetwork(asset, network));
}