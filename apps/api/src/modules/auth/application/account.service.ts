import { Injectable } from '@nestjs/common';
import type { SignupComplete, SignupCompleteResponse } from '@kmm/validation';
import { AppError } from '../../../common/app-error.js';
import { ConsentService } from '../../privacy/index.js';
import { AccountRepository } from '../data/account.repository.js';
import type { ClientContext } from '../domain/client-context.js';
import { AuthAuditService } from './auth-audit.service.js';
import { SessionService } from './session.service.js';
import { SignupService } from './signup.service.js';

const REQUIRED_CONSENTS = ['TERMS', 'PRIVACY'] as const;
/** Recorded from the Yes answers of the eligibility step, in the member's language. */
const DECLARATIONS = ['COMMUNITY_DECLARATION', 'AGE_DECLARATION'] as const;

@Injectable()
export class AccountService {
  constructor(
    private readonly signup: SignupService,
    private readonly consents: ConsentService,
    private readonly repo: AccountRepository,
    private readonly sessions: SessionService,
    private readonly audit: AuthAuditService,
  ) {}

  async complete(
    token: string | undefined,
    body: SignupComplete,
    ipHash: string | undefined,
    client: ClientContext,
  ): Promise<{ response: SignupCompleteResponse; sessionToken: string }> {
    const session = await this.signup.require(token);
    if (!session.eligibility_answers) throw new AppError('ELIGIBILITY_REQUIRED');

    const current = (await this.consents.current()).consents;
    const submittedIds = new Set(body.consents.map((c) => c.consentVersionId));
    // Only current Terms/Privacy versions in the member's own language count.
    const accepted = current.filter(
      (c) =>
        submittedIds.has(c.id) &&
        c.locale === body.locale &&
        (REQUIRED_CONSENTS as readonly string[]).includes(c.type),
    );

    // One consistent answer for every malformed consent list: a repeated id (even the exact same
    // one), an unknown or outdated version, another language, or a type that is not Terms/Privacy.
    if (
      submittedIds.size !== body.consents.length ||
      accepted.length !== submittedIds.size ||
      new Set(accepted.map((c) => c.type)).size !== accepted.length
    ) {
      throw new AppError('VALIDATION_FAILED', 'Request validation failed.', {
        fields: [{ path: 'consents', code: 'invalid_consent_version' }],
      });
    }
    const missing = REQUIRED_CONSENTS.filter((t) => !accepted.some((c) => c.type === t));
    if (missing.length > 0) throw new AppError('CONSENT_REQUIRED', undefined, { missing });

    const declarations = current.filter(
      (c) => c.locale === body.locale && (DECLARATIONS as readonly string[]).includes(c.type),
    );
    const prepared = this.sessions.prepare(client);
    const outcome = await this.repo.create({
      signupSessionId: session.id,
      mobileHash: session.mobile_hash,
      mobileEnc: session.mobile_enc,
      locale: body.locale,
      createdFor: body.createdFor,
      consentVersionIds: [...accepted, ...declarations].map((c) => c.id),
      ...(ipHash ? { ipHash } : {}),
      session: prepared.row,
      inTransaction: (tx, userId) =>
        this.audit.signupCompleted(
          tx,
          { userId, createdFor: body.createdFor, locale: body.locale },
          client,
        ),
    });
    if (outcome === 'SESSION_GONE') throw new AppError('SESSION_EXPIRED');
    if (outcome === 'NUMBER_TAKEN') throw new AppError('CONFLICT', 'Could not create the account.');
    return { response: { created: true }, sessionToken: prepared.token };
  }
}
