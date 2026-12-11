-- AlterTable: the signup session must carry the verified number (encrypted) until the account exists.
-- The table is only ever filled by the application, so it is empty when this runs.
ALTER TABLE "signup_session" ADD COLUMN "mobile_enc" TEXT NOT NULL;

-- ---------------------------------------------------------------------------
-- Hand-written section: first consent versions (version 1, every type x locale).
-- content_hash is a PLACEHOLDER until the legal texts are reviewed. Before launch, publish
-- version 2 with the real text hash; records already granted keep pointing at version 1.
-- ---------------------------------------------------------------------------
INSERT INTO "consent_version" ("id", "type", "locale", "version", "content_hash", "effective_at")
SELECT gen_random_uuid(), t.type, l.locale, 1, 'placeholder-v1-pending-legal-review', now()
FROM (VALUES ('TERMS'::consent_type), ('PRIVACY'::consent_type),
             ('COMMUNITY_DECLARATION'::consent_type), ('AGE_DECLARATION'::consent_type)) AS t(type)
CROSS JOIN (VALUES ('en'), ('mr'), ('hi')) AS l(locale)
ON CONFLICT ("type", "locale", "version") DO NOTHING;
