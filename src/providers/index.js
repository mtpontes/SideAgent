// Registry de providers. A ordem das chaves define a ordem no seletor da UI
// e o primeiro provider e o default.
import { basalt } from './basalt.js';
import { ollama } from './ollama.js';

export const PROVIDERS = { basalt, ollama };

export function getProvider(id) {
  return PROVIDERS[id] || basalt;
}
