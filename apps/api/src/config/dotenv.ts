/**
 * Loads the repo-level .env for local development. Never used in production,
 * where the real environment is provided by the platform.
 */
export function loadDotEnv(): void {
  if (process.env.NODE_ENV === 'production') return;
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url).pathname);
  } catch {
    // No .env file: use the process environment as is.
  }
}
