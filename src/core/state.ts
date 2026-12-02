/**
 * État des tickets déjà traités, identifiés par le hash de leur contenu.
 * Fonctions pures : la lecture et l'écriture du fichier d'état sont dans io/.
 */

export type TicketStatus = "done" | "manual";

export interface StateEntry {
  /** Nom de fichier à titre indicatif ; l'identité est le hash. */
  file: string;
  status: TicketStatus;
  /** Raisons si status = "manual". */
  reasons?: string[];
  /** Date ISO de traitement. */
  at: string;
}

export interface State {
  version: 1;
  tickets: Record<string, StateEntry>;
}

export function emptyState(): State {
  return { version: 1, tickets: {} };
}

export function isProcessed(state: State, hash: string): boolean {
  return Object.hasOwn(state.tickets, hash);
}

/** Renvoie un nouvel état ; l'ancien n'est pas modifié. */
export function markProcessed(state: State, hash: string, entry: StateEntry): State {
  return { ...state, tickets: { ...state.tickets, [hash]: entry } };
}

export function parseState(json: string): State {
  const data: unknown = JSON.parse(json);
  if (
    typeof data !== "object" ||
    data === null ||
    (data as State).version !== 1 ||
    typeof (data as State).tickets !== "object" ||
    (data as State).tickets === null
  ) {
    throw new Error("Fichier d'état invalide ou de version inconnue.");
  }
  return data as State;
}
