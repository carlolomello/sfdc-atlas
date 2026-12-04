import { defineConfig } from '@vscode/test-cli';

// Esegue i test compilati con VS Code aperto su un progetto Salesforce minimo
// (src/test/fixtures/sample-project), non sul repository dell'estensione.
export default defineConfig({
  files: 'out/test/**/*.test.js',
  workspaceFolder: 'src/test/fixtures/sample-project',
});
