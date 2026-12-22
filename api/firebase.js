import admin from "firebase-admin";

let app;
export function getFirebaseAdmin() {
  if (app) return app;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) {
    throw new Error("Firebase is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_DATABASE_URL.");
  }
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); }
  catch { throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON."); }
  app = admin.apps.length ? admin.app() : admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL
  });
  return app;
}

export function getFirestore() { getFirebaseAdmin(); return admin.firestore(); }
export function getRealtimeDatabase() { getFirebaseAdmin(); return admin.database(); }
export { admin };
