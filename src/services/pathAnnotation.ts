import * as vscode from 'vscode';

/**
 * Gestisce la lettura e scrittura dell'annotazione @path
 * all'interno di un file Apex o LWC aperto.
 *
 * IMPORTANTE: aggiorna SOLO la riga @path all'interno del blocco JSDoc esistente,
 * preservando tutte le altre annotazioni (@tag, @description, ecc.).
 */

/**
 * Applica o aggiorna il blocco di commento @path in un documento aperto.
 *
 * Strategia:
 * 1. Se esiste già una riga "@path" in un blocco JSDoc, sostituisce SOLO quella riga.
 * 2. Se esiste un blocco JSDoc senza @path, inserisce la riga "@path" come prima riga del corpo.
 * 3. Se non esiste alcun blocco JSDoc, inserisce un nuovo blocco all'inizio del file.
 *
 * Se newPath è vuoto, rimuove la riga @path (o l'intero blocco se era l'unico contenuto).
 */
export async function applyOrUpdatePathAnnotation(
  doc: vscode.TextDocument,
  editor: vscode.TextEditor,
  newPath: string
): Promise<void> {
  const fullText = doc.getText();

  // Caso 1: esiste già una riga @path → sostituisci SOLO quella riga.
  // Accetta sia `* @path X` (JSDoc) sia `// @path X` (commento di riga),
  // così non si crea un blocco JSDoc duplicato.
  const existingPathLineRegex = /^([ \t]*(?:\*|\/\/)[ \t]*)@path[ \t]+[A-Za-z0-9_.\-]*[ \t]*$/m;
  const pathLineMatch = fullText.match(existingPathLineRegex);

  if (pathLineMatch) {
    const matchStart = pathLineMatch.index!;
    const matchEnd = matchStart + pathLineMatch[0].length;
    await editor.edit(editBuilder => {
      const start = doc.positionAt(matchStart);
      const end = doc.positionAt(matchEnd);
      if (newPath) {
        // Mantieni l'indentazione/prefisso originale (es. " * ")
        const prefix = pathLineMatch[1];
        editBuilder.replace(new vscode.Range(start, end), `${prefix}@path ${newPath}`);
      } else {
        // newPath vuoto: rimuovi la riga @path (incluso il newline finale)
        const endWithNewline = fullText[matchEnd] === '\n' ? matchEnd + 1 : matchEnd;
        editBuilder.delete(new vscode.Range(start, doc.positionAt(endWithNewline)));
      }
    });
    return;
  }

  // Caso 2: esiste un blocco JSDoc (/** ... */) ma senza @path → inserisci @path come prima riga
  if (newPath) {
    const jsdocBlockRegex = /\/\*\*([\s\S]*?)\*\//m;
    const blockMatch = fullText.match(jsdocBlockRegex);
    if (blockMatch) {
      // Trova la prima riga del corpo del blocco (dopo il /**) e inserisce @path prima di tutto
      const blockStart = blockMatch.index!;
      const openTagEnd = blockStart + 3; // lunghezza di "/**"
      // Determina l'indentazione: guarda la prima riga con " * " nel blocco
      const bodyIndent = blockMatch[1].match(/\n([ \t]*\*)/);
      const indent = bodyIndent ? bodyIndent[1] : ' *';
      const newLine = `\n${indent} @path ${newPath}`;
      await editor.edit(editBuilder => {
        editBuilder.insert(doc.positionAt(openTagEnd), newLine);
      });
      return;
    }

    // Caso 3: nessun blocco JSDoc → inserisci blocco completo all'inizio del file
    const newBlock = `/**\n * @path ${newPath}\n */\n\n`;
    await editor.edit(editBuilder => {
      editBuilder.insert(new vscode.Position(0, 0), newBlock);
    });
  }
}

/**
 * Variante che lavora su un file dato il path, usata dalla logica di drag&drop.
 * Se newPath è vuoto, rimuove l'annotazione @path dal file.
 */
export async function applyOrUpdatePathAnnotationOnFile(filePath: string, newPath: string): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(filePath);
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  await applyOrUpdatePathAnnotation(doc, editor, newPath);
  await doc.save();
}
