// Structured JSON logger for Cloud Run.
// Cloud Logging picks up severity from the JSON, so we just write to stdout/stderr.

type Severity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

function emit(severity: Severity, fields: Record<string, unknown>) {
  const entry = {
    severity,
    message: (fields.message as string) || '',
    ts: new Date().toISOString(),
    ...fields,
  };

  // errors and warnings → stderr so Cloud Logging flags them
  const stream = severity === 'ERROR' || severity === 'WARNING' ? process.stderr : process.stdout;
  stream.write(JSON.stringify(entry) + '\n');
}

export const log = {
  debug: (f: Record<string, unknown>) => emit('DEBUG', f),
  info:  (f: Record<string, unknown>) => emit('INFO', f),
  warn:  (f: Record<string, unknown>) => emit('WARNING', f),
  error: (f: Record<string, unknown>) => emit('ERROR', f),
};
