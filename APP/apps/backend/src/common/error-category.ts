import { HttpException } from '@nestjs/common';

/** Log a stable category only. External messages and stacks can contain signed URLs or credentials. */
export function errorCategory(error: unknown): string {
  if (error instanceof HttpException) return `HTTP_${error.getStatus()}`;
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof RangeError) return 'RangeError';
  if (error instanceof SyntaxError) return 'SyntaxError';
  return error instanceof Error ? 'Error' : 'Unknown';
}
