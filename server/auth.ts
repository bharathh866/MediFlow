import crypto from 'crypto';
import { ClaimRecord, RoleView } from '../src/types.ts';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash?: string;
  role: RoleView;
  hospitalName?: string;
  linkedPolicyNumbers: string[];
  isDemo?: boolean;
  subtitle?: string;
  createdAt: string;
}

export interface SafeAuthUser {
  id: string;
  name: string;
  email: string;
  role: RoleView;
  hospitalName?: string;
  linkedPolicyNumbers: string[];
  isDemo?: boolean;
  createdAt: string;
}

const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function toSafeUser(user: StoredUser): SafeAuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    hospitalName: user.hospitalName,
    linkedPolicyNumbers: user.linkedPolicyNumbers,
    isDemo: user.isDemo,
    createdAt: user.createdAt,
  };
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) {
      resolve(false);
      return;
    }
    const keyBuf = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== keyBuf.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, keyBuf));
    });
  });
}

interface TokenPayload {
  sub: string;
  role: RoleView;
  exp: number;
}

export function signSessionToken(user: SafeAuthUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!payload.sub || !payload.role || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function canAccessClaim(user: SafeAuthUser, claim: ClaimRecord): boolean {
  if (user.role === 'hospital' || user.role === 'reviewer') {
    return true;
  }
  const emailMatch =
    Boolean(claim.patientEmail) &&
    claim.patientEmail!.toLowerCase() === user.email.toLowerCase();
  const policyMatch = user.linkedPolicyNumbers.some(
    (p) => p.toLowerCase() === claim.policyNumber.toLowerCase()
  );
  return emailMatch || policyMatch;
}
