# Change Log

All notable changes to the "sfdc-atlas" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [0.2.0] - 2026-12-04

### Fixed

- **`@tag` letto oltre la propria riga** — La regex di estrazione non si fermava a fine riga: con `// @tag billing` seguito dalla dichiarazione della classe, il tag diventava `billing\npublic with sharing class Foo { … }`. Ora il tag è limitato alla riga (`/@tag[ \t]+([^\r\n*]+)/g`) e viene sempre trimmato.
- **`@path` letto dentro le stringhe** — Una stringa come `String s = "@path Fake.Path";` veniva letta come annotazione e creava una cartella virtuale inesistente. Ora `@path` viene cercato solo nel testo dei commenti (`//`, `/* */`, `/** */`).
- **Percorsi SFDX hardcoded** — Scansione e watcher usavano `force-app/main/default/...`: un progetto con `packageDirectories` diverso da `force-app` (per esempio `src` o `unpackaged`) restava vuoto. Ora le cartelle di pacchetto si leggono da `sfdx-project.json` (voci `default: true`, altrimenti tutte quelle dichiarate) e si supporta sia `<pkg>/main/default/<sub>` sia `<pkg>/<sub>`.
- **Template literal nel parser** — `stripCommentsAndStrings` gestiva solo stringhe con apici singoli: il contenuto di una template literal veniva analizzato come codice e produceva relazioni fantasma. Ora le template literal (e le stringhe con doppi apici) vengono trattate come testo.
- **Multi-root** — Le viste e il diagramma leggevano solo `workspaceFolders[0]`: in un workspace multi-root i progetti nelle altre cartelle restavano invisibili. Ora scansione, watcher e viste raccolgono tutte le cartelle del workspace.
- **Classi omonime** — Il lookup per nome (`nodeByLabel`) sovrascriveva le entità con lo stesso nome: ora un nome può risolvere su più nodi e la relazione è creata solo verso i tipi compatibili (una classe Apex omonima di un componente LWC non viene più confusa).
- **Zoom non persistito** — `UmlLayoutState.zoom` non veniva mai letto né scritto e ogni riapertura del pannello ripartiva da 100%. Ora lo zoom viene salvato nel layout (debounce 250 ms) e ripristinato all'apertura.
- **Empty state fuorviante** — Con un filtro attivo che escludeva tutto, la lista risorse sembrava vuota senza spiegazione e la vista Virtual Folders mostrava "No Apex classes, triggers, or LWC components found". Ora compare "No resources match the current filter" e il segnaposto distingue progetto senza risorse da filtro attivo.

### Improved

- **Cache su `mtime`** — Ogni refresh rileggeva in modo sincrono tutti i file del progetto e `buildFullGraph` veniva ricostruito per intero a ogni "Add Related". Ora nodi, corpi senza commenti e grafo completo sono in cache e vengono riletti solo se il file cambia (`mtime`/dimensione).
- **Filtro lista risorse** — "Select All"/"Clear All" ora agiscono solo sulle righe visibili (rispettano ricerca e tag attivo) e le sezioni rimaste senza risultati vengono nascoste.
- **VSIX più leggero** — `.vscodeignore` non escludeva `out/test/**` né le dipendenze: nel pacchetto finivano i test compilati e tutto `@joint/core` (150 file, 5,55 MB). Ora entra solo `@joint/core/dist/joint.min.js`.
- **`npm test`** — Lo script `vscode-test` non aveva configurazione. Aggiunti `.vscode-test.mjs` e un progetto fixture minimo (`src/test/fixtures/sample-project`) su cui i test possono girare; aggiornati `@vscode/test-electron` 3.1.0 e `@vscode/test-cli` 0.0.15 (la 2.5.2 cercava `Contents/MacOS/Electron`, mentre VS Code 1.110+ spedisce `Contents/MacOS/Code`).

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
