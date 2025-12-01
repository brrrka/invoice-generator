import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// TODO: Ganti data di bawah ini dengan config dari Firebase Console kamu
const firebaseConfig = {
  apiKey: "AIzaSyDW62WVMdBKxrQF8J2Uf4yfcefUjBEI5yc",
  authDomain: "invoice-berstudio.firebaseapp.com",
  projectId: "invoice-berstudio",
  storageBucket: "invoice-berstudio.firebasestorage.app",
  messagingSenderId: "747615557816",
  appId: "1:747615557816:web:ed6ef4a1a5b1016e99fc4d"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);