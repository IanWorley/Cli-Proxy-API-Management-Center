import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { saveApiKeyName } from '../src/features/config/apiKeyNames';
import { ApiKeysCardEditor } from '../src/features/config/components/blocks/ApiKeysCardEditor';
import { useAuthStore } from '../src/stores';

// Server rendering reads a zustand store's initial state, so nicknames are scoped to its apiBase.
const API_BASE = useAuthStore.getInitialState().apiBase;
const KEY = 'sk-fixture-card-key';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const initialLanguage = i18n.language;

beforeEach(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

const render = (name: string) =>
  renderToStaticMarkup(
    createElement(ApiKeysCardEditor, { value: [{ key: KEY, name }], onChange: () => {} })
  );

describe('config panel client key labels', () => {
  test('shows the server name first and a browser-only nickname as a labeled secondary', async () => {
    await i18n.changeLanguage('en');
    saveApiKeyName(API_BASE, KEY, 'Old nickname');
    const markup = render('Server name');
    expect(markup.indexOf('Server name')).toBeGreaterThan(-1);
    expect(markup.indexOf('Server name')).toBeLessThan(markup.indexOf('Old nickname'));
    expect(markup).toContain('This browser: Old nickname');
  });
});
