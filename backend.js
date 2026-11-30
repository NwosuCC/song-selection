// Connects the app to your own Firebase project (data + Google sign-in).
// Everyone can read; only the editor account in config.js can write (enforced by firestore.rules).
const V = '10.14.1';
const C = window.MO_CONFIG || {};
const fail = (msg) => { window.claude = { use: async () => null }; console.error(msg); };
try {
  if (!C.firebase || !C.firebase.projectId || C.firebase.projectId.startsWith('PASTE')) throw new Error('config.js has no Firebase settings yet');
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const F = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const app = initializeApp(C.firebase);
  let fs;
  try { fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (e) { fs = F.getFirestore(app); }
  // Writes apply locally at once (and offline); the server confirms in the background.
  const quick = (p) => { p.catch((er) => window.dispatchEvent(new CustomEvent('mo-write-error', { detail: er }))); return Promise.race([p, new Promise((r) => setTimeout(r, 700))]); };
  const wrapDoc = (s) => ({ exists: s.exists(), data: () => s.data() });
  const db = {
    collection: (c) => ({
      onSnapshot: (next, err) => F.onSnapshot(F.collection(fs, c), { includeMetadataChanges: true },
        (s) => next({ docs: s.docs.map((d) => ({ id: d.id, data: () => d.data() })), metadata: { fromCache: s.metadata.fromCache } }), err),
    }),
    doc: (p) => {
      const r = F.doc(fs, p);
      return {
        get: async () => wrapDoc(await F.getDoc(r)),
        set: (d) => quick(F.setDoc(r, d)),
        update: (d) => quick(F.updateDoc(r, d)),
        delete: () => quick(F.deleteDoc(r)),
        onSnapshot: (next, err) => F.onSnapshot(r, (s) => next(wrapDoc(s)), err),
      };
    },
  };
  const auth = A.getAuth(app);
  const editors = [].concat(C.editor || []).map((e) => String(e).toLowerCase());
  window.MO_AUTH = {
    user: null, canEdit: false,
    signIn: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
    signOut: () => A.signOut(auth),
  };
  A.onAuthStateChanged(auth, (u) => {
    window.MO_AUTH.user = u;
    window.MO_AUTH.canEdit = !!(u && u.emailVerified && editors.includes(String(u.email).toLowerCase()));
    window.dispatchEvent(new Event('mo-auth'));
  });
  window.claude = { use: async (n) => (n === 'db' ? db : null) };
} catch (e) { fail(e); }

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
