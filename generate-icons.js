const sharp = require('sharp');
const path = require('path');

const svgPath = path.join(__dirname, 'icons', 'icon.svg');
const sizes = [16, 48, 128];

async function generateIcons() {
  for (const size of sizes) {
    const outputPath = path.join(__dirname, 'icons', `icon${size}.png`);
    await sharp(svgPath)
      .resize(size, size)
      .png()
      .toFile(outputPath);
    console.log(`Generated icon${size}.png`);
  }
  console.log('All icons generated!');
}

generateIcons().catch(console.error);
