import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { estPhoto, nettoyerMetadonnees } from "@/lib/files/metadonnees";
import { TAILLE_MAX } from "@/lib/files/r2";

/* ------------------------------------------------------------------------ */
/* Real photos, made by sharp                                               */
/* ------------------------------------------------------------------------ */

const LARGEUR = 64;
const HAUTEUR = 48;
const SECRET = "Maison Dupont";

function pixels(canaux: 3 | 4): Buffer {
  const octets = Buffer.alloc(LARGEUR * HAUTEUR * canaux);

  for (let i = 0; i < octets.length; i++) {
    octets[i] = (i * 7 + (i >> 5)) & 0xff;
  }

  return octets;
}

const EXIF = {
  IFD0: { Copyright: SECRET, Make: "CamCo" },
  IFD3: {
    GPSLatitudeRef: "N",
    GPSLatitude: "48/1 51/1 24/1",
    GPSLongitudeRef: "E",
    GPSLongitude: "2/1 21/1 7/1",
  },
};

type Format = "jpeg" | "png" | "webp";

const TYPES = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

/** A real photo with GPS, EXIF and XMP; `orientation` rides in its EXIF. */
async function photo(
  format: Format,
  options: {
    orientation?: number;
    canaux?: 3 | 4;
    profil?: boolean;
    progressif?: boolean;
  } = {},
): Promise<Uint8Array> {
  const canaux = options.canaux ?? 3;
  let image = sharp(pixels(canaux), {
    raw: { width: LARGEUR, height: HAUTEUR, channels: canaux },
  })
    .withExif(EXIF)
    .withXmp(`<x:xmpmeta>${SECRET}</x:xmpmeta>`);

  if (options.orientation !== undefined) {
    image = image.withMetadata({ orientation: options.orientation });
  }

  if (options.profil) {
    image = image.withIccProfile("srgb");
  }

  const sortie =
    format === "jpeg"
      ? image.jpeg({ progressive: options.progressif ?? false })
      : image[format]();

  return new Uint8Array(await sortie.toBuffer());
}

/** What the image decodes to, without applying any orientation. */
async function decode(octets: Uint8Array): Promise<Buffer> {
  return sharp(octets).raw().toBuffer();
}

function contientTexte(octets: Uint8Array, texte: string): boolean {
  return Buffer.from(octets).includes(texte);
}

/* ------------------------------------------------------------------------ */
/* Bytes built by hand                                                      */
/* ------------------------------------------------------------------------ */

type Octets = ArrayLike<number>;

const ascii = (texte: string): number[] =>
  [...texte].map(c => c.codePointAt(0) as number);

function cat(...parts: Octets[]): Uint8Array {
  const sortie = new Uint8Array(
    parts.reduce((somme, p) => somme + p.length, 0),
  );
  let position = 0;

  for (const part of parts) {
    sortie.set(part, position);
    position += part.length;
  }

  return sortie;
}

const u32be = (n: number): number[] => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const u32le = (n: number): number[] => u32be(n).reverse();

/** A TIFF block with the given IFD0 entries: [tag, type, count, value]. */
function tiff(
  entrees: readonly (readonly [number, number, number, number])[],
  options: { ordre?: "II" | "MM"; ifd?: number; suivant?: boolean } = {},
): Uint8Array {
  const petit = (options.ordre ?? "II") === "II";
  const u16 = (n: number) => (petit ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (petit ? u32le(n) : u32be(n));
  const ifd = options.ifd ?? 8;

  return cat(
    ascii(options.ordre ?? "II"),
    u16(42),
    u32(ifd),
    new Array(Math.max(0, ifd - 8)).fill(0),
    u16(entrees.length),
    entrees.flatMap(([tag, type, nombre, valeur]) => [
      ...u16(tag),
      ...u16(type),
      ...u32(nombre),
      ...u16(valeur),
      0,
      0,
    ]),
    options.suivant === false ? [] : [0, 0, 0, 0],
  );
}

const ORIENTATION = (valeur: number) =>
  [0x0112, 3, 1, valeur] as [number, number, number, number];

/* JPEG */

const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];

function seg(marqueur: number, charge: Octets = []): Uint8Array {
  const longueur = charge.length + 2;

  return cat([0xff, marqueur, longueur >> 8, longueur & 255], charge);
}

const JFIF = seg(0xe0, [
  ...ascii("JFIF\0"),
  1,
  1,
  0,
  0,
  72,
  0,
  72,
  0,
  0,
  ...ascii("miniature"),
]);
const JFIF_SANS_MINIATURE = cat(JFIF.subarray(0, 18));
JFIF_SANS_MINIATURE[3] = 16;
JFIF_SANS_MINIATURE[17] = 0;
JFIF_SANS_MINIATURE[16] = 0;
const SOF = seg(0xc2, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
const DQT = seg(0xdb, [0, 1, 2, 3]);
const DHT = seg(0xc4, [0, 1, 2, 3]);
const SOS = seg(0xda, [1, 1, 0, 0, 63, 0]);
/** Stuffed bytes, a restart marker, then plain data. */
const DONNEES = [0x12, 0xff, 0x00, 0xff, 0xd0, 0x34, 0xff, 0x00];
const ICC = [
  seg(0xe2, [...ascii("ICC_PROFILE\0"), 1, 2, 9, 9]),
  seg(0xe2, [...ascii("ICC_PROFILE\0"), 2, 2, 8, 8]),
];
const ADOBE = seg(0xee, [...ascii("Adobe"), 0, 100, 0, 0, 0, 0, 2]);

function exifJpeg(...parts: Octets[]): Uint8Array {
  return seg(0xe1, [...ascii("Exif\0\0"), ...cat(...parts)]);
}

/** SOI, the segments, one scan, EOI. */
function jpeg(...segments: Octets[]): Uint8Array {
  return cat(SOI, ...segments, SOF, DQT, SOS, DONNEES, EOI);
}

/** The expected result: the image alone. */
const IMAGE = [SOF, DQT, SOS, DONNEES, EOI] as const;

const EXIF_MINIMAL = (valeur: number) =>
  exifJpeg(tiff([ORIENTATION(valeur)], { suivant: true }));

function nettoyer(type: Format, octets: Uint8Array): Uint8Array | null {
  return nettoyerMetadonnees(TYPES[type], octets);
}

function jpegNettoye(octets: Uint8Array): Uint8Array {
  return nettoyer("jpeg", octets) as Uint8Array;
}

/* ------------------------------------------------------------------------ */
/* Real photos                                                              */
/* ------------------------------------------------------------------------ */

describe.each(["jpeg", "png", "webp"] as const)(
  "une vraie photo %s",
  format => {
    it("⚠️ perd position GPS, EXIF et XMP, garde ses pixels et ne grossit pas", async () => {
      const source = await photo(format);
      const avant = await sharp(source).metadata();
      expect(avant.exif).toBeDefined();
      expect(avant.xmp).toBeDefined();
      expect(contientTexte(source, SECRET)).toBe(true);

      const propre = nettoyer(format, source) as Uint8Array;
      const apres = await sharp(propre).metadata();

      expect(apres.exif).toBeUndefined();
      expect(apres.xmp).toBeUndefined();
      expect(contientTexte(propre, SECRET)).toBe(false);
      expect(apres.width).toBe(LARGEUR);
      expect(apres.height).toBe(HAUTEUR);
      expect(propre.length).toBeLessThan(source.length);
      expect((await decode(propre)).equals(await decode(source))).toBe(true);
    });

    it("⚠️ garde l'orientation, et elle seule, pour que la photo ne soit pas couchée", async () => {
      const source = await photo(format, { orientation: 6 });
      const propre = nettoyer(format, source) as Uint8Array;
      const apres = await sharp(propre).metadata();

      expect((await sharp(source).metadata()).orientation).toBe(6);
      expect(apres.orientation).toBe(6);
      // Only the entry of the orientation: no GPS, no copyright.
      expect(apres.exif?.length).toBeLessThanOrEqual(40);
      expect(contientTexte(propre, SECRET)).toBe(false);
      expect(propre.length).toBeLessThanOrEqual(source.length);
      expect((await decode(propre)).equals(await decode(source))).toBe(true);
    });

    it("garde la transparence et le profil de couleur", async () => {
      const source = await photo(format, { canaux: 4, profil: true });
      const propre = nettoyer(format, source) as Uint8Array;
      const apres = await sharp(propre).metadata();

      // JPEG has no alpha channel: sharp drops it itself.
      expect(apres.hasAlpha).toBe(format !== "jpeg");
      expect(apres.icc).toBeDefined();
      expect((await decode(propre)).equals(await decode(source))).toBe(true);
    });

    it("refuse chacune de ses moitiés tronquées, sans jamais lever", async () => {
      const source = await photo(format, { orientation: 3 });

      for (let longueur = 0; longueur < source.length; longueur++) {
        expect(nettoyer(format, source.subarray(0, longueur))).toBeNull();
      }
    });

    it("est inchangé par un deuxième nettoyage", async () => {
      const un = nettoyer(format, await photo(format, { orientation: 8 }));

      expect(nettoyer(format, un as Uint8Array)).toEqual(un);
    });
  },
);

describe("une photo JPEG progressive réelle", () => {
  it("garde tous ses balayages, tables comprises", async () => {
    const source = await photo("jpeg", { progressif: true, orientation: 2 });
    const propre = jpegNettoye(source);

    // Several scans: SOS (0xFF 0xDA) appears more than once.
    const balayages = Buffer.from(propre).toString("latin1").split("\xff\xda");
    expect(balayages.length).toBeGreaterThan(2);
    expect((await sharp(propre).metadata()).isProgressive).toBe(true);
    expect((await decode(propre)).equals(await decode(source))).toBe(true);
  });
});

describe("un WebP animé réel", () => {
  it("garde toutes ses images, leur durée et leurs pixels", async () => {
    const image = (page: number) =>
      sharp({
        create: {
          width: 32,
          height: 32,
          channels: 4,
          background: { r: page * 40, g: 90, b: 20, alpha: 0.5 },
        },
      })
        .png()
        .toBuffer();
    const source = new Uint8Array(
      await sharp(await Promise.all([1, 2, 3, 4].map(image)), {
        join: { animated: true },
      })
        .withExif(EXIF)
        .webp({ loop: 2, delay: [100, 200, 300, 400] })
        .toBuffer(),
    );
    const propre = nettoyer("webp", source) as Uint8Array;
    const apres = await sharp(propre, { animated: true }).metadata();

    expect(contientTexte(source, SECRET)).toBe(true);
    expect(contientTexte(propre, SECRET)).toBe(false);
    expect(apres).toMatchObject({
      pages: 4,
      loop: 2,
      delay: [100, 200, 300, 400],
    });

    const toutes = (octets: Uint8Array) =>
      sharp(octets, { animated: true }).raw().toBuffer();

    expect((await toutes(propre)).equals(await toutes(source))).toBe(true);
  });
});

/* ------------------------------------------------------------------------ */
/* JPEG, segment by segment                                                 */
/* ------------------------------------------------------------------------ */

describe("JPEG", () => {
  it("ne garde que l'image, l'en-tête JFIF sans miniature, le profil ICC et Adobe", () => {
    const source = cat(
      SOI,
      JFIF,
      exifJpeg(tiff([ORIENTATION(1)])),
      seg(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<xmp/>")),
      seg(0xe0, ascii("JFXX\0\x10miniature")),
      seg(0xe0, ascii("AVI1")),
      seg(0xe2, ascii("MPF\0donnees")),
      ICC[0] as Uint8Array,
      seg(0xed, ascii("Photoshop 3.0\0IPTC")),
      seg(0xfe, ascii("Prise chez Mme Dupont")),
      seg(0xee, ascii("Ducky")),
      seg(0xef, ascii("autre")),
      ICC[1] as Uint8Array,
      ADOBE,
      ...IMAGE,
      // After the image: a second photo, a video.
      cat(SOI, exifJpeg(tiff([ORIENTATION(6)])), EOI, ascii("ftypmp42")),
    );

    expect(jpegNettoye(source)).toEqual(
      cat(SOI, JFIF_SANS_MINIATURE, ...ICC, ADOBE, ...IMAGE),
    );
  });

  it("refuse un JFIF trop court pour être un en-tête, et le laisse tomber", () => {
    const court = seg(0xe0, ascii("JFIF\0\x01\x01"));

    expect(jpegNettoye(jpeg(court))).toEqual(cat(SOI, ...IMAGE));
  });

  it("garde les balayages successifs, leurs tables, l'octet bourré et les repères de reprise", () => {
    const suite = [0x56, 0xff, 0xd7, 0x78, 0xff, 0x00, 0xff, 0x00];
    const source = cat(
      SOI,
      SOF,
      DQT,
      DHT,
      SOS,
      DONNEES,
      DHT,
      seg(0xdd, [0, 4]),
      SOS,
      suite,
      EOI,
    );

    expect(jpegNettoye(source)).toEqual(source);
  });

  it("retire les octets de remplissage 0xFF, entre segments, avant un balayage et avant la fin", () => {
    const source = cat(
      SOI,
      [0xff, 0xff, 0xff],
      JFIF,
      [0xff],
      SOF,
      DQT,
      SOS,
      DONNEES,
      [0xff, 0xff, 0xff],
      DHT,
      SOS,
      DONNEES,
      [0xff, 0xff],
      EOI,
      [0xff, 0xff],
    );

    expect(jpegNettoye(source)).toEqual(
      cat(
        SOI,
        JFIF_SANS_MINIATURE,
        SOF,
        DQT,
        SOS,
        DONNEES,
        DHT,
        SOS,
        DONNEES,
        EOI,
      ),
    );
  });

  it("ignore les marqueurs sans longueur hors d'un balayage", () => {
    const source = cat(SOI, [0xff, 0x01], [0xff, 0xd3], ...IMAGE);

    expect(jpegNettoye(source)).toEqual(cat(SOI, ...IMAGE));
  });

  it("⚠️ ne garde que les marqueurs d'image : tout autre code est retiré", () => {
    const gardes = [
      ...[0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7],
      ...[0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf, 0xdb, 0xdc, 0xdd],
    ];
    // Neither a stuffed zero, nor TEM, RSTn, SOI, EOI and SOS, which have no
    // plain segment.
    const speciaux = new Set([0x00, 0x01, 0xff]);

    for (let marqueur = 0; marqueur <= 0xff; marqueur++) {
      if (speciaux.has(marqueur) || (marqueur >= 0xd0 && marqueur <= 0xda)) {
        continue;
      }

      const segment = seg(marqueur, [0, 4]);

      expect(jpegNettoye(jpeg(segment)), marqueur.toString(16)).toEqual(
        cat(SOI, gardes.includes(marqueur) ? segment : [], ...IMAGE),
      );
    }
  });

  it("⚠️ coupe le segment Adobe à ses 12 octets utiles, et l'oublie s'il est trop court", () => {
    const bavard = seg(0xee, [...ADOBE.subarray(4), ...ascii(SECRET)]);

    expect(jpegNettoye(jpeg(bavard))).toEqual(cat(SOI, ADOBE, ...IMAGE));
    expect(jpegNettoye(jpeg(seg(0xee, ascii("Adobe\0d"))))).toEqual(
      cat(SOI, ...IMAGE),
    );
  });

  it.each([0xdc, 0xdd])(
    "⚠️ refuse un segment %i qui porte plus que ses deux octets",
    marqueur => {
      const trop = seg(marqueur, [0, 4, ...ascii(SECRET)]);

      expect(nettoyer("jpeg", jpeg(trop))).toBeNull();
      expect(nettoyer("jpeg", jpeg(seg(marqueur, [4])))).toBeNull();
    },
  );

  describe("l'orientation", () => {
    it("revient dans un EXIF minimal juste après l'en-tête JFIF", () => {
      const source = jpeg(JFIF, exifJpeg(tiff([ORIENTATION(6)])));
      const propre = jpegNettoye(source);

      expect(propre).toEqual(
        cat(SOI, JFIF_SANS_MINIATURE, EXIF_MINIMAL(6), ...IMAGE),
      );
      expect(propre.length).toBeLessThan(source.length);
    });

    it("revient juste après SOI sans JFIF, d'un EXIF qui précède ou suit d'autres segments", () => {
      const source = jpeg(
        seg(0xe1, ascii("xmp")),
        exifJpeg(tiff([ORIENTATION(3)])),
      );

      expect(jpegNettoye(source)).toEqual(cat(SOI, EXIF_MINIMAL(3), ...IMAGE));
      expect(
        jpegNettoye(jpeg(DQT, JFIF, exifJpeg(tiff([ORIENTATION(3)])))),
      ).toEqual(cat(SOI, EXIF_MINIMAL(3), DQT, JFIF_SANS_MINIATURE, ...IMAGE));
    });

    it.each([2, 3, 4, 5, 6, 7, 8])(
      "garde l'orientation %i, en grand ou petit boutiste",
      valeur => {
        for (const ordre of ["II", "MM"] as const) {
          const source = jpeg(exifJpeg(tiff([ORIENTATION(valeur)], { ordre })));

          expect(jpegNettoye(source)).toEqual(
            cat(SOI, EXIF_MINIMAL(valeur), ...IMAGE),
          );
        }
      },
    );

    it("la trouve parmi d'autres entrées, après un décalage, et ne grossit jamais", () => {
      const bloc = tiff(
        [
          [0x010f, 2, 5, 0],
          [0x8825, 4, 1, 0],
          ORIENTATION(6),
          [0xa002, 4, 1, 0],
        ],
        { ordre: "MM", ifd: 30 },
      );
      const source = jpeg(exifJpeg(bloc));

      expect(jpegNettoye(source)).toEqual(cat(SOI, EXIF_MINIMAL(6), ...IMAGE));
    });

    it("ne retient que le premier EXIF", () => {
      const premier = exifJpeg(tiff([[0x010f, 2, 5, 0]]));
      const second = exifJpeg(tiff([ORIENTATION(6)]));

      expect(jpegNettoye(jpeg(premier, second))).toEqual(cat(SOI, ...IMAGE));
      expect(
        jpegNettoye(jpeg(exifJpeg(tiff([ORIENTATION(3)])), second)),
      ).toEqual(cat(SOI, EXIF_MINIMAL(3), ...IMAGE));
    });

    it.each([
      ["orientation 1 : rien à tourner", tiff([ORIENTATION(1)])],
      ["orientation 0", tiff([ORIENTATION(0)])],
      ["orientation 9", tiff([ORIENTATION(9)])],
      ["autre type que SHORT", tiff([[0x0112, 4, 1, 6]])],
      ["plusieurs valeurs", tiff([[0x0112, 3, 2, 6]])],
      ["aucune entrée", tiff([])],
      ["autres entrées seulement", tiff([[0x010f, 2, 5, 0]])],
      [
        "ordre des octets inconnu",
        cat(ascii("XX"), tiff([ORIENTATION(6)]).subarray(2)),
      ],
      [
        "mauvais nombre magique",
        (() => {
          const bloc = tiff([ORIENTATION(6)]);
          bloc[2] = 43;

          return bloc;
        })(),
      ],
      ["IFD dans l'en-tête", tiff([ORIENTATION(6)], { ifd: 4 })],
      [
        "IFD hors du bloc",
        cat(tiff([ORIENTATION(6)]).subarray(0, 4), u32le(500)),
      ],
      [
        "IFD sans place pour son nombre d'entrées",
        tiff([ORIENTATION(6)]).subarray(0, 9),
      ],
      ["entrées qui débordent", tiff([ORIENTATION(6)]).subarray(0, 20)],
      [
        "pas de place pour l'IFD suivant",
        tiff([ORIENTATION(6)], { suivant: false }),
      ],
      ["bloc plus court qu'un en-tête", cat(ascii("II*\0"))],
    ])("n'écrit rien pour %s", (_cas, bloc) => {
      expect(jpegNettoye(jpeg(exifJpeg(bloc)))).toEqual(cat(SOI, ...IMAGE));
    });
  });

  describe("une structure illisible", () => {
    const image = jpeg();

    it.each([
      ["vide", new Uint8Array()],
      ["sans SOI", cat([0x89, 0x50, 0x4e, 0x47], image)],
      ["que SOI et EOI", cat(SOI, EOI, [0, 0])],
      ["sans balayage", cat(SOI, SOF, DQT, EOI)],
      ["sans fin d'image", cat(SOI, SOF, DQT, SOS, DONNEES)],
      [
        "avec un octet qui n'est pas un marqueur",
        cat(SOI, [0x12, 0x34], ...IMAGE),
      ],
      ["avec un zéro bourré hors balayage", cat(SOI, [0xff, 0x00], ...IMAGE)],
      ["avec un second SOI", cat(SOI, SOI, ...IMAGE)],
      ["coupée dans un remplissage", cat(SOI, [0xff, 0xff])],
      ["coupée avant la longueur", cat(SOI, [0xff, 0xdb, 0x00])],
      [
        "avec une longueur inférieure à 2",
        cat(SOI, [0xff, 0xdb, 0x00, 0x01, 0, 0]),
      ],
      [
        "avec un segment qui déborde",
        cat(SOI, [0xff, 0xdb, 0x00, 0x20, 1, 2, 3]),
      ],
      ["dont le balayage ne finit pas", cat(SOI, SOF, SOS, [0x01, 0x02, 0x03])],
      ["dont le balayage finit sur un 0xFF", cat(SOI, SOF, SOS, [0x01, 0xff])],
      [
        "dont le balayage finit sur du remplissage",
        cat(SOI, SOF, SOS, [0x01, 0xff, 0xff, 0xff]),
      ],
    ])("%s : null", (_cas, octets) => {
      expect(nettoyer("jpeg", octets)).toBeNull();
    });
  });
});

/* ------------------------------------------------------------------------ */
/* PNG, chunk by chunk                                                      */
/* ------------------------------------------------------------------------ */

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function bloc(type: string, donnees: Octets = []): Uint8Array {
  const corps = cat(ascii(type), donnees);

  return cat(u32be(donnees.length), corps, u32be(crc32(corps)));
}

const IHDR = bloc("IHDR", [...u32be(1), ...u32be(1), 8, 2, 0, 0, 0]);
const IDAT = bloc("IDAT", [1, 2, 3, 4, 5]);
const IEND = bloc("IEND");
const PNG_TRANSPARENCE = [
  bloc("PLTE", [1, 2, 3]),
  bloc("tRNS", [255]),
  bloc("gAMA", u32be(45455)),
  bloc("cHRM", new Array(32).fill(1)),
  bloc("sRGB", [0]),
  bloc("iCCP", [...ascii("profil\0"), 0, 9]),
  bloc("cICP", [1, 13, 0, 1]),
  bloc("mDCV", new Array(24).fill(2)),
  bloc("cLLI", new Array(8).fill(3)),
  bloc("pHYs", [...u32be(2835), ...u32be(2835), 1]),
  bloc("acTL", [...u32be(2), ...u32be(0)]),
  bloc("fcTL", new Array(26).fill(4)),
  bloc("fdAT", [...u32be(1), 7, 7]),
];

function png(...blocs: Octets[]): Uint8Array {
  return cat(SIGNATURE_PNG, ...blocs);
}

function pngNettoye(octets: Uint8Array): Uint8Array | null {
  return nettoyer("png", octets);
}

/** The types of the chunks, in order. */
function typesPng(octets: Uint8Array): string[] {
  const types: string[] = [];

  for (let pos = 8; pos + 12 <= octets.length; ) {
    const longueur = new DataView(octets.buffer, octets.byteOffset).getUint32(
      pos,
    );
    types.push(Buffer.from(octets.subarray(pos + 4, pos + 8)).toString());
    pos += 12 + longueur;
  }

  return types;
}

describe("PNG", () => {
  it("⚠️ ne garde que ce qui sert à l'affichage, et rien après IEND", () => {
    const source = png(
      IHDR,
      ...PNG_TRANSPARENCE.slice(0, 5),
      bloc("tEXt", ascii(`Comment\0${SECRET}`)),
      bloc("zTXt", ascii("a\0\0xxx")),
      bloc("iTXt", ascii("XML:com.adobe.xmp\0\0\0\0\0<xmp/>")),
      bloc("tIME", [7, 234, 12, 28, 10, 0, 0]),
      bloc("eXIf", tiff([ORIENTATION(1)])),
      bloc("bKGD", [0, 0]),
      bloc("sBIT", [8, 8, 8]),
      bloc("hIST", [0, 1]),
      bloc("sPLT", ascii("palette\0\x08")),
      bloc("zzZz", [1]),
      ...PNG_TRANSPARENCE.slice(5),
      IDAT,
      bloc("tEXt", ascii("apres les donnees")),
      IDAT,
      IEND,
      bloc("tEXt", ascii("apres la fin")),
      [1, 2, 3],
    );
    const propre = pngNettoye(source) as Uint8Array;

    expect(propre).toEqual(png(IHDR, ...PNG_TRANSPARENCE, IDAT, IDAT, IEND));
  });

  it("garde l'orientation, dans un eXIf minimal d'avant les données, au CRC juste", () => {
    for (const source of [
      png(IHDR, bloc("eXIf", tiff([ORIENTATION(6)])), IDAT, IEND),
      // An eXIf may follow the image data.
      png(
        IHDR,
        IDAT,
        bloc("eXIf", tiff([ORIENTATION(6)], { ordre: "MM" })),
        IEND,
      ),
      // Only the first counts.
      png(
        IHDR,
        bloc("eXIf", tiff([ORIENTATION(6)])),
        bloc("eXIf", tiff([ORIENTATION(3)])),
        IDAT,
        IEND,
      ),
    ]) {
      const propre = pngNettoye(source) as Uint8Array;

      expect(typesPng(propre)).toEqual(["IHDR", "eXIf", "IDAT", "IEND"]);
      expect(propre).toEqual(
        png(IHDR, bloc("eXIf", tiff([ORIENTATION(6)])), IDAT, IEND),
      );
      expect(propre.length).toBeLessThanOrEqual(source.length);
    }
  });

  it("n'écrit pas d'eXIf quand l'orientation est 1, absente ou illisible", () => {
    for (const exif of [tiff([ORIENTATION(1)]), tiff([]), cat([1, 2, 3])]) {
      expect(pngNettoye(png(IHDR, bloc("eXIf", exif), IDAT, IEND))).toEqual(
        png(IHDR, IDAT, IEND),
      );
    }
  });

  it("⚠️ retire un bloc de réglage qui n'a pas sa taille : il pourrait tout porter", () => {
    const bavards = [
      "gAMA",
      "cHRM",
      "sRGB",
      "cICP",
      "mDCV",
      "cLLI",
      "pHYs",
    ].map(type =>
      bloc(type, ascii(`${SECRET} et bien d'autres choses encore`)),
    );

    expect(pngNettoye(png(IHDR, ...bavards, IDAT, IEND))).toEqual(
      png(IHDR, IDAT, IEND),
    );
  });

  it("garde toutes les données d'une image découpée en milliers de blocs", () => {
    const source = png(
      IHDR,
      ...Array.from({ length: 20_000 }, () => IDAT),
      IEND,
    );

    expect(Buffer.from(source).equals(pngNettoye(source) as Uint8Array)).toBe(
      true,
    );
  });

  it.each([
    ["vide", new Uint8Array()],
    ["dont l'IEND porte des données", png(IHDR, IDAT, bloc("IEND", [1]))],
    ["sans signature", cat([1, 2, 3, 4, 5, 6, 7, 8], IHDR, IDAT, IEND)],
    ["qui ne commence pas par IHDR", png(IDAT, IHDR, IEND)],
    ["dont l'IHDR n'a pas 13 octets", png(bloc("IHDR", [1, 2, 3]), IDAT, IEND)],
    ["sans données", png(IHDR, IEND)],
    ["sans IEND", png(IHDR, IDAT)],
    ["qui s'arrête dans un en-tête de bloc", cat(png(IHDR, IDAT), [0, 0, 0])],
    [
      "dont un bloc déborde",
      cat(png(IHDR), u32be(1000), ascii("IDAT"), [1, 2]),
    ],
    [
      "dont un bloc annonce 4 Go",
      cat(png(IHDR), u32be(0xff_ff_ff_ff), ascii("IDAT"), [1, 2, 3, 4]),
    ],
    ["au type illisible", png(IHDR, bloc("ID4T", [1]), IDAT, IEND)],
    ["avec un bloc critique inconnu", png(IHDR, bloc("ZZZZ", [1]), IDAT, IEND)],
  ])("%s : null", (_cas, octets) => {
    expect(pngNettoye(octets)).toBeNull();
  });
});

/* ------------------------------------------------------------------------ */
/* WebP, chunk by chunk                                                     */
/* ------------------------------------------------------------------------ */

function morceau(code: string, donnees: Octets = []): Uint8Array {
  return cat(
    ascii(code),
    u32le(donnees.length),
    donnees,
    donnees.length % 2 ? [0] : [],
  );
}

/** A RIFF container; the size is the real one unless `taille` is given. */
function webp(morceaux: Octets[], taille?: number): Uint8Array {
  const corps = cat(ascii("WEBP"), ...morceaux);

  return cat(ascii("RIFF"), u32le(taille ?? corps.length), corps);
}

function webpNettoye(octets: Uint8Array): Uint8Array | null {
  return nettoyer("webp", octets);
}

const dimensions = [0, 0, 0, 0, 0, 0];
const VP8X = (drapeaux: number) =>
  morceau("VP8X", [drapeaux, 0, 0, 0, ...dimensions]);
const VP8 = morceau("VP8 ", [1, 2, 3, 4, 5, 6, 7, 8]);
const VP8L = morceau("VP8L", [9, 8, 7, 6]);
const ALPH = morceau("ALPH", [1, 2]);
const ICCP = morceau("ICCP", [1, 2]);
const IMAGETTE_ENTETE = new Array(16).fill(0);
const ANMF = (...sousBlocs: Octets[]) =>
  morceau("ANMF", cat(IMAGETTE_ENTETE, ...sousBlocs));

describe("WebP", () => {
  it("⚠️ perd EXIF, XMP et inconnus, baisse les drapeaux et réécrit la taille", () => {
    const source = webp([
      VP8X(0x20 | 0x10 | 0x08 | 0x04 | 0x02),
      morceau("ICCP", [1, 2, 3, 4]),
      morceau("ANIM", [0, 0, 0, 0, 0, 0]),
      ALPH,
      VP8,
      morceau("EXIF", tiff([ORIENTATION(1)])),
      morceau("XMP ", ascii(`<xmp>${SECRET}</xmp>`)),
      morceau("junk", [1, 2, 3]),
    ]);

    expect(webpNettoye(source)).toEqual(
      webp([
        VP8X(0x20 | 0x10 | 0x02),
        morceau("ICCP", [1, 2, 3, 4]),
        morceau("ANIM", [0, 0, 0, 0, 0, 0]),
        ALPH,
        VP8,
      ]),
    );
  });

  it("n'écrit que ce qui est dans la taille du RIFF, et respecte le remplissage des tailles impaires", () => {
    const impair = cat(ascii("VP8L"), u32le(3), [1, 2, 3], [0]);
    const source = cat(
      webp([impair, morceau("XMP ", [1, 2, 3, 4, 5]), morceau("junk", [7])]),
      ascii("apres le RIFF"),
    );
    const propre = webpNettoye(source) as Uint8Array;

    expect(propre).toEqual(webp([impair]));
    expect(propre.length % 2).toBe(0);
  });

  it("accepte un dernier bloc impair sans son octet de remplissage, et le complète : un octet de plus, jamais davantage", () => {
    const sans = cat(
      ascii("RIFF"),
      u32le(4 + 8 + 3),
      ascii("WEBP"),
      ascii("VP8L"),
      u32le(3),
      [1, 2, 3],
    );

    const propre = webpNettoye(sans) as Uint8Array;

    expect(propre).toEqual(webp([morceau("VP8L", [1, 2, 3])]));
    expect(propre).toHaveLength(sans.length + 1);
    // The input is odd: completed, it cannot go over an even limit.
    expect(sans.length % 2).toBe(1);
    expect(TAILLE_MAX % 2).toBe(0);
  });

  it("n'écrit pas non plus un octet de remplissage douteux", () => {
    const douteux = cat(ascii("VP8L"), u32le(1), [1], [0xaa]);

    expect(webpNettoye(webp([douteux]))).toEqual(webp([morceau("VP8L", [1])]));
  });

  it("garde les images d'une animation et leur alpha, et rien d'autre dedans", () => {
    const source = webp([
      VP8X(0x02),
      morceau("ANIM", [0, 0, 0, 0, 0, 0]),
      ANMF(ALPH, VP8, morceau("EXIF", [1, 2, 3]), morceau("junk", [1])),
      ANMF(VP8L, morceau("XMP ", [1])),
      ANMF(),
    ]);

    expect(webpNettoye(source)).toEqual(
      webp([
        VP8X(0x02),
        morceau("ANIM", [0, 0, 0, 0, 0, 0]),
        ANMF(ALPH, VP8),
        ANMF(VP8L),
        ANMF(),
      ]),
    );
  });

  it("garde l'orientation dans un EXIF minimal, avec son drapeau, à la fin", () => {
    const source = webp([
      VP8X(0x08 | 0x04),
      VP8,
      morceau("EXIF", tiff([ORIENTATION(6)], { ordre: "MM" })),
      morceau("XMP ", [1, 2]),
    ]);
    const minimal = morceau("EXIF", tiff([ORIENTATION(6)]));
    const propre = webpNettoye(source) as Uint8Array;

    expect(propre).toEqual(webp([VP8X(0x08), VP8, minimal]));
    expect(propre.length).toBeLessThanOrEqual(source.length);
    // With the prefix that some writers put.
    const prefixe = webp([
      VP8X(0x08),
      VP8,
      morceau("EXIF", [...ascii("Exif\0\0"), ...tiff([ORIENTATION(6)])]),
    ]);

    expect(webpNettoye(prefixe)).toEqual(webp([VP8X(0x08), VP8, minimal]));
  });

  it("ne garde que le premier EXIF, et rien si l'orientation est 1 ou si l'en-tête étendu manque", () => {
    const premier = morceau("EXIF", tiff([ORIENTATION(3)]));
    const second = morceau("EXIF", tiff([ORIENTATION(6)]));

    expect(webpNettoye(webp([VP8X(0x08), VP8, premier, second]))).toEqual(
      webp([VP8X(0x08), VP8, premier]),
    );
    expect(
      webpNettoye(
        webp([VP8X(0x08), VP8, morceau("EXIF", tiff([ORIENTATION(1)]))]),
      ),
    ).toEqual(webp([VP8X(0), VP8]));
    // An EXIF without an extended header cannot be written back.
    expect(webpNettoye(webp([VP8, second]))).toEqual(webp([VP8]));
  });

  it.each([
    ["vide", new Uint8Array()],
    ["sans RIFF", cat(ascii("RIFX"), u32le(4), ascii("WEBP"))],
    ["sans WEBP", cat(ascii("RIFF"), u32le(4), ascii("WEBX"))],
    ["plus courte que sa taille", webp([VP8], 1000)],
    ["de taille inférieure à 4", webp([VP8], 3)],
    ["sans image", webp([VP8X(0), morceau("ICCP", [1])])],
    ["sans rien", webp([])],
    [
      "avec un en-tête de bloc coupé",
      webp([VP8, cat(ascii("VP8L"), [1, 0])], 4 + VP8.length + 6),
    ],
    [
      "avec un bloc qui déborde",
      webp([VP8, cat(ascii("VP8L"), u32le(100), [1])]),
    ],
    [
      "avec un en-tête étendu trop long",
      webp([morceau("VP8X", new Array(12).fill(0)), VP8]),
    ],
    [
      "avec un en-tête d'animation trop long",
      webp([VP8X(2), morceau("ANIM", new Array(8).fill(0)), ANMF(VP8)]),
    ],
    ["avec deux images hors animation", webp([VP8X(0), VP8, VP8])],
    ["avec deux images de formats différents", webp([VP8, VP8L])],
    ["avec deux profils", webp([VP8X(0), ICCP, ICCP, VP8])],
    ["avec une image à côté d'une animation", webp([VP8X(2), ANMF(VP8), VP8])],
    [
      "avec deux images dans la même imagette",
      webp([VP8X(2), ANMF(VP8, VP8L)]),
    ],
    ["avec deux en-têtes étendus", webp([VP8X(0), VP8X(0), VP8])],
    ["avec un en-tête étendu trop court", webp([morceau("VP8X", [0, 0]), VP8])],
    [
      "avec une image d'animation trop courte",
      webp([VP8X(2), morceau("ANMF", [1, 2, 3])]),
    ],
    [
      "avec un bloc d'image d'animation qui déborde",
      webp([
        VP8X(2),
        morceau("ANMF", [
          ...IMAGETTE_ENTETE,
          ...ascii("VP8 "),
          ...u32le(50),
          1,
        ]),
      ]),
    ],
    [
      "avec un bloc d'image d'animation coupé",
      webp([VP8X(2), morceau("ANMF", [...IMAGETTE_ENTETE, ...ascii("VP8")])]),
    ],
  ])("%s : null", (_cas, octets) => {
    expect(webpNettoye(octets)).toBeNull();
  });
});

/* ------------------------------------------------------------------------ */
/* Hostile input                                                            */
/* ------------------------------------------------------------------------ */

/** A small deterministic generator: the same inputs on every run. */
function hasard(graine: number): () => number {
  let etat = graine;

  return () => {
    etat = (etat + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe("une entrée hostile", () => {
  it.each(["jpeg", "png", "webp"] as const)(
    "⚠️ %s abîmé au hasard : jamais d'exception, jamais plus gros, et stable",
    async format => {
      const aleatoire = hasard(42);
      const anomalies: string[] = [];
      const sources = [
        await photo(format, { orientation: 6 }),
        await photo(format, { canaux: 4, profil: true }),
      ];

      for (const source of sources) {
        for (let essai = 0; essai < 600; essai++) {
          const abime = Uint8Array.from(source);
          const coups = 1 + Math.floor(aleatoire() * 4);

          for (let c = 0; c < coups; c++) {
            const position = Math.floor(aleatoire() * abime.length);
            // Favour the headers, where the lengths are.
            const proche = Math.floor(aleatoire() * 64);
            abime[aleatoire() < 0.5 ? position : proche] = Math.floor(
              aleatoire() * 256,
            );
          }

          const entree =
            aleatoire() < 0.2
              ? abime.subarray(0, Math.floor(aleatoire() * abime.length))
              : abime;
          const sortie = nettoyer(format, entree);

          if (sortie !== null) {
            const encore = nettoyer(format, sortie);

            if (
              sortie.length > entree.length ||
              encore === null ||
              !Buffer.from(sortie).equals(encore)
            ) {
              anomalies.push(Buffer.from(entree).toString("hex"));
            }
          }
        }
      }

      expect(anomalies).toEqual([]);
    },
  );

  it("traite des octets quelconques sans exception", () => {
    const aleatoire = hasard(7);

    for (const format of ["jpeg", "png", "webp"] as const) {
      for (let essai = 0; essai < 300; essai++) {
        const octets = Uint8Array.from({ length: essai }, () =>
          Math.floor(aleatoire() * 256),
        );

        expect(nettoyer(format, octets)).toBeNull();
      }
    }
  });

  it("⚠️ reste linéaire sur de gros fichiers pièges", () => {
    const taille = 8 * 1024 * 1024;
    const remplissage = new Uint8Array(taille).fill(0xff);
    const bourre = new Uint8Array(taille);

    for (let i = 0; i < taille; i += 2) {
      bourre[i] = 0xff;
    }

    // Fill bytes only, then stuffing only, inside a scan that never ends.
    expect(nettoyer("jpeg", cat(SOI, SOF, SOS, remplissage))).toBeNull();
    expect(nettoyer("jpeg", cat(SOI, SOF, SOS, bourre))).toBeNull();
    // Millions of one-byte segments.
    expect(nettoyer("jpeg", cat(SOI, remplissage))).toBeNull();
    // Hundreds of thousands of empty chunks, then of tiny ones.
    const vides = new Uint8Array(200_000 * 12);

    for (let i = 0; i < vides.length; i += 12) {
      vides.set(ascii("tEXt"), i + 4);
    }

    expect(pngNettoye(cat(SIGNATURE_PNG, IHDR, vides))).toBeNull();
    expect(
      pngNettoye(cat(SIGNATURE_PNG, IHDR, vides, IDAT, IEND))?.length,
    ).toBe(SIGNATURE_PNG.length + IHDR.length + IDAT.length + IEND.length);

    const minuscules = cat(
      ...Array.from({ length: 100_000 }, () => morceau("junk", [])),
    );

    expect(webpNettoye(webp([minuscules, VP8]))).toEqual(webp([VP8]));
  });

  it("⚠️ garde des millions de segments minuscules dans un seul tampon de la taille reçue", () => {
    // Empty quantisation tables: 4 bytes each, all kept.
    const nombre = 2 * 1024 * 1024;
    const tables = new Uint8Array(nombre * 4);

    for (let i = 0; i < tables.length; i += 4) {
      tables.set([0xff, 0xdb, 0, 2], i);
    }

    const source = jpeg(tables);
    const propre = jpegNettoye(source);

    expect(Buffer.from(source).equals(propre)).toBe(true);
    expect(propre.buffer.byteLength).toBe(source.length + 1);
  });

  it("⚠️ lit une imagette de 200 000 blocs sans déborder la pile", () => {
    const blocs = new Uint8Array(200_000 * 8);

    for (let i = 0; i < blocs.length; i += 8) {
      blocs.set(ascii("junk"), i);
    }

    expect(webpNettoye(webp([VP8X(2), ANMF(blocs, VP8)]))).toEqual(
      webp([VP8X(2), ANMF(VP8)]),
    );
  });
});

describe("estPhoto", () => {
  it("distingue les photos du PDF", () => {
    expect(estPhoto("image/jpeg")).toBe(true);
    expect(estPhoto("image/png")).toBe(true);
    expect(estPhoto("image/webp")).toBe(true);
    expect(estPhoto("application/pdf")).toBe(false);
  });
});
