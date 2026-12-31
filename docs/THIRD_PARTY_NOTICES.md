# Third-Party Notices

This file lists third-party software included in the distributed static site (`docs/`).

## qrcode-generator 2.0.4

- **Component:** `qrcode-generator` (vendored browser build, file `docs/qr.js`)
- **Version:** 2.0.4 (npm package `qrcode-generator@2.0.4`, `dist/qrcode.js`, unmodified, 56,694 bytes)
- **License:** MIT
- **Copyright:** Copyright (c) 2009 Kazuhiko Arase
- **Source:** https://registry.npmjs.org/qrcode-generator/-/qrcode-generator-2.0.4.tgz (npm package `qrcode-generator`)
- **Purpose:** Local QR code rendering of the OpenCode pair/connect link in the browser. The QR matrix is generated entirely client-side; the library performs no network requests at runtime and the site loads it from its own origin (`qr.js`).
- **License text (as included in the file header):**

  Licensed under the MIT license:
  http://www.opensource.org/licenses/mit-license.php

  The word 'QR Code' is registered trademark of DENSO WAVE INCORPORATED
  (http://www.denso-wave.com/qrcode/faqpatent-e.html).

The original copyright and license header in `docs/qr.js` is kept intact. No other third-party code is vendored in `docs/` by this change.
