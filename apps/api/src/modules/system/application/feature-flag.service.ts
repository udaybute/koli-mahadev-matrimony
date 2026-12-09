import { Injectable } from '@nestjs/common';
import { SystemRepository } from '../data/system.repository.js';

/** Typed list of flags. Unknown or missing rows are OFF. */
export const FEATURE_FLAGS = [
  'verification_badge',
  'profile_visitors',
  'recurring_billing',
  'name_display_mode',
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAGS)[number];

const TTL_MS = 5_000;

@Injectable()
export class FeatureFlagService {
  private readonly cache = new Map<string, { value: boolean; at: number }>();
  constructor(private readonly repo: SystemRepository) {}

  async isEnabled(key: FeatureFlagKey): Promise<boolean> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const value = (await this.repo.findFlag(key))?.enabled ?? false;
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  async set(key: FeatureFlagKey, enabled: boolean): Promise<void> {
    await this.repo.upsertFlag(key, enabled);
    this.cache.delete(key);
  }
}
