import * as vscode from 'vscode';
import * as path from 'path';
import { VirtualFolderItem, VirtualResourceType } from '../models/treeItems';
import {
  findApexClasses,
  readApexClassInfo,
  findLwcComponents,
  findApexTriggers,
  findAnnotationTargetFile,
  findLwcControllerPath
} from '../services/apexMetadata';
import { applyOrUpdatePathAnnotationOnFile } from '../services/pathAnnotation';

export type FolderFilter = 'ALL' | 'APEX' | 'LWC' | 'TRIGGER';

/**
 * Converte i path trascinati nei file che portano l'annotazione `@path`.
 *
 * Classi e trigger la contengono direttamente; per un componente LWC (controller,
 * template, css, meta) l'annotazione vive nel controller, quindi tutti i file del
 * componente collassano sullo stesso file. I duplicati vengono rimossi: senza
 * deduplica un componente multi-file verrebbe riscritto una volta per ogni file.
 */
function collectAnnotationTargets(filePaths: readonly string[]): string[] {
  const targets = filePaths
    .map(filePath => findAnnotationTargetFile(filePath))
    .filter((target): target is string => target !== null);

  return [...new Set(targets)];
}

/** Controller dei componenti LWC trascinati come cartella. */
function collectComponentTargets(componentFolders: readonly string[]): string[] {
  const targets = componentFolders
    .map(componentFolder => findLwcControllerPath(componentFolder))
    .filter((target): target is string => target !== null);

  return [...new Set(targets)];
}

/**
 * File annotabili contenuti negli item trascinati: singoli file (classi, trigger,
 * file di un componente LWC) e nodi radice di un componente LWC.
 */
function annotationTargetsFromItems(items: readonly VirtualFolderItem[]): string[] {
  const fromFiles = collectAnnotationTargets(
    items
      .filter(item => item.kind === 'file' && !!item.filePath)
      .map(item => item.filePath as string)
  );

  const fromComponents = collectComponentTargets(
    items
      .filter(item => item.kind === 'folder' && !!item.lwcComponentFolder)
      .map(item => item.lwcComponentFolder as string)
  );

  return [...new Set([...fromFiles, ...fromComponents])];
}

/**
 * Converte il contenuto di un DataTransferItem in una lista di path.
 * Il payload atteso è un array JSON (`["/path/A.cls"]`); qualsiasi altra
 * forma (per esempio il JSON interno di VS Code `{ id, itemHandles }`)
 * viene ignorata invece di far fallire il drop.
 */
async function parseDroppedPaths(item: vscode.DataTransferItem): Promise<string[]> {
  try {
    const raw = await item.asString();
    if (!raw) {
      return [];
    }

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0);
  } catch {
    return [];
  }
}

export function normalizeFolderFilter(value: unknown): FolderFilter {
  const normalized = String(value ?? 'ALL').trim().toUpperCase();

  if (normalized === 'APEX') {
    return 'APEX';
  }

  if (normalized === 'LWC') {
    return 'LWC';
  }

  if (normalized === 'TRIGGER') {
    return 'TRIGGER';
  }

  return 'ALL';
}

/**
 * Provider per la vista "Virtual Folders" basata sulle annotation @path.
 */
export class VirtualFoldersProvider implements
  vscode.TreeDataProvider<VirtualFolderItem>,
  vscode.TreeDragAndDropController<VirtualFolderItem>,
  vscode.Disposable {

  /** Id della tree view: deve combaciare con `contributes.views` e con `createTreeView(...)`. */
  static readonly VIEW_ID = 'sfdcVirtualApexFolders';

  /**
   * MIME interno che VS Code usa per il drag & drop tra item dello stesso albero.
   * Il formato richiesto è `application/vnd.code.tree.<viewId minuscolo>`: è il
   * tipo sotto il quale VS Code consegna il drop a una tree view, anche quando
   * sorgente e destinazione sono la stessa vista. Va dichiarato in dropMimeTypes,
   * altrimenti il drop interno viene rifiutato.
   */
  static readonly TREE_MIME_TYPE = 'application/vnd.code.tree.sfdcvirtualapexfolders';

  /** MIME proprietario: trasporta il payload JSON con i path dei file trascinati. */
  static readonly MIME_TYPE = 'application/vnd.sfdcVirtualFolders.apexClass';

  readonly dragMimeTypes = [VirtualFoldersProvider.TREE_MIME_TYPE, VirtualFoldersProvider.MIME_TYPE];
  readonly dropMimeTypes = [VirtualFoldersProvider.TREE_MIME_TYPE, VirtualFoldersProvider.MIME_TYPE];

  private _onDidChangeTreeData = new vscode.EventEmitter<VirtualFolderItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private rootNodes: VirtualFolderItem[] = [];
  private filter: FolderFilter = 'ALL';
  /** Vero se il progetto contiene almeno una risorsa, prima del filtro. */
  private hasSupportedResources = false;

  constructor(private workspaceRoots: readonly string[]) {
    this.refresh();
  }

  getFilter(): FolderFilter {
    return this.filter;
  }

  setFilter(filter: FolderFilter | string) {
    const normalized = normalizeFolderFilter(filter);

    if (this.filter === normalized) {
      return;
    }

    this.filter = normalized;
    this.refresh();
  }

  refresh(): void {
    this.rootNodes = this.workspaceRoots.length > 0 ? this.buildTree() : [];

    if (this.workspaceRoots.length > 0 && this.rootNodes.length === 0) {
      this.rootNodes = [this.buildPlaceholder()];
    }

    this._onDidChangeTreeData.fire(undefined);
  }

  /**
   * Messaggio della vista vuota: distingue "progetto senza risorse" da "filtro
   * attivo che esclude tutto" (prima il filtro mostrava lo stesso testo
   * fuorviante "No Apex classes, triggers, or LWC components found").
   */
  private buildPlaceholder(): VirtualFolderItem {
    const label = !this.hasSupportedResources
      ? 'No Apex classes, triggers, or LWC components found'
      : this.filter === 'ALL'
        ? 'No resources found'
        : `${this.filter} resources are hidden by the active filter`;

    return new VirtualFolderItem({
      label,
      kind: 'folder',
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      id: 'placeholder:no-files'
    });
  }

  getTreeItem(element: VirtualFolderItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: VirtualFolderItem): vscode.ProviderResult<VirtualFolderItem[]> {
    if (this.workspaceRoots.length === 0) {
      return [];
    }

    if (!element) {
      return this.rootNodes;
    }

    return element.children ?? [];
  }

  getParent(element: VirtualFolderItem): vscode.ProviderResult<VirtualFolderItem> {
    return element.parent;
  }

  getItemForUri(uri: vscode.Uri): VirtualFolderItem | undefined {
    const target = path.normalize(uri.fsPath);
    const visit = (items: VirtualFolderItem[]): VirtualFolderItem | undefined => {
      for (const item of items) {
        if (item.kind === 'file' && item.filePath && path.normalize(item.filePath) === target) {
          return item;
        }
        if (item.children && item.children.length) {
          const found = visit(item.children);
          if (found) {
            return found;
          }
        }
      }
      return undefined;
    };
    return visit(this.rootNodes);
  }

  async handleDrag(
    source: readonly VirtualFolderItem[],
    dataTransfer: vscode.DataTransfer,
    _token: vscode.CancellationToken
  ): Promise<void> {
    // Il payload contiene già i file da annotare (per gli LWC il controller),
    // non i file selezionati: così handleDrop non deve conoscere il layout SFDX.
    const targets = annotationTargetsFromItems(source);

    if (!targets.length) {
      return;
    }

    const payload = JSON.stringify(targets);
    dataTransfer.set(
      VirtualFoldersProvider.MIME_TYPE,
      new vscode.DataTransferItem(payload)
    );
  }

  async handleDrop(
    target: VirtualFolderItem | undefined,
    dataTransfer: vscode.DataTransfer,
    _token: vscode.CancellationToken
  ): Promise<void> {
    const filePaths = await this.readDroppedFilePaths(dataTransfer);
    if (!filePaths.length) {
      return;
    }

    if (target && target.kind === 'file') {
      vscode.window.showInformationMessage('Drop is only supported on virtual folders or root.');
      return;
    }

    // Cartella segnaposto della vista vuota: nessun segmento, nessuna destinazione.
    if (target && target.kind === 'folder' && !target.folderSegments) {
      return;
    }

    const targetSegments: string[] = target?.folderSegments ?? [];

    for (const filePath of filePaths) {
      // Se targetSegments è vuoto si sta droppando alla root:
      // passiamo una stringa vuota che applyOrUpdatePathAnnotationOnFile
      // interpreterà come "rimuovi @path" (invece di scrivere "@path ").
      const newPath = targetSegments.length ? targetSegments.join('.') : '';
      await applyOrUpdatePathAnnotationOnFile(filePath, newPath);
    }

    this.refresh();
  }

  /**
   * Estrae i path dei file trascinati dal DataTransfer.
   *
   * Ordine di lettura:
   * 1. MIME proprietario (JSON scritto da handleDrag): è il payload più ricco.
   * 2. MIME interno dell'albero: VS Code espone lì gli item trascinati
   *    (`DataTransferItem.value`), ed è il tipo che consegna sempre per un drop
   *    dentro la stessa vista.
   */
  private async readDroppedFilePaths(dataTransfer: vscode.DataTransfer): Promise<string[]> {
    const ownItem = dataTransfer.get(VirtualFoldersProvider.MIME_TYPE);
    if (ownItem) {
      const fromPayload = collectAnnotationTargets(await parseDroppedPaths(ownItem));
      if (fromPayload.length) {
        return fromPayload;
      }
    }

    const treeItem = dataTransfer.get(VirtualFoldersProvider.TREE_MIME_TYPE);
    if (!treeItem) {
      return [];
    }

    const value: unknown = treeItem.value;
    if (Array.isArray(value)) {
      const droppedItems = value.filter(
        (item): item is VirtualFolderItem => item instanceof VirtualFolderItem
      );
      const fromItems = annotationTargetsFromItems(droppedItems);
      if (fromItems.length) {
        return fromItems;
      }
    }

    return collectAnnotationTargets(await parseDroppedPaths(treeItem));
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }

  private buildTree(): VirtualFolderItem[] {
    const apexFiles = findApexClasses(this.workspaceRoots);
    const triggerFiles = findApexTriggers(this.workspaceRoots);
    const lwcComponents = findLwcComponents(this.workspaceRoots);

    this.hasSupportedResources = apexFiles.length > 0 || triggerFiles.length > 0 || lwcComponents.length > 0;

    if (!this.hasSupportedResources) {
      return [];
    }

    type FileEntry = {
      label: string;
      filePath: string;
      sourceType: VirtualResourceType;
    };

    type Node = {
      children: Map<string, Node>;
      files: FileEntry[];
      isLwcRoot?: boolean;
      /** Cartella fisica del componente, presente sui nodi LWC. */
      componentFolder?: string;
    };

    const createNode = (): Node => ({
      children: new Map(),
      files: []
    });

    const rootNode = createNode();

    const getOrCreateChild = (node: Node, segment: string): Node => {
      let child = node.children.get(segment);

      if (!child) {
        child = createNode();
        node.children.set(segment, child);
      }

      return child;
    };

    // Apex
    for (const file of apexFiles) {
      const info = readApexClassInfo(file);
      const virtualPath = (info.pathAnnotation ?? '').split('.').map(s => s.trim()).filter(Boolean);
      let current = rootNode;

      for (const segment of virtualPath) {
        current = getOrCreateChild(current, segment);
      }

      current.files.push({
        label: path.basename(file, '.cls'),
        filePath: file,
        sourceType: 'APEX'
      });
    }

    // Triggers
    for (const file of triggerFiles) {
      const info = readApexClassInfo(file);
      const virtualPath = (info.pathAnnotation ?? '').split('.').map(s => s.trim()).filter(Boolean);
      let current = rootNode;

      for (const segment of virtualPath) {
        current = getOrCreateChild(current, segment);
      }

      current.files.push({
        label: path.basename(file, '.trigger'),
        filePath: file,
        sourceType: 'TRIGGER'
      });
    }

    // LWC
    for (const comp of lwcComponents) {
      const virtualPath = (comp.pathAnnotation ?? '').split('.').map(s => s.trim()).filter(Boolean);
      let current = rootNode;

      for (const segment of virtualPath) {
        current = getOrCreateChild(current, segment);
      }

      const compNode = getOrCreateChild(current, comp.name);
      compNode.isLwcRoot = true;
      compNode.componentFolder = comp.folderPath;

      const allFiles = [comp.controllerPath, ...comp.otherFiles];
      for (const filePath of allFiles) {
        const rel = path.relative(comp.folderPath, filePath) || path.basename(filePath);
        const label = rel.replace(/\\/g, '/');

        compNode.files.push({
          label,
          filePath,
          sourceType: 'LWC'
        });
      }
    }

    const shouldIncludeFile = (file: FileEntry): boolean => {
      return this.filter === 'ALL' || this.filter === file.sourceType;
    };

    const convertNodeToItems = (
      node: Node,
      parentSegments: string[],
      parent?: VirtualFolderItem
    ): VirtualFolderItem[] => {
      const result: VirtualFolderItem[] = [];

      for (const [folderName, childNode] of node.children.entries()) {
        const segments = [...parentSegments, folderName];

        const folderItem = new VirtualFolderItem({
          label: folderName,
          kind: 'folder',
          collapsibleState: vscode.TreeItemCollapsibleState.Collapsed,
          folderSegments: segments,
          isLwcFolderRoot: !!childNode.isLwcRoot,
          lwcComponentFolder: childNode.componentFolder,
          isLwcSubfolder: false,
          parent,
          id: `folder:${segments.join('/')}`
        });

        folderItem.children = convertNodeToItems(childNode, segments, folderItem);

        if (folderItem.children.length > 0) {
          result.push(folderItem);
        }
      }

      for (const file of node.files) {
        if (!shouldIncludeFile(file)) {
          continue;
        }

        result.push(
          new VirtualFolderItem({
            label: file.label,
            kind: 'file',
            collapsibleState: vscode.TreeItemCollapsibleState.None,
            filePath: file.filePath,
            sourceType: file.sourceType,
            parent,
            id: `file:${path.normalize(file.filePath).replace(/\\/g, '/')}`
          })
        );
      }

      return result.sort((a, b) => String(a.label).localeCompare(String(b.label)));
    };

    return convertNodeToItems(rootNode, []);
  }
}
