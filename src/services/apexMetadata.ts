import * as fs from 'fs';
import * as path from 'path';

export interface ApexClassInfo {
  filePath: string;
  pathAnnotation: string | null;
  tags: string[];
}

export interface LwcComponentInfo {
  folderPath: string;
  name: string;
  controllerPath: string;
  otherFiles: string[];
  pathAnnotation: string | null;
  tags: string[];
}

/** Cartella di pacchetto usata quando `sfdx-project.json` non dichiara nulla. */
const DEFAULT_PACKAGE_DIRECTORY = 'force-app';

/**
 * Cartelle di pacchetto dichiarate in `sfdx-project.json`.
 *
 * Usa le voci con `default: true` quando esistono, altrimenti tutte quelle
 * dichiarate: un progetto con default diverso da `force-app` (per esempio `src`
 * o `unpackaged`) viene così letto senza percorsi hardcoded.
 */
export function readPackageDirectories(workspaceRoot: string): string[] {
  const configPath = path.join(workspaceRoot, 'sfdx-project.json');

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const packageDirectories = (parsed as { packageDirectories?: unknown }).packageDirectories;
    const declared = Array.isArray(packageDirectories) ? packageDirectories : [];

    const entries = declared
      .filter((entry): entry is { path: string; default?: unknown } =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { path?: unknown }).path === 'string' &&
        ((entry as { path: string }).path.trim().length > 0)
      )
      .map(entry => ({ path: entry.path.trim(), isDefault: entry.default === true }));

    if (entries.length === 0) {
      return [DEFAULT_PACKAGE_DIRECTORY];
    }

    const defaults = entries.filter(entry => entry.isDefault);
    const selected = defaults.length > 0 ? defaults : entries;

    return [...new Set(selected.map(entry => entry.path))];
  } catch {
    return [DEFAULT_PACKAGE_DIRECTORY];
  }
}

/**
 * Cartella sorgente di una sottocartella: `<pkg>/main/default/<sub>` oppure
 * `<pkg>/<sub>` quando `packageDirectory` punta già a `main/default`.
 */
function resolveSourceDir(workspaceRoot: string, packageDirectory: string, sub: string): string | undefined {
  const base = path.join(workspaceRoot, packageDirectory);
  const candidates = [path.join(base, 'main', 'default', sub), path.join(base, sub)];

  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) {
        return candidate;
      }
    } catch {
      // candidato assente
    }
  }

  return undefined;
}

function listSourceFiles(workspaceRoots: readonly string[], sub: string, extension: string): string[] {
  const files: string[] = [];

  for (const workspaceRoot of workspaceRoots) {
    if (!workspaceRoot || !fs.existsSync(path.join(workspaceRoot, 'sfdx-project.json'))) {
      continue;
    }

    for (const packageDirectory of readPackageDirectories(workspaceRoot)) {
      const dir = resolveSourceDir(workspaceRoot, packageDirectory, sub);
      if (!dir) {
        continue;
      }

      try {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isFile() && entry.name.endsWith(extension)) {
            files.push(path.join(dir, entry.name));
          }
        }
      } catch {
        // cartella non leggibile
      }
    }
  }

  return files;
}

export function findApexClasses(workspaceRoots: readonly string[]): string[] {
  return listSourceFiles(workspaceRoots, 'classes', '.cls');
}

export function findApexTriggers(workspaceRoots: readonly string[]): string[] {
  return listSourceFiles(workspaceRoots, 'triggers', '.trigger');
}

export function findLwcComponents(workspaceRoots: readonly string[]): LwcComponentInfo[] {
  const components: LwcComponentInfo[] = [];

  for (const workspaceRoot of workspaceRoots) {
    if (!workspaceRoot) {
      continue;
    }

    for (const packageDirectory of readPackageDirectories(workspaceRoot)) {
      const lwcRoot = resolveSourceDir(workspaceRoot, packageDirectory, 'lwc');
      if (!lwcRoot) {
        continue;
      }

      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(lwcRoot, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const dirent of entries) {
        if (!dirent.isDirectory()) {
          continue;
        }

        const compName = dirent.name;
        const compFolder = path.join(lwcRoot, compName);

        let rootFiles: string[];
        try {
          rootFiles = fs.readdirSync(compFolder);
        } catch {
          continue;
        }

        const controllerCandidates = rootFiles.filter(f => f === `${compName}.js` || f === `${compName}.ts`);
        if (controllerCandidates.length === 0) {
          continue;
        }

        const controllerFile = controllerCandidates[0];
        const controllerPath = path.join(compFolder, controllerFile);

        const { pathAnnotation, tags } = readAnnotationInfo(controllerPath);

        const allFiles: string[] = [];
        const walk = (dir: string) => {
          const dirEntries = fs.readdirSync(dir, { withFileTypes: true });
          for (const e of dirEntries) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) {
              walk(full);
            } else {
              allFiles.push(full);
            }
          }
        };
        walk(compFolder);

        const otherFiles = allFiles.filter(f => path.normalize(f) !== path.normalize(controllerPath));

        components.push({
          folderPath: compFolder,
          name: compName,
          controllerPath,
          otherFiles,
          pathAnnotation,
          tags
        });
      }
    }
  }

  return components;
}

/**
 * Restituisce il controller (`<nome>.js` / `<nome>.ts`) di una cartella componente LWC.
 * Le annotazioni `@path` / `@tag` di un componente vivono lì, non nei file di supporto
 * (template, css, meta).
 */
export function findLwcControllerPath(componentFolderPath: string): string | null {
  const folder = path.normalize(componentFolderPath);
  const componentName = path.basename(folder);

  for (const extension of ['.js', '.ts']) {
    const candidate = path.join(folder, `${componentName}${extension}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Dato un file dell'albero virtuale, restituisce il file che contiene l'annotazione `@path`:
 * - `.cls` e `.trigger` la contengono direttamente;
 * - qualsiasi file di un componente LWC viene ricondotto al controller del componente.
 *
 * Restituisce `null` per i percorsi non annotabili (fuori da un componente LWC, oppure
 * componente senza controller).
 */
export function findAnnotationTargetFile(filePath: string): string | null {
  const normalized = path.normalize(filePath);

  if (normalized.endsWith('.cls') || normalized.endsWith('.trigger')) {
    return normalized;
  }

  const segments = normalized.split(path.sep);
  const lwcIndex = segments.lastIndexOf('lwc');

  // Servono almeno lwc/<componente>/<file>: il componente da solo non identifica un file.
  if (lwcIndex < 0 || segments.length < lwcIndex + 3) {
    return null;
  }

  const componentFolder = segments.slice(0, lwcIndex + 2).join(path.sep);
  return findLwcControllerPath(componentFolder);
}

/**
 * Testo dei soli commenti: codice e stringhe (incluse le template literal)
 * vengono sostituiti da spazi, mantenendo righe e lunghezze.
 */
function extractCommentText(text: string): string {
  let result = '';
  let i = 0;
  const n = text.length;

  while (i < n) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '/' && next === '/') {
      while (i < n && text[i] !== '\n') {
        result += text[i];
        i++;
      }
    } else if (c === '/' && next === '*') {
      result += '  ';
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        result += text[i] === '\n' ? '\n' : text[i];
        i++;
      }
      if (i < n) {
        result += '  ';
        i += 2;
      }
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      result += ' ';
      i++;
      while (i < n) {
        if (text[i] === '\\') {
          result += '  ';
          i += 2;
        } else if (text[i] === quote) {
          result += ' ';
          i++;
          break;
        } else {
          result += text[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
    } else {
      result += c === '\n' ? '\n' : ' ';
      i++;
    }
  }

  return result;
}

/**
 * Legge `@path` solo dentro i commenti: prima una stringa come
 * `String s = "@path Fake.Path";` veniva letta come annotazione.
 */
export function extractPathAnnotationFromText(text: string): string | null {
  const commentText = extractCommentText(text);
  const regex = /@path\s+([A-Za-z0-9_.]+)/;
  const match = commentText.match(regex);
  return match ? match[1] : null;
}

/**
 * Legge `@tag` solo dalla propria riga: prima la regex mangiava anche le righe
 * successive (`@tag billing` + dichiarazione della classe diventava un solo tag).
 */
export function extractTagsFromText(text: string): string[] {
  const regex = /@tag[ \t]+([^\r\n*]+)/g;
  const tags: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const raw = match[1];
    raw
      .split(',')
      .map(s => s.trim())
      .filter(s => s.length > 0)
      .forEach(t => tags.push(t));
  }

  return tags;
}

interface AnnotationCacheEntry {
  mtimeMs: number;
  size: number;
  pathAnnotation: string | null;
  tags: string[];
}

const annotationCache = new Map<string, AnnotationCacheEntry>();

/**
 * Annotazioni di un file con cache su `mtime`/dimensione: ogni refresh
 * rileggeva synchronous tutti i file del progetto.
 */
export function readAnnotationInfo(filePath: string): { pathAnnotation: string | null; tags: string[] } {
  const normalized = path.normalize(filePath);

  let stat: fs.Stats;
  try {
    stat = fs.statSync(normalized);
  } catch {
    return { pathAnnotation: null, tags: [] };
  }

  const cached = annotationCache.get(normalized);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return { pathAnnotation: cached.pathAnnotation, tags: cached.tags };
  }

  let content: string;
  try {
    content = fs.readFileSync(normalized, 'utf8');
  } catch {
    return { pathAnnotation: null, tags: [] };
  }

  const info = {
    pathAnnotation: extractPathAnnotationFromText(content),
    tags: extractTagsFromText(content)
  };

  annotationCache.set(normalized, { mtimeMs: stat.mtimeMs, size: stat.size, ...info });
  return info;
}

export function readApexClassInfo(filePath: string): ApexClassInfo {
  const { pathAnnotation, tags } = readAnnotationInfo(filePath);
  return { filePath, pathAnnotation, tags };
}
