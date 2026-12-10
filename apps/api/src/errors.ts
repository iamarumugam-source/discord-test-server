export function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  if (error instanceof Error && error.cause instanceof Error && error.cause !== error) {
    return errorCode(error.cause);
  }
  return error instanceof Error ? error.name : 'UnknownError';
}
