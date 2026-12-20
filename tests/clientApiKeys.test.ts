import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { apiClient } from '@/services/api/client';
import {
  ClientApiKeyFormatError,
  apiKeysApi,
  parseClientApiKeys,
  serializeClientApiKey,
} from '@/services/api/apiKeys';
import { normalizeConfigResponse } from '@/services/api/transformers';

const PATH = '/config/access/api-keys';
const MIXED = [{ key: 'named-fixture', name: 'laptop' }, 'plain-fixture'];

const spies: Array<{ mockRestore(): void }> = [];
afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));
const mockList = (value: unknown) => {
  spies.push(spyOn(apiClient, 'get').mockResolvedValue(value as never));
  const put = spyOn(apiClient, 'put').mockResolvedValue({} as never);
  spies.push(put);
  return put;
};

describe('client API key boundary', () => {
  test('normalizes strings, named objects and objects without a name', () => {
    expect(parseClientApiKeys(['plain', { key: 'named', name: 'desk' }, { key: 'bare' }])).toEqual([
      { key: 'plain', name: '' },
      { key: 'named', name: 'desk' },
      { key: 'bare', name: '' },
    ]);
  });

  test('rejects malformed entries with the offending index', () => {
    for (const entry of [42, null, {}, { key: '' }, { key: 'k', name: 7 }]) {
      expect(() => parseClientApiKeys(['ok', entry])).toThrow(
        new ClientApiKeyFormatError(
          'access.api-keys[1] must be a string or a {key, name} object with a non-empty key'
        )
      );
    }
    expect(() => parseClientApiKeys({ key: 'k' })).toThrow(ClientApiKeyFormatError);
  });

  test('writes unnamed keys as plain strings and named keys as objects', () => {
    expect(serializeClientApiKey({ key: 'plain', name: '' })).toBe('plain');
    expect(serializeClientApiKey({ key: 'named', name: 'desk' })).toEqual({
      key: 'named',
      name: 'desk',
    });
  });

  test('the config store keeps named keys instead of filtering them out', () => {
    const config = normalizeConfigResponse({ access: { 'api-keys': MIXED } });
    expect(config.apiKeys).toEqual([
      { key: 'named-fixture', name: 'laptop' },
      { key: 'plain-fixture', name: '' },
    ]);
  });
});

describe('client API key saves never drop names', () => {
  test('update and delete keep the names of every remaining key', async () => {
    const put = mockList(MIXED);
    await apiKeysApi.update(0, 'rotated-fixture');
    expect(put).toHaveBeenLastCalledWith(PATH, [
      { key: 'rotated-fixture', name: 'laptop' },
      'plain-fixture',
    ]);
    await apiKeysApi.delete(1);
    expect(put).toHaveBeenLastCalledWith(PATH, [{ key: 'named-fixture', name: 'laptop' }]);
  });

  test('rename changes only the addressed key and clearing a name restores a string', async () => {
    const put = mockList(MIXED);
    await apiKeysApi.rename('plain-fixture', 'desk');
    expect(put).toHaveBeenLastCalledWith(PATH, [
      { key: 'named-fixture', name: 'laptop' },
      { key: 'plain-fixture', name: 'desk' },
    ]);
    await apiKeysApi.rename('named-fixture', '');
    expect(put).toHaveBeenLastCalledWith(PATH, ['named-fixture', 'plain-fixture']);
    await expect(apiKeysApi.rename('missing-fixture', 'x')).rejects.toBeInstanceOf(RangeError);
  });
});

describe('client API key saves are serialized', () => {
  test('concurrent renames each read the list the previous rename wrote', async () => {
    let stored: unknown[] = ['first-fixture', 'second-fixture'];
    spies.push(spyOn(apiClient, 'get').mockImplementation(async () => stored as never));
    spies.push(
      spyOn(apiClient, 'put').mockImplementation(async (_path, body) => {
        stored = body as unknown[];
        return {} as never;
      })
    );

    await Promise.all([
      apiKeysApi.rename('first-fixture', 'First'),
      apiKeysApi.rename('second-fixture', 'Second'),
    ]);

    expect(stored).toEqual([
      { key: 'first-fixture', name: 'First' },
      { key: 'second-fixture', name: 'Second' },
    ]);
  });
});
