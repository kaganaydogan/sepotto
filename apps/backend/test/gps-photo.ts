import sharp from 'sharp';
import type { Test } from 'supertest';

/** Telefonla çekilmiş gibi: içinde konum (GPS), cihaz adı ve XMP bilgisi olan JPEG */
export function gpsPhoto(background = '#445566'): Promise<Buffer> {
  return sharp({ create: { width: 900, height: 600, channels: 3, background } })
    .withExif({ IFD0: { Make: 'TestTelefon', Model: 'GizliModel' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '39/1 56/1 0/1' } })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>')
    .jpeg()
    .toBuffer();
}

/** Sunucunun verdiği fotoğrafta konum, cihaz ya da başka gizli bilgi kaldı mı? */
export async function expectNoMetadata(photo: Test): Promise<void> {
  const res = await photo.buffer(true).expect(200);
  const { format, exif, xmp, iptc, icc } = await sharp(res.body as Buffer).metadata();
  expect({ format, exif, xmp, iptc, icc }).toEqual({ format: 'webp', exif: undefined, xmp: undefined, iptc: undefined, icc: undefined });
}
