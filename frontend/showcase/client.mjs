import snapshot from './data.json';
import { read, rebase } from './readModels.mjs';

const data = rebase(snapshot);
export const apiSession = () => null;
export const getStoredToken = () => null;
export async function apiFetch(path, options) {
  options?.signal?.throwIfAborted();
  return read(data, path, options?.method?.toUpperCase());
}
