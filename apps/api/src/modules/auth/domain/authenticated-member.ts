/** The member behind a live login session, as the guard sees them. */
export interface AuthenticatedMember {
  sessionId: string;
  userId: string;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'DELETION_PENDING' | 'DELETED';
  locale: 'en' | 'mr' | 'hi';
}
