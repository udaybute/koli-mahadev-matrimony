import { Injectable } from '@nestjs/common';
import type { Locale } from '@kmm/constants';
import { SystemRepository } from '../data/system.repository.js';

@Injectable()
export class SettingsService {
  constructor(private readonly repo: SystemRepository) {}

  get<T>(key: string): Promise<T | null> {
    return this.repo.findSetting(key) as Promise<T | null>;
  }
  async set(key: string, value: unknown, updatedBy?: string): Promise<void> {
    await this.repo.upsertSetting(key, value as never, updatedBy);
  }
  /** Lookup values with the label resolved for the requested locale (falls back to English). */
  async lookup(category: string, locale: Locale): Promise<{ code: string; label: string }[]> {
    const rows = await this.repo.listLookup(category);
    return rows.map((r) => {
      const labels = r.labels as Partial<Record<Locale, string>>;
      return { code: r.code, label: labels[locale] ?? labels.en ?? r.code };
    });
  }
}
