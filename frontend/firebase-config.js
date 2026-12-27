/**
 * Optional Firebase Cloud Firestore Configuration
 * -------------------------------------------------
 * Replace the placeholder values below with your Firebase Web App credentials
 * to sync crowdsourced Network Dead-Zone pins in real time across users.
 *
 * When left as placeholders, Speed Test automatically falls back to browser
 * localStorage ("Local Mode") so the map works out of the box without setup.
 */

const FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID",
};

const FIRESTORE_COLLECTION = "speedReports";
const LOCAL_STORAGE_KEY = "netpulse_map_pins_v1";

function isFirebaseConfigured() {
  return (
    Boolean(FIREBASE_CONFIG.apiKey) &&
    Boolean(FIREBASE_CONFIG.projectId) &&
    !FIREBASE_CONFIG.apiKey.startsWith("YOUR_") &&
    !FIREBASE_CONFIG.projectId.startsWith("YOUR_")
  );
}

window.NetPulseDB = (() => {
  let mode = "local"; // "local" | "firestore"
  let dbInstance = null;
  let firestoreMod = null;
  let initPromise = null;

  async function init() {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      if (!isFirebaseConfigured()) {
        mode = "local";
        return mode;
      }

      try {
        const [{ initializeApp }, fs] = await Promise.all([
          import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
          import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"),
        ]);

        const app = initializeApp(FIREBASE_CONFIG);
        dbInstance = fs.getFirestore(app);
        firestoreMod = fs;
        mode = "firestore";
      } catch (err) {
        console.warn("[Speed Test DB] Firebase init failed; falling back to localStorage:", err);
        mode = "local";
      }

      return mode;
    })();

    return initPromise;
  }

  function readLocalPins() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalPins(pins) {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(pins.slice(0, 500)));
    } catch (err) {
      console.warn("[Speed Test DB] localStorage write failed:", err);
    }
  }

  async function loadPins() {
    await init();

    if (mode === "firestore" && dbInstance && firestoreMod) {
      const q = firestoreMod.query(
        firestoreMod.collection(dbInstance, FIRESTORE_COLLECTION),
        firestoreMod.orderBy("createdAt", "desc"),
        firestoreMod.limit(300)
      );
      const snapshot = await firestoreMod.getDocs(q);
      return snapshot.docs.map((doc) => {
        const data = doc.data();
        const createdAt =
          data.createdAt && typeof data.createdAt.toMillis === "function"
            ? data.createdAt.toMillis()
            : Number(data.createdAt) || Date.now();
        return {
          id: doc.id,
          ...data,
          createdAt,
        };
      });
    }

    return readLocalPins();
  }

  async function savePin(pin) {
    await init();

    const cleanPin = {
      isp: String(pin.isp || "Wi-Fi"),
      note: String(pin.note || "").trim().slice(0, 80),
      lat: Number(pin.lat),
      lng: Number(pin.lng),
      download: Number(pin.download) || 0,
      upload: Number(pin.upload) || 0,
      ping: Number(pin.ping) || 0,
      jitter: Number(pin.jitter) || 0,
      createdAt: Date.now(),
    };

    if (mode === "firestore" && dbInstance && firestoreMod) {
      const docRef = await firestoreMod.addDoc(
        firestoreMod.collection(dbInstance, FIRESTORE_COLLECTION),
        {
          ...cleanPin,
          createdAt: firestoreMod.serverTimestamp(),
        }
      );
      return { id: docRef.id, ...cleanPin };
    }

    const existing = readLocalPins();
    const localRecord = {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...cleanPin,
    };
    writeLocalPins([localRecord, ...existing]);
    return localRecord;
  }

  function getMode() {
    return mode;
  }

  return {
    init,
    getMode,
    loadPins,
    savePin,
  };
})();
