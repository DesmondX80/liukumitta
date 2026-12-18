# Liukumitta

Mittanauha puhelimella. Puhelinta liu'utetaan pöytää pitkin mitattavan välin yli, ja sovellus laskee pituuden kiihtyvyysanturista.

- **Android-sovellus (APK):** https://github.com/DesmondX80/liukumitta/releases/download/apk-latest/liukumitta.apk
- **Selainversio (PWA)**, toimii myös iPhonella: https://desmondx80.github.io/liukumitta/

## Android-sovellus

Lataa APK puhelimella yllä olevasta linkistä ja avaa se. Puhelin kysyy lupaa asentaa tuntemattomasta lähteestä.
GitHub Actions rakentaa uuden APK:n jokaisesta pushista mainiin (`.github/workflows/android.yml`) ja korvaa
`apk-latest`-releasen tiedoston. Uusi versio asentuu vanhan päälle, koska kaikki APK:t allekirjoitetaan repossa
olevalla debug-avaimella (`android/app/liukumitta-debug.keystore`, vain henkilökohtaiseen käyttöön).

Sovelluksessa anturia luetaan natiivisti (`AccelPlugin.java`) laitteen suurimmalla taajuudella, tyypillisesti
200–500 Hz. Selaimessa taajuus on noin 60 Hz. Sovellus käyttää kalibroimatonta kiihtyvyysanturia, jos laitteessa
on sellainen, jotta valmistajan oma suodatus ei sotke mittausta. Mittauksen tiedoissa näkyy anturin nimi ja taajuus.

Paikallinen rakennus: `npm ci && npm run apk` (vaatii Java 21:n ja Android SDK:n, `ANDROID_HOME`).
Kun web-koodia (`www/`) muutetaan, aja `npm run sync` tai `npm run apk` uudelleen.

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
- 400 Hz:n simulaatiossa (natiivi anturi) mediaani on noin 1,5 mm.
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
| `android/app/src/main/java/fi/desmondx80/liukumitta/AccelPlugin.java` | Natiivi anturiluku (Capacitor-plugin) |
| `test/measure.test.js` | Testit synteettisellä anturidatalla |

## Jatkokehitys

- [ ] Testaus oikealla puhelimella ja raakadatan tallennus (CSV), jotta algoritmia voi virittää oikealla datalla
- [x] Android-sovellus (Capacitor) ja natiivi anturiluku 200+ Hz:llä
- [ ] Puhelimen leveys automaattisesti laitemallin perusteella
- [ ] Gyroskoopin hyödyntäminen: kiertymän tunnistus ja hylkäys
- [ ] Pidempien matkojen mittaus useassa osassa (puhelin nostetaan ja liu'utetaan uudelleen)
