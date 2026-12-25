import sharp from 'sharp';
// PSI hcoghmei3l: mobile hero and completed-shift thumbnails are oversized.
for (const width of [390, 414, 600, 744, 828]) {
  await sharp('public/images/hero-mobile-bean-v3-828.avif').resize({ width }).avif({ quality: 19, effort: 9, chromaSubsampling: '4:2:0' }).toFile(`public/optimized-media/hero-mobile-optimized-${width}.avif`);
}
for (const name of ['proto-smena1', 'proto-smena2']) {
  for (const width of [240, 320, 480, 720]) {
    const height = Math.round((width * 10) / 16);
    await sharp(`public/images/gallery/${name}.webp`).resize(width, height, { fit: 'cover' }).avif({ quality: 52, effort: 7 }).toFile(`public/optimized-media/${name}-v2-${width}.avif`);
  }
}
