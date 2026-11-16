export type RelayError = 'bad-room-code' | 'bad-request' | 'rate-limited' | 'no-worker' | 'worker-failed';

export type Failure = { ok: false; status: number; error: RelayError };

const STATUS: Record<RelayError, number> = {
  'bad-room-code': 403,
  'bad-request': 400,
  'rate-limited': 429,
  'no-worker': 503,
  'worker-failed': 503,
};

export function fail(error: RelayError): Failure {
  return { ok: false, status: STATUS[error], error };
}
