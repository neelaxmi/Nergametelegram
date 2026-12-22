import "dotenv/config";
import admin from "firebase-admin";

let initialized = false;
function initializeFirebase() {
  if (initialized || admin.apps.length) { initialized = true; return; }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) {
    console.warn("Firebase Admin is not configured; persistent player/match services are disabled.");
    return;
  }
  try {
    const serviceAccount = JSON.parse(raw);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), databaseURL });
    initialized = true;
  } catch (error) {
    console.error("Firebase initialization failed:", error);
    throw error;
  }
}

export function getFirestore() {
  initializeFirebase();
  if (!initialized) throw new Error("Firebase Admin is not configured.");
  return admin.firestore();
}
export function getRealtimeDatabase() {
  initializeFirebase();
  if (!initialized) throw new Error("Firebase Admin is not configured.");
  return admin.database();
}
export { admin };
