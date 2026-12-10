-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('ACTIVE', 'PAUSED', 'SUSPENDED', 'DELETION_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "otp_purpose" AS ENUM ('SIGNUP', 'LOGIN', 'STEP_UP');

-- CreateEnum
CREATE TYPE "consent_type" AS ENUM ('TERMS', 'PRIVACY', 'COMMUNITY_DECLARATION', 'AGE_DECLARATION');

-- CreateEnum
CREATE TYPE "profile_publication_status" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'PUBLISHED', 'REJECTED', 'SUSPENDED');

-- CreateTable
CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "mobile_enc" TEXT NOT NULL,
    "mobile_hash" TEXT NOT NULL,
    "mobile_verified_at" TIMESTAMPTZ(3),
    "status" "account_status" NOT NULL DEFAULT 'ACTIVE',
    "locale" TEXT NOT NULL DEFAULT 'mr',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_challenge" (
    "id" UUID NOT NULL,
    "purpose" "otp_purpose" NOT NULL,
    "mobile_hash" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "resend_count" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "ip_hash" TEXT,
    "device_id" TEXT,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signup_session" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "mobile_hash" TEXT NOT NULL,
    "eligibility_answers" JSONB,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signup_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_session" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "device_label" TEXT,
    "ip_prefix" TEXT,
    "approx_location" TEXT,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_version" (
    "id" UUID NOT NULL,
    "type" "consent_type" NOT NULL,
    "locale" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "effective_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_record" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "consent_version_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ(3),
    "source" TEXT NOT NULL,
    "ip_hash" TEXT,

    CONSTRAINT "consent_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "publication_status" "profile_publication_status" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "profile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_mobile_hash_key" ON "app_user"("mobile_hash");

-- CreateIndex
CREATE INDEX "app_user_status_idx" ON "app_user"("status");

-- CreateIndex
CREATE INDEX "otp_challenge_mobile_hash_created_at_idx" ON "otp_challenge"("mobile_hash", "created_at" DESC);

-- CreateIndex
CREATE INDEX "otp_challenge_expires_at_idx" ON "otp_challenge"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "signup_session_token_hash_key" ON "signup_session"("token_hash");

-- CreateIndex
CREATE INDEX "signup_session_expires_at_idx" ON "signup_session"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_session_token_hash_key" ON "user_session"("token_hash");

-- CreateIndex
CREATE INDEX "user_session_user_id_revoked_at_idx" ON "user_session"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_session_family_id_idx" ON "user_session"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "consent_version_type_locale_version_key" ON "consent_version"("type", "locale", "version");

-- CreateIndex
CREATE INDEX "consent_record_user_id_consent_version_id_idx" ON "consent_record"("user_id", "consent_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_user_id_key" ON "profile"("user_id");

-- AddForeignKey
ALTER TABLE "user_session" ADD CONSTRAINT "user_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_consent_version_id_fkey" FOREIGN KEY ("consent_version_id") REFERENCES "consent_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile" ADD CONSTRAINT "profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written section: CHECK constraints (Prisma cannot declare them) and grants.
-- ---------------------------------------------------------------------------
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_locale_check" CHECK ("locale" IN ('en', 'mr', 'hi'));
ALTER TABLE "consent_version" ADD CONSTRAINT "consent_version_locale_check" CHECK ("locale" IN ('en', 'mr', 'hi'));
ALTER TABLE "otp_challenge" ADD CONSTRAINT "otp_challenge_counters_check"
  CHECK ("attempts" >= 0 AND "max_attempts" > 0 AND "resend_count" >= 0);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kmm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON app_user, otp_challenge, signup_session, user_session TO kmm_app;
    -- Consent texts are published by migrations/seeds (owner), never by the application.
    GRANT SELECT ON consent_version TO kmm_app;
    -- Consent is evidence: the application may record and withdraw, never delete.
    GRANT SELECT, INSERT, UPDATE ON consent_record, profile TO kmm_app;
  END IF;
END $$;
