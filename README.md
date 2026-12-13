# Snuslogg

En liten mobilapp for å trappe ned på snus – og til slutt slutte.

- **I dag:** ett trykk hver gang du tar en snus. Du ser dagens antall mot kvoten og hvor lenge det er siden sist.
- **Kjøp:** antall bokser, pris og hvor de ble kjøpt.
- **Ny måned:** første gang du åpner appen i en ny måned får du snittet per dag for forrige måned og et forslag til lavere dagskvote.
- **Nedtrappingsplan:** velg en dato du vil være snusfri, så senkes kvoten automatisk ett trinn hver uke eller måned fram til da.
- **Ventetid:** fordeler dagskvoten over timene du er våken og viser når neste snus tidligst bør tas. Tar du en før tiden, blir knappen rød og appen spør om du kan vente 10 minutter.
- **Soler:** hver gang du venter ut ventetiden før neste snus, får du en sol. De samles på forsiden og i statistikken. En hel dag der du ventet hver gang, eller var helt snusfri, blir en soldag.
- **Om appen:** forklarer tanken bak, at alt blir liggende lokalt, og lar deg dele lenken med andre.
- **Farger:** lyst og grønt så lenge du er innenfor kvoten, varmere når den er brukt opp, og mørkere jo lenger over du går. Gråere etter en uke med flere dager over, gyllen dagen etter at du endte godt under.
- **Spart-teller:** snus og kroner spart mot startnivået ditt (snittet de første 7 dagene, eller et tall du setter selv).
- **Statistikk:** snitt siste 7 og 30 dager, dager innenfor kvoten, lengste pause, når på døgnet, måned for måned og hva du har brukt hvor.

## Data

Alt lagres i `localStorage` i nettleseren på enheten. Ingenting sendes noe sted.
Ta en sikkerhetskopi under **Mer → Last ned kopi** innimellom – tømmes nettleserdata, er loggen borte.

## Kjøre lokalt

```
python -m http.server 5081 --bind 127.0.0.1
```

Åpne http://127.0.0.1:5081. Ingen bygging, ingen avhengigheter – bare HTML, CSS og JavaScript.

## På telefonen

Legg mappen ut på GitHub Pages, åpne adressen på telefonen og velg «Legg til på Hjem-skjerm».
Da åpner den som en vanlig app og virker uten nett.
