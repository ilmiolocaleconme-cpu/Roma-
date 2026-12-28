// Pagina di prova sul telefono: si apre senza gente e senza animali, i pezzi più pesanti in memoria, e si aggiungono con un pulsante.
// Il gioco vero (Vite) non ha main.js e non passa di qui: per lui `attesa` è null.
import { telefono } from "../render/scena";
export const leggera = typeof document !== "undefined" && telefono && !!document.querySelector('script[src$="main.js"]');
let apri = () => {};
export const attesa: Promise<void> | null = leggera ? new Promise<void>((ok) => { apri = ok; }) : null;
export const aggiungiGente = () => apri();
