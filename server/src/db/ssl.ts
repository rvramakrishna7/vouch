import type pg from "pg";

/**
 * TLS options for the database connection (DEC-016).
 * With a CA certificate the server certificate is verified. The value may be
 * PEM text, PEM with literal "\\n" sequences (common in dashboard env vars), or
 * base64-encoded PEM, as .env.example documents.
 */
export function buildSslConfig(caCert: string | undefined): pg.ConnectionConfig["ssl"] {
  const raw = caCert?.trim();
  if (!raw) {
    return { rejectUnauthorized: false };
  }
  let ca = raw.includes("-----BEGIN") ? caCert! : Buffer.from(raw, "base64").toString("utf8");
  ca = ca.replace(/\\n/g, "\n");
  return { rejectUnauthorized: true, ca };
}
