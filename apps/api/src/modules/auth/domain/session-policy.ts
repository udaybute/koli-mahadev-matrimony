/** security-privacy.md §4: long on purpose for elders on shared family phones. */
export const SESSION_POLICY = {
  idleDays: 30,
  absoluteDays: 90,
  /** An ended session (revoked, expired or idle) is kept this long, then purged. */
  retentionDays: 30,
  /** last_seen_at is refreshed at most this often, to keep reads cheap. */
  touchAfterMinutes: 5,
} as const;
