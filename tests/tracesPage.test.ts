import { afterAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { parseTraceToolCallRow } from '../src/services/api/traces';
import { ToolCallsTable } from '../src/features/traces/TraceTables';
import { createTraceLoader } from '../src/features/traces/traceLoader';
import toolCallsResponse from './fixtures/traces/tool-calls.json';

// Captured from a live proxy run: one get_weather call and the request that answered it.
const CALL_REQUEST_ID = '176532a0-ce7e-434e-a69f-9eb6751fdec0';
const RESULT_REQUEST_ID = '774f62d4-338b-414f-ae56-15a267a59cf7';

// i18n is a process-wide singleton shared with other test files.
const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

describe('trace loader', () => {
  function harness() {
    let revision = 1;
    const pending: Array<{ resolve(value: string): void; reject(error: Error): void }> = [];
    let requests = 0;
    const loader = createTraceLoader({ getConnectionRevision: () => revision });
    const load = () =>
      loader.load(() => {
        requests += 1;
        return new Promise<string>((resolve, reject) => pending.push({ resolve, reject }));
      });
    return {
      loader,
      load,
      pending,
      requestCount: () => requests,
      switchConnection: () => revision++,
    };
  }

  test('publishes a page loaded on the connection it started on', async () => {
    const { load, pending } = harness();
    const result = load();
    pending[0].resolve('page');
    expect(await result).toEqual({ status: 'loaded', value: 'page' });
  });

  test('drops a response or failure that arrives after the connection changed', async () => {
    const { load, pending, switchConnection } = harness();
    const succeeded = load();
    const failed = load();
    switchConnection();
    pending[0].resolve('page');
    pending[1].reject(new Error('fixture failure'));
    expect(await succeeded).toEqual({ status: 'obsolete' });
    expect(await failed).toEqual({ status: 'obsolete' });
  });

  test('drops responses after dispose and sends no request once disposed', async () => {
    const { loader, load, pending, requestCount } = harness();
    const inFlight = load();
    loader.dispose();
    pending[0].resolve('page');
    expect(await inFlight).toEqual({ status: 'obsolete' });

    expect(await load()).toEqual({ status: 'obsolete' });
    expect(requestCount()).toBe(1);
  });
});

describe('tool call rows', () => {
  test('show both request ids and keep long arguments collapsed with truncation marked', async () => {
    await i18n.changeLanguage('en');
    const row = parseTraceToolCallRow(
      {
        ...structuredClone(toolCallsResponse.items[0]),
        arguments: '{"path":"/very/long',
        truncated: true,
      },
      'row'
    );
    const markup = renderToStaticMarkup(createElement(ToolCallsTable, { rows: [row] }));
    expect(markup).toContain(CALL_REQUEST_ID);
    expect(markup).toContain(RESULT_REQUEST_ID);
    expect(markup).toContain('Matched');
    expect(markup).toContain('Truncated');
    expect(markup).toMatch(/<details(?![^>]*\sopen)/);
  });
});
