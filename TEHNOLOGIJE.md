# To je samo igra — tehnologije

Pregled svega što aplikacija koristi i čemu služi. Tačne verzije su u `package.json`.

## Osnova

| Tehnologija | Čemu služi |
|---|---|
| **TypeScript** | Jezik za ceo kod, i sajt i server. |
| **Node.js** (≥ 22.13) | Pokreće server. |

## Sajt (voditelj, TV ekran, telefoni igrača)

| Tehnologija | Čemu služi |
|---|---|
| **React 19** | Ekrani i komponente. |
| **Vite** | Build sajta (`npm run build`) i razvoj sa trenutnim osvežavanjem (`npm run dev`, `localhost:5173`). |
| **Tailwind CSS 4** | Stilovi i prilagođavanje telefonu i računaru. |
| **Motion** | Animacije. |
| **Lucide** | Ikonice. |
| **Big Shoulders Display** | Font za naslove. |
| **Atkinson Hyperlegible** | Font za tekst, pravljen da bude lako čitljiv. |
| **qrcode** | QR kod sobe na TV ekranu. |

## 3D voditelji (Gotičarka i Bajker)

| Tehnologija | Čemu služi |
|---|---|
| **Three.js** | 3D grafika u pregledaču. |
| **React Three Fiber** | Three.js unutar React-a. |
| **Drei** | Pomoćni alati za Three.js: učitavanje modela, kamera. |

Pokreti (disanje, okretanje glave ka pitanju, ponavljanje u krug) napisani su u `src/components/Presenter3D.tsx`.

## Server i igra uživo

| Tehnologija | Čemu služi |
|---|---|
| **Express 5** | Web server: služi sajt i API. |
| **Socket.IO** | Pitanja, odgovori, tajmer i bodovi između voditelja, TV-a i telefona u realnom vremenu. |
| **Zod** | Provera podataka koji stižu na server. |

## Baza

| Tehnologija | Čemu služi |
|---|---|
| **SQLite** (ugrađen u Node.js, `node:sqlite`) | Sobe, ekipe i odgovori, u jednom fajlu. Nema posebnog servera baze. |

## Uvoz kvizova iz PowerPoint-a

| Tehnologija | Čemu služi |
|---|---|
| **fflate** | Raspakuje `.pptx` fajlove. |
| **xmldom** | Čita pitanja i beleške iz njih. |
| **FFmpeg** (spoljni alat) | Pretvara audio i video iz kvizova (`npm run convert-media`). |

## Testiranje i alati za razvoj

| Tehnologija | Čemu služi |
|---|---|
| **Vitest** | Unit testovi (`npm test`). |
| **Playwright** | Testovi u pregledaču (`npm run test:e2e`), uključujući Safari/WebKit sa iPhone ekranom. |
| **tsx** | Pokreće TypeScript direktno (`npm start`). |
| **concurrently** | Pokreće server i Vite zajedno (`npm run dev`). |

## Objavljivanje na internetu

| Tehnologija | Čemu služi |
|---|---|
| **Cloudflare Quick Tunnel** (`cloudflared`) | Daje javni `https` link do aplikacije koja radi na ovom računaru. |

Quick Tunnel adresa se menja pri svakom pokretanju i radi samo dok su računar, server i tunel upaljeni. Posle nove adrese upiši je u `.env` kao `PUBLIC_URL` i restartuj server. Za trajni link treba Cloudflare Named Tunnel sa sopstvenim domenom.
