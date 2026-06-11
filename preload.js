// Preload script for Electron.
// We expose a minimal API to the renderer via contextBridge.
console.log("PRELOAD LOADED");
const { contextBridge, ipcRenderer } = require('electron');
const gitService = require('./GitService.js');

// Exporter functions that the renderer can call.
contextBridge.exposeInMainWorld('gitAPI', {
  initRepo: (folderPath) => gitService.initRepo(folderPath),
  connectRemote: (folderPath, repoUrl) => gitService.connectRemote(folderPath, repoUrl),
  commitAll: (folderPath, message) => gitService.commitAll(folderPath, message),
  push: (folderPath) => gitService.push(folderPath),
  pull: (folderPath) => gitService.pull(folderPath),
  getStatus: (folderPath) => gitService.getStatus(folderPath),
  isGitRepository: (folderPath) => gitService.isGitRepository(folderPath)
});

// Optional: expose a way to select a folder via a dialog (using ipcRenderer)
contextBridge.exposeInMainWorld('dialogAPI', {
  showOpenDialog: () => ipcRenderer.invoke('dialog:showOpenDialog')
});

// Test API to verify contextBridge is working
contextBridge.exposeInMainWorld('testAPI', {
  ping: () => 'pong'
});