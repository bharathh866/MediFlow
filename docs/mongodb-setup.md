# MongoDB Atlas Connection Guide

ClearWard uses the official `mongodb` Node.js driver on the Express backend (`server/db.ts`). Credentials are never entered in browser forms or committed to source files.

---

## Step-by-Step Atlas Setup

1. **Open Connect Modal**: In MongoDB Atlas, click **Connect** on your cluster (e.g., `Cluster0`).
2. **Choose Connection Method**: Select **Drivers and Client Libraries** under *Connect to your application*.
3. **Select Driver**: Choose **Node.js** in the Driver dropdown (the `mongodb` package is already installed in `package.json`).
4. **Copy & Complete URI**: Copy the `mongodb+srv://...` connection string and replace `<db_password>` with your database user password.
   - *Tip*: URL-encode special characters in your password (`@` → `%40`, `#` → `%23`, `$` → `%24`, `%` → `%25`).
5. **Allow Cloud Access (Fixes SSL Alert 80)**:
   - Open **Security → Network Access** in MongoDB Atlas.
   - Click **Add IP Address** → **Allow Access from Anywhere (`0.0.0.0/0`)**.
   - Without `0.0.0.0/0`, Atlas terminates incoming TLS handshakes from hosted cloud containers with `SSL alert number 80 (tlsv1 alert internal error)`.
6. **Save Secret in AI Studio**:
   - Open **Settings → Secrets**.
   - Add `MONGODB_URI` with your full `mongodb+srv://...` string.
   - Optionally add `MONGODB_DB_NAME` (defaults to `clearward`).
7. **Verify Connection**:
   - Reload the app and navigate to the **Guidelines & Rules** tab.
   - Confirm the storage box reads **`Storage: MongoDB (clearward)`**.

---

## Automatic Seeding & Fallback Behavior

- **First Connection**: When `claims`, `policy_clauses`, or `los_guidelines` are empty in MongoDB, `ClearWardStore.seedMongoIfEmpty()` creates indexes and seeds the 4 demo claims, 7 policy clauses, and 6 clinical LOS guidelines automatically.
- **Zero-Downtime Fallback**: If `MONGODB_URI` is unset or unreachable, ClearWard logs the note, closes any failed client cleanly, and activates its identical seeded in-memory store so every UI workflow remains functional.
