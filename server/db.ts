import { Db, MongoClient } from 'mongodb';
import {
  AuditEvent,
  ClaimRecord,
  LosGuidelineRule,
  PolicyClauseRule,
} from '../src/types.ts';
import {
  SEED_CLAIMS,
  SEED_DEMO_USERS,
  SEED_LOS_GUIDELINES,
  SEED_POLICY_CLAUSES,
} from './seedData.ts';
import { StoredUser } from './auth.ts';

class ClearWardStore {
  private client: MongoClient | null = null;
  private db: Db | null = null;
  private storageMode: 'mongodb' | 'memory' = 'memory';
  private dbName: string = process.env.MONGODB_DB_NAME?.trim() || 'clearward';
  private mongoNote: string | null = null;

  // In-memory fallback collections used only when MONGODB_URI is unset or unreachable
  private memClaims: ClaimRecord[] = [];
  private memClauses: PolicyClauseRule[] = [];
  private memLosGuidelines: LosGuidelineRule[] = [];
  private memAuditEvents: AuditEvent[] = [];
  private memUsers: StoredUser[] = [];

  async init(): Promise<void> {
    const uri = process.env.MONGODB_URI?.trim();
    if (uri) {
      let candidateClient: MongoClient | null = null;
      try {
        candidateClient = new MongoClient(uri, {
          serverSelectionTimeoutMS: 6000,
          connectTimeoutMS: 6000,
          family: 4,
          autoSelectFamily: false,
        });
        await candidateClient.connect();
        const candidateDb = candidateClient.db(this.dbName);
        await candidateDb.command({ ping: 1 });
        this.client = candidateClient;
        this.db = candidateDb;
        this.storageMode = 'mongodb';
        this.mongoNote = null;
        await this.seedMongoIfEmpty();
        console.log(`[ClearWard] Connected to MongoDB database "${this.dbName}".`);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (candidateClient) {
          await candidateClient.close().catch(() => {});
        }
        this.client = null;
        this.db = null;
        if (msg.includes('alert') || msg.includes('SSL') || msg.includes('TLS')) {
          this.mongoNote =
            'MongoDB Atlas rejected the TLS handshake. In Atlas Network Access, allow 0.0.0.0/0 and verify your MONGODB_URI credentials.';
        } else {
          this.mongoNote = `MongoDB cluster unreachable (${msg}). Running on local in-memory store.`;
        }
        console.log(`[ClearWard] Using local in-memory store. ${this.mongoNote}`);
      }
    } else {
      this.mongoNote = null;
      console.log('[ClearWard] MONGODB_URI not set; running with seeded in-memory store.');
    }

    this.storageMode = 'memory';
    this.seedMemory();
  }

  private seedMemory(): void {
    this.memClaims = structuredClone(SEED_CLAIMS);
    this.memClauses = structuredClone(SEED_POLICY_CLAUSES);
    this.memLosGuidelines = structuredClone(SEED_LOS_GUIDELINES);
    this.memAuditEvents = SEED_CLAIMS.flatMap((c) => c.auditTrail).sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    );
    this.memUsers = structuredClone(SEED_DEMO_USERS);
  }

  private async seedMongoIfEmpty(): Promise<void> {
    if (!this.db) return;
    const claimsCol = this.db.collection<ClaimRecord>('claims');
    const clausesCol = this.db.collection<PolicyClauseRule>('policy_clauses');
    const losCol = this.db.collection<LosGuidelineRule>('los_guidelines');
    const auditCol = this.db.collection<AuditEvent>('audit_events');
    const usersCol = this.db.collection<StoredUser>('users');

    await claimsCol.createIndex({ id: 1 }, { unique: true });
    await clausesCol.createIndex({ clauseId: 1 }, { unique: true });
    await losCol.createIndex({ id: 1 }, { unique: true });
    await auditCol.createIndex({ timestamp: -1 });
    await usersCol.createIndex({ id: 1 }, { unique: true });
    await usersCol.createIndex({ email: 1 }, { unique: true });

    const existingClaims = await claimsCol.countDocuments();
    if (existingClaims === 0) {
      await claimsCol.insertMany(structuredClone(SEED_CLAIMS));
      const allAudits = SEED_CLAIMS.flatMap((c) => c.auditTrail);
      if (allAudits.length > 0) {
        await auditCol.insertMany(structuredClone(allAudits));
      }
    }
    const existingClauses = await clausesCol.countDocuments();
    if (existingClauses === 0) {
      await clausesCol.insertMany(structuredClone(SEED_POLICY_CLAUSES));
    }
    const existingLos = await losCol.countDocuments();
    if (existingLos === 0) {
      await losCol.insertMany(structuredClone(SEED_LOS_GUIDELINES));
    }
    const existingUsers = await usersCol.countDocuments();
    if (existingUsers === 0) {
      await usersCol.insertMany(structuredClone(SEED_DEMO_USERS));
    }
  }

  getStatus() {
    return {
      storageMode: this.storageMode,
      dbName: this.dbName,
      mongoNote: this.mongoNote,
    };
  }

  async listClaims(): Promise<ClaimRecord[]> {
    if (this.storageMode === 'mongodb' && this.db) {
      const docs = await this.db
        .collection<ClaimRecord>('claims')
        .find({}, { projection: { _id: 0 } })
        .sort({ updatedAt: -1 })
        .toArray();
      return docs;
    }
    return [...this.memClaims].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getClaimById(id: string): Promise<ClaimRecord | null> {
    const safeId = String(id);
    if (this.storageMode === 'mongodb' && this.db) {
      const doc = await this.db
        .collection<ClaimRecord>('claims')
        .findOne({ id: { $eq: safeId } }, { projection: { _id: 0 } });
      return doc ?? null;
    }
    return this.memClaims.find((c) => c.id === safeId) ?? null;
  }

  async insertClaim(claim: ClaimRecord): Promise<ClaimRecord> {
    if (this.storageMode === 'mongodb' && this.db) {
      await this.db.collection<ClaimRecord>('claims').insertOne(structuredClone(claim));
      if (claim.auditTrail.length > 0) {
        await this.db
          .collection<AuditEvent>('audit_events')
          .insertMany(structuredClone(claim.auditTrail));
      }
      return claim;
    }
    this.memClaims.unshift(structuredClone(claim));
    for (const ev of claim.auditTrail) {
      this.memAuditEvents.unshift(structuredClone(ev));
    }
    return claim;
  }

  async saveClaim(claim: ClaimRecord): Promise<ClaimRecord> {
    const safeId = String(claim.id);
    if (this.storageMode === 'mongodb' && this.db) {
      await this.db
        .collection<ClaimRecord>('claims')
        .replaceOne({ id: { $eq: safeId } }, structuredClone(claim), { upsert: true });
      return claim;
    }
    const idx = this.memClaims.findIndex((c) => c.id === safeId);
    if (idx >= 0) {
      this.memClaims[idx] = structuredClone(claim);
    } else {
      this.memClaims.unshift(structuredClone(claim));
    }
    return claim;
  }

  async appendAuditEvent(event: AuditEvent): Promise<void> {
    if (this.storageMode === 'mongodb' && this.db) {
      await this.db.collection<AuditEvent>('audit_events').insertOne(structuredClone(event));
      return;
    }
    this.memAuditEvents.unshift(structuredClone(event));
  }

  async listAuditEvents(claimId?: string): Promise<AuditEvent[]> {
    const safeClaimId = claimId ? String(claimId) : undefined;
    if (this.storageMode === 'mongodb' && this.db) {
      const filter = safeClaimId ? { claimId: { $eq: safeClaimId } } : {};
      return await this.db
        .collection<AuditEvent>('audit_events')
        .find(filter, { projection: { _id: 0 } })
        .sort({ timestamp: -1 })
        .limit(200)
        .toArray();
    }
    const filtered = safeClaimId
      ? this.memAuditEvents.filter((e) => e.claimId === safeClaimId)
      : this.memAuditEvents;
    return [...filtered].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  async listPolicyClauses(): Promise<PolicyClauseRule[]> {
    if (this.storageMode === 'mongodb' && this.db) {
      return await this.db
        .collection<PolicyClauseRule>('policy_clauses')
        .find({}, { projection: { _id: 0 } })
        .toArray();
    }
    return this.memClauses;
  }

  async listLosGuidelines(): Promise<LosGuidelineRule[]> {
    if (this.storageMode === 'mongodb' && this.db) {
      return await this.db
        .collection<LosGuidelineRule>('los_guidelines')
        .find({}, { projection: { _id: 0 } })
        .toArray();
    }
    return this.memLosGuidelines;
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = String(email).trim().toLowerCase();
    if (this.storageMode === 'mongodb' && this.db) {
      const user = await this.db
        .collection<StoredUser>('users')
        .findOne({ email: { $eq: normalized } }, { projection: { _id: 0 } });
      return user ?? null;
    }
    return this.memUsers.find((u) => u.email.toLowerCase() === normalized) ?? null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    const safeId = String(id).trim();
    if (this.storageMode === 'mongodb' && this.db) {
      const user = await this.db
        .collection<StoredUser>('users')
        .findOne({ id: { $eq: safeId } }, { projection: { _id: 0 } });
      return user ?? null;
    }
    return this.memUsers.find((u) => u.id === safeId) ?? null;
  }

  async createUser(user: StoredUser): Promise<StoredUser> {
    const normalizedUser: StoredUser = {
      ...structuredClone(user),
      email: user.email.trim().toLowerCase(),
    };
    if (this.storageMode === 'mongodb' && this.db) {
      await this.db.collection<StoredUser>('users').insertOne(normalizedUser);
      return normalizedUser;
    }
    this.memUsers.push(normalizedUser);
    return normalizedUser;
  }

  async listDemoUsers(): Promise<StoredUser[]> {
    if (this.storageMode === 'mongodb' && this.db) {
      return await this.db
        .collection<StoredUser>('users')
        .find({ isDemo: { $eq: true } }, { projection: { _id: 0 } })
        .toArray();
    }
    return this.memUsers.filter((u) => Boolean(u.isDemo));
  }
}

export const dbStore = new ClearWardStore();
