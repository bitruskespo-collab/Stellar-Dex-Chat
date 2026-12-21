import type { AssetDirectoryManifest } from '../assetDirectory';

export const STELLAR_ASSET_MANIFEST: AssetDirectoryManifest = {
  version: 1,
  network: 'public',
  assets: [
    {
      code: 'USDC',
      issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
      status: 'verified',
      precision: 7,
      contractOrAccount: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
      provenance: 'curated-manifest',
    },
    {
      code: 'TEST',
      issuer: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      status: 'unverified',
      precision: 7,
      contractOrAccount: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      provenance: 'curated-manifest',
    },
    {
      code: 'RETIRED',
      issuer: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      status: 'retired',
      precision: 7,
      contractOrAccount: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      provenance: 'curated-manifest',
    },
  ],
};
