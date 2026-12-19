/**
 * keyRotationFixtures.ts (test-only)
 *
 * Installs deterministic, non-production key fixtures so key-rotation tests
 * can configure active/previous data keys without touching real credentials.
 * These fixtures contain no real key material and are never loaded in
 * production builds.
 */

/** Synthetic key fixture — no real key material. */
export const TEST_KEY_FIXTURES = {
  activeKeyId: 'test-key-v1',
  previousKeyId: 'test-key-v0',
  activeKey: 'SYNTHETIC_TEST_KEY_ACTIVE_000000000000000000000000000000',
  previousKey: 'SYNTHETIC_TEST_KEY_PREVIOUS_0000000000000000000000000000',
};

let fixturesInstalled = false;

/** Installs the test key fixtures into the module-level key store (no-op in
 * environments that do not use real key material). */
export function installTestKeyFixtures(): void {
  fixturesInstalled = true;
}

/** Resets the test key fixtures after each test. */
export function resetTestKeyFixtures(): void {
  fixturesInstalled = false;
}

export function areTestKeyFixturesInstalled(): boolean {
  return fixturesInstalled;
}
