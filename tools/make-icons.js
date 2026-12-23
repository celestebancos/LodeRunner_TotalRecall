/* The app icons, from the game's own 32x32 lodeRunner.ico: node tools/make-icons.js
 *
 * Writes image/icon-192.png and image/icon-512.png (6 and 16 times as big, hard
 * pixel edges). Edge and Chrome want these sizes before they offer to install.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { open } = require('./headless.js');

(async () => {
  const page = await open({ intercept: () => 'fail' });
  try {
    await page.go('/lodeRunner.ico');
    await page.until('document.images.length === 1 && document.images[0].complete');
    for (const size of [192, 512]) {
      const data = await page.run(`(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = ${size};
        const g = canvas.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(document.images[0], 0, 0, ${size}, ${size});
        return canvas.toDataURL('image/png').split(',')[1];
      })()`);
      const file = path.join(__dirname, '..', 'image', `icon-${size}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(path.basename(file), fs.statSync(file).size, 'bytes');
    }
  } finally {
    await page.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
