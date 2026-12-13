# The Processing Suite (FTS)

Een verzameling standalone HTML-rekentools voor food process engineering: warmtewisselaars, drukval en pompen, reologie, mengen, hittepenetratie, invriezen/ontdooien, drogen en sproeidrogen, verdampen, membraanfiltratie, koeltechniek, stoom, vochtige lucht, CIP, pinch-analyse en massa-/energiebalansen.

## Gebruik

Open `index.html` in een browser. Voor het laden van de databestanden in `data/` is een lokale webserver nodig:

```bash
python3 -m http.server 8000
```

Ga daarna naar http://localhost:8000.

- Alle berekeningen draaien in de browser; er wordt niets naar een server gestuurd.
- Projectlaag: invoer van alle modules wordt bewaard in één project (export/import als JSON, PDF-rapport).
- Vormgeving: `assets/ps.css` (donker en licht thema, schakelbaar in de kop).

## Tests

```bash
node tests/verify.js
node tests/fuzz.js
```

Zie `CHANGELOG.md` voor de wijzigingen en de modelcontrole.

Houdbaarheid en voedselveiligheid vallen buiten deze suite (daarvoor is er de aparte Food Safety Suite).
