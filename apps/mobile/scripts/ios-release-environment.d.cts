export const IOS_DEVELOPMENT_BUNDLE_ID: string;
export const IOS_TEST_APP_ID: string;
export const publicIOSKeys: readonly string[];
export function validateIOSRelease(env: Readonly<Record<string, string | undefined>>): { bundleId: string; appId: string };
