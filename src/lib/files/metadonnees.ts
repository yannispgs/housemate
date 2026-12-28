/**
 * Removes the metadata of a photo (GPS position, camera, date, XMP, IPTC,
 * comments, thumbnails, embedded second images…) on the server, before the
 * photo is stored for good (SPEC § 7.1). The browser already redraws the
 * photo, but a direct call to the API bypasses it: only what the server does
 * counts.
 *
 * Nothing is re-encoded: the image data is copied byte for byte, only the
 * containers' segments or chunks are filtered, so there is no loss of quality
 * and no dependency. The rule is an ALLOWLIST: what is not known to be needed
 * to display the picture is dropped.
 *
 * ⚠️ The EXIF orientation is not metadata for the person looking at the
 * photo: without it a portrait photo shows sideways. When the EXIF carried
 * one other than 1, a minimal EXIF holding only that orientation is written
 * back (and nothing else).
 *
 * Pure and hostile-input proof: every length is checked against the bytes
 * left, the work is linear, nothing throws and no loop can stand still. A
 * structure that cannot be read gives `null`. The result is never longer than
 * the input: the minimal EXIF is never bigger than the EXIF it replaces.
 */
import type { TypeAccepte } from "@/lib/files/r2";

/** The accepted types that are photos: everything but the PDF. */
export type TypePhoto = Exclude<TypeAccepte, "application/pdf">;

export function estPhoto(type: TypeAccepte): type is TypePhoto {
  return type !== "application/pdf";
}

/**
 * The same photo without its metadata, or `null` if its structure is not
 * readable (truncated, damaged, or not what its type says).
 */
export function nettoyerMetadonnees(
  type: TypePhoto,
  octets: Uint8Array,
): Uint8Array<ArrayBuffer> | null {
  switch (type) {
    case "image/jpeg": {
      return nettoyerJpeg(octets);
    }
    case "image/png": {
      return nettoyerPng(octets);
    }
    case "image/webp": {
      return nettoyerWebp(octets);
    }
  }
}

/* ------------------------------------------------------------------------ */
/* Helpers                                                                  */
/* ------------------------------------------------------------------------ */

const ZERO = new Uint8Array(1);

function concatener(morceaux: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;

  for (const morceau of morceaux) {
    total += morceau.length;
  }

  const sortie = new Uint8Array(total);
  let position = 0;

  for (const morceau of morceaux) {
    sortie.set(morceau, position);
    position += morceau.length;
  }

  return sortie;
}

/** Does `octets` hold this ASCII text at `position`? (Never throws.) */
function contient(
  octets: Uint8Array,
  position: number,
  texte: string,
): boolean {
  if (position + texte.length > octets.length) {
    return false;
  }

  for (let i = 0; i < texte.length; i++) {
    if (octets[position + i] !== texte.charCodeAt(i)) {
      return false;
    }
  }

  return true;
}

function u16(octets: Uint8Array, p: number, petitBoutiste: boolean): number {
  const a = octets[p] as number;
  const b = octets[p + 1] as number;

  return petitBoutiste ? a | (b << 8) : (a << 8) | b;
}

function u32(octets: Uint8Array, p: number, petitBoutiste: boolean): number {
  const haut = u16(octets, petitBoutiste ? p + 2 : p, petitBoutiste);
  const bas = u16(octets, petitBoutiste ? p : p + 2, petitBoutiste);

  return haut * 65536 + bas;
}

function ecrireU32(
  octets: Uint8Array,
  p: number,
  valeur: number,
  petitBoutiste: boolean,
): void {
  new DataView(octets.buffer, octets.byteOffset).setUint32(
    p,
    valeur,
    petitBoutiste,
  );
}

function texte(valeur: string): Uint8Array {
  return Uint8Array.from(valeur, c => c.charCodeAt(0));
}

/* ------------------------------------------------------------------------ */
/* EXIF orientation                                                         */
/* ------------------------------------------------------------------------ */

/**
 * The orientation (2 to 8) written in a TIFF block (the body of an EXIF), or
 * `null` when there is none, it is 1 (nothing to turn) or the block is not
 * well formed. Only IFD0 is read, and only if all of it fits in the block:
 * hence a TIFF block of at least 26 bytes, which is what `exifMinimal` writes
 * back, so the minimal EXIF is never bigger than the one it replaces.
 */
function orientationTiff(tiff: Uint8Array): number | null {
  const longueur = tiff.length;

  if (longueur < 8) {
    return null;
  }

  const petit = tiff[0] === 0x49 && tiff[1] === 0x49;
  const grand = tiff[0] === 0x4d && tiff[1] === 0x4d;

  if (!(petit || grand) || u16(tiff, 2, petit) !== 42) {
    return null;
  }

  const ifd = u32(tiff, 4, petit);

  if (ifd < 8 || ifd + 2 > longueur) {
    return null;
  }

  const nombre = u16(tiff, ifd, petit);

  // The entries and the offset of the next IFD (4 bytes) must all be there.
  if (ifd + 2 + nombre * 12 + 4 > longueur) {
    return null;
  }

  for (let i = 0; i < nombre; i++) {
    const entree = ifd + 2 + i * 12;

    if (u16(tiff, entree, petit) === 0x0112) {
      const valeur = u16(tiff, entree + 8, petit);
      const conforme =
        u16(tiff, entree + 2, petit) === 3 &&
        u32(tiff, entree + 4, petit) === 1;

      return conforme && valeur >= 2 && valeur <= 8 ? valeur : null;
    }
  }

  return null;
}

/** The orientation of an EXIF that may start with « Exif\0\0 ». */
function orientationExif(exif: Uint8Array): number | null {
  return orientationTiff(
    contient(exif, 0, "Exif\0\0") ? exif.subarray(6) : exif,
  );
}

/** A TIFF block of 26 bytes holding one entry: the orientation, 2 to 8. */
function tiffMinimal(orientation: number): Uint8Array {
  return Uint8Array.of(
    // Little endian, 42, IFD0 at 8.
    ...[0x49, 0x49, 0x2a, 0, 8, 0, 0, 0],
    // One entry: tag 0x0112, SHORT, count 1, the value; no next IFD.
    ...[1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0],
    ...[0, 0, 0, 0],
  );
}

/* ------------------------------------------------------------------------ */
/* JPEG                                                                     */
/* ------------------------------------------------------------------------ */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;

/** APP1 holding a minimal EXIF: 36 bytes. */
function exifJpeg(orientation: number): Uint8Array {
  const tiff = tiffMinimal(orientation);

  return concatener([
    Uint8Array.of(0xff, APP1, 0, 2 + 6 + tiff.length),
    texte("Exif\0\0"),
    tiff,
  ]);
}

/**
 * Walks the segments, keeping the ones a decoder needs: everything about the
 * picture itself (frame, tables, scans), plus the JFIF header (without its
 * thumbnail), the ICC colour profile and the Adobe colour transform. EXIF,
 * XMP, IPTC, comments, MPF and the other APPn go. Everything after the end of
 * the image goes too (a motion photo's video, a second image with its own
 * EXIF).
 */
function nettoyerJpeg(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const n = b.length;

  if (n < 4 || b[0] !== 0xff || b[1] !== SOI) {
    return null;
  }

  const morceaux: Uint8Array[] = [b.subarray(0, 2)];
  let jfifEnTete = false;
  let exifVu = false;
  let orientation: number | null = null;
  let balayage = false;
  let pos = 2;

  for (;;) {
    // A marker: 0xFF, any number of 0xFF fill bytes, then its code.
    if (pos >= n || b[pos] !== 0xff) {
      return null;
    }

    while (pos < n && b[pos] === 0xff) {
      pos++;
    }

    if (pos >= n) {
      return null;
    }

    const marqueur = b[pos] as number;
    pos++;

    if (marqueur === EOI) {
      if (!balayage) {
        return null;
      }

      morceaux.push(b.subarray(pos - 2, pos));
      if (orientation !== null) {
        morceaux.splice(jfifEnTete ? 2 : 1, 0, exifJpeg(orientation));
      }

      return concatener(morceaux);
    }

    // A stuffed zero or a second SOI is not a marker here.
    if (marqueur === 0x00 || marqueur === SOI) {
      return null;
    }

    // Markers with no length: TEM and the restart markers, meaningless
    // outside a scan.
    if (marqueur === 0x01 || (marqueur >= 0xd0 && marqueur <= 0xd7)) {
      continue;
    }

    if (pos + 2 > n) {
      return null;
    }

    const longueur = u16(b, pos, false);
    const fin = pos + longueur;

    if (longueur < 2 || fin > n) {
      return null;
    }

    const segment = b.subarray(pos - 2, fin);
    const charge = b.subarray(pos + 2, fin);

    if (marqueur >= APP0 && marqueur <= 0xef) {
      if (marqueur === APP0 && contient(charge, 0, "JFIF\0")) {
        // The header alone: a thumbnail would be a smaller copy of the
        // uncropped photo.
        if (charge.length >= 14) {
          const entete = segment.slice(0, 18);
          entete[2] = 0;
          entete[3] = 16;
          entete[16] = 0;
          entete[17] = 0;
          jfifEnTete = morceaux.length === 1;
          morceaux.push(entete);
        }
      } else if (marqueur === APP1 && contient(charge, 0, "Exif\0\0")) {
        if (!exifVu) {
          exifVu = true;
          orientation = orientationTiff(charge.subarray(6));
        }
      } else if (
        (marqueur === APP2 && contient(charge, 0, "ICC_PROFILE\0")) ||
        (marqueur === APP14 && contient(charge, 0, "Adobe"))
      ) {
        morceaux.push(segment);
      }

      pos = fin;
      continue;
    }

    // COM: the comments.
    if (marqueur === 0xfe) {
      pos = fin;
      continue;
    }

    if (marqueur !== SOS) {
      morceaux.push(segment);
      pos = fin;
      continue;
    }

    // A scan: its header then the entropy-coded data, up to the next marker.
    // Inside, 0xFF is followed by 0x00 (stuffing) or a restart marker.
    balayage = true;
    let i = fin;

    for (;;) {
      i = b.indexOf(0xff, i);

      if (i === -1) {
        return null;
      }

      let j = i + 1;

      while (j < n && b[j] === 0xff) {
        j++;
      }

      if (j >= n) {
        return null;
      }

      const suite = b[j] as number;

      if (suite === 0x00 || (suite >= 0xd0 && suite <= 0xd7)) {
        i = j + 1;
        continue;
      }

      break;
    }

    morceaux.push(b.subarray(pos - 2, i));
    pos = i;
  }
}

/* ------------------------------------------------------------------------ */
/* PNG                                                                      */
/* ------------------------------------------------------------------------ */

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The chunks kept: the critical ones, transparency, colour (profile, gamma,
 * chromaticities, sRGB, cICP and the HDR levels), the print density and the
 * animation. Everything else (text, time, eXIf, histogram, suggested
 * palette, unknown ancillary chunks…) goes.
 */
const BLOCS_PNG: ReadonlySet<string> = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "gAMA",
  "cHRM",
  "sRGB",
  "iCCP",
  "cICP",
  "mDCV",
  "cLLI",
  "pHYs",
  "acTL",
  "fcTL",
  "fdAT",
]);

let tableCrc: Uint32Array | undefined;

/** CRC-32 of the PNG standard, over `octets`. */
function crc32(octets: Uint8Array): number {
  if (tableCrc === undefined) {
    tableCrc = new Uint32Array(256);

    for (let n = 0; n < 256; n++) {
      let c = n;

      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
      }

      tableCrc[n] = c >>> 0;
    }
  }

  let crc = 0xff_ff_ff_ff;

  for (const octet of octets) {
    crc = (tableCrc[(crc ^ octet) & 0xff] as number) ^ (crc >>> 8);
  }

  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** An eXIf chunk holding a minimal EXIF: 38 bytes. */
function exifPng(orientation: number): Uint8Array {
  const tiff = tiffMinimal(orientation);
  const bloc = new Uint8Array(12 + tiff.length);
  ecrireU32(bloc, 0, tiff.length, false);
  bloc.set(texte("eXIf"), 4);
  bloc.set(tiff, 8);
  ecrireU32(
    bloc,
    8 + tiff.length,
    crc32(bloc.subarray(4, 8 + tiff.length)),
    false,
  );

  return bloc;
}

function nettoyerPng(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const n = b.length;

  if (n < 8 || SIGNATURE_PNG.some((octet, i) => b[i] !== octet)) {
    return null;
  }

  const morceaux: Uint8Array[] = [b.subarray(0, 8)];
  let premierIdat = -1;
  let exifVu = false;
  let orientation: number | null = null;
  let pos = 8;

  // A chunk: length (4), type (4), data, CRC (4). Not read again: a wrong
  // CRC is the decoder's to find, and the bytes are copied as they are.
  while (pos + 12 <= n) {
    const longueur = u32(b, pos, false);

    if (longueur > n - pos - 12) {
      return null;
    }

    const type = String.fromCharCode(
      b[pos + 4] as number,
      b[pos + 5] as number,
      b[pos + 6] as number,
      b[pos + 7] as number,
    );

    if (!/^[A-Za-z]{4}$/.test(type)) {
      return null;
    }

    // The first chunk is the header, 13 bytes.
    if (pos === 8 && (type !== "IHDR" || longueur !== 13)) {
      return null;
    }

    const debutDonnees = pos + 8;
    const fin = debutDonnees + longueur + 4;

    if (type === "eXIf") {
      if (!exifVu) {
        exifVu = true;
        orientation = orientationTiff(
          b.subarray(debutDonnees, debutDonnees + longueur),
        );
      }
    } else if (BLOCS_PNG.has(type)) {
      if (type === "IDAT" && premierIdat === -1) {
        premierIdat = morceaux.length;
      }

      morceaux.push(b.subarray(pos, fin));
    } else if (type.charCodeAt(0) < 0x61) {
      // An unknown CRITICAL chunk (capital first letter): the picture cannot
      // be shown without it, and it cannot be told what it does.
      return null;
    }

    pos = fin;

    if (type === "IEND") {
      if (premierIdat === -1) {
        return null;
      }

      if (orientation !== null) {
        morceaux.splice(premierIdat, 0, exifPng(orientation));
      }

      return concatener(morceaux);
    }
  }

  return null;
}

/* ------------------------------------------------------------------------ */
/* WebP                                                                     */
/* ------------------------------------------------------------------------ */

const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

/**
 * The size of the data of the chunk starting at `pos` (fourcc, size on 4
 * bytes little endian, data), or -1 if it does not fit before `fin`.
 */
function tailleBlocWebp(b: Uint8Array, pos: number, fin: number): number {
  if (pos + 8 > fin) {
    return -1;
  }

  const taille = u32(b, pos + 4, true);

  return pos + 8 + taille > fin ? -1 : taille;
}

/** What follows the chunk: its data and the padding byte of an odd size. */
function suivantWebp(pos: number, taille: number, fin: number): number {
  return Math.min(pos + 8 + taille + (taille & 1), fin);
}

/** The chunk at `pos`, followed by its padding byte when its size is odd. */
function bloc(
  b: Uint8Array,
  pos: number,
  taille: number,
  sortie: Uint8Array[],
): void {
  sortie.push(b.subarray(pos, pos + 8 + taille));

  if (taille & 1) {
    sortie.push(ZERO);
  }
}

/**
 * An animation frame, keeping only its pixel data: it has no place for
 * metadata but could carry unknown chunks. The 16 bytes of the frame header
 * are copied, the size is written again.
 */
function imagette(
  b: Uint8Array,
  pos: number,
  taille: number,
  sortie: Uint8Array[],
): boolean {
  const debut = pos + 8;
  const fin = debut + taille;

  if (taille < 16) {
    return false;
  }

  const contenu: Uint8Array[] = [b.subarray(debut, debut + 16)];
  let p = debut + 16;

  while (p < fin) {
    const t = tailleBlocWebp(b, p, fin);

    if (t === -1) {
      return false;
    }

    if (
      contient(b, p, "ALPH") ||
      contient(b, p, "VP8 ") ||
      contient(b, p, "VP8L")
    ) {
      bloc(b, p, t, contenu);
    }

    p = suivantWebp(p, t, fin);
  }

  const total = contenu.reduce((somme, c) => somme + c.length, 0);
  const entete = concatener([texte("ANMF"), new Uint8Array(4)]);
  ecrireU32(entete, 4, total, true);
  sortie.push(entete, ...contenu);

  return true;
}

/** « EXIF » chunk holding a minimal EXIF: 34 bytes. */
function exifWebp(orientation: number): Uint8Array {
  const tiff = tiffMinimal(orientation);
  const bloc = concatener([texte("EXIF"), new Uint8Array(4), tiff]);
  ecrireU32(bloc, 4, tiff.length, true);

  return bloc;
}

/**
 * Keeps the image (`VP8 `, `VP8L`, the frames of an animation with their
 * alpha), the extended header, the colour profile and the animation header.
 * EXIF, XMP and unknown chunks go, the matching flags of the extended header
 * are cleared and the RIFF size is written again.
 */
function nettoyerWebp(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const n = b.length;

  if (n < 12 || !contient(b, 0, "RIFF") || !contient(b, 8, "WEBP")) {
    return null;
  }

  // What the RIFF says it holds; what comes after is not part of the file.
  const fin = u32(b, 4, true) + 8;

  if (fin > n || fin < 12) {
    return null;
  }

  const morceaux: Uint8Array[] = [];
  let entete = -1;
  let image = false;
  let exifVu = false;
  let orientation: number | null = null;
  let pos = 12;

  while (pos < fin) {
    const taille = tailleBlocWebp(b, pos, fin);

    if (taille === -1) {
      return null;
    }

    const debutDonnees = pos + 8;

    if (contient(b, pos, "VP8X")) {
      // Ten bytes: the flags, then the canvas size.
      if (entete !== -1 || taille < 10) {
        return null;
      }

      const copie = b.slice(pos, pos + 8 + taille);
      copie[8] = (copie[8] as number) & ~(VP8X_EXIF | VP8X_XMP);
      entete = morceaux.length;
      morceaux.push(copie);

      if (taille & 1) {
        morceaux.push(ZERO);
      }
    } else if (contient(b, pos, "VP8 ") || contient(b, pos, "VP8L")) {
      image = true;
      bloc(b, pos, taille, morceaux);
    } else if (contient(b, pos, "ANMF")) {
      image = true;

      if (!imagette(b, pos, taille, morceaux)) {
        return null;
      }
    } else if (
      contient(b, pos, "ALPH") ||
      contient(b, pos, "ANIM") ||
      contient(b, pos, "ICCP")
    ) {
      bloc(b, pos, taille, morceaux);
    } else if (contient(b, pos, "EXIF") && !exifVu) {
      exifVu = true;
      orientation = orientationExif(
        b.subarray(debutDonnees, debutDonnees + taille),
      );
    }

    pos = suivantWebp(pos, taille, fin);
  }

  if (!image) {
    return null;
  }

  // An EXIF only exists beside an extended header: without one there is no
  // place to give the orientation back.
  if (orientation !== null && entete !== -1) {
    const drapeaux = morceaux[entete] as Uint8Array;
    drapeaux[8] = (drapeaux[8] as number) | VP8X_EXIF;
    morceaux.push(exifWebp(orientation));
  }

  const corps = concatener(morceaux);
  const sortie = new Uint8Array(12 + corps.length);
  sortie.set(texte("RIFF"), 0);
  ecrireU32(sortie, 4, 4 + corps.length, true);
  sortie.set(texte("WEBP"), 8);
  sortie.set(corps, 12);

  return sortie;
}
