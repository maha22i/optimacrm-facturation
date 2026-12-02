// Brouillons de formulaires et petits états d'UI gardés en mémoire uniquement :
// ils survivent à la navigation interne mais rien n'est persisté dans le
// navigateur. Vidés à la déconnexion (cf. auth-context).

const drafts = new Map<string, unknown>();

export function getDraft<T>(key: string): T | undefined {
  return drafts.get(key) as T | undefined;
}

export function setDraft(key: string, value: unknown) {
  drafts.set(key, value);
}

export function clearDraft(key: string) {
  drafts.delete(key);
}

export function clearAllDrafts() {
  drafts.clear();
}
