# Spelarkort för Hanvikens SK

Tränare och föräldrar laddar upp eller tar ett foto, fyller i namn, nummer och statistik,
och Gemini skapar en fotorealistisk helkroppsbild i Hanvikens matchställ. Namn, siffror,
klubbmärke och ram läggs på av sidan själv så att texten alltid blir rätt.

Powered by Jungle, https://jungledesign.co

## Kom igång på Vercel

1. Lägg mappen i ett nytt GitHub-repo och importera det i Vercel (Framework preset: Other).
2. Lägg in miljövariablerna under Settings, Environment Variables (se `.env.example`):
   - `GEMINI_API_KEY` från Google AI Studio, på ett projekt med betald nivå
   - `SITE_PASSWORD`, klubbens lösenord
   - `SESSION_SECRET`, skapa med `openssl rand -base64 32`
   - `GEMINI_MODEL` (valfri), standard är `gemini-2.5-flash-image`
3. Deploya. Klart.

Lokalt: `npm i -g vercel`, skapa `.env.local` och kör `vercel dev`.

## Dagsgräns 100 kr

Sidan räknar hur många kort som skapats per dag (svensk tid) och stoppar när budgeten är
nådd. Med standardvärdena, 100 kr per dag och 0,50 kr per bild, blir det 200 kort per dag.
Misslyckade försök räknas inte. Användarna ser hur många kort som är kvar idag.

Räknaren kräver Upstash Redis, som är gratis i den här skalan:
1. I Vercel-projektet, gå till Storage och välj Upstash for Redis i Marketplace.
2. Skapa en databas i region Stockholm eller Frankfurt och koppla den till projektet.
3. Gör en ny deploy. Variablerna KV_REST_API_URL och KV_REST_API_TOKEN läggs in automatiskt.

Utan Redis skapas inga kort alls, så att kostnaden aldrig kan dra iväg av misstag.
Ändra gränsen med DAILY_BUDGET_SEK och priset per bild med COST_PER_IMAGE_SEK.

## Jungle-loggan

`jungle-logo.png` är Jungles logga i vitt med genomskinlig bakgrund. Byt filen med samma
filnamn om loggan ändras.

## Säkerhet och kostnad

- Lösenordet kontrolleras på servern och AI-anropet kräver inloggning, så ingen utomstående
  kan använda er API-nyckel.
- Foton sparas aldrig. De skickas till Gemini för att skapa bilden och kortet byggs i
  användarens egen webbläsare.
- Sätt en budgetgräns och budgetvarning i Google Cloud Console för projektet.
- Varje foto har tre försök i gränssnittet, och hela sidan har en dagsgräns.

## Innan skarp drift

- Samla in målsmans samtycke som uttryckligen omfattar att fotot behandlas av en AI-tjänst.
- Kontrollera Googles aktuella villkor för bilder på minderåriga och teckna
  personuppgiftsbiträdesavtal (Googles villkor för betald API-nivå).
- Vill ni att anropen garanterat stannar i EU kan anropet flyttas till Vertex AI med
  region `europe-north1` eller `europe-west1`.

## Filer

- `index.html` gränssnittet och kortritningen
- `api/generate.js` anropet till Gemini, inklusive prompten
- `api/login.js`, `api/session.js`, `api/_auth.js` inloggning med signerad cookie
- `api/_crest.js`, `crest.png` klubbmärket
