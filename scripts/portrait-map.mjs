// Builds the small image the home page samples to draw Janakan's face out of stars.
// Source: src/assets/photos/portrait-front.jpg (front-facing, plain black background).
import sharp from 'sharp';

await sharp('src/assets/photos/portrait-front.jpg')
  .resize(320, 320, { fit: 'cover', position: 'centre' })
  .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
  .toFile('public/xp/portrait-map.jpg');
console.log('wrote public/xp/portrait-map.jpg');
