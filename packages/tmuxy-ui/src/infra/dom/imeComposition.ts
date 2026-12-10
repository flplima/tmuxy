import type { PaneId } from '../../domain/ids';

export interface ImeComposition {
  paneId: PaneId;
  text: string;
  offset: number;
}

let current: ImeComposition | null = null;
const listeners = new Set<() => void>();

export const getImeComposition = () => current;

export function subscribeImeComposition(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setImeComposition(next: ImeComposition | null) {
  if (
    current?.paneId === next?.paneId &&
    current?.text === next?.text &&
    current?.offset === next?.offset
  )
    return;
  current = next;
  listeners.forEach((listener) => listener());
}
