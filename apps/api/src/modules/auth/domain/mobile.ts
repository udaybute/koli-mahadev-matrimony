/**
 * The mobile-number rules live in @kmm/validation so the web form and the API cannot disagree.
 * Re-exported here so the auth module keeps its local import path.
 */
export { normalizeIndianMobile, maskMobile } from '@kmm/validation';
