# Stackwise

Persönlicher Bitcoin-Ruhestandsplaner als Home-Assistant-Add-on: Rechner (DCA, FIRE, Buy-Borrow-Die, Entnahme, Haushalt) mit Power-Law-Kursmodellen, Stress-Test und Monte Carlo, Buchungsliste mit Steuerplaner, Soll-Ist-Vergleich, Indikatoren, Charts und Tools.

## Wo liegen meine Daten?

Alles, was du in Stackwise einträgst (Käufe, Wallets, Pläne), speichert das Add-on in seinem Datenordner auf deinem Home-Assistant-Rechner. Der Ordner ist Teil jeder Home-Assistant-Sicherung. Zusätzlich legt das Add-on einmal am Tag eine Sicherung des Datenstands an und behält die letzten 14 Tage. Die App öffnest du über die Seitenleiste – nur mit deinem Home-Assistant-Login.

Nach außen gehen nur Abfragen von Marktdaten (CoinGecko, Binance, blockchain.com, Coin Metrics, alternative.me), der Abruf öffentlicher Nachrichten-Feeds (Bitcoin Magazine, Cointelegraph, BTC-ECHO, Decrypt) und – nur wenn du einen KI-Anbieter einstellst – Marktzahlen und Schlagzeilen an diesen Anbieter.

## Notfallordner

Unter „Mein Vermögen → Notfallordner“ hältst du fest, wo deine Angehörigen im Ernstfall alles finden, und speicherst es als PDF. Im Datenstand und in den Tagessicherungen steht der Ordner nur verschlüsselt. Der Schlüssel liegt in einer eigenen Datei im selben Datenordner, deshalb fragt Stackwise nach keinem Passwort. Das hat Grenzen: Wer den ganzen Datenordner oder eine unverschlüsselte Home-Assistant-Sicherung hat, kann den Ordner lesen, ebenso jeder mit Zugang zu Stackwise in deinem Home Assistant. Auch die Datei aus „Meine Daten → Als Datei sichern“ enthält den Schlüssel, sonst wäre der Ordner auf einem neuen Gerät verloren. Das PDF ist nicht verschlüsselt. Trag deshalb nie Seed-Wörter, Passwörter oder PINs ein, sondern nur, wo sie liegen. Den Ort der Wörter kannst du auch erst auf dem Ausdruck von Hand ergänzen. Bewahre Ausdruck und PDF sicher auf und sag einer Vertrauensperson, wo sie sind.

## Was läuft im Hintergrund?

Solange das Add-on läuft, holt es alle paar Minuten den Bitcoin-Kurs und etwa alle sechs Stunden die Kurse deiner ETF (Yahoo Finance, abgefragt wird nur die ISIN, dazu der Bitcoin-Kurs in Euro, sobald du „Gesamtvermögen“ öffnest). Dabei trägt es fällige Sparplan-Käufe ein, merkt sich den Monatsstand deines Vermögens und aktualisiert die Sensoren in Home Assistant. Sind Kurse nicht erreichbar, versucht es das Add-on eine Stunde später erneut. Ein Sparplan mit Tag 1 bucht am ersten Werktag des Monats, andere Tage rücken am Wochenende und an bundesweiten Feiertagen auf den nächsten Werktag. War es länger aus, holt es fehlende Sparplan-Käufe beim nächsten Start nach.

## Einstellungen

| Option | Bedeutung |
|---|---|
| KI-Anbieter | `keiner` (Standard): Live-News zeigt Schlagzeilen und Zahlen ohne KI. `gemini` oder `groq`: kostenloses Kontingent mit eigenem Schlüssel. `anthropic`: Claude, kostenpflichtig. |
| API-Schlüssel | Schlüssel des gewählten Anbieters (Gemini: aistudio.google.com, Groq: console.groq.com, Anthropic: console.anthropic.com) |
| Modell | leer = Standardmodell des Anbieters |
| Kurs-Aktualisierung | Minuten zwischen zwei Abfragen des Live-Kurses |

## Daten aus dem Browser übernehmen

Hast du die App vorher im Browser oder als Claude-Artifact genutzt: dort „Meine Daten → Als Datei sichern“, dann im Add-on unter „Meine Daten → Wiederherstellen“ einlesen.

Rechenhilfe, keine Anlage-, Steuer- oder Rechtsberatung.
