import type { LoginPayload, PaginatedResponse, RegisterPayload } from '../types';

export interface ValidationErrors {
  [field: string]: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SHOPIFY_SUBDOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim().toLowerCase());
}

/**
 * Normalizes a user-supplied Shopify store domain (accepts bare store handle,
 * full myshopify.com domain, or https:// URL) and validates its format.
 */
export function normalizeShopifyDomain(input: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const raw = input.trim().toLowerCase();
  if (!raw) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter your Shopify store domain (e.g. your-store.myshopify.com).',
    };
  }

  let cleaned = raw
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\?.*$/, '');

  if (cleaned.includes(' ') || /[^a-z0-9.-]/.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'Store domain can only contain lowercase letters, numbers, and hyphens.',
    };
  }

  // If user entered only the store handle without any dot, append .myshopify.com
  if (!cleaned.includes('.')) {
    cleaned = `${cleaned}.myshopify.com`;
  }

  if (!SHOPIFY_SUBDOMAIN_REGEX.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'Use your Shopify permanent domain ending in .myshopify.com.',
    };
  }

  return { valid: true, normalized: cleaned };
}

export function validateLoginForm(payload: LoginPayload): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!payload.email.trim()) {
    errors.email = 'Work email is required.';
  } else if (!isValidEmail(payload.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!payload.password) {
    errors.password = 'Password is required.';
  } else if (payload.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }

  return errors;
}

export function validateRegisterForm(payload: RegisterPayload): ValidationErrors {
  const errors: ValidationErrors = {};

  if (!payload.businessName.trim()) {
    errors.businessName = 'Business name is required.';
  } else if (payload.businessName.trim().length < 2) {
    errors.businessName = 'Business name must be at least 2 characters.';
  }

  if (!payload.fullName.trim()) {
    errors.fullName = 'Full name is required.';
  } else if (payload.fullName.trim().length < 2) {
    errors.fullName = 'Enter your full name.';
  }

  if (!payload.email.trim()) {
    errors.email = 'Work email is required.';
  } else if (!isValidEmail(payload.email)) {
    errors.email = 'Enter a valid work email address.';
  }

  if (!payload.password) {
    errors.password = 'Password is required.';
  } else if (payload.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  } else if (!/[A-Z]/.test(payload.password) || !/[0-9]/.test(payload.password)) {
    errors.password = 'Include at least one uppercase letter and one number.';
  }

  if (!payload.confirmPassword) {
    errors.confirmPassword = 'Confirm your password.';
  } else if (payload.password !== payload.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (!payload.acceptedTerms) {
    errors.acceptedTerms = 'You must accept the terms of service to continue.';
  }

  return errors;
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): PaginatedResponse<T> {
  const safePageSize = Math.max(1, pageSize);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
  };
}
