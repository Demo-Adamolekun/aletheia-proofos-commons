// Type declaration for subtle-provider.mjs (the production crypto
// provider). The implementation is plain ESM JavaScript so the Node
// conformance harness can import it without a build step; this
// declaration gives the app's TypeScript the seam's shape.
export function createMobileSubtle(): SubtleCrypto;
