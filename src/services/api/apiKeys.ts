/** Client access keys are a direct config list, not upstream provider groups. */
import type { ClientApiKey, ClientApiKeyEntry } from '@/types/config';
import { isRecord } from '@/utils/helpers';
import { apiClient } from './client';
import { getConfigValue, guardConfigConnection } from './configValue';

const PATH = '/config/access/api-keys';

/** The backend accepts only a string or a `{key, name}` object, so anything else is a contract break. */
export class ClientApiKeyFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientApiKeyFormatError';
  }
}

export function parseClientApiKey(raw: unknown, index: number): ClientApiKey {
  if (typeof raw === 'string') return { key: raw, name: '' };
  if (
    isRecord(raw) &&
    typeof raw.key === 'string' &&
    raw.key !== '' &&
    (raw.name === undefined || typeof raw.name === 'string')
  ) {
    return { key: raw.key, name: raw.name ?? '' };
  }
  throw new ClientApiKeyFormatError(
    `access.api-keys[${index}] must be a string or a {key, name} object with a non-empty key`
  );
}

export function parseClientApiKeys(raw: unknown): ClientApiKey[] {
  if (!Array.isArray(raw)) {
    throw new ClientApiKeyFormatError('access.api-keys must be a list');
  }
  return raw.map(parseClientApiKey);
}

/** Unnamed keys go back as plain strings so configs without names keep their shape. */
export const serializeClientApiKey = ({ key, name }: ClientApiKey): ClientApiKeyEntry =>
  name ? { key, name } : key;

const assertIndex = (keys: ClientApiKey[], index: number): void => {
  if (!Number.isInteger(index) || index < 0 || index >= keys.length) {
    throw new RangeError('API key index out of range');
  }
};

// Every mutation reads and then replaces the whole list, so the next one may read only after
// the previous write lands; otherwise concurrent saves overwrite each other.
let mutationTail: Promise<unknown> = Promise.resolve();
const serializeMutation = <T>(mutation: () => Promise<T>): Promise<T> => {
  const result = mutationTail.then(mutation);
  mutationTail = result.catch(() => undefined);
  return result;
};

/** The connection is captured at call time, so a mutation queued for one server never runs on another. */
const mutateKeys = (edit: (keys: ClientApiKey[]) => void) => {
  const assertConnection = guardConfigConnection();
  return serializeMutation(async () => {
    const keys = await apiKeysApi.list();
    assertConnection();
    edit(keys);
    return apiKeysApi.replace(keys);
  });
};

export const apiKeysApi = {
  async list(): Promise<ClientApiKey[]> {
    return parseClientApiKeys(await getConfigValue<unknown>(PATH, []));
  },

  replace: (keys: ClientApiKey[]) => apiClient.put(PATH, keys.map(serializeClientApiKey)),

  update: (index: number, value: string) =>
    mutateKeys((keys) => {
      assertIndex(keys, index);
      keys[index] = { ...keys[index], key: value };
    }),

  delete: (index: number) =>
    mutateKeys((keys) => {
      assertIndex(keys, index);
      keys.splice(index, 1);
    }),

  /** Addressed by key, not index, so a list reordered elsewhere cannot rename the wrong entry. */
  rename: (key: string, name: string) =>
    mutateKeys((keys) => {
      const index = keys.findIndex((entry) => entry.key === key);
      if (index < 0) throw new RangeError('API key no longer exists');
      keys[index] = { key, name };
    }),
};
