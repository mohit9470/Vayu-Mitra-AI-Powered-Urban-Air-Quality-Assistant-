import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sanitizeText } from './constants';

export const citySchema = z
  .string()
  .transform((value) => sanitizeText(value, 60))
  .pipe(z.string().min(2).max(60).regex(/^[a-zA-Z0-9\s,.-]+$/));

export function apiJson(data: unknown, headers?: Record<string, string>, status = 200) {
  return NextResponse.json(data, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
}

export function apiError(error: string, status: number, headers?: Record<string, string>) {
  return apiJson({ error }, headers, status);
}

export function rateLimitError(retryAfterSeconds: number) {
  return apiError('Too many requests. Please try again shortly.', 429, {
    'Retry-After': String(retryAfterSeconds),
  });
}
