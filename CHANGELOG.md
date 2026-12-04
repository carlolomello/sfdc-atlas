# Change Log

All notable changes to the "sfdc-atlas" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [0.1.4] - 2026-12-04

### Added

- **Focus Virtual UML** — Nuovo comando `Focus Virtual UML` che riporta il focus sul diagramma UML da qualsiasi punto del workspace: se il pannello è aperto lo porta in primo piano mantenendo i nodi disposti, altrimenti rivela la view `Virtual UML` della barra laterale. È raggiungibile dal Command Palette ed è un'icona nell'header di `Virtual Folders` e `Virtual Tags`.

## [0.1.3] - 2026-12-03

### Fixed

- **Virtual UML vuoto** — Il diagramma non mostrava più alcun nodo: dalla ristrutturazione grafica (0.1.1) le celle vengono create con la classe base `joint.dia.Element`, che non ha un `type` stringa, quindi JointJS le rifiuta con `dia.Graph: cell type must be a string` e il canvas resta vuoto mentre la toolbar e la lista risorse funzionano. Ora i nodi usano una forma registrata (`sfdc.Node`) con `type` valido.
- **Errore su un singolo nodo** — Un `graph.addCell` fallito interrompeva il ciclo e bloccava anche i nodi successivi: ora l'errore viene loggato per il singolo nodo e il rendering prosegue.

## [0.1.2] - 2026-12-01

### Fixed

- **Drag & drop dei componenti LWC** — Il controller accettava solo file `.cls` e `.trigger`, quindi trascinare un componente LWC (o uno dei suoi file) non produceva alcun payload e il drop era un no-op. Ora un componente è trascinabile sia come cartella sia da qualsiasi suo file: l'annotazione `@path` viene riscritta nel controller del componente (`<nome>.js` / `<nome>.ts`), che è il file da cui la vista la legge.
- **Deduplica dei file per componente** — Trascinando più file dello stesso componente (controller + template + css) l'annotazione veniva scritta più volte; ora i file vengono ricondotti al controller e deduplicati prima del drop.

## [0.1.1] - 2026-12-01

### Fixed

- **Drag & drop delle classi tra cartelle virtuali** — Il controller dichiarava solo un MIME proprietario (`application/vnd.sfdcVirtualFolders.apexClass`), ma VS Code consegna i drop interni a una tree view sotto `application/vnd.code.tree.<viewId minuscolo>`. Ora `dragMimeTypes`/`dropMimeTypes` includono il MIME interno dell'albero (`application/vnd.code.tree.sfdcvirtualapexfolders`), quindi il trascinamento di classi e trigger viene accettato e consegnato a `handleDrop`.
- **Lettura del payload di drop** — I path vengono letti dal MIME proprietario e, in fallback, dagli item esposti da VS Code in `DataTransferItem.value`; un payload non riconosciuto (per esempio il JSON interno `{ id, itemHandles }`) viene ignorato invece di far fallire l'operazione con `JSON.parse`.
- **Selezione multipla** — La vista Virtual Folders ora usa `canSelectMany: true`, così è possibile trascinare più classi in una volta (il codice di drop iterava già su una lista di file).
- **Drop su cartella segnaposto** — Il drop sull'item "No Apex classes, triggers, or LWC components found" non viene più interpretato come drop sulla root (che avrebbe rimosso `@path`): ora è un no-op.

## [0.1.0] - 2026-10-31

### Fixed

- **Bug critico** — `applyOrUpdatePathAnnotation` ora sostituisce **solo la riga `@path`** dentro il blocco JSDoc esistente, preservando tutte le altre annotazioni (`@tag`, `@description`, ecc.). In precedenza l'intero blocco veniva rimpiazzato con un blocco che conteneva solo `@path`, cancellando tutti gli altri tag.
- **Bug drag & drop alla root** — Trascinare un file sulla root (nessuna cartella target) rimuoveva correttamente l'annotazione `@path` invece di scrivere `@path ` (valore vuoto) che rendeva il file in stato inconsistente.
- **Theme listener** — Il listener `onDidChangeActiveColorTheme` viene ora registrato in `context.subscriptions` e rimosso correttamente alla disattivazione dell'estensione, eliminando l'accumulo di listener orfani.
- **Watcher file → pannello UML** — Le modifiche ai file Apex, trigger e LWC ora aggiornano automaticamente anche il pannello UML (in precedenza solo Virtual Folders e Virtual Tags venivano aggiornati).
- **Filtro tag** — Il filtro nella vista Virtual Tags ora usa **corrispondenza substring** (es. "bill" trova "billing") invece della corrispondenza esatta.
- **Dispose EventEmitter** — `VirtualFoldersProvider` e `TagViewProvider` ora effettuano correttamente il dispose dell'EventEmitter interno.
- **Minimap viewport** — La minimap usa `graph.getBBox()` per il bounding box reale dei nodi invece di `paper.getArea()` (dimensione viewport), rispecchiando correttamente tutti i nodi anche fuori schermo.

### Changed / Improved (UML Diagram)

- **Nodi UML ristrutturati** — I nodi usano ora markup SVG strutturato con header colorato separato dal body: il titolo è in grassetto e centrato nell'header, le righe di campi e metodi sono in monospace nel body. Ogni tipo di entità (Class, Abstract, Interface, Trigger, LWC) ha una palette di colori distinta per header/body/separatore.
- **Stereotipi UML** — I nodi mostrano ora il tag «abstract», «interface», «trigger», «lwc» nell'header, migliorando la leggibilità anche per chi non distingue i colori.
- **Separatore SVG** — Il separatore tra campi e metodi è ora una linea SVG `<line>` precisa al pixel, non più caratteri Unicode `─` ripetuti che potevano non allinearsi con il bordo del nodo.
- **Tooltip al mouseover** — Hovering su un nodo per 500ms mostra un tooltip con: nome entità, tipo, numero di metodi, numero di proprietà e percorso file.
- **Export SVG** — Nuovo pulsante "↓ SVG" nel toolbar per esportare il diagramma corrente come file `.svg` tramite `paper.toSVG()`.
- **Zoom proporzionale da trackpad** — Lo scroll wheel usa ora `deltaY` proporzionale con fattore esponenziale e zoom centrato sul cursore, eliminando i salti scattosi su trackpad ad alta frequenza.
- **Kebab menu opzioni vista** — Le opzioni di visualizzazione (Modifiers / Methods / Properties) sono ora disponibili anche tramite un menu `⋮` overflow per pannelli stretti dove le chip non hanno spazio.
- **Palette dark mode migliorata** — I colori delle palette `dark` sono stati rivisitati con header e body distinti, migliore contrasto e colori di separatore coerenti con il tema.

## [0.0.1] - 2026-10-16

Prima release pubblica.

### Added

- **Virtual Folders** — Vista ad albero che organizza classi Apex, trigger e componenti LWC in cartelle virtuali basate sull'annotazione `@path`
  - Drag & drop con aggiornamento automatico dell'annotazione `@path`
  - Filtro per tipo (All / Apex / Trigger / LWC)
  - Auto-reveal del file attivo nell'albero
- **Virtual Tags** — Vista ad albero per raggruppare i file per tag (`@tag`), con filtro multi-tag case-insensitive
- **UML Diagram** — Pannello interattivo (JointJS) per visualizzare le relazioni tra classi Apex, trigger e componenti LWC
  - Ereditarietà, implementazioni, dipendenze e referenze con frecce in stile UML
  - Selezione per sezioni (Apex Classes, Triggers, LWC) e pulsante "Find Related"
  - Auto-layout a griglia e persistenza delle posizioni in `.sfdc-uml-layout.json`
  - Interfaccia e colori sincronizzati con il tema chiaro/scuro di VS Code
- **Contenitore dedicato nella Activity Bar** con icona (cartella + stella bussola)
- **Menu contestuale Salesforce** su ogni file delle viste (Deploy, Retrieve, Diff, Delete, Open to the Side), rilevati automaticamente a runtime
- **Comando "Set Virtual Path"** (`⌘+⌥+V` su macOS) per impostare o modificare il `@path` della classe corrente
- Icona dell'estensione per la lista estensioni di VS Code

### Removed

- Rimossi i comandi "On/Off" delle viste: Virtual Folders, Virtual Tags e Virtual UML sono sempre attive (le viste si possono comunque nascondere dalla UI di VS Code)

### Fixed

- Rilevamento delle relazioni: supporto a generics (`List<T>`, `Set<T>`, `Map<K, V>`), proprietà `{ get; set; }`, `new` e invocazioni nei trigger
- Parsing dei parametri dei metodi Apex (sintassi `Type name`)
- "Add Related" non cancella più le posizioni dei nodi già disposti
- Testo nei riquadri UML misurato al pixel (Canvas 2D): niente overflow, larghezze e altezze dinamiche, auto-layout anti-sovrapposizione
- Tokenizer a passaggio singolo per commenti/stringhe (niente falsi match con URL o apostrofi nei commenti)
- Regex di analisi del body ristrette a tipi/metodi PascalCase (niente falsi positivi su `this.metodo()` o variabili locali)
- Rimossi i pulsanti Export PNG/SVG non funzionanti dalla toolbar UML (export rimandato a versioni future)

### Notes

- Estensione rinominata da **SFDC Virtual Folders** a **SFDC Atlas**
- Nessuna dipendenza da API Salesforce: tutto funziona via file system locale su progetti SFDX.
