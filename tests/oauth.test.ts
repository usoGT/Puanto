import { describe, expect, it } from 'vitest';
import { parseAuthCallback } from '../src/renderer/lib/auth';

describe('Google/Apple dönüş adresi (telefon)', () => {
  it('oturum bilgisini ya da hatayı okur, başka adresleri yok sayar', () => {
    expect(parseAuthCallback('app.puanto://auth#access_token=a1&refresh_token=r1&token_type=bearer')).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
    expect(parseAuthCallback('app.puanto://auth?error=access_denied&error_description=User+cancelled')).toEqual({ error: 'User cancelled' });
    expect(parseAuthCallback('app.puanto://auth')).toEqual({ error: 'Giriş tamamlanamadı.' });
    expect(parseAuthCallback('https://example.com/#access_token=a')).toBeNull();
  });
});
