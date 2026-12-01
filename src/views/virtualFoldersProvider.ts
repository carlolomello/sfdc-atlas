import * as vscode from 'vscode';
import * as path from 'path';
import { VirtualFolderItem, VirtualResourceType } from '../models/treeItems';
import { findApexClasses, readApexClassInfo, findLwcComponents, findApexTriggers } from '../services/apexMetadata';
import { applyOrUpdatePathAnnotationOnFile } from '../services/pathAnnotation';

export type FolderFilter = 'ALL' | 'APEX' | 'LWC' | 'TRIGGER';

/** File sorgente che possono essere spostati tra cartelle virtuali. */
function isDraggableSourceFile(filePath: string): boolean {
  return filePath.endsWith('.cls') || filePath.endsWith('.trigger');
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

    return parsed.filter(
      (value): value is string => typeof value === 'string' && isDraggableSourceFile(value)
    );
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

  constructor(private workspaceRoot: string | undefined) {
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
    this.rootNodes = this.workspaceRoot ? this.buildTree() : [];
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: VirtualFolderItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: VirtualFolderItem): vscode.ProviderResult<VirtualFolderItem[]> {
    if (!this.workspaceRoot) {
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
    const files = source
      .filter(item => item.kind === 'file' && item.filePath && isDraggableSourceFile(item.filePath))
      .map(item => item.filePath as string);

    if (!files.length) {
      return;
    }

    const payload = JSON.stringify(files);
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
      const fromPayload = await parseDroppedPaths(ownItem);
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
      return value
        .filter((item): item is VirtualFolderItem => item instanceof VirtualFolderItem)
        .filter(item => item.kind === 'file' && !!item.filePath && isDraggableSourceFile(item.filePath))
        .map(item => item.filePath as string);
    }

    return parseDroppedPaths(treeItem);
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }

  private buildTree(): VirtualFolderItem[] {
    const apexFiles = findApexClasses(this.workspaceRoot);
    const triggerFiles = findApexTriggers(this.workspaceRoot);
    const lwcComponents = findLwcComponents(this.workspaceRoot);

    if (!apexFiles.length && !triggerFiles.length && !lwcComponents.length) {
      const placeholder = new VirtualFolderItem({
        label: 'No Apex classes, triggers, or LWC components found',
        kind: 'folder',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        id: 'placeholder:no-files'
      });
      return [placeholder];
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
