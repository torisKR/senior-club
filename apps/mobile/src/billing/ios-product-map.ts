import { COSMETIC_PRODUCTS } from './cosmetic-products';
import { REMOVE_ADS_PRODUCT_ID } from './product';

const STORE_PRODUCT_ID = /^[A-Za-z0-9._-]{1,100}$/;

export type IOSProductMap = ReadonlyMap<string, string>;

/** Device/store IDs stay at the iOS adapter boundary. The domain IDs and Play SKUs do not change. */
export function createIOSProductMap(values: readonly (string | undefined)[]): IOSProductMap | null {
  const domainIds = [REMOVE_ADS_PRODUCT_ID, ...COSMETIC_PRODUCTS.map(({ id }) => id)];
  const ids = values.map((value) => value?.trim() ?? '');
  if (ids.length !== domainIds.length || ids.some((id) => !STORE_PRODUCT_ID.test(id)) ||
      new Set(ids).size !== domainIds.length) return null;
  return new Map(domainIds.map((id, index) => [id, ids[index]]));
}

export function configuredIOSProducts(): IOSProductMap | null {
  return createIOSProductMap([
    process.env.EXPO_PUBLIC_IOS_IAP_REMOVE_ADS,
    process.env.EXPO_PUBLIC_IOS_IAP_NACRE_PUTTER,
    process.env.EXPO_PUBLIC_IOS_IAP_CELADON_STONES,
    process.env.EXPO_PUBLIC_IOS_IAP_PLUM_TILES,
  ]);
}
