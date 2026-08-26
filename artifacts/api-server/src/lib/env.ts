// Required environment variables, validated once at startup.
// Import from here instead of reading process.env directly, so a missing
// secret fails the boot immediately instead of surfacing as a silent
// "every token is forgeable" bug in production.

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} environment variable is required but was not provided. ` +
        `Set it before starting the server (see .env.example).`,
    );
  }
  return value;
}

export const JWT_SECRET = required("JWT_SECRET");
