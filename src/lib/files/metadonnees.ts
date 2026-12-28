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
 * left, the work is linear, nothing throws and no loop can stand still. The
 * result is written straight into ONE buffer of the size of the input, never
 * collected piece by piece: millions of tiny segments cost no more memory than
 * one big one, so no cap on their number is needed. A structure that cannot be
 * read gives `null`.
 *
 * The result is never longer than the input (the minimal EXIF is never bigger
 * than the EXIF it replaces), but for ONE byte in one case: a WebP whose last
 * chunk has an odd size and lacks its padding byte gets it back. Such a file
 * has an odd length, so the result still fits in `TAILLE_MAX`, which is even.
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

/** The cleaned photo, written from start to end into a single buffer. */
class Sortie {
  readonly octets: Uint8Array<ArrayBuffer>;
  longueur = 0;

  /** One byte more than the input: the padding of a WebP (see the header). */
  constructor(source: Uint8Array) {
    this.octets = new Uint8Array(source.length + 1);
  }

  ajouter(morceau: Uint8Array): void {
    this.octets.set(morceau, this.longueur);
    this.longueur += morceau.length;
  }

  /** Slips `morceau` in at `position`, moving what follows. */
  inserer(position: number, morceau: Uint8Array): void {
    this.octets.copyWithin(position + morceau.length, position, this.longueur);
    this.octets.set(morceau, position);
    this.longueur += morceau.length;
  }

  resultat(): Uint8Array<ArrayBuffer> {
    return this.octets.subarray(0, this.longueur);
  }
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
    if (octets[position + i] !== texte.codePointAt(i)) {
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

/** The four letters naming a PNG or WebP chunk. */
function code4(octets: Uint8Array, p: number): string {
  return String.fromCodePoint(...octets.subarray(p, p + 4));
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
  const petit = contient(tiff, 0, "II");

  if (
    tiff.length < 8 ||
    !(petit || contient(tiff, 0, "MM")) ||
    u16(tiff, 2, petit) !== 42
  ) {
    return null;
  }

  const ifd = u32(tiff, 4, petit);

  if (ifd < 8 || ifd + 2 > tiff.length) {
    return null;
  }

  const entrees = ifd + 2;
  const fin = entrees + u16(tiff, ifd, petit) * 12;

  // The entries and the offset of the next IFD (4 bytes) must all be there.
  if (fin + 4 > tiff.length) {
    return null;
  }

  for (let entree = entrees; entree < fin; entree += 12) {
    if (u16(tiff, entree, petit) === 0x0112) {
      return orientationEntree(tiff, entree, petit);
    }
  }

  return null;
}

/** The value of the orientation entry: one SHORT, from 2 to 8. */
function orientationEntree(
  tiff: Uint8Array,
  entree: number,
  petit: boolean,
): number | null {
  const valeur = u16(tiff, entree + 8, petit);
  const conforme =
    u16(tiff, entree + 2, petit) === 3 && u32(tiff, entree + 4, petit) === 1;

  return conforme && valeur >= 2 && valeur <= 8 ? valeur : null;
}

/** The orientation of an EXIF that may start with « Exif\0\0 ». */
function orientationExif(exif: Uint8Array): number | null {
  return orientationTiff(
    contient(exif, 0, "Exif\0\0") ? exif.subarray(6) : exif,
  );
}

/**
 * A TIFF block of 26 bytes: little endian, 42, IFD0 at 8, then one entry (tag
 * 0x0112, SHORT, count 1, the value at 18) and no next IFD.
 */
const TIFF_MINIMAL = [
  0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0,
];

/** `avant` (a segment or chunk header), then a TIFF of this orientation. */
function exifMinimal(
  avant: readonly number[],
  orientation: number,
): Uint8Array {
  const exif = Uint8Array.from([...avant, ...TIFF_MINIMAL]);
  exif[avant.length + 18] = orientation;

  return exif;
}

/* ------------------------------------------------------------------------ */
/* JPEG                                                                     */
/* ------------------------------------------------------------------------ */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const DNL = 0xdc;
const DRI = 0xdd;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;

/**
 * The frame headers, tables and conditioning a decoder needs: C0 to CF (SOFn,
 * DHT, DAC) except C8, which is reserved, then DQT.
 */
const IMAGE_JPEG: ReadonlySet<number> = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd,
  0xce, 0xcf, 0xdb,
]);

/** The header of an APP1 holding a minimal EXIF: 36 bytes in all. */
const APP1_EXIF = [0xff, APP1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0];

interface JpegEnCours {
  readonly b: Uint8Array;
  readonly sortie: Sortie;
  /** Where an EXIF goes: after SOI, or after the JFIF header that follows. */
  placeExif: number;
  /** `undefined` until an EXIF was met: only the first one counts. */
  orientation: number | null | undefined;
  balayage: boolean;
}

function estReprise(marqueur: number): boolean {
  return marqueur >= 0xd0 && marqueur <= 0xd7;
}

/**
 * A marker: 0xFF, any number of 0xFF fill bytes, then its code. The position
 * of that code, or -1 if there is no marker at `pos`.
 */
function positionMarqueur(b: Uint8Array, pos: number): number {
  if (b[pos] !== 0xff) {
    return -1;
  }

  let p = pos + 1;

  while (b[p] === 0xff) {
    p++;
  }

  return p < b.length ? p : -1;
}

/**
 * The end of the segment whose code is at `code` (its length counts itself, on
 * two bytes), or -1 if it does not fit. A stuffed zero or a second SOI is not
 * a segment.
 */
function finSegment(b: Uint8Array, code: number): number {
  if (b[code] === 0x00 || b[code] === SOI || code + 3 > b.length) {
    return -1;
  }

  const longueur = u16(b, code + 1, false);
  const fin = code + 1 + longueur;

  return longueur < 2 || fin > b.length ? -1 : fin;
}

/**
 * The end of the entropy-coded data starting at `pos`: the next marker, or -1
 * if there is none. Inside, 0xFF is followed by 0x00 (stuffing) or a restart
 * marker.
 */
function finBalayage(b: Uint8Array, pos: number): number {
  let i = b.indexOf(0xff, pos);

  while (i !== -1) {
    const code = positionMarqueur(b, i);

    if (code === -1) {
      return -1;
    }

    const suite = b[code] as number;

    if (suite !== 0x00 && !estReprise(suite)) {
      return i;
    }

    i = b.indexOf(0xff, code + 1);
  }

  return -1;
}

/** The segment at `debut`, cut after the first `utiles` bytes of its load. */
function segmentCoupe(
  b: Uint8Array,
  debut: number,
  utiles: number,
): Uint8Array {
  const segment = b.slice(debut, debut + 4 + utiles);
  segment[2] = 0;
  segment[3] = 2 + utiles;

  return segment;
}

/** The JFIF header alone: a thumbnail would be a copy of the uncropped photo. */
function garderJfif(etat: JpegEnCours, debut: number): void {
  const entete = segmentCoupe(etat.b, debut, 14);
  entete[16] = 0;
  entete[17] = 0;

  if (etat.sortie.longueur === 2) {
    etat.placeExif = 2 + entete.length;
  }

  etat.sortie.ajouter(entete);
}

/**
 * An APPn: the JFIF header, the ICC profile and the 12 bytes of the Adobe
 * colour transform are kept, the first EXIF gives its orientation. XMP, IPTC,
 * MPF and the others go.
 */
function trierApplication(etat: JpegEnCours, debut: number, fin: number): void {
  const { b, sortie } = etat;
  const charge = b.subarray(debut + 4, fin);

  switch (b[debut + 1]) {
    case APP0: {
      if (contient(charge, 0, "JFIF\0") && charge.length >= 14) {
        garderJfif(etat, debut);
      }

      break;
    }
    case APP1: {
      if (contient(charge, 0, "Exif\0\0") && etat.orientation === undefined) {
        etat.orientation = orientationExif(charge);
      }

      break;
    }
    case APP2: {
      if (contient(charge, 0, "ICC_PROFILE\0")) {
        sortie.ajouter(b.subarray(debut, fin));
      }

      break;
    }
    case APP14: {
      if (contient(charge, 0, "Adobe") && charge.length >= 12) {
        sortie.ajouter(segmentCoupe(b, debut, 12));
      }

      break;
    }
  }
}

/**
 * Handles the segment whose code is at `code`, and returns the position after
 * it (after its data too for a scan), or -1 if it cannot be read.
 */
function trierSegment(etat: JpegEnCours, code: number): number {
  const { b, sortie } = etat;
  const marqueur = b[code] as number;

  // Markers with no length: TEM and the restart markers, meaningless outside
  // a scan.
  if (marqueur === 0x01 || estReprise(marqueur)) {
    return code + 1;
  }

  const debut = code - 1;
  const fin = finSegment(b, code);

  if (fin === -1) {
    return -1;
  }

  if (marqueur === SOS) {
    const suite = finBalayage(b, fin);

    if (suite !== -1) {
      etat.balayage = true;
      sortie.ajouter(b.subarray(debut, suite));
    }

    return suite;
  }

  if (marqueur === DRI || marqueur === DNL) {
    // The restart interval or the number of lines, on two bytes: nothing else
    // fits in it.
    if (fin - debut !== 6) {
      return -1;
    }

    sortie.ajouter(b.subarray(debut, fin));
  } else if (IMAGE_JPEG.has(marqueur)) {
    sortie.ajouter(b.subarray(debut, fin));
  } else {
    trierApplication(etat, debut, fin);
  }

  return fin;
}

/**
 * Walks the segments, keeping the ones a decoder needs: the frame, the tables,
 * the scans, and the few APPn of `trierApplication`. The comments, the
 * reserved markers and the extensions (JPGn, hierarchical…) go, like
 * everything after the end of the image (a motion photo's video, a second
 * image with its own EXIF).
 */
function nettoyerJpeg(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (b[0] !== 0xff || b[1] !== SOI) {
    return null;
  }

  const sortie = new Sortie(b);
  const etat: JpegEnCours = {
    b,
    sortie,
    placeExif: 2,
    orientation: undefined,
    balayage: false,
  };
  sortie.ajouter(b.subarray(0, 2));
  let code = positionMarqueur(b, 2);

  while (code !== -1 && b[code] !== EOI) {
    const suite = trierSegment(etat, code);
    code = suite === -1 ? -1 : positionMarqueur(b, suite);
  }

  if (code === -1 || !etat.balayage) {
    return null;
  }

  sortie.ajouter(b.subarray(code - 1, code + 1));

  if (etat.orientation) {
    sortie.inserer(etat.placeExif, exifMinimal(APP1_EXIF, etat.orientation));
  }

  return sortie.resultat();
}

/* ------------------------------------------------------------------------ */
/* PNG                                                                      */
/* ------------------------------------------------------------------------ */

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The chunks kept, with the size of those that have a fixed one (`null`: any):
 * the critical ones, transparency, colour (profile, gamma, chromaticities,
 * sRGB, cICP and the HDR levels), the print density and the animation.
 * Everything else (text, time, eXIf, histogram, suggested palette, unknown
 * ancillary chunks…) goes.
 */
const BLOCS_PNG: ReadonlyMap<string, number | null> = new Map([
  ["IHDR", 13],
  ["PLTE", null],
  ["IDAT", null],
  ["IEND", 0],
  ["tRNS", null],
  ["gAMA", 4],
  ["cHRM", 32],
  ["sRGB", 1],
  ["iCCP", null],
  ["cICP", 4],
  ["mDCV", 24],
  ["cLLI", 8],
  ["pHYs", 9],
  ["acTL", 8],
  ["fcTL", 26],
  ["fdAT", null],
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
  const corps = exifMinimal([0x65, 0x58, 0x49, 0x66], orientation);
  const bloc = new Uint8Array(corps.length + 8);
  ecrireU32(bloc, 0, TIFF_MINIMAL.length, false);
  bloc.set(corps, 4);
  ecrireU32(bloc, 4 + corps.length, crc32(corps), false);

  return bloc;
}

interface Bloc {
  readonly type: string;
  readonly debut: number;
  readonly donnees: Uint8Array;
  /** Where the next chunk starts. */
  readonly suite: number;
}

/**
 * The chunk at `pos`: length (4), type (4), data, CRC (4). `null` if it does
 * not fit. The CRC is not checked: a wrong one is the decoder's to find, and
 * the bytes are copied as they are.
 */
function lireBlocPng(b: Uint8Array, pos: number): Bloc | null {
  if (pos + 12 > b.length) {
    return null;
  }

  const longueur = u32(b, pos, false);
  const type = code4(b, pos + 4);

  if (longueur > b.length - pos - 12 || !/^[A-Za-z]{4}$/.test(type)) {
    return null;
  }

  const fin = pos + 8 + longueur;

  return {
    type,
    debut: pos,
    donnees: b.subarray(pos + 8, fin),
    suite: fin + 4,
  };
}

/**
 * Is this chunk to be kept? `null` when the photo is to be refused: a CRITICAL
 * chunk (capital first letter) that is unknown or not of its size. The picture
 * cannot be shown without it, and it cannot be told what it does.
 */
function garderBlocPng(bloc: Bloc): boolean | null {
  const taille = BLOCS_PNG.get(bloc.type);

  if (taille === null || taille === bloc.donnees.length) {
    return true;
  }

  return /^[A-Z]/.test(bloc.type) ? null : false;
}

function nettoyerPng(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  // The signature, then the header first.
  if (SIGNATURE_PNG.some((o, i) => b[i] !== o) || !contient(b, 12, "IHDR")) {
    return null;
  }

  const sortie = new Sortie(b);
  sortie.ajouter(b.subarray(0, 8));
  let placeExif = -1;
  let orientation: number | null | undefined;
  let bloc = lireBlocPng(b, 8);

  while (bloc !== null) {
    const garder = garderBlocPng(bloc);

    if (garder === null) {
      return null;
    }

    if (bloc.type === "IDAT" && placeExif === -1) {
      placeExif = sortie.longueur;
    }

    if (garder) {
      sortie.ajouter(b.subarray(bloc.debut, bloc.suite));
    } else if (bloc.type === "eXIf" && orientation === undefined) {
      orientation = orientationTiff(bloc.donnees);
    }

    if (bloc.type === "IEND") {
      return finirPng(sortie, placeExif, orientation);
    }

    bloc = lireBlocPng(b, bloc.suite);
  }

  return null;
}

/** The orientation goes before the image data; without any, no photo. */
function finirPng(
  sortie: Sortie,
  placeExif: number,
  orientation: number | null | undefined,
): Uint8Array<ArrayBuffer> | null {
  if (placeExif === -1) {
    return null;
  }

  if (orientation) {
    sortie.inserer(placeExif, exifPng(orientation));
  }

  return sortie.resultat();
}

/* ------------------------------------------------------------------------ */
/* WebP                                                                     */
/* ------------------------------------------------------------------------ */

const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

const ZERO = new Uint8Array(1);

/** The header of an « EXIF » chunk holding a minimal EXIF: 34 bytes in all. */
const BLOC_EXIF = [0x45, 0x58, 0x49, 0x46, TIFF_MINIMAL.length, 0, 0, 0];

/** The chunks of an image, with their size when it is fixed. */
const BLOCS_IMAGETTE: ReadonlyMap<string, number | null> = new Map([
  ["ALPH", null],
  ["VP8 ", null],
  ["VP8L", null],
]);

/** Those of the file: the same, the headers and the colour profile. */
const BLOCS_WEBP: ReadonlyMap<string, number | null> = new Map([
  ...BLOCS_IMAGETTE,
  ["VP8X", 10],
  ["ANIM", 6],
  ["ICCP", null],
]);

/**
 * The chunk at `pos` (type, size on 4 bytes little endian, data, a padding
 * byte if the size is odd), or `null` if it does not fit before `fin`. The
 * padding byte may be missing at the very end.
 */
function lireBlocWebp(b: Uint8Array, pos: number, fin: number): Bloc | null {
  if (pos + 8 > fin) {
    return null;
  }

  const taille = u32(b, pos + 4, true);
  const finDonnees = pos + 8 + taille;

  if (finDonnees > fin) {
    return null;
  }

  return {
    type: code4(b, pos),
    debut: pos,
    donnees: b.subarray(pos + 8, finDonnees),
    suite: Math.min(finDonnees + (taille & 1), fin),
  };
}

/**
 * Copies the chunk, padded, if it is one of `permis`; otherwise it is dropped.
 * `false` when the photo is to be refused: a chunk not of its size, or there
 * twice (`VP8 ` and `VP8L` being the same thing, the image): what no decoder
 * reads could hold anything.
 */
function trierBlocWebp(
  b: Uint8Array,
  bloc: Bloc,
  permis: ReadonlyMap<string, number | null>,
  vus: Set<string>,
  sortie: Sortie,
): boolean {
  const taille = permis.get(bloc.type);

  if (taille === undefined) {
    return true;
  }

  const role = bloc.type === "VP8L" ? "VP8 " : bloc.type;

  if (vus.has(role) || (taille !== null && taille !== bloc.donnees.length)) {
    return false;
  }

  vus.add(role);
  sortie.ajouter(b.subarray(bloc.debut, bloc.debut + 8 + bloc.donnees.length));

  if (bloc.donnees.length & 1) {
    sortie.ajouter(ZERO);
  }

  return true;
}

/**
 * An animation frame, keeping only its pixel data: it has no place for
 * metadata but could carry unknown chunks. The 16 bytes of the frame header
 * are copied, the size is written again. `false` if it cannot be read.
 */
function trierImagette(b: Uint8Array, imagette: Bloc, sortie: Sortie): boolean {
  const donnees = imagette.debut + 8;
  const fin = donnees + imagette.donnees.length;

  if (donnees + 16 > fin) {
    return false;
  }

  const debut = sortie.longueur;
  const vus = new Set<string>();
  sortie.ajouter(b.subarray(imagette.debut, donnees + 16));
  let pos = donnees + 16;

  while (pos < fin) {
    const bloc = lireBlocWebp(b, pos, fin);

    if (bloc === null || !trierBlocWebp(b, bloc, BLOCS_IMAGETTE, vus, sortie)) {
      return false;
    }

    pos = bloc.suite;
  }

  ecrireU32(sortie.octets, debut + 4, sortie.longueur - debut - 8, true);

  return true;
}

/**
 * Clears the flags of what was dropped in the extended header at `entete`, and
 * gives the orientation back. An EXIF only exists beside an extended header:
 * without one (-1) there is no place for it.
 */
function finirEnTeteWebp(
  sortie: Sortie,
  entete: number,
  orientation: number | null | undefined,
): void {
  if (entete === -1) {
    return;
  }

  const drapeaux = sortie.octets[entete + 8] as number;
  const gardes = drapeaux & ~(VP8X_EXIF | VP8X_XMP);
  sortie.octets[entete + 8] = orientation ? gardes | VP8X_EXIF : gardes;

  if (orientation) {
    sortie.ajouter(exifMinimal(BLOC_EXIF, orientation));
  }
}

/**
 * Where the RIFF says it ends (what comes after is not part of the file), or
 * -1 if this is not a whole WebP.
 */
function finRiff(b: Uint8Array): number {
  if (!contient(b, 0, "RIFF") || !contient(b, 8, "WEBP")) {
    return -1;
  }

  const fin = u32(b, 4, true) + 8;

  return fin > b.length ? -1 : fin;
}

/**
 * Keeps the image (`VP8 `, `VP8L`, or the frames of an animation, with their
 * alpha), the extended header, the colour profile and the animation header.
 * EXIF, XMP and unknown chunks go, the matching flags of the extended header
 * are cleared and the RIFF size is written again.
 */
function nettoyerWebp(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const fin = finRiff(b);

  if (fin === -1) {
    return null;
  }

  const sortie = new Sortie(b);
  const vus = new Set<string>();
  sortie.ajouter(b.subarray(0, 12));
  let entete = -1;
  let animee = false;
  let orientation: number | null | undefined;
  let pos = 12;

  while (pos < fin) {
    const bloc = lireBlocWebp(b, pos, fin);

    if (bloc === null) {
      return null;
    }

    if (bloc.type === "VP8X") {
      entete = sortie.longueur;
    } else if (bloc.type === "EXIF" && orientation === undefined) {
      orientation = orientationExif(bloc.donnees);
    }

    animee ||= bloc.type === "ANMF";
    const lisible =
      bloc.type === "ANMF"
        ? trierImagette(b, bloc, sortie)
        : trierBlocWebp(b, bloc, BLOCS_WEBP, vus, sortie);

    if (!lisible) {
      return null;
    }

    pos = bloc.suite;
  }

  // One image, or an animation: neither is not a photo, and nothing shows the
  // single image of an animated file.
  if (vus.has("VP8 ") === animee) {
    return null;
  }

  finirEnTeteWebp(sortie, entete, orientation);
  ecrireU32(sortie.octets, 4, sortie.longueur - 8, true);

  return sortie.resultat();
}
