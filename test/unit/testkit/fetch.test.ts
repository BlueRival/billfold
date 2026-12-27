import { describe, expect, it } from 'vitest';
import { mockFetch } from '../../../src/testkit/fetch';

describe('the mock fetch', () => {
  it.each([204, 205, 304])(
    'answers with status %i and no body',
    async status => {
      const { fetch } = mockFetch(() => ({ status, body: '' }));
      const answer = await fetch('https://books.test/invoices/1');
      expect(answer.status).toBe(status);
      expect(await answer.text()).toBe('');
    },
  );
});
