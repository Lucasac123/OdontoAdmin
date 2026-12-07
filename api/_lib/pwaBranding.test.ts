import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeBrandId,
  sanitizeVersion,
  sanitizeHexColor,
  formatPwaShortName,
  decodeValidatedPngDataUrl,
  buildServerManifestJson,
  validateBrandEmailLogoUrl,
} from './pwaBranding';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BASE64}`;

test('sanitizeBrandId blocks path traversal and invalid characters', () => {
  assert.equal(sanitizeBrandId('user_123-abc'), 'user_123-abc');
  assert.equal(sanitizeBrandId('../etc/passwd'), null);
  assert.equal(sanitizeBrandId('brand/../../foo'), null);
  assert.equal(sanitizeBrandId(''), null);
  assert.equal(sanitizeBrandId('a'.repeat(129)), null);
});

test('sanitizeVersion and sanitizeHexColor normalize valid inputs and fall back safely', () => {
  assert.equal(sanitizeVersion('1712345678901'), '1712345678901');
  assert.equal(sanitizeVersion('bad value/1'), '');
  assert.equal(sanitizeHexColor('#1D4ED8', '#9a4a17'), '#1d4ed8');
  assert.equal(sanitizeHexColor('javascript:alert(1)', '#9a4a17'), '#9a4a17');
});

test('formatPwaShortName always respects <= 12 character rule cleanly', () => {
  assert.equal(formatPwaShortName('OdontoAdmin'), 'OdontoAdmin');
  assert.equal(formatPwaShortName('Clínica Sorriso'), 'Sorriso');
  const longName = formatPwaShortName('Clínica OdontoVida Estética');
  assert.ok(longName.length <= 12);
  assert.equal(longName, 'OdontoVida');
});

test('decodeValidatedPngDataUrl verifies PNG magic bytes and rejects non-PNG payloads', () => {
  const valid = decodeValidatedPngDataUrl(SAMPLE_PNG_DATA_URL);
  assert.ok(valid);
  assert.equal(valid[0], 0x89);
  assert.equal(valid[1], 0x50);

  // Reject HTML disguised as PNG data URL
  const fakePng = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
  assert.equal(decodeValidatedPngDataUrl(fakePng), null);
  assert.equal(decodeValidatedPngDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), null);
});

test('buildServerManifestJson produces spec-compliant HTTPS manifest with separate any and maskable PNG icons', () => {
  const custom = buildServerManifestJson({
    brandId: 'clinic_abc',
    version: '42',
    branding: {
      id: 'clinic_abc',
      appName: 'Clínica OdontoVida',
      shortName: 'OdontoVida',
      themeColor: '#0f766e',
      backgroundColor: '#f6f4f0',
      icon192Png: SAMPLE_PNG_DATA_URL,
      icon512Png: SAMPLE_PNG_DATA_URL,
      maskable512Png: SAMPLE_PNG_DATA_URL,
      version: '42',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
  });

  assert.equal(custom.id, '/');
  assert.equal(custom.start_url, '/');
  assert.equal(custom.scope, '/');
  assert.equal(custom.display, 'standalone');
  assert.equal(custom.name, 'Clínica OdontoVida');
  assert.equal(custom.short_name, 'OdontoVida');
  assert.equal(custom.theme_color, '#0f766e');
  assert.equal(custom.icons.length, 3);
  assert.equal(custom.icons[0].src, '/api/pwa-icon?b=clinic_abc&size=192&v=42');
  assert.equal(custom.icons[0].purpose, 'any');
  assert.equal(custom.icons[1].src, '/api/pwa-icon?b=clinic_abc&size=512&v=42');
  assert.equal(custom.icons[1].purpose, 'any');
  assert.equal(custom.icons[2].src, '/api/pwa-icon?b=clinic_abc&size=maskable&v=42');
  assert.equal(custom.icons[2].purpose, 'maskable');

  // Default fallback when no custom branding exists
  const fallback = buildServerManifestJson({ brandId: null, branding: null });
  assert.equal(fallback.icons[0].src, '/icon-192.png');
  assert.equal(fallback.icons[2].purpose, 'maskable');
});

test('validateBrandEmailLogoUrl only permits same-origin or trusted /api/pwa-icon HTTPS URLs', () => {
  assert.equal(
    validateBrandEmailLogoUrl(
      'https://app.clinic.com/api/pwa-icon?b=u1&size=192&v=1',
      'https://app.clinic.com'
    ),
    'https://app.clinic.com/api/pwa-icon?b=u1&size=192&v=1'
  );
  assert.equal(
    validateBrandEmailLogoUrl('javascript:alert(1)', 'https://app.clinic.com'),
    null
  );
  assert.equal(
    validateBrandEmailLogoUrl('data:image/png;base64,abc', 'https://app.clinic.com'),
    null
  );
  assert.equal(
    validateBrandEmailLogoUrl('https://evil.example.com/pixel.png', 'https://app.clinic.com'),
    null
  );
});
