# To je samo igra

„To je samo igra“ je privatna web aplikacija za igranje pab kviza sa prijateljima, na osnovu lokalne arhive PowerPoint kvizova.
Tri prikaza: **voditelj** (kontrolna tabla), **TV/projektor** (javni ekran) i **telefon ekipe** (unos odgovora).
Radi na lokalnoj mreži, bez interneta i bez naloga za igrače.

## Zahtevi

- Node.js 22.13 ili noviji (testirano na 24.13). Baza je ugrađeni `node:sqlite` — ne treba instalirati server baze.
- Računar voditelja i telefoni na **istoj Wi-Fi mreži**.

## Prvo pokretanje

```bash
npm install
copy .env.example .env      # pa upišite svoju lozinku u HOST_PASSWORD
npm run build
npm start
```

Server ispisuje adrese, na primer:

```
To je samo igra radi na http://192.168.1.20:3000
  Voditelj:  http://192.168.1.20:3000/host
  TV ekran:  http://192.168.1.20:3000/tv/<KOD>
  Telefoni:  http://192.168.1.20:3000/p/<KOD>
```

- **Telefoni** otvaraju `http://<IP-računara>:3000/p/<KOD>` — najlakše skeniranjem QR koda sa TV-a. Može i `http://<IP>:3000`, pa unos koda sobe.
- Server sam bira adresu do koje može da se poveže (preskače isključene/VPN adaptere) i ispisuje ostale pod „Ostale adrese“. Ako je izbor ipak pogrešan, upišite pravu u `.env` kao `PUBLIC_HOST=192.168.x.y` i restartujte.
- Windows pri prvom pokretanju pita za dozvolu u zaštitnom zidu (Firewall) — dozvolite „Private networks“, inače telefoni neće moći da se povežu.

### Podešavanja (`.env`)

| Promenljiva | Značenje |
|---|---|
| `HOST_PASSWORD` | Lozinka voditelja (obavezna). |
| `ARCHIVE_DIR` | Folder arhive kvizova (samo se čita). |
| `DATA_DIR` | Gde se čuvaju baza i izvučeni mediji (podrazumevano `./data`). Ovo je privatno — sadrži sva rešenja. |
| `PORT` | Port servera (podrazumevano 3000). |
| `PUBLIC_HOST` | Adresa koju dobijaju telefoni i QR kod (opciono). |
| `PUBLIC_URL` | Javna `https` adresa kad se igra preko interneta (tunel); ima prednost nad `PUBLIC_HOST`. |

## Igra preko interneta (igrači nisu na istoj mreži)

Aplikacija i arhiva ostaju na vašem računaru; tunel samo daje javnu `https` adresu. Najjednostavnije je **Cloudflare Quick Tunnel** (besplatno, bez naloga):

1. Jednom instalirajte alat: `winget install --id Cloudflare.cloudflared`
2. Pokrenite server (`npm start`), pa u drugom terminalu: `cloudflared tunnel --url http://localhost:3000`
3. Alat ispiše adresu oblika `https://nesto-nesto.trycloudflare.com`. Upišite je u `.env` kao `PUBLIC_URL=https://…` i restartujte server — linkovi i QR kod tada vode na javnu adresu.
4. Voditelj otvara `https://…/host`, igrači `https://…/p/<KOD>` (link ili QR sa TV ekrana koji podelite, npr. preko video poziva).

Važno:
- **Pre izlaska na internet promenite `HOST_PASSWORD`** u nešto dugačko i nepogodivo — kontrolna tabla i rešenja su tada dostupni svakome ko zna adresu i lozinku. Prijava ima ograničenje od 5 pokušaja u minuti.
- Igrači koji nisu pored TV-a vide slike i puštaju snimke na telefonu; TV (`/tv/<KOD>`) je opcioni.
- Quick Tunnel adresa se menja pri svakom pokretanju alata; zato ažurirajte `PUBLIC_URL` pre svake igre. Kad igra završi, zaustavite `cloudflared` (Ctrl+C) — aplikacija više nije dostupna spolja.
- Računar mora biti upaljen i server pokrenut tokom cele igre.

## Uvoz izdanja

Izvorni fajlovi se **samo čitaju**; ništa se ne menja u arhivi.

Iz kontrolne table: `/host` → kolona „Arhiva“ → **Uvezi** pored izdanja (npr. „Kviz na slovo - 5. mart 2020“).

Iz komandne linije:

```bash
npm run import -- "C:\putanja\do\Kvizovi\Kviz na slovo - 5. mart 2020"
npm run import -- --all      # sva „Kviz na slovo“ izdanja iz ARCHIVE_DIR
```

Uvoz:

- čita prezentacije pitanja i odgovora oba poluvremena, „Oblast večeri - produžeci“, `Napomene.docx` (ili `.txt`) i folder „Tabela - slike“;
- čuva redosled poluvremena, oblasti i pitanja, originalni tekst i pismo, rešenja, prihvatljive varijante, bonuse, broj poena i referencu na izvorni fajl i slajd;
- uparuje pitanje i rešenje po oblasti, broju i sadržaju (brojevi mogu da se ponavljaju; parovi prezentacija imaju različit broj slajdova);
- izvlači slike, zvuk i video sa konkretnog slajda; slajdove samo sa video/zvukom vezuje za sledeće pitanje, a slajdove sa slikom za prethodno (razlog je zapisan i vidi se u pregledu);
- čuva vizuelni trag: svaki slajd pitanja se rekonstruiše (pozadina, pozicije slika i teksta) — tako se prikazuju rebusi i emotikoni;
- slovo oblasti izvodi iz rešenja (u izvorima nije zapisano) i označava ga kao „izvedeno“ dok ga voditelj ne potvrdi;
- pravila bodovanja čita iz napomena; ono što izvori ne navode ostaje „podrazumevano — proveri“.

**Ponovni uvoz** ažurira isto izdanje (prepoznaje ga po nazivu foldera) — ne pravi duplikate pitanja ni medija (mediji su deduplicirani po SHA-256). **Ručne korekcije** (rešenje, varijante, poeni, prikaz, naziv i slovo oblasti, potvrda para) čuvaju se odvojeno i ponovo primenjuju posle svakog uvoza.

### Pregled uvoza

`/host` → **Pregled uvoza**:

- **Za proveru** — sporni parovi sa izvorom (fajl + slajd) i rekonstrukcijom oba slajda, uz dugme „Potvrdi par“; mediji koji nedostaju ili se ne mogu pustiti; pravila za ručnu proveru.
- **Pitanja** — sva pitanja po oblastima; ispravka rešenja, varijanti, poena, načina prikaza na TV-u; naziv, slovo i džoker oblasti.
- **Pravila** — vrednost bonusa, množilac džokera, broj džokera po partiji… sa oznakom izvora.
- **Arhivske tabele** — fotografije tabela iz foldera „Tabela - slike“.

### Video i zvuk koje pregledač ne može da pusti (.wmv, .avi, .wma)

Arhiva ostaje netaknuta; konvertuju se samo kopije u `data/media`. Potreban je ffmpeg (bez instalacije i admin prava):

```powershell
Invoke-WebRequest https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip -OutFile $HOMEfmpeg.zip
Expand-Archive $HOMEfmpeg.zip $HOMEfmpeg -Force
$env:FFMPEG_PATH = (Get-ChildItem $HOMEfmpeg -Recurse -Filter ffmpeg.exe | Select-Object -First 1).FullName
npm run convert-media
```

Zatim restartujte aplikaciju. Ponovni uvoz istog izdanja zadržava konvertovane fajlove.

## Format: „na slovo“

U svakoj oblasti **sva rešenja počinju istim slovom**. Ako je rešenje prvog pitanja „Avion“, sva ostala rešenja te oblasti počinju na „A“. Ekipe slovo ne znaju unapred, otkrivaju ga same (pravilo „Ekipe vide slovo oblasti“ je podrazumevano isključeno). Aplikacija slovo koristi na tri mesta:

- **uvoz**: slovo oblasti izvodi iz rešenja; rešenje koje ne počinje tim slovom šalje par pitanje–odgovor u „Za proveru“, jer to gotovo uvek znači pogrešno uparen slajd (u svih pet izdanja arhive svih 334 rešenja odgovaraju slovu);
- **bodovanje**: voditelj uz ime oblasti vidi „Slovo X“, a uz odgovore koje treba ručno da proceni i oznaku „počinje / ne počinje slovom X“;
- **produžeci** nemaju pravilo slova (rešenja su često brojevi).

Slova DŽ, LJ i NJ računaju se kao jedno slovo. Važi prva ili poslednja reč rešenja (prezime je dovoljno), svaka alternativa („ili“, „/“, zarez), a član na početku („THE“, „A“…) se preskače.

## Igra

1. Voditelj: `/host` → **Otvori sobu** kod uvezenog izdanja. Dobija se kod sobe od 4 slova.
2. Na računaru povezanom sa TV-om: dugme **Otvori TV ekran** (ili `/tv/<KOD>`), pa klik na „Uključi ekran“ (omogućava zvuk/video i ceo ekran).
3. Ekipe skeniraju QR kod, upišu naziv i igraju sa jednog telefona po ekipi. Osvežavanje stranice ili kratak prekid veze vraća ekipu u istu sobu.
   - Telefon prikazuje i **slike, rebuse i emodži slajdove** pitanja (dodir = uvećanje preko celog ekrana) i **snimke** koje ekipa može da pusti sama — igra radi i kad ekipa nije pored TV-a (npr. kolega na drugom računaru u mreži).
   - Kad stigne novo pitanje, telefon kratko zavibrira; ako ekipa upravo kuca drugi odgovor, umesto skoka pojavi se dugme „Stiglo je novo pitanje“.
   - Džoker se igra u dva dodira („Igraj džoker“ → „Da, igraj džoker“), da se ne potroši slučajno.
   - Posle objave rešenja ekipa vidi oznaku **Tačno / Delimično / Netačno** i svoje bodove; TV prikazuje ko je pogodio.
4. Voditelj ide kroz tok dugmetom **Dalje** (ili strelicama ← →). Pre svakog klika piše šta će posle njega videti TV, a šta telefoni. Skok preko više koraka traži potvrdu.
   Ispod dugmeta su odgovori ekipa na pitanje koje je na ekranu, sa dugmadima za bodove i spiskom ekipa koje još nisu odgovorile; pre objave rešenja upozorenje pokazuje ko još nema dodeljene bodove.

Tok kviza: naslov poluvremena → za svaku oblast: naslovni slajd (otvara predaju i izbor džokera) → pitanja → **zaključavanje predaje**. Kada idu rešenja bira se u kartici **Pravila → „Kada idu rešenja“**:

- **Na kraju kviza** (podrazumevano): prvo se odigraju sve oblasti oba poluvremena, pa se rešenja objavljuju oblast po oblast („Rešenja: OBLAST“ → rešenje po rešenje), pa konačna tabela. Produžeci, ako su uključeni, idu posle toga.
- **Posle svakog poluvremena**: rešenja svih oblasti tog poluvremena, pa tabela.
- **Posle svake oblasti**: rešenja odmah posle zaključavanja oblasti, tabela na kraju poluvremena.

Promena moda ne pomera trenutni korak. Svaka oblast ima svoju boju i ikonicu (u toku kviza kod voditelja, na TV-u i na telefonima), a grupe u toku kviza se rasklapaju i sklapaju strelicom.

- **Mediji** se puštaju tek kad voditelj klikne „Pusti“ (pauza/stop isto sa table).
- **Vreme po pitanju**: svako pitanje automatski dobija 30 s (Pravila → „Vreme po pitanju“, 0 = isključeno). Kad istekne, samo se prikazuje sledeće pitanje iste oblasti (Pravila → „Po isteku vremena automatski prikaži sledeće pitanje“); posle poslednjeg pitanja oblasti predaja se zaključava. Naslovi oblasti, tabele i rešenja uvek čekaju voditelja. Dok vreme teče, voditelj ga može produžiti (**+15 s**, **+30 s**) ili zaustaviti. Odgovori na ranija pitanja oblasti mogu se menjati dok je predaja otvorena.
- **Ručni tajmer** (30 s – 5 min) po želji zaključava predaju kad istekne; rok proverava server.
- **Bodovanje**: posle zaključavanja server upisuje predlog samo za pouzdana poklapanja (isti odgovor kao zvanični, bez obzira na velika/mala slova, kvačice i ćirilicu) i 0 za prazne odgovore. Pravopis, prevodi, samo prezime i delimični odgovori dobijaju oznaku „Proveri“ i čekaju odluku voditelja. Svaki bod se može ispraviti; tabela se preračunava odmah.
- **Džoker**: ekipa ga bira na telefonu dok je oblast otvorena (samo na dozvoljenim oblastima; **jedan džoker po ekipi za celu partiju** — u prvom ili drugom poluvremenu); voditelj može da ga postavi ili skloni. Osnovni bodovi, bonus i džoker čuvaju se odvojeno; oblast = osnovni × množilac + bonus.
- **Tabela** na TV-u je snimak u trenutku objave; posle ispravki objavite ponovo.
- **Produžeci** se aktiviraju u kartici „Tabela i produžeci“; bodovi iz produžetaka služe samo za razdvajanje izjednačenih ekipa.

Igračima se nikada ne šalju rešenja ni tuđi odgovori pre objave; mediji pitanja koje još nije prikazano nisu dostupni (server proverava ulogu, stanje igre i rok predaje).

## Pravila pilot izdanja (5. mart 2020)

Potvrđeno iz izvora: bonus vredi 0,5 i dodaje se posle dupliranja; džoker duplira osnovne poene; džoker je dozvoljen na svim oblastima osim „Opšte znanje“; svaka ekipa ima **jedan džoker za celu partiju** (pravilo kviza); napomene po pitanjima (npr. „prezime je dovoljno“, „prva reč je ključna“) prikazuju se voditelju uz pitanje.

Nije navedeno u izvorima (podesite po svom pravilu): da li ekipe znaju slovo oblasti (podrazumevano ne), bodovanje produžetaka, vrednost pitanja u „Mozgalicama“ (podrazumevano 1).

## Razvoj i testovi

```bash
npm run dev          # Vite (5173) + server (3000) sa automatskim osvežavanjem
npm run typecheck
npm test             # unit testovi + uvoz pilota u memorijsku bazu
npm run test:e2e     # Playwright: voditelj, TV i dve ekipe kroz ceo pilot (zasebna baza data-test/)
```

Struktura:

```
server/import   čitanje PPTX/DOCX, segmentacija oblasti, uparivanje, uvoz u bazu, korekcije
server/game     tok sobe, bodovanje, poklapanje odgovora, prikazi po ulozi
server/http     REST API, prijava voditelja, mediji
server/db       SQLite šema (migracije) i pomoćne funkcije
src/host        voditelj (početna, pregled uvoza, kontrolna tabla, bodovanje)
src/screen      TV ekran
src/play        telefon ekipe
shared          tipovi zajednički za server i klijent
```

### Zašto ovaj stek

Vite + React + TypeScript + Tailwind na klijentu, Express + Socket.IO na serveru, SQLite (`node:sqlite`) za trajno skladište.
Umesto Next.js + PostgreSQL izabran je lakši stek jer aplikacija radi na jednom laptopu u lokalnoj mreži: nema potrebe za serverom baze,
a sinhronizaciji sobe u realnom vremenu treba stalni WebSocket server koji Next.js ne nudi bez sopstvenog servera.

## Bezbednost i privatnost

- Kontrolna tabla, uvoz, rešenja i svi mediji zaštićeni su lozinkom voditelja (HTTP-only kolačić, `SameSite=Strict`, ograničen broj pokušaja).
- Folder `data/` i `.env` su u `.gitignore`; ne delite ih — sadrže rešenja i lozinku.
- Aplikacija je namenjena lokalnoj mreži; ne izlažite je internetu.
