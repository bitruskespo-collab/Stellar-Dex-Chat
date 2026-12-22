export type StellarNetwork = 'public' | 'testnet';
export type AssetStatus = 'verified' | 'unverified' | 'retired';

export interface AssetDirectoryEntry {
  code: string;
  issuer: string;
  status: AssetStatus;
  precision: number;
  contractOrAccount: string;
  provenance: string;
  onChainMetadata?: {
    homeDomain?: string;
    verifiedAt?: string;
  };
}

export interface AssetDirectoryManifest {
  version: number;
  network: StellarNetwork;
  assets: AssetDirectoryEntry[];
}

export interface IssuerMetadata {
  account: string;
  homeDomain?: string;
  verifiedAt?: string;
}

export function parseAssetIdentifier(identifier: string): {
  code: string;
  issuer: string;
} | null {
  if (identifier === 'native') return { code: 'XLM', issuer: 'native' };
  const match = /^([A-Za-z0-9]{1,12}):([GCD][A-Z0-9]{55})$/.exec(identifier);
  return match ? { code: match[1], issuer: match[2] } : null;
}

export function buildAssetDirectory(
  manifest: AssetDirectoryManifest,
  network: StellarNetwork,
  issuerMetadata: readonly IssuerMetadata[] = [],
): AssetDirectoryEntry[] {
  if (manifest.version < 1) throw new Error('Unsupported asset manifest version');
  if (manifest.network !== network) {
    throw new Error('Asset manifest network does not match the requested network');
  }

  const metadataByAccount = new Map(
    issuerMetadata.map((metadata) => [metadata.account, metadata]),
  );

  return manifest.assets.map((asset) => {
    if (!/^[A-Za-z0-9]{1,12}$/.test(asset.code)) {
      throw new Error(`Invalid asset code: ${asset.code}`);
    }
    if (asset.issuer !== 'native' && !asset.issuer.match(/^[GCD][A-Z0-9]{55}$/)) {
      throw new Error(`Invalid issuer identifier: ${asset.issuer}`);
    }
    if (!Number.isInteger(asset.precision) || asset.precision < 0 || asset.precision > 255) {
      throw new Error(`Invalid precision for ${asset.code}`);
    }
    if (asset.contractOrAccount !== asset.issuer) {
      throw new Error(`Contract/account mismatch for ${asset.code}`);
    }
    const onChain = metadataByAccount.get(asset.issuer);
    return {
      ...asset,
      onChainMetadata: onChain
        ? { homeDomain: onChain.homeDomain, verifiedAt: onChain.verifiedAt }
        : undefined,
    };
  });
}
