import { afterAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { ClientKeyRow } from '../src/features/clientKeys/ClientKeysPage';
import { createClientKeysLoader } from '../src/features/clientKeys/clientKeysLoader';
import { maskApiKey } from '../src/utils/format';

const SECRET = 'sk-fixture-client-secret';
const renderRow = (name: string) =>
  renderToStaticMarkup(
    createElement(ClientKeyRow, { entry: { key: SECRET, name }, index: 0, onSave: async () => {} })
  );

// i18n is a process-wide singleton shared with other test files.
const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

describe('client key row', () => {
  test('masks the key until revealed and shows the name or a neutral placeholder', async () => {
    await i18n.changeLanguage('en');
    const named = renderRow('laptop');
    expect(named).not.toContain(SECRET);
    expect(named).toContain(maskApiKey(SECRET));
    expect(named).toContain('value="laptop"');
    expect(named).toContain('aria-label="Show key"');

    expect(renderRow('')).toContain('placeholder="Unnamed"');
  });
});

describe('client keys loader', () => {
  const KEYS = [{ key: 'fixture-key', name: 'laptop' }];

  function harness() {
    let revision = 1;
    const pending: Array<{ resolve(keys: typeof KEYS): void; reject(error: Error): void }> = [];
    const loader = createClientKeysLoader({
      list: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
      getConnectionRevision: () => revision,
    });
    return { loader, pending, switchConnection: () => revision++ };
  }

  test('publishes the keys of the newest load on the connection it started on', async () => {
    const { loader, pending } = harness();
    const load = loader.load();
    pending[0].resolve(KEYS);
    expect(await load).toEqual({ status: 'loaded', keys: KEYS });
  });

  test('ignores a response or failure that arrives after the connection changed', async () => {
    const { loader, pending, switchConnection } = harness();
    const succeeded = loader.load();
    const failed = loader.load();
    switchConnection();
    pending[0].resolve(KEYS);
    pending[1].reject(new Error('fixture failure'));
    expect(await succeeded).toEqual({ status: 'obsolete' });
    expect(await failed).toEqual({ status: 'obsolete' });
  });

  test('ignores responses after dispose and responses overtaken by a newer load', async () => {
    const { loader, pending } = harness();
    const older = loader.load();
    const newer = loader.load();
    pending[1].resolve(KEYS);
    pending[0].resolve([]);
    expect(await newer).toEqual({ status: 'loaded', keys: KEYS });
    expect(await older).toEqual({ status: 'obsolete' });

    const unmounted = loader.load();
    loader.dispose();
    pending[2].resolve(KEYS);
    expect(await unmounted).toEqual({ status: 'obsolete' });
  });

  test('drops a save that finishes after the connection changed or the page unmounted', async () => {
    const { loader, pending, switchConnection } = harness();
    let finishSave = () => {};
    const pendingSave = () => new Promise<void>((resolve) => (finishSave = resolve));

    const sameSession = loader.mutate(pendingSave);
    finishSave();
    expect(await sameSession).toEqual({ status: 'done' });

    const afterSwitch = loader.mutate(pendingSave);
    switchConnection();
    finishSave();
    expect(await afterSwitch).toEqual({ status: 'obsolete' });

    const afterUnmount = loader.mutate(pendingSave);
    loader.dispose();
    finishSave();
    expect(await afterUnmount).toEqual({ status: 'obsolete' });

    // A reload requested after unmount never reaches the server or the store.
    expect(await loader.load()).toEqual({ status: 'obsolete' });
    expect(pending).toHaveLength(0);
  });
});
