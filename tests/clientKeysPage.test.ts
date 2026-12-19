import { afterAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { ClientKeyRow } from '../src/features/clientKeys/ClientKeysPage';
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
