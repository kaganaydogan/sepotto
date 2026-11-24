import { listenHost } from './env.js';

describe('listenHost (karar #57)', () => {
  it('ayar yoksa veya boşsa yalnız bu bilgisayarı dinler', () => {
    expect(listenHost({})).toBe('127.0.0.1');
    expect(listenHost({ API_HOST: '' })).toBe('127.0.0.1');
    expect(listenHost({ API_HOST: '   ' })).toBe('127.0.0.1');
  });

  it('API_HOST bilerek verilirse onu kullanır', () => {
    expect(listenHost({ API_HOST: ' 10.0.0.5 ' })).toBe('10.0.0.5');
  });
});
