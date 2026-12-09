# Független QA újrafuttatás · 2026. december 9.

A teljes független böngészős csomag mind a 468 esete lefutott. **462 eset átment, 6 sikertelen, 0 kimaradt.** Mindhárom böngészőben a levélkézbesítési eset és a szűretlen tanári órarend automatikus akadálymentességi vizsgálata volt sikertelen. A külön levélpróba 3/3 eredménnyel igazolta a kézbesítést, miután a két friss tesztüzenet sorra kerülhetett. A szűretlen órarend vizsgálata nyitott.

## Tesztelt verzió és környezet

- Checkout és független tesztcsomag a `main` `fb49ad286952e36c8ef7ef6d1c461adfb85e5bf4` commitján. A `main` által rögzített alkalmazás-snapshot `070350e6e0be36a91f770b7ea2201429bb221a17`, Git tree `f91d9177e8b86955c1f78c121907c8593f9e1966`. A két commit között az alkalmazáskód, a migrációk és a függőségi lockfile egyeznek.
- A lockfile SHA-256 értéke `cae087f30d1dd8ee46c18325dc4520c8f37f7e16e2bee75e23f86f89345a1a02`. A smoke és a teljes futás tesztkörnyezet-lenyomata egyaránt `4de7422b2d6d4d1bf8e6c191e6db313fdb6b605bb780111581cdbb947cfc1cd8`.
- Elkülönített, loopbackre kötött helyi QA stack, `worker_1`, fiktív felhasználók és helyi levélfogadó. A korábban létrehozott fiktív QA-adatok megmaradtak. A fejlesztői konténerazonosítók és helyi környezeti fájlok lenyomatai egyeztek a futások előtt és után.

## Eredmények

| Futtatás                                      | Átment | Sikertelen | Kimaradt |
| --------------------------------------------- | -----: | ---------: | -------: |
| `npm run qa:test`                             |     19 |          0 |        0 |
| `npm run qa:smoke`                            |      6 |          0 |        0 |
| `npm run qa:browser`, Chromium                |    154 |          2 |        0 |
| `npm run qa:browser`, Firefox                 |    154 |          2 |        0 |
| `npm run qa:browser`, mobil Chrome-emuláció   |    154 |          2 |        0 |
| Célzott levéldiagnosztika, mindhárom böngésző |      3 |          0 |        0 |

A teljes futás 17 perc 10 másodpercig tartott. Böngészőnként 113 útvonalat és 328 elvárt hozzáférés-megtagadást ellenőriztem. A december 8-i futásban az előkészítés miatt kimaradt Chromium-útvonaltesztek ezúttal lefutottak és átmentek.

## A QA-36 javítások visszaellenőrzése

| Hiba     | Eset                               | Megfigyelés mindhárom böngészőben                                                                                                      |
| -------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| QA-36-01 | IQA-02-03                          | A megkezdett vagy lezárt feladat jelentkezési állapota és az elutasított műveletek ellenőrzése átment.                                 |
| QA-36-02 | IQA-02-06, üres indok              | Az indoklás nélküli kérelem benyújtható és elmentődik.                                                                                 |
| QA-36-03 | IQA-02-06, beküldött indok         | A döntésre jogosult jóváhagyó látja a mentett indokot.                                                                                 |
| QA-36-04 | IQA-02-07                          | A 47 órával korábbi kérelem sürgős jelölést kapott. A 49 órás kontrollnál a jelölés hiányzott.                                         |
| QA-36-05 | IQA-02-08, külön levéldiagnosztika | Az eredeti eset sikertelen. A célzott próbában az alkalmazás létrehozta és a kézbesítő elküldte mindkét új levelet.                    |
| QA-36-06 | IQA-03-03, IQA-03-04               | A törlés és anonimizálás eredményjelzése, tárolt eredménye és munkafüzetes visszatöltési ellenőrzése átment.                           |
| QA-36-07 | COMP-LIFE-30                       | A 719 órás archív rekord helyreállítható. A 721 órásnál a felület elrejti a műveletet, a szerver elutasítja, a rekord archivált marad. |

### IQA-02-08 — felhalmozódott helyi levélsor

A teljes csomagban mindhárom alkalommal létrejött a `sign_up_confirmed` és a `cancellation_decided` kézbesítési sor. A kézbesítő egy menet után mindkettőt `queued` állapotban hagyta, és a két tesztlevélből nulla érkezett a helyi levélfogadóba. Az eredeti teszt egyetlen, legfeljebb 50 soros kézbesítési menet után ellenőrzi a két új levél megérkezését.

A külön próbában böngészőnként 6 658, 6 612 és 6 566 régebbi, feldolgozható levél állt a két új előtt. Csak az adott próba két új sorának esedékességét hoztam előre az elkülönített QA-adatbázisban. Mindkét sor `sent` állapotba került, és mindkét levél megérkezett. Az eredeti tartalmi ellenőrzések is átmentek. A diagnosztikai eset külön tesztlenyomattal szerepel, a teljes futás eredeti sikertelen eredménye megmaradt.

### COMP-A11Y — szűretlen tanári órarend

A `/teacher/schedule` oldal betöltődött, az axe vizsgálata viszont mindhárom böngészőben meghaladta a 30 másodperces tesztkeretet. A szűretlen nézet akadálymentessége így nyitott. Az egy csoportra és egy hétre szűrt, adatokkal feltöltött kontrollnézet vizsgálata mindhárom böngészőben lefutott, súlyos vagy kritikus találat nélkül.

A futás helyi környezetre és mobil Chrome-emulációra terjedt ki. Valódi Safari-eszköz, hosztolt integráció és éles e-mail-kézbesítés kívül esett a futás hatókörén.

## Futásbizonyítékok

A teljes csomag budapesti idő szerint 07:07-kor indult és 07:24-kor fejeződött be. Az alábbi lenyomatokat a nyers Playwright-riportokból ellenőriztem. Mindhárom futásnál egyezett a futás előtt és után rögzített tesztkörnyezet-lenyomat.

| Futtatás                  | A nyers Playwright JSON SHA-256 lenyomata                          |
| ------------------------- | ------------------------------------------------------------------ |
| Smoke                     | `1de19ea64087c44fc9fda1cb0d249c46405aa9dc3e2067c0f2dfdf6392697cc1` |
| Teljes csomag             | `fada8eb58ffe64cd010e11ecece54d4771198c48b9dc6d3541508d83320f73a1` |
| Célzott levéldiagnosztika | `11a8e6ff4c2af5e8b263eca0e21fda24b26bb6b312009e48683117c7a97ac072` |

A levéldiagnosztikát az `npm run qa:browser -- --grep 'IQA-MAIL-QUEUE-DIAGNOSTIC'` paranccsal futtattam, ideiglenes esettel. A diagnosztikai tesztkörnyezet-lenyomat `b9ad44e517f87086d860481517a9f880c585b2901ca7e62155f120aa33ba0111`. A forrás és a nyers riportok a helyi QA-bizonyítékok között vannak.
