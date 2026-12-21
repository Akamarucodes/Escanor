/* Backup and restore of the chats of the web version (p136). RED stage: the limits are decided, the functions are not built yet. */

export const BACKUP_APP = "escanor-web-chats";
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const LIMITS = { chats: 1000, msgsPerChat: 5000, steps: 100, stepChars: 1000, titleChars: 300 };

function notBuilt() { throw new Error("p136 is not built yet"); }

export function backupFileName() { return notBuilt(); }
export function makeBackup() { return notBuilt(); }
export function parseBackup() { return notBuilt(); }
export function addedMessage() { return notBuilt(); }
