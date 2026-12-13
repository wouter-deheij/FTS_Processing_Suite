# The Processing Suite — v10

Gebaseerd op v9 (identiek aan v8). Wijzigingen:

## Nieuwe vormgeving (gelijk aan de Food Safety Suite)

- Gedeeld stijlbestand `assets/ps.css`, geladen door `theme.js` op elke pagina: donker thema met IBM Plex Sans/Mono en accent #00d4aa; licht thema met navy kop en oranje accent.
- Compacte, vaste kop op elke module: "PS · Processing Suite" | titel | knoppen (project, thema, dashboard). `theme.js` bouwt de kop uit de bestaande opmaak op en verplaatst de bestaande knoppen.
- Tabbladen met een onderstreping, rustige kaarten, kerncijfertegels met monospace waarden, tabellen met monospace kolomkoppen, getinte meldingen, presetknoppen als chips.
- De oude `!important`-themablokken in 8 pagina's zijn verwijderd (vervangen door ps.css).
- Grafieken: IBM Plex-lettertype en themakleuren als Chart.js-standaard.

## Modelcontrole (alle rekenkernen nagelopen, getoetst aan analytische oplossingen en literatuur)
- Warmtewisselaar 1:
  - Waterviscositeit nu Vogel (±1 % t.o.v. IAPWS, 0–100 °C); de oude fit week +22 % (20–40 °C) tot −40 % (100 °C) af.
  - Volle melk ≈ 2× water (2,0 mPa·s bij 20 °C); was 1,1× water.
  - Wrijving plaatkanaal nu per chevronhoek volgens Kumar (Kakaç & Liu); eerder één kromme met verkeerde Re-grenzen.
- Warmtewisselaar 2 en 3:
  - Meerdere secties in meestroom rekenden als tegenstroom; nu correct (exact gelijk aan ε-NTU).
  - Melkviscositeit was ≈ 2,2× te laag; melkdichtheid daalde te snel met de temperatuur.
- Warmtewisselaar 3:
  - Een tweede functie `calcLMTD` overschreef die van Enkele/Meerdere secties, waardoor koelen (service kouder
    dan product) vrijwel niets uitwisselde. Opgelost.
  - Regeneratie: een temperatuurkruising werd door abs() verborgen. Nu "kruising / niet haalbaar".
  - Indirecte regeneratie (waterkring): de watertemperaturen volgen nu uit gelijke belasting van beide wisselaars.
    De pagina noemt de maximaal haalbare regeneratie van de kring: η_max = 1/(2 − C_p/C_w), of C_w/C_p als C_w < C_p.
- Mengen: de mengtijd telde (T/D)² dubbel, waardoor hij ≈ 9× te lang was. Nu Grenville (1992):
  - turbulent: N·θ95 = 5,20·Np^−1/3·(T/D)²;
  - overgang: × Re_b/Re;
  - anker en lint: vaste Nθ.
  Homogeniteit 90/99 % via ln(1−x)/ln 0,05.
- Hittepenetratie:
  - Convectieve rand (plaat, 2D-pot) was eerste-orde nauwkeurig: kern 0,5 K te koud bij 21 knopen. Nu een centrale
    spiegelknoop.
  - As van de cilinder: ∇²T = 4(T₁−T₀)/Δr²; was 2(T₁−T₀)/Δr².
  - Tijdstap houdt rekening met as en Biot (stabiel).
  - Getoetst: plaat, cilinder en eindige cilinder binnen 0,07 K van de exacte reeksoplossing.
- Droogproces, Droger ontwerp: energie nu als enthalpiebalans van vochtige lucht.
  - Verbruik = verwarmer (verse lucht van T_omg naar T_in), inclusief de warmte in de afvoerlucht; eerder alleen
    de warmteafgifte in de droger, dus het verbruik 1,7× te laag.
  - Verdampingswarmte: water bij T_prod → damp bij T_uit.
  - Waarschuwing bij oververzadigde afvoerlucht.
- Verdamper:
  - BPE per product (keuze bij 1 trap en meerdere trappen; presets zetten het product); eerder altijd suiker.
  - Drukcorrectie van de BPE nu ebullioscopisch (T_b²/λ); (T/100)^1,1 gaf onder vacuüm ≈ 25 % te weinig.
  - Voeding warmer dan het kookpunt levert flashdamp.
- Food Properties, U-waarde: servicezijde (typische h per apparaat) en realistische wanddikte toegevoegd; de U-waarde
  was te hoog.
- Gecontroleerd en in orde:
  - Drukval: Colebrook, K-waarden.
  - Pomp: fit, NPSH, werkpunt, affiniteit, serie/parallel.
  - Invriezen: Plank, Pham.
  - Convectief drogen.
  - RF/ohmisch/microgolf.
  - Wervelbed.
  - Choi–Okos inclusief bevriezing.
  - Reologie.
  - Bibliotheken: stoom, vochtige lucht, koudemiddelen, sproeidrogen, balans, pinch, membraan, CIP (tests/verify.js: 97/97).

## Gekoppelde modules (via het project)
- Modules geven hun laatste berekening door aan het project: processtromen (T_begin, T_eind, CP) en verbruik
  (warmte, koude, elektriciteit, water). Alleen een berekening in het zichtbare tabblad telt; die blijft staan tot
  er in dat tabblad opnieuw gerekend wordt.
  - Warmtewisselaar: product verwarmen/koelen; pasteur: product opwarmen en terugkoelen (de regeneratie zoekt Pinch zelf).
  - Verdamper (1 of meer trappen): voeding voorwarmen, verdampen, brüdendamp condenseren; stoom en condensor.
  - CIP-reiniging: media opwarmen en warm afvalwater als jaargemiddelde stromen; warmte, pompstroom en water per jaar.
  - Koeltechniek: persgas-oververhitting en condensatie als warmtebron; compressorvermogen en koude.
  - Sproeidrogen: drooglucht verwarmen, uitlaatlucht (voelbaar, tot dauwpunt + 10 K); luchtverwarmer.
  - Vochtige lucht (luchtbehandeling): verwarm- en koelstappen; verwarming, stoombevochtiging en koeling.
- Pinch-analyse: knop "⇩ Uit project" neemt de stromen over (per module, aan te vinken); opnieuw overnemen werkt
  bestaande stromen bij in plaats van ze te verdubbelen. Jaarhoeveelheden worden met de bedrijfsuren omgerekend naar CP.
- Stoom & Utilities, nieuw tabblad Projecttotalen: warmte (kW, stoom kg/h, MWh/jaar), elektriciteit, koude,
  koeltorenwarmte, water, kosten en CO₂ per post en per module; posten uit te vinken tegen dubbeltelling.
  Koeling boven een instelbare grens (standaard 28 °C) gaat naar de koeltoren (stroom en suppletiewater per MWh),
  daaronder naar een koelmachine (COP); koude uit Koeltechniek telt via het compressorvermogen.
- Een module komt pas in het project als u er iets in doet (invoer, tabblad, berekening); alleen kijken voegt niets toe.
- Stofeigenschappen: Food Properties (Thermische predictie, met nieuw veld Productnaam) geeft per product een
  Choi–Okos-tabel van 0–150 °C (ρ, c_p, λ) door. Knop "⇩ Uit Food Properties" in:
  - Warmtewisselaar: het product wordt een eigen keuze in de vloeistoflijst; met temperatuurafhankelijke
    eigenschappen aan rekent de module met de hele tabel (viscositeit blijft uit het invoerveld).
  - Drukval en Reologie (beide tabbladen): dichtheid bij een te kiezen temperatuur.
  De kiezer stelt de temperatuur van de berekening voor (warmtewisselaar: gemiddelde producttemperatuur) en
  interpoleert in de tabel. Food Properties levert geen viscositeit; die blijft in de ontvangende module staan.
- Viscositeit uit Reologie: het model in de leidingberekening (met nieuw veld Productnaam; "Gebruik gekozen model"
  neemt de naam van het voorbeeld mee) gaat naar het project. Knop "⇩ Uit Reologie" bij de viscositeit in:
  - Drukval: bij het debiet en de binnendiameter van de leiding.
  - Warmtewisselaar (productzijde): bij de productsnelheid en hydraulische diameter van kanaal of buis.
  De kiezer rekent de Metzner–Reed-viscositeit μ = τw/(8v/D), met τw uit het vloeimodel (Rabinowitsch–Mooney),
  en toont n′ en Re_MR. Laminair maakt dit een Newtonse berekening exact: gecontroleerd met ketchup (HB) in DN50 bij
  8 m³/h, Drukval 8620 Pa/m tegen 8609 Pa/m in Reologie. Turbulent en in plaatkanalen is het een benadering; het
  model geldt bij de meettemperatuur. In de warmtewisselaar gaat een ingebouwde vloeistof met temperatuurafhankelijke
  eigenschappen naar "Handmatig", anders zou de ingebouwde tabel de viscositeit overschrijven.
- Herstellen na herladen: rekenknoppen die invoer aanpassen (zoals "Gebruik gekozen model in de leidingberekening"
  in Reologie of de modelfit in Droogproces) overschreven bewaarde invoer; opgelost.

## Projecten, opslaan en rapport (`lib/project.js`, via `theme.js` op elke pagina)
- Eén actief project per browser: naam, opdrachtgever, opsteller en notities. De invoer van elke module (alle velden,
  het actieve tabblad en eigen tabellen zoals CIP-leidingdelen, pinchstromen en balansmodellen) wordt automatisch
  bewaard en bij openen teruggezet en doorgerekend.
- Projectmenu rechtsboven op elke module: rapport afdrukken of als PDF bewaren (met projectkop, datum, opsteller en
  notities; licht thema, zonder knoppen), module exporteren/importeren als JSON, module terugzetten naar standaard.
- Dashboard: projectpaneel met projectgegevens, de modules in het project en exporteren/importeren van het hele
  project als één bestand (`.processing-suite.json`) om te delen of te archiveren.
- Pagina's met dynamische invoer leveren hun toestand via `window.PS_STATE = { get, set, storageKey }`.
- Getest op alle 21 modules: invoer wijzigen, herladen, alle velden gelijk en geen fouten in de console.

## Controle rekenkernen (tests in `tests/`)
- `node tests/verify.js`: 97 referentietests (IAPWS-IF97-verificatietabellen, ASHRAE-psychrometrie, NIST-koudemiddeldata,
  Linnhoff-pinchvoorbeeld, Buckingham–Reiner, Blasius/Colebrook, hand­berekeningen); alle geslaagd.
- `node tests/fuzz.js`: 7686 berekeningen met willekeurige en extreme invoer op alle kernen; controleert op stille
  NaN/Infinity en fysisch onmogelijke uitkomsten (balansen, COP < Carnot, J ≤ waterflux, cascade ≥ 0, enz.).
- Hersteld:
  - Choi–Okos cp: kwadratische coëfficiënten factor 10 te klein voor water, eiwit, koolhydraat en as
    (Food_Properties) en voor vet (Food_Properties, USDA Explorer, tabblad temperatuursweep). Afwijking was 0,5–2 % bij 60–120 °C.
  - Food_Properties: warmtegeleiding nu met volumefracties gewogen (Choi & Okos), T²-term vet toegevoegd.
  - Convectief drogen, cilinder: invoer is de diameter; diffusiestraal en V/A gebruikten de diameter als straal
    (droogtijd was ca. 4× te lang).
  - Wervelbed: wand-warmteoverdracht had een sprong bij U/U_mf = 1,5 en 8; nu continu.
  - Membraanflux: overloop van e^(J/k) bij zeer kleine k gaf NaN; formule herschreven.
  - Vochtige lucht: natteboltemperatuur of dauwpunt boven het kookpunt geeft nu een foutmelding i.p.v. Infinity.

## Nieuwe module: CIP-reiniging (`CIP_Reiniging.html`, `lib/cip.js`)
- Hydrauliek van het reinigingscircuit: leidingdelen (DIN 11850), tank met sproeier (sproeibelasting per m omtrek),
  benodigd debiet, snelheid en wandschuifspanning per deel, drukval (Swamee–Jain), opvoerdruk en pompvermogen.
- Programma per stap (doorspoelen of circuleren, met of zonder terugwinning): water, afvalwater, NaOH, zuur,
  warmte (medium, staal, warmteverlies), opwarmtijd en cyclustijd; temperatuurverloop.
- Jaarkosten en CO₂: huidig programma tegenover verloren CIP en volledige terugwinning, inclusief warmhouden van voorraadtanks.
- Rekent hydrauliek, verbruik en kosten; niet de reinigingsresultaten of hygiëne (die horen in de food safety suite).
- Getest: waterdichtheid en -viscositeit, drukval, sproeidebiet, volumes, chemie en energie tegen handberekening.

## Nieuwe module: Membraanfiltratie (`Membraanfiltratie.html`, `lib/membrane.js`)
- Flux voor MF/UF/RO met het filmmodel: concentratiepolarisatie met intrinsieke retentie, osmotische druk aan de
  wand (π = a·C + b·C²), gellimiet en fluxbehoud door vervuiling. Stofoverdracht volgens Schock & Miquel (spacer),
  Lévêque (laminair) en Deissler (turbulent); kanaaldrukval en specifiek energieverbruik.
- Indikken batch (integratie over VCR) en continu feed-and-bleed in 1–8 trappen: membraanoppervlak, opbrengst,
  energiekosten. Diafiltratie continu en discontinu: diavolumes, waswater, productverlies, duur.
- Voorbeelden: UF ondermelk, UF wei, RO wei, RO appelsap, MF bier.
- Getest: waterflux, gellimiet (k·ln(Cg/Cb)) en osmotische flux exact; batchtijd en massabalans exact bij constante flux.

## Nieuwe module: Reologie & niet-Newtonse stroming (`Reologie.html`, `lib/rheo.js`)
- Fitten van Newton, power-law, Bingham, Herschel–Bulkley en Casson op reometerdata (plakken uit Excel; τ of η),
  met R², relatieve fout en keuze van het eenvoudigste goede model. Voorbeelden: yoghurt, ketchup, mayonaise,
  appelmoes, melkchocolade, room, honing (representatieve literatuurwaarden).
- Leidingstroming voor elk model: laminair exact via Rabinowitsch–Mooney, gegeneraliseerd Re (Metzner–Reed),
  kritisch Re (Mishra & Tripathi / Hanks), turbulent Dodge–Metzner; fittingen, hoogte, pompvermogen,
  opstartdruk bij een vloeigrens, propstraal en snelheidsprofiel. Vergelijking DN25–DN150 (drukval, energie, inhoud).
- Getest: Hagen–Poiseuille en power-law analytisch exact; turbulent water binnen 3 % van Blasius; profiel integreert
  tot het ingevoerde debiet.

## Nieuwe module: Pinch-analyse (`Pinch_Analyse.html`, `lib/pinch.js`)
- Probleemtabel (Linnhoff & Flower): minimale verwarming en koeling, pinchtemperatuur, warmteterugwinning;
  ΔT-bijdrage per stroom instelbaar. Samengestelde curves en grand composite curve.
- Verdeling over twee verwarmingsniveaus (stoom, warm water/WKK) en twee koelniveaus (koelwater, ijswater) via de GCC,
  met controle of een utility warm/koud genoeg is.
- Oppervlakdoel (Bath-formule op gebalanceerde curves), minimum aantal wisselaars, kosten en ΔT<sub>min</sub>-optimalisatie.
- Netwerkrooster met pinch, warmte per stroom boven/onder de pinch, ontwerpregels en besparingspotentieel t.o.v. het
  huidige verbruik. Voorbeelden: zuivelfabriek, brouwerij, groente & sap, leerboekvoorbeeld. CSV-import/-export.
- Getest: leerboekvoorbeeld 750 / 1000 kW, pinch 145 °C (verschoven); oppervlak tegen handberekening.

## Nieuwe module: Koeltechniek (`Koeltechniek.html`, `lib/refrig.js`)
- Koudemiddeleigenschappen met Peng–Robinson + ideaal-gas-cp, referentie IIR, voor R717, R744, R290, R134a, R404A.
  Afwijking t.o.v. tabellen: verzadigingsdruk ≤ 1,2 %, verdampingswarmte ≤ 4 %; NH₃ −15/30 °C: COP 4,75 (lit. 4,76).
- Eentraps, tweetraps met open tussenkoeler en CO₂ transkritisch (optimale druk volgens Liao); log p-h-diagram.
- Koudemiddelen vergelijken bij gelijke condities (COP, zuigvolume, perstemperatuur, GWP).
- Koellast koelcel: transmissie, product, ademhaling, deurinfiltratie (Gosney & Olama, met `lib/psychro.js`),
  personen, verlichting, ventilatoren; vrieslast tunnel met ijsfractie (Schwartzberg). Last doorzetten naar de kringloop.

## Dashboard
- Tegels voor Pinch-analyse, Koeltechniek, Reologie, Membraanfiltratie en CIP-reiniging (21 apps); sectie hernoemd tot Stoom, Koeling, Lucht, Utilities & Balansen.
- Nieuwe sectie FTS Engineering Suite met verwijzingen naar FlowBite, BioFlow en PackBite.

## Nieuwe tabbladen in bestaande modules
Overgenomen uit `Processing_tools` op de plek waar ze logisch horen, in plaats van als losse modules.

- **Hittepenetratie → RF / Ohmisch / Microgolf** (`hp_em.js`). Volumetrische warmteproductie in plaat of cilinder:
  ohmisch q = σ(T)·E², diëlektrisch q = 2πf·ε₀·ε''(T)·E² met indringdiepte D<sub>p</sub> (uniform of exponentieel afnemend).
  Convectieverlies aan het oppervlak, vermogen uit zodra het koudste punt de doeltemperatuur haalt, kookgrens met
  verdampte fractie. Uitkomsten: vermogensdichtheid, opwarmsnelheid, tijd tot doel, uniformiteit (ΔT), generatorvermogen.
  Voorbeelden: ohmisch, RF 27 MHz, microgolf 2450 MHz en 915 MHz cilinder (laat een warme kern onder het oppervlak zien).
- **Droogproces → Convectief drogen** (`dp_conv.js`, gebruikt `lib/psychro.js`). Droogtijd uit de luchtconditie:
  natteboltemperatuur, h via vlakke plaat of cilinder (Churchill–Bernstein), constante snelheid N<sub>c</sub> = h·(T − T<sub>nb</sub>)/λ,
  afnemende snelheid met de reeksoplossing van Crank (plaat één/twee zijden open, cilinder). Producttemperatuur,
  droogcurve en gevoeligheid voor luchttemperatuur en -snelheid (D<sub>eff</sub> met Arrhenius, zelfde absolute vochtigheid).
  Geeft aan welke periode de droogtijd bepaalt.
- **HEX 1 → Wervelbed** (`hex_fb.js`). Wisselknop boven aan de pagina. Wen & Yu (U<sub>mf</sub>), Haider & Levenspiel (U<sub>t</sub>),
  Richardson–Zaki (porositeit), Geldart-klasse, Gunn (h gas–deeltje), Zabrodsky (h bed–wand) en een ingebouwde
  warmtewisselaar, drukval (Ergun / bedgewicht + verdeelplaat) en ventilatorvermogen. Fluïdisatiecurve.
  Voorbeelden: suikerkristallen, melkpoeder, IQF-erwten en fijn zetmeel (Geldart C-waarschuwing).
- **USDA Explorer → Eigenschappen vs. Temperatuur** (`us_sweep.js`). Choi & Okos van −40 tot 140 °C, ook bevroren:
  ijsfractie (Schwartzberg), schijnbare cp met latente warmte, k, ρ, α en enthalpie. Product uit de database of
  handmatig, vriespunt geschat of zelf ingevuld, CSV-export op fijn rooster.

### Correctie USDA Explorer
- `choiOkos()` woog de warmtegeleiding met massafracties; Choi & Okos gebruiken volumefracties. Voor melk bij 20 °C
  verschuift k van 0,551 naar 0,563 W/m·K; voor vette producten is het verschil groter.

## Nieuwe module: Massa- & Energiebalans (`Massa_Energiebalans.html`)
Gebaseerd op `Processing_tools/Sankey_diagram/Sankey_v1` (CSV-viewer voor stikstofstromen), uitgebreid tot procesbalans.
- Model met knooppunten (bron, proces, product, verlies), massastromen (kg/h, droge stof %, vet %, T, fase) en
  energiestromen (kW; stoom, gas, elektriciteit, koeling, verlies).
- **Oplosser:** lege velden zijn onbekend en worden per processtap uit de massa-, droge-stof-, vet- en energiebalans
  berekend (iteratief, één onbekende per balans). Damp telt met verdampingswarmte; enthalpie t.o.v. 0 °C.
- **Sankey-diagram** (eigen SVG-indeling, geen externe bibliotheek) voor massa, droge stof, water, vet of energie;
  teruggevoerde stromen (recycle) worden onderlangs getekend in plaats van een fout te geven. Export als SVG of PNG.
- Balanstabel per processtap (sluit / kleine afwijking / sluit niet) en kengetallen: opbrengst, droge-stofrendement,
  energie per ton hoofdproduct.
- Voorbeelden: melkpoederfabriek, sinaasappelsapconcentraat, kaasmakerij. Opslag in de browser, JSON opslaan/openen,
  CSV-export en CSV-import (ook het `source,target,value`-formaat van de oude tool).
- `lib/balance.js`: oplosser, balansen en Sankey-indeling.

## Nieuwe module: Sproeidrogen (`Sproeidrogen.html`)
Gebaseerd op `Processing_tools/Spray_drying/Spray_drying_v2`, `Glas_transition/Sticky_point_v1` en `Droplet_drying`.
- **Proces & warmtebalans:** verdamping, luchtdebiet, verwarmervermogen, specifiek verbruik en thermisch rendement
  (met voedingswarmte, poederwarmte en warmteverlies). Evenwichtsvocht van het poeder bij de uitlaatlucht (GAB) en
  plakcontrole. Werkvenster over de uitlaattemperatuur: evenwichtsvocht, plakpunt, energie en luchtdebiet.
- **Glasovergang & plakpunt:** Gordon–Taylor + GAB per product (presets SMP, wei, maltodextrine, koffie, vruchtensap),
  toestandsdiagram, maximaal vocht bij een temperatuur, kritische a<sub>w</sub> en vocht voor opslag.
- **Druppeldroging:** enkele druppel met Ranz–Marshall, oppervlakte-a<sub>w</sub> uit de GAB-isotherm (afnemende
  droogsnelheid volgt vanzelf), krimp tot korstvorming, plakpunt langs de droogweg; vergelijking met Masters.
- **Verstuiver & cycloon:** D<sub>32</sub> van een schoepenwiel (Masters), cycloon volgens Lapple met Stairmand/Lapple-
  geometrie, lognormale deeltjesverdeling, totaalrendement, emissie en drukval (Shepherd–Lapple).
- `lib/spraydry.js`: rekenkern. Verbeterd t.o.v. de oude tools: verzadigingsdruk via `psychro.js` (was Tetens, onnauwkeurig
  boven 100 °C); druppeldroging met fysische a<sub>w</sub> in plaats van een vaste vochtcurve; cycloon met dichtheidsverschil
  en drukval; plakrisico op Tg + ΔT in plaats van een niet-gekalibreerde risico-index.

## Nieuwe module: Vochtige Lucht & Mollier (`Vochtige_Lucht.html`)
Gebaseerd op `Processing_tools/Mollier_Diagram/HVAC_v2`, `mollier_hs_tool_v2` en `Psyochrometrics/Moist_air_tool_v1`.
- **Toestand & diagram:** toestand uit elke twee grootheden (T met RV, x, natte bol, dauwpunt of h; of x met RV of h).
  Mollier h-x diagram of psychrometrische kaart, RV-lijnen, isenthalpen, klik in het diagram om een punt uit te lezen,
  toestandenlijst als procespad, CSV-export. Luchtdruk standaard, uit hoogte of handmatig.
- **Luchtbehandeling:** automatisch van begin- naar doeltoestand: koelbatterij met batterij-dauwpunt (ADP) en
  bypassfactor + naverwarmen, of voorverwarmen + stoom- of adiabatische bevochtiging. Vermogens en water per stap.
- **Mengen & WTW:** menging met nevelcontrole; platenwisselaar, enthalpiewiel of twin-coil met condensatie- en
  bevriezingscontrole aan de afvoerzijde.
- **Drooglucht:** luchtzijde van een convectieve droger (adiabatisch, optioneel warmteverlies en recirculatie):
  luchtdebiet, verwarmervermogen, specifiek energieverbruik (kJ/kg water), natteboltemperatuur aan de inlaat.
  Presets banddroger, sproeidroger, droogkamer.
- `lib/psychro.js`: ASHRAE Fundamentals 2017 (Hyland-Wexler; boven ijs onder 0 °C). Getoetst: p_ws(20 °C) = 2338,8 Pa,
  p_ws(−10 °C, ijs) = 259,9 Pa, 20 °C/50%: x 7,26 g/kg, h 38,6 kJ/kg, dauwpunt 9,3 °C, natte bol 13,8 °C.
- Verbeterd t.o.v. de oude tools: verzadiging onder 0 °C boven ijs (was boven water); koelbatterij via ADP en
  bypassfactor (was een rechte lijn naar het doel); WTW met condensatie aan de afvoerzijde.

## Nieuwe module: Stoom & Utilities (`Stoom_Utilities.html`)
Samengevoegd uit `Processing_tools/Steam_Diagram`, `Steam_Table` en `Boiler_and_HEX`, in suite-stijl en Nederlands.
- **Stoomtabel:** toestand uit p+T, p+x, T+x, p+h, p+s (incl. natte stoom), alle eigenschappen, verzadigingstabel
  met presets (fabrieksstoom, vacuüm, sterilisatie), lijst met toestanden, verschil en isentroop rendement, CSV-export.
- **T-s- en h-s-diagram:** verzadigingslijn, isobaren, lijnen x = constant, opgeslagen toestanden als procespad.
- **Condensatie & warmtewisselaar:** stoomverbruik of productzijde als invoer, verdeling oververhitting/latent/onderkoeling,
  ΔT_lm, benodigd oppervlak bij opgegeven U-waarde.
- **Stoomverbruik & flashstoom:** stoomverbruik incl. verliezen, flashfractie, terugwinbare warmte, ketelvermogen,
  grafiek flashfractie vs. retourdruk.
- **Directe stoominjectie:** stoomverbruik, verdunning, minimale druk houdbuis, vacuüm-flashkoeling (precies het
  toegevoegde water verwijderen of opgegeven vacuümdruk). Presets UHT, room, zetmeel.
- Drukinvoer naar keuze in bar(g) of bar(a).
- `lib/steam.js`: laag rond de IF97-bibliotheek (`lib/neutriumJS.thermo.IAPWS97.min.js`). Lost twee problemen van de
  bibliotheek op: onzinwaarden voor PH/PS in het tweefasengebied, en verwisselde namen van de verzadigingsfuncties.
  Gecontroleerd tegen stoomtabellen (o.a. 1 atm: 99,97 °C / h_fg 2256,5; 10 bar: 179,9 °C / h_fg 2014,4 kJ/kg).
- Opgeloste fout uit `Boiler_and_HEX_v1`: de verdeling oververhitting/latent gaf 2207 / 0,009 kJ/kg i.p.v. 44 / 2163
  (verzadigde damp viel door een benaderde T_sat aan de vloeistofkant).

## Rekenfouten hersteld
- **HEX_Module1 – LMTD-correctiefactor F (multitube, >1 passage).** De oude formule gaf in de praktijk altijd F = 1,0
  (of een geclampte onzinwaarde), waardoor het benodigde oppervlak ~20 % te klein werd berekend
  (bijv. P = 0,5, R = 1: juist F = 0,80). Vervangen door de standaard Bowman/TEMA-formule voor
  1 mantelpassage / 2, 4, … buispassages (`lmtdCorrection1Shell`). Bij een niet-haalbare temperatuurkruising
  volgt nu een duidelijke foutmelding; F < 0,75 blijft een waarschuwing.
- **HEX_Module1 – Nusselt in buizen.** Gnielinski werd gebruikt vanaf Re = 2100 (buiten het geldigheidsgebied,
  Re > 3000) en bij Re = 10 000 sprong de berekening naar Dittus-Boelter. Nu: laminair tot 2300,
  lineaire interpolatie 2300–4000, daarna Gnielinski. Doorlopend, geen sprongen.
- **HEX_Module1 – wrijvingsfactor buizen.** Blasius (alleen geldig tot Re ≈ 1e5) en een overgang tot 10 000
  vervangen door Petukhov (gladde buis) met overgang 2300–4000, consistent met de Drukval- en Pomp-tools.
- **Invries_Ontdooi – Pham (1986).** Gebruikte een vaste T_fm = T_f − 1,5 °C en k_onbevroren voor de voorkoeling.
  Nu de gepubliceerde methode: T_fm = 1,8 + 0,263·T_c + 0,105·T_a, k_bevroren, en onderkoeling bij ΔT2 = T_fm − T_a.
  Gecontroleerd tegen de referentieformule (standaardwaarden: 252 min).

## Overige verbeteringen
- **Pomp_Curve:** crashte bij het laden (`loadPumpPreset` gebruikte het globale `event`, dat bij de start niet
  bestaat). Daardoor bleef de pomptabel leeg. Hersteld; de preset-knoppen in alle tools zijn nu op dezelfde
  manier robuust gemaakt.
- **Food Safety Simulation:** themaknop deed niets (`window.themeManager` i.p.v. `ThemeManager`). Hersteld.
- **Chart.js** overal vastgezet op 4.4.7 (was een mix van 4.4.1, 4.4.7, `@4` en ongeversioneerd `latest`).
- **Printen:** gedeelde printweergave via `theme.js` voor alle tools (licht, zonder knoppen, grafieken in licht thema).
- **Dashboard:** zoeken reageert direct (ook bij plakken), Esc wist de zoekopdracht, melding bij geen resultaten.
