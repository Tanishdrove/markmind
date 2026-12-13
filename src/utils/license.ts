import { LicenseInfo } from '../types/index.js';

export async function validateLemonSqueezyKey(licenseKey: string): Promise<LicenseInfo> {
  const key = licenseKey.trim();
  if (!key) {
    return { key: '', status: 'free' };
  }

  const res = await fetch('https://api.lemonsqueezy.com/v1/licenses/validate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ license_key: key }).toString(),
  });

  if (!res.ok) {
    throw new Error(`License validation failed (${res.status})`);
  }

  const data = (await res.json()) as {
    valid?: boolean;
    error?: string;
    license_key?: { status?: string };
  };

  if (!data.valid || data.license_key?.status === 'disabled' || data.license_key?.status === 'expired') {
    throw new Error(data.error || 'Invalid or expired license key.');
  }

  return {
    key,
    status: 'pro',
    validatedAt: Date.now(),
  };
}
