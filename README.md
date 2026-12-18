# Liukumitta

Mittanauha puhelimella. Puhelinta liu'utetaan pöytää pitkin mitattavan välin yli, ja sovellus laskee pituuden kiihtyvyysanturista.

Selainsovellus (PWA), joka toimii Androidilla (Chrome) ja iPhonella (Safari) ilman asennusta.
Julkaistaan GitHub Pagesiin: https://desmondx80.github.io/liukumitta/

## Käyttö

1. Laita puhelin näyttö ylöspäin tasaiselle pinnalle.
2. Aseta puhelimen **oikea reuna** mitattavan välin **vasempaan päähän**.
3. Pidä paikallaan, kunnes näkyy vihreä **Liu'uta →**.
4. Liu'uta puhelinta suoraan oikealle yhdellä vedolla, kunnes sen **vasen reuna** on välin **oikeassa päässä**.
5. Pidä taas hetki paikallaan. Mitta tulee näkyviin.

Ensimmäisellä kerralla anna asetuksissa (⚙︎) puhelimen leveys millimetreinä ja kalibroi:
mittaa tunnettu pituus (esim. viivaimen 30 cm), paina **Kalibroi tällä mittauksella** ja syötä oikea pituus.

## Miten se toimii

```
puhelimen siirtymä = pituus + puhelimen leveys
pituus             = siirtymä − leveys
```

Siirtymä saadaan integroimalla x-akselin kiihtyvyys kahdesti (`www/measure.js`).
Pelkkä integrointi ajautuu nopeasti, joten driftiä korjataan kahdella tavalla:

- **Bias**: anturin nollataso mitataan levosta ennen liikettä ja sen jälkeen, ja tasoa interpoloidaan liikkeen yli.
- **Nollanopeuskorjaus (ZUPT)**: puhelin on lopussa paikallaan, joten jäljelle jäävä nopeus on virhettä.
  Se poistetaan lineaarisesti koko liikkeen ajalta.

Tunnistin (`Detector`) on tilakone: *waiting → ready → moving → ready*.
Liike alkaa, kun kiihtyvyys poikkeaa lepotasosta, ja päättyy, kun puhelin on ollut taas levossa 0,35 s.

Kuvaajassa keltainen viiva on kiihtyvyys ja vihreä nopeus. Hyvässä mittauksessa nopeus nousee
ja laskee yhtenä kumpareena takaisin nollaan.

### Tarkkuus

- Simuloidulla datalla (60 Hz, kohina ja bias-drifti) virheen mediaani on noin 3 mm (`npm test`).
- Oikealla puhelimella tarkkuus jää heikommaksi. Virhettä aiheuttavat kitkan nykiminen, kallistus,
  anturin sisäinen suodatus ja selaimen matala näytteistystaajuus (Android Chrome tyypillisesti 60 Hz).
- Parhaat tulokset saa liu'uttamalla nopeasti ja suoraan, esimerkiksi viivainta tai seinää vasten.

## Kehitys

```sh
npm test        # algoritmin testit (Node 22, ei riippuvuuksia)
npm run serve   # paikallinen palvelin portissa 8080
```

Liikeanturi toimii vain HTTPS-sivulla (tai localhostissa), joten puhelimella testataan GitHub Pages -osoitteesta.

Rakenne:

| Tiedosto | Sisältö |
|---|---|
| `www/measure.js` | Mittauslogiikka: tunnistin, integrointi, kalibrointi. Ei selainriippuvuuksia. |
| `www/app.js` | Käyttöliittymä, anturin luku, asetukset |
| `test/measure.test.js` | Testit synteettisellä anturidatalla |

## Jatkokehitys

- [ ] Testaus oikealla puhelimella ja raakadatan tallennus (CSV), jotta algoritmia voi virittää oikealla datalla
- [ ] Android-sovellus (Capacitor) ja natiivi anturiluku 200+ Hz:llä, kuten voicecamissa
- [ ] Puhelimen leveys automaattisesti laitemallin perusteella
- [ ] Gyroskoopin hyödyntäminen: kiertymän tunnistus ja hylkäys
- [ ] Pidempien matkojen mittaus useassa osassa (puhelin nostetaan ja liu'utetaan uudelleen)
