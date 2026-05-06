# prospekt-mcp

> Norsk boligrådgiver som MCP-server. Søk, sammenlign og scor annonser fra hjem.no, finn.no og tass.no fra en hvilken som helst MCP-kompatibel agent.

[![npm](https://img.shields.io/npm/v/prospekt-mcp)](https://www.npmjs.com/package/prospekt-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)

`English version: ` [README.en.md](./README.en.md)

## Funksjoner

- **Cross-portal-søk** mot Hjem og Finn (TASS i v0.2.1) med deduplisering og `also_listed_on`-bro mellom kilder
- **Tre deterministiske rådgivere** (Value, Lifestyle, Risk) som scorer annonser uavhengig og eksponerer uenigheter, Pareto-front og konsensus
- **Kontrær regelmotor** som flagger filter-bias, suspekt enighet, tvilsomme prisrabatter og lignende
- **Diligence-port** som låser "kupp"-vurderinger inntil salgsoppgave er gjennomgått
- **SSB-basert markedsdata** (kr/m² per kommune × boligtype), Entur-baserte transittstasjoner, in-repo renoveringsmønstre
- **`prospekt-advisor`-skill** som styrer intervju, profil-lagring og diligence-rituell på agentsiden

## Installasjon

```sh
npm install -g prospekt-mcp
```

## Konfigurasjon

### Claude Desktop

`~/AppData/Roaming/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "prospekt": {
      "command": "npx",
      "args": ["-y", "prospekt-mcp"]
    }
  }
}
```

### Claude Code

`~/.claude.json` (per prosjekt) eller via `claude mcp add prospekt --scope project npx -y prospekt-mcp`.

### `prospekt-advisor`-skillen

Kopier `node_modules/prospekt-mcp/skills/prospekt-advisor/SKILL.md` til skill-katalogen din (`~/.claude/skills/prospekt-advisor/SKILL.md`).

## Verktøy

| Verktøy | Formål |
|---|---|
| `search_listings` | Søk i annonser med filter på kommune, postnr, pris, areal, boligtype, eieform, soverom. Returnerer kompakte sammendrag, dedupliserer på tvers av portaler. |
| `score_listings` | Scorer annonser mot en strukturert profil. Tre rådgivere + kontrær-regelmotor. Returnerer Pareto-front, uenigheter, konsensus, kontrær-utfordringer. Stateless. |
| `get_market_reference` | SSB-basert kr/m²-oppslag per kommune × boligtype. Fylke-fallback der kommunenivå mangler. |
| `record_salgsoppgave_findings` | Lagrer strukturerte funn agenten har trukket ut av salgsoppgave-PDF (TG-grader, fellesgjeld-trajektorie, vedlikeholdstiltak, heftelser, energimerke). In-process. |

`get_listing_details` er planlagt for v0.2.1; agenten bruker `WebFetch` på annonsens URL inntil videre.

## Eksempel-prompts

```text
Finn en treroms i Frogner under 7M med balkong og nær T-bane. Hva er et godt kjøp?

Sammenlign disse Finn-annonsene: [URL1] [URL2] [URL3]. Hvilken er best Value, og hva ville Risk-rådgiveren flagge?

Et oppussingsobjekt i Sagene under 6M, byggeår før 1960. Hva er ledig?
```

## Hvordan scoringen fungerer

Hver annonse scores uavhengig av tre rådgivere, og deretter kombineres til Pareto-front + uenighet + konsensus. Agenten leser ut scoringen som strukturert tekst; brukeren tar avgjørelsen.

```
search_listings  →  score_listings  →  contrarian challenges
                                    →  Pareto frontier
                                    →  disagreements
                                    →  consensus picks
                                    →  per-adviser ranks
```

**Value** vekter pris-mot-marked, fellesgjeld-belastning, månedlig kostnad, byggeår-relativ pris og `condition_realized_discount` når salgsoppgave-funn er innspilt.

**Lifestyle** vekter dekning av must-haves, nice-to-haves, byggeår-preferanse, areal og soverom. Dealbreakers ekskluderer hardt.

**Risk** vekter tilstandsrapport-status, fellesgjeld-trajektorie, salgsoppgave-status, byggeår-anomali og dealbreaker-nærhet.

**Kontrær-regelmotor** flagger ting agenten lett ville oversett: filter-bias, manglende prisgulv, "alle tre rådgivere enige" som er statistisk mistenkelig, value-vs-lifestyle-clash, oppussings-objekt med vag beskrivelse, og lignende.

## Diligence-port

Annonser priset mer enn 8 % under marked uten innspilte salgsoppgave-funn får Value-scoren capped på 0.50, et `deal_claim_blocked`-flagg, og en kontrær-utfordring av typen `salgsoppgave_unknown_top_value:block`. `record_salgsoppgave_findings` med fullstendige funn løfter porten.

Tre nivåer av salgsoppgave-tilgang i skill-en:

- **Nivå A**: åpen PDF (~20 % av annonser, hovedsakelig nybygg). Agenten leser direkte med `WebFetch`.
- **Nivå B**: Finn-annonse-uttrekk (alltid tilgjengelig, delvis data: Totalpris, Felleskost, Byggeår, Energimerking, Eieform, BRA). Agenten lagrer delvis funn med `tilstandsrapport: null`. Risk-rådgiveren beholder `salgsoppgave_pending`-flagget.
- **Nivå C**: gated PDF, brukermediert. Bruker registrerer interesse hos megler, lagrer PDF lokalt, gir agenten filstien.

Agenten skal **aldri konstruere funn** for å løfte porten. Det er den faktiske sikkerhetsmekanismen; uten den ville systemet bare vært en høflig scraper med et tillitsvekkende grensesnitt.

## Referansedata

| Fil | Kilde | Lisens | Refresh |
|---|---|---|---|
| `data/ssb-prices.json` | SSB tabell 06035 | NLOD | kvartalsvis, `npm run refresh:ssb-prices` |
| `data/transit-stations.json` | Entur Stop Place Register | NLOD-kompatibel | årlig, `npm run refresh:transit-stations` |
| `data/renovation-patterns.json` | i repoet (eid av prosjektet) | MIT | etter behov; PR-er endrer mønstre + legger til fixtures |
| `data/kommune-codes.json` | SSB Klass 131 | NLOD | manuelt; ved kommunesammenslåinger |

Referansedata lastes inn read-only ved oppstart. MCP-serveren henter aldri data fra nett under kjøring; refresh-skript kjøres offline og resultater committes.

## Hva vi ikke gjør, og hva som ville åpne mer

Salgsoppgaven inneholder tilstandsrapport (TG-grader), fellesgjeld-trajektorie (planlagte vedlikeholdstiltak, rentebindings-utløp, sameier-vedtekter), heftelser, energimerke og spesielle klausuler. Det er strukturert data som skiller et reelt kupp fra "rabattert med skjulte forpliktelser".

De fleste norske salgsoppgave-PDF-er fra de store meglerhusene (Privatmegleren, DnB Eiendom, EiendomsMegler1, Aktiv, Selvaag, Sem & Johnsen) er gated bak interessent-registrering, JavaScript-rendrede SPA-sider med session-token, eller "send påmelding for å få prospektet på epost". De interne API-ene deres er ikke offentlige. `prospekt-mcp` reverse-engineerer dem ikke; polite-client-posisjonen er bærende for prosjektet.

Hvis ett av disse skjedde, ville diligence-rituellen flytte seg fra "brukermediert for de fleste bruktboliger" til "agent-autonom":

- **Meglerhus som publiserer åpen, strukturert annonse-JSON** (TG-grader, vedtektsklausuler, planlagte tiltak) på en stabil URL.
- **Finn (Schibsted) som tar inn strukturert tilstandsrapport-sammendrag** i annonse-siden sin JSON-LD eller Next.js-data-fetch.
- **En datautvekslingsstandard for salgsoppgave-felter**, publisert av Norges Eiendomsmeglerforbund eller en lignende part.
- **Kartverket åpner Grunnbok-tilgang via berettiget interesse for personlige AI-verktøy.**

Dette er et personlig verktøy med klar kontaktadresse for fjerning og en navngitt vedlikeholder. Hvis noe av det ovenfor virker løsbart fra deres side, ta gjerne kontakt via e-posten under.

## Polite-client-posisjon

Personlig verktøy, ikke kommersiell aggregator. Konservativ rate-limit, ærlig User-Agent, respekterer `Retry-After`, ingen omgåelse av tekniske tilgangskontroller. Per-portal helse-porter er aktive som standard.

## Miljøvariabler

| Variabel | Effekt |
|---|---|
| `PROSPEKT_HJEM=off` | Skru av Hjem |
| `PROSPEKT_HJEM=force` | Hopp over oppstarts-helsesjekk for Hjem |
| `PROSPEKT_FINN=off` | Skru av Finn |
| `PROSPEKT_FINN=force` | Hopp over oppstarts-helsesjekk for Finn |

## Token-økonomi

`score_listings.options.explain` er `false` som standard og dropper per-annonse-begrunnelser, bekymringer og evidence-strenger. `disagreements` er capped på 5 (konfigurerbart opp til 20). Funn ekkoes ikke ut av `score_listings`-svaret; bare `diligence_applied: [{listing_id, recorded_at}]` bekrefter at de ble brukt.

## Kjente begrensninger (v0.2)

- Cross-portal-deduplisering bruker koordinater + kommune + pris som matchnøkkel. Ulike enheter i samme bygg med priser innenfor ±2 % kan kollapse til én treff.
- Finn-søkeresultater inkluderer ikke postnr (kun på enkeltannonser); løses i v0.2.1 med `get_listing_details`.
- Kommune-tabellen dekker de 29 mest folkerike kommunene; resten faller p.t. tilbake til Hjem-only uten varsel.
- Finn fører ikke fritidsbolig (hytter) på `/realestate/homes/`-endepunktet; søk med `property_type=hytte` returnerer Hjem-only.
- TG3-kalibreringen i Risk-rådgiveren er fortsatt mild (planlagt strammere i v0.2.1).
- `oppussingsobjekt_tolerance` fra profilen brukes ikke av noen rådgiver enda (planlagt for v0.2.1).
- Lifestyle-rådgiveren får ikke skikkelig grep på Finn-søkeresultater fordi `features`-mappen ikke er populert i søkesvaret. Skill-en kompenserer ved å hente flere detaljer før scoring i v0.2.1.

## Bidra

PR-er er velkomne, særlig for adapter-utvidelser (Krogsveen, EiendomsMegler1, DNB Eiendom, Privatmegleren), kommune-kode-fyll, renoveringsmønstre, og kontrær-regler. Se `CONTRIBUTING.md` for arkitekturoversikt og fixturkrav.

## Forbehold

Ikke tilknyttet Hjem.no, Finn.no eller TASS.no. Kun offentlige annonsedata, hentet on-demand. Konservative rate-limits per prosess. Personlig AI-agent-bruk, ikke kommersiell aggregering.

## Kontakt for fjerning

Hvis du representerer en av portalene eller meglerhusene og vil snakke om dette prosjektet: send e-post til hekuran.ismajli@gmail.com.

## Lisens

MIT.
