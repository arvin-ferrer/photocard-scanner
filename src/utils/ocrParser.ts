import type { TextRecognitionResult, TextElement } from '@react-native-ml-kit/text-recognition';

/**
 * Parses OCR results line by line using y-coordinates instead of default ML Kit blocks.
 * ML Kit often splits receipt items and prices into separate vertical blocks because of the large gap.
 * This parser groups elements (words) by their vertical centers to rebuild horizontal lines.
 */
export function parseReceiptLineByLine(recognition: TextRecognitionResult): string {
  if (!recognition.blocks || recognition.blocks.length === 0) {
    return recognition.text;
  }

  // 1. Gather all elements (words) with bounding frames
  const elements: TextElement[] = [];
  for (const block of recognition.blocks) {
    for (const line of block.lines) {
      for (const el of line.elements) {
        if (el.frame) {
          elements.push(el);
        }
      }
    }
  }

  if (elements.length === 0) return recognition.text;

  // 2. Sort elements primarily by vertical center
  elements.sort((a, b) => {
    const aCenterY = a.frame!.top + a.frame!.height / 2;
    const bCenterY = b.frame!.top + b.frame!.height / 2;
    return aCenterY - bCenterY;
  });

  // 3. Group elements into lines based on vertical proximity
  const lines: TextElement[][] = [];
  let currentLine: TextElement[] = [elements[0]];

  for (let i = 1; i < elements.length; i++) {
    const el = elements[i];
    // Compare incoming element's center Y to the first element in the current line
    const currentLineCenterY = currentLine[0].frame!.top + currentLine[0].frame!.height / 2;
    const elCenterY = el.frame!.top + el.frame!.height / 2;
    
    // Heuristic: If vertical difference is <= ~50% of the baseline element's height, it's the same line
    const maxDiff = Math.max(el.frame!.height, currentLine[0].frame!.height) * 0.5;

    if (Math.abs(elCenterY - currentLineCenterY) <= maxDiff) {
      currentLine.push(el);
    } else {
      lines.push(currentLine);
      currentLine = [el];
    }
  }
  lines.push(currentLine);

  // 4. Sort each line horizontally and construct the string output
  const outputLines = lines.map(line => {
    // Sort from left to right
    line.sort((a, b) => a.frame!.left - b.frame!.left);
    
    let lineStr = '';
    for (let i = 0; i < line.length; i++) {
      const el = line[i];
      if (i > 0) {
        const prevEl = line[i - 1];
        // Check gap between this word and previous word's right edge
        const gap = el.frame!.left - (prevEl.frame!.left + prevEl.frame!.width);
        
        // Add significant space if there's a huge horizontal gap (e.g., between item and price)
        if (gap > el.frame!.height * 1.5) {
          lineStr += '    '; 
        } else {
          lineStr += ' ';
        }
      }
      lineStr += el.text;
    }
    return lineStr;
  });

  return outputLines.join('\n');
}
