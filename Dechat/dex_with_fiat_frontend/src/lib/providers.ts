/**
 * providers.ts
 *
 * Re-exports provider utilities and exposes a test-only reset hook so
 * vitest.setup.ts can clear provider mock state between tests.
 */

/** Test-only: no-op reset for provider mocks. Each provider module manages its
 * own state; concrete providers add their own reset logic as needed. */
export function resetProviderMocksForTests(): void {
  // No shared provider state to reset at this level.
}
