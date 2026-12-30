# Stackwise

**Persönlicher Bitcoin-Ruhestandsplaner als Home-Assistant-Add-on.**

Stackwise rechnet durch, wie weit dein Bitcoin trägt: beim Ansparen, beim Entnehmen, beim Beleihen und zusammen mit Rente und ETF. Die Kurs-Projektionen folgen einem Power-Law-Modell. Jeder Plan lässt sich gegen Crash-Szenarien und 10.000 simulierte Kursverläufe prüfen. Ein strenger Zufallstest rechnet auch damit, dass das Power Law nicht weiter gilt und ETFs einbrechen. Alles läuft lokal in deinem Home Assistant, deine Daten verlassen dein Netz nicht.

## Funktionen

### Planen
- **Sparplan-Rechner:** regelmäßiger Kauf (DCA) mit Startbestand, Einmalbetrag, Sparziel und Vergleich mit dem S&P 500
- **FIRE-Rechner:** benötigte Sparrate für einen Ruhestand zum Wunschtermin oder frühester möglicher Ausstieg, auf Wunsch mit gesetzlichen Renten, Krankenversicherung bis zur Rente, ETF-Depot und Mieteinnahmen; noch laufende Kredite zählen mit
- **Buy. Borrow. Die.:** von Krediten gegen Bitcoin leben, mit LTV-Verlauf, Margin-Call- und Liquidationskurs
- **Entnahmeplan:** wie lange der Bestand reicht, mit vereinfachter Steuer für DE, AT, CH und USA
- **Haushaltsplan:** Bitcoin, ETF, Rente, Miete und Partner in einem Plan; Depot, ETF-Sparrate, Miete und noch laufende Kredite kommen aus dem Gesamtvermögen; „Hält der Plan?“ zeigt ihn mit allen Kursmodellen, festen Bitcoin-Renditen und ohne Bitcoin nebeneinander und nennt die nötige Bitcoin-Rendite, gleichmäßig und mit Schwankungen; auf Wunsch mit Höchstanteil für Bitcoin, der ab dem Ruhestand oder schrittweise in ETFs umgeschichtet wird, und weniger Ausgaben in knappen Jahren oder dynamischer Entnahme mit Mindestbetrag, samt Vergleich mit festen Ausgaben; Nebenverdienst in den ersten Ruhestandsjahren; Tabelle, wie sicher das Geld je nach Ruhestandsalter und Bedarf reicht; auf Wunsch Verkauf der eigenen Immobilie mit anschließender Miete, im Vergleich zum Behalten
- **Sparplan nach Bewertung:** Rückblick seit 2013, ob es sich gelohnt hätte, unter dem Fair Value mehr und darüber weniger zu kaufen
- **Passenden Rechner finden:** führt mit wenigen Fragen zum passenden Rechner

Kursmodell, Inflation, ETF-Rendite, Steuern, Geburtsjahr, Planungsalter und Bedarf sind auf Wunsch gemeinsame Annahmen für alle Rechner, festgelegt unter „Meine Daten“. Die ETF-Steuer ergibt sich aus Steuersatz und Teilfreistellung. Rechnet ein Rechner oder ein geöffneter Plan mit anderen Werten, steht das beim Ergebnis. Jeder Rechner bietet vier Kursmodelle (4-Jahres-Zyklus, Median, unteres Band, eigene Rendite), auf Wunsch ab dem heutigen Kurs gerechnet, eigene Kursannahmen, Lebensereignisse, einen Stress-Test mit festen und eigenen Crash-Szenarien, Monte Carlo mit 10.000 Verläufen, „Was wäre wenn“ mit einstellbarer Rendite und Schwankung, den Vergleich von bis zu vier Varianten und einen Bericht zum Drucken.

### Mein Vermögen
- **Gesamtvermögen:** Konten mit Zinsen, Depot (mit Kursabruf per ISIN, Käufen und Sparplan), Immobilien und Kredite mit Tilgung, Zinsbindung und Sondertilgung neben deinem Bitcoin, Nettovermögen mit Verlauf (auch Bitcoin und ETFs einzeln) und Ausblick auf 5, 10 oder 20 Jahre mit vier Annahmen zum Bitcoin-Kurs und Ziel, Rendite je Anlagegruppe (TWROR, IZF, Inflation, Realrendite) und Bitcoin-Anteil mit Ziel
- **Mein Plan:** monatliche Aufteilung auf Töpfe mit Budget, Zielen, Aufgaben und Notizen, dazu für jeden Monat der Vergleich mit den tatsächlichen Einzahlungen
- **Bitcoin-Käufe:** Buchungsliste mit Wallets, Umbuchungen, Kontostand-Abgleich und Herkunftsnachweis. CSV-Import für Bitvavo, Bitpanda, Kraken, Coinbase, Relai, Pocket, CoinTracking, Blockpit und Koinly.
- **Steuerplaner:** FIFO je Wallet, Haltefrist, Freigrenze, Verlustrücktrag und Verlustvortrag über die Jahre, Erträge aus Staking/Zinsen/Mining (256-€-Freigrenze), Steuerjahr, Verkauf durchspielen und Steuer-Anhang als CSV
- **ETF-Steuer:** Vorabpauschale, Teilfreistellung, Ausschüttungen und Sparerpauschbetrag (auch gemeinsam), Steuer je Jahr, Verkauf durchspielen und Pauschbetrag durch Verkaufen und Neukaufen ausnutzen
- **Notfallordner:** Kontakte, Dokumente, Verträge und wo Konten, Depots und Wallets zu finden sind, verschlüsselt gespeichert, als PDF für Angehörige; ohne Seed-Wörter, Passwörter und PINs
- **Soll-Ist-Vergleich:** vergleicht deinen gespeicherten Plan (DCA, FIRE, Haushalt, Entnahme, Buy-Borrow-Die) mit dem tatsächlichen Bestand und zeigt, was die Abweichung für dein Ziel bedeutet

### Home Assistant
- **Sensoren:** Kurs, Fair Value, Kurs zum Fair Value, Zyklusphase, Marktlage, Gebühren, Blockhöhe, Halving-Countdown, Nettovermögen, Bitcoin-Anteil sowie Bestand, Wert, Einstand, unrealisierter Gewinn, steuerfreie Bitcoin und der nächste Steuerfrei-Termin als Entitäten `sensor.stackwise_*` für Dashboards und eigene Automationen. Übersicht unter „Meine Daten“.

### Analyse und Werkzeuge
- Kurschart mit Power-Law-Korridor, gleitenden Durchschnitten (auch 50 Tage und Pi Cycle Top), Hochs und Tiefs, Abstand vom Hoch, Halvings, Ereignissen, deinem Einstand und deinen Käufen; Zoom durch Aufziehen, Rechtsklick-Menü, Messfunktion und im Add-on 1-Tages- und 1-Wochen-Ansicht sowie „Frag den Chart“
- Power-Law-Seite mit Zonen, Zeitreise, Fächerdiagramm und Zielkurs-Wahrscheinlichkeit
- Markt-Indikatoren (200-Wochen- und 200-Tage-Schnitt, MVRV, Fear & Greed, RSI, Miner) mit Gesamtsignal und Rückblick
- Altersvorsorge-Vergleich (ETF, Gold, Immobilie, bAV, Rürup, Altersvorsorgedepot, Säule 3a, 401(k) u. a.)
- Netzwerk: Gebühren mit Kosten je Überweisung, Blockhöhe, Mempool, Difficulty und Halving-Countdown
- Bitcoin im Vergleich zum Weltvermögen
- Kursrechner, Break-even, Sats-Rechner
- Live-News mit Bitcoin-Schlagzeilen aus offenen Feeds (ohne Schlüssel) und optionaler KI über Gemini, Groq (beide mit Gratis-Kontingent) oder Claude: Live-Analyse mit Lage, Kurschart mit Ereignissen (Zoom durch Aufziehen, Vorschau mit Bild), Kräfteverhältnis, Zeitleiste, „Frag den Chart“ und einem Archiv mit einer Chronik der großen Ereignisse seit 2020 (Filter nach Jahr, Thema und Einfluss, Suche)

## Installation

1. Home Assistant → **Einstellungen → Add-ons → Add-on-Store** → ⋮ oben rechts → **Repositories**
2. `https://github.com/Jan2412/stackwise` eintragen → **Hinzufügen**
3. Im Store **Stackwise** öffnen → **Installieren**
4. Optional im Reiter **Konfiguration**: KI-Anbieter und Schlüssel für die Einordnung unter Live-News
5. **Starten** und **In Seitenleiste anzeigen** einschalten

Updates erscheinen in Home Assistant wie bei jedem anderen Add-on.

## Daten und Datenschutz

- Käufe, Wallets und Pläne liegen im Datenordner des Add-ons und sind Teil jeder Home-Assistant-Sicherung.
- Zusätzlich legt das Add-on einmal am Tag eine Sicherung des Datenstands an (`backups/` im Datenordner, die letzten 14 Tage).
- Zugriff nur über die Home-Assistant-Anmeldung (Ingress), keine offenen Ports.
- Nach außen gehen nur Abfragen öffentlicher Marktdaten (CoinGecko, Binance, blockchain.com, Coin Metrics, alternative.me, mempool.space, blockstream.info), für ETF-Kurse die eingetragene ISIN oder das Kürzel und für frühere Euro-Kurse BTC-EUR an Yahoo Finance, der Abruf öffentlicher Nachrichten-Feeds und, nur wenn ein KI-Anbieter eingestellt ist, Marktzahlen und Schlagzeilen an diesen Anbieter.
- Schriften und Diagramm-Bibliothek liegen im Add-on, der Browser lädt dafür nichts aus dem Internet.
- Dieses Repository enthält nur Programmcode, keine Nutzerdaten.

## Technik

- Oberfläche: statische Web-App ohne Build-Schritt (klassisches JavaScript, Chart.js)
- Dienst: Python-Standardbibliothek (Auslieferung der App, Speicherung, Marktdaten)
- Architekturen: amd64, aarch64
- Tests: `node stackwise/tests/test_calc.js` (Rechenkerne, Steuerlogik), `node stackwise/tests/test_store.js` (Speicher und Sicherungsdatei der App) und `python3 stackwise/tests/test_server.py` (Dienst), alle ohne Netz. Sie laufen automatisch auf GitHub: in jedem Pull Request und auf `main` vor jeder Freigabe.

### Neue Version veröffentlichen

1. `VERSION` in `stackwise/server/stackwise.py` erhöhen und einen Eintrag oben im `stackwise/CHANGELOG.md` ergänzen. `version` und `image` in `stackwise/config.yaml` nicht von Hand ändern.
2. Nach dem Zusammenführen in `main` baut und testet der Ablauf „Paket“ `ghcr.io/jan2412/stackwise` für amd64 und aarch64, veröffentlicht es und ruft es ohne Anmeldung ab.
3. Erst danach trägt der Ablauf die Version in `config.yaml` ein, und Home Assistant bietet das Update an. Schlägt vorher etwas fehl, bleibt die bisherige Version stehen. Der Lauf lässt sich unter „Actions“ wiederholen.

Alte Pakete nicht löschen: Home Assistant lädt sie beim Wiederherstellen einer Sicherung.

## Hinweis

Stackwise ist eine Rechenhilfe für private Zwecke. Projektionen sind keine Prognosen. Stackwise bietet keine Anlage-, Steuer- oder Rechtsberatung.

Chart.js steht unter der MIT-Lizenz (siehe `stackwise/app/vendor/chart.js-LICENSE.md`).
