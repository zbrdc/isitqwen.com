// A social card per model, drawn here and encoded as PNG, so the server needs no
// image library. The site's look is a stamp: paper, ink, and one red word.
import zlib from 'node:zlib';

const WIDTH = 1200;
const HEIGHT = 630;
const PAPER = [0xf4, 0xf1, 0xea];
const INK = [0x15, 0x12, 0x0f];
const RED = [0xd0, 0x2a, 0x1f];
const MUTED = [0x6b, 0x63, 0x57];

/** A 5x7 bitmap font: seven rows of five columns, 1 for ink. */
const FONT = {
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01111/10000/10000/10000/10000/10000/01111',
  D: '11110/10001/10001/10001/10001/10001/11110',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01111/10000/10000/10111/10001/10001/01111',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '11111/00100/00100/00100/00100/00100/11111',
  J: '00111/00010/00010/00010/00010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/11001/10101/10011/10001/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
  0: '01110/10001/10011/10101/11001/10001/01110',
  1: '00100/01100/00100/00100/00100/00100/01110',
  2: '01110/10001/00001/00010/00100/01000/11111',
  3: '11111/00010/00100/00010/00001/10001/01110',
  4: '00010/00110/01010/10010/11111/00010/00010',
  5: '11111/10000/11110/00001/00001/10001/01110',
  6: '00110/01000/10000/11110/10001/10001/01110',
  7: '11111/00001/00010/00100/01000/01000/01000',
  8: '01110/10001/10001/01110/10001/10001/01110',
  9: '01110/10001/10001/01111/00001/00010/01100',
  ' ': '00000/00000/00000/00000/00000/00000/00000',
  '/': '00001/00001/00010/00100/01000/10000/10000',
  '-': '00000/00000/00000/11111/00000/00000/00000',
  '_': '00000/00000/00000/00000/00000/00000/11111',
  '.': '00000/00000/00000/00000/00000/01100/01100',
  ',': '00000/00000/00000/00000/01100/01100/01000',
  ':': '00000/01100/01100/00000/01100/01100/00000',
  '(': '00010/00100/01000/01000/01000/00100/00010',
  ')': '01000/00100/00010/00010/00010/00100/01000',
  '?': '01110/10001/00001/00010/00100/00000/00100',
  '!': '00100/00100/00100/00100/00100/00000/00100',
  "'": '00100/00100/00000/00000/00000/00000/00000',
  '+': '00000/00100/00100/11111/00100/00100/00000',
  '#': '01010/01010/11111/01010/11111/01010/01010',
  '%': '11001/11010/00010/00100/01000/01011/10011',
  '&': '01100/10010/10010/01100/10101/10010/01101',
  '=': '00000/00000/11111/00000/11111/00000/00000',
};

const glyph = (char) => FONT[char] || FONT[String(char).toUpperCase()] || FONT['?'];

/** Six columns per character: five of glyph and one of space. */
const textWidth = (text, scale) => (text.length ? text.length * 6 * scale - scale : 0);

/** The largest scale at which `text` fits in `max` pixels, down to `min`. */
function fitScale(text, max, { from = 20, min = 3 } = {}) {
  let scale = from;
  while (scale > min && textWidth(text, scale) > max) scale -= 1;
  return scale;
}

/** `text` broken at its own separators into lines that fit `max` pixels. */
function wrapText(text, max, scale) {
  const lines = [];
  let line = '';
  for (const word of text.split(/(?<=[-_])/)) {
    if (!line) line = word;
    else if (textWidth(line + word, scale) <= max) line += word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** `text` cut to fit `max` pixels at `scale`, with an ellipsis. */
function fitText(text, max, scale) {
  if (textWidth(text, scale) <= max) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}...`, scale) > max) cut = cut.slice(0, -1);
  return `${cut}...`;
}

function drawText(image, text, x, y, scale, color) {
  for (let i = 0; i < text.length; i++) {
    const rows = glyph(text[i]).split('/');
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (rows[row][col] !== '1') continue;
        for (let dy = 0; dy < scale; dy++) {
          const py = y + row * scale + dy;
          if (py < 0 || py >= HEIGHT) continue;
          for (let dx = 0; dx < scale; dx++) {
            const px = x + i * 6 * scale + col * scale + dx;
            if (px < 0 || px >= WIDTH) continue;
            const at = (py * WIDTH + px) * 4;
            image[at] = color[0];
            image[at + 1] = color[1];
            image[at + 2] = color[2];
            image[at + 3] = 255;
          }
        }
      }
    }
  }
}

function fillRect(image, x, y, width, height, color) {
  for (let py = Math.max(0, y); py < Math.min(HEIGHT, y + height); py++) {
    for (let px = Math.max(0, x); px < Math.min(WIDTH, x + width); px++) {
      const at = (py * WIDTH + px) * 4;
      image[at] = color[0];
      image[at + 1] = color[1];
      image[at + 2] = color[2];
      image[at + 3] = 255;
    }
  }
}

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** An RGBA buffer as a PNG: 8-bit, no interlacing, one filter byte per row. */
function encodePng(image) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  const stride = WIDTH * 4;
  const raw = Buffer.alloc((stride + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    image.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * The card for one verdict: the model's name, the answer, and the evidence.
 * `verdict` is 'yes' | 'name' | 'none' | 'missing' (no such public model) |
 * 'unknown' (it could not be checked). Anything unrecognised, and any card
 * drawn without a verdict, says so: this card is what a shared link previews.
 */
const ANSWERS = {
  yes: 'YES.',
  name: 'NAME ONLY.',
  none: 'NO EVIDENCE.',
  missing: 'NOT ON THE HUB.',
  unknown: 'NOT CHECKED.',
};

export function cardPng({ id, verdict = 'unknown', detail = '' }) {
  const image = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    image[i * 4] = PAPER[0];
    image[i * 4 + 1] = PAPER[1];
    image[i * 4 + 2] = PAPER[2];
    image[i * 4 + 3] = 255;
  }

  const margin = 64;
  const usable = WIDTH - margin * 2;
  const name = id.split('/')[1] || id;
  const org = id.split('/')[0] || '';

  // The question, small and black.
  drawText(image, 'IS IT QWEN?', margin, 44, 5, INK);

  // The publisher, then the model's own name as large as it will go: one line
  // when it fits, two when it does not.
  drawText(image, fitText(org.toUpperCase(), usable, 3), margin, 100, 3, MUTED);
  const upperName = name.toUpperCase();
  let nameLines = null;
  let nameScale = 12;
  if (textWidth(upperName, nameScale) <= usable) {
    nameLines = [upperName];
  } else {
    for (let scale = 8; scale >= 3; scale--) {
      const lines = wrapText(upperName, usable, scale);
      if (lines.length <= 2) {
        nameLines = lines;
        nameScale = scale;
        break;
      }
    }
    if (!nameLines) {
      nameLines = [fitText(upperName, usable, 3)];
      nameScale = 3;
    }
  }
  const nameY = 132;
  const nameStep = 7 * nameScale + 10;
  nameLines.forEach((line, index) => {
    drawText(image, fitText(line, usable, nameScale), margin, nameY + index * nameStep, nameScale, INK);
  });
  const nameHeight = nameLines.length * nameStep - 10;

  // The answer, in red, as large as the width allows.
  const answer = ANSWERS[verdict] || ANSWERS.unknown;
  const answerScale = fitScale(answer, usable, { from: 22, min: 6 });
  const answerY = nameY + nameHeight + 28;
  drawText(image, answer, margin, answerY, answerScale, RED);

  // The evidence, in the site's grey, and the domain under a rule.
  const detailY = answerY + 7 * answerScale + 30;
  const detailScale = fitScale(detail.toUpperCase(), usable, { from: 4, min: 3 });
  drawText(image, fitText(detail.toUpperCase(), usable, detailScale), margin, detailY, detailScale, MUTED);
  fillRect(image, margin, HEIGHT - 84, usable, 3, INK);
  drawText(image, 'ISITQWEN.COM', margin, HEIGHT - 62, 4, INK);
  drawText(image, 'A SATIRE, BUT THE EVIDENCE IS REAL', margin + textWidth('ISITQWEN.COM', 4) + 40, HEIGHT - 62, 3, MUTED);

  return encodePng(image);
}
