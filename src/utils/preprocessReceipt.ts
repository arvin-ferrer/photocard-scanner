/**
 * Core preprocessing pipeline (implementation_plan.md).
 * Input: raw base64 from expo-image-picker (`base64: true`).
 */
import * as FileSystem from 'expo-file-system/legacy';
import {
  OpenCV,
  ObjectType,
  DataTypes,
  ColorConversionCodes,
  BorderTypes,
  InterpolationFlags,
  AdaptiveThresholdTypes,
  ThresholdTypes,
  RetrievalModes,
  ContourApproximationModes,
  MorphShapes,
  DecompTypes,
  RotateFlags,
} from 'react-native-fast-opencv';
import type { Mat } from 'react-native-fast-opencv';
import { assessQuality } from './imageQuality';
import type { IntermediateStep, PreprocessResult } from './preprocessTypes';
import { PIPELINE_CONFIG, PIPELINE_STEPS } from './preprocessTypes';

export type PreprocessOptions = {
  /** Fires for each major pipeline stage (UI progress). */
  onProgress?: (step: string) => void;
};

const ANCHOR = () => OpenCV.createObject(ObjectType.Point, -1, -1);
const SCALAR_WHITE = () => OpenCV.createObject(ObjectType.Scalar, 255);
const SCALAR_BLACK = () => OpenCV.createObject(ObjectType.Scalar, 0);

function stripBase64Payload(raw: string): string {
  const idx = raw.indexOf('base64,');
  return idx >= 0 ? raw.slice(idx + 7) : raw;
}

function clampTargetHeight(h: number): number {
  return Math.min(
    PIPELINE_CONFIG.TARGET_HEIGHT_MAX,
    Math.max(PIPELINE_CONFIG.TARGET_HEIGHT_MIN, h)
  );
}

function orderPoints(pts: { x: number; y: number }[]) {
  const s = pts.map((p) => p.x + p.y);
  const d = pts.map((p) => p.y - p.x);
  const tl = pts[s.indexOf(Math.min(...s))];
  const br = pts[s.indexOf(Math.max(...s))];
  const tr = pts[d.indexOf(Math.min(...d))];
  const bl = pts[d.indexOf(Math.max(...d))];
  return [tl, tr, br, bl];
}

function destSizeFromOrdered(
  tl: { x: number; y: number },
  tr: { x: number; y: number },
  br: { x: number; y: number },
  bl: { x: number; y: number }
) {
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const wa = dist(br, bl);
  const wb = dist(tr, tl);
  const ha = dist(tr, br);
  const hb = dist(tl, bl);
  const maxW = Math.max(wa, wb);
  const maxH = Math.max(ha, hb);
  return {
    width: Math.max(32, Math.round(maxW)),
    height: Math.max(32, Math.round(maxH)),
  };
}

function pointVectorFromPoints(pts: { x: number; y: number }[]) {
  const pv = OpenCV.createObject(ObjectType.PointVector);
  for (const p of pts) {
    const pt = OpenCV.createObject(
      ObjectType.Point,
      Math.round(p.x),
      Math.round(p.y)
    );
    OpenCV.addObjectToVector(pv, pt);
  }
  return pv;
}

function point2fVectorFromPoints(pts: { x: number; y: number }[]) {
  const points2f = pts.map((p) =>
    OpenCV.createObject(ObjectType.Point2f, p.x, p.y)
  );
  return OpenCV.createObject(ObjectType.Point2fVector, points2f);
}

function matToDataUri(mat: Mat, format: 'jpeg' | 'png'): string {
  const { base64 } = OpenCV.toJSValue(mat, format);
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${base64}`;
}

function rotatedBoxCorners(rr: {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  angle: number;
}): { x: number; y: number }[] {
  const { centerX: cx, centerY: cy, width, height, angle } = rr;
  const theta = (angle * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const hw = width / 2;
  const hh = height / 2;
  const local = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  return local.map(([x, y]) => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos,
  }));
}

type QuadFind = {
  corners: { x: number; y: number }[];
  label: string;
};

function findBestQuad(
  workGray: Mat,
  imageArea: number,
  cannyLow: number,
  cannyHigh: number
): QuadFind | null {
  const edges = OpenCV.createObject(
    ObjectType.Mat,
    0,
    0,
    DataTypes.CV_8UC1
  );
  OpenCV.invoke('Canny', workGray, edges, cannyLow, cannyHigh);

  const k3 = OpenCV.invoke(
    'getStructuringElement',
    MorphShapes.MORPH_RECT,
    OpenCV.createObject(ObjectType.Size, 3, 3)
  );
  const dilated = OpenCV.createObject(
    ObjectType.Mat,
    0,
    0,
    DataTypes.CV_8UC1
  );
  OpenCV.invoke(
    'dilate',
    edges,
    dilated,
    k3,
    ANCHOR(),
    2,
    BorderTypes.BORDER_CONSTANT,
    SCALAR_BLACK()
  );

  const contours = OpenCV.createObject(ObjectType.PointVectorOfVectors);
  OpenCV.invoke(
    'findContours',
    dilated,
    contours,
    RetrievalModes.RETR_EXTERNAL,
    ContourApproximationModes.CHAIN_APPROX_SIMPLE
  );

  const contourMeta = OpenCV.toJSValue(contours).array;
  const n = contourMeta.length;
  let best: {
    corners: { x: number; y: number }[];
    score: number;
    label: string;
  } | null = null;

  const minArea = imageArea * PIPELINE_CONFIG.MIN_CONTOUR_AREA_RATIO;

  for (let i = 0; i < n; i++) {
    const cnt = OpenCV.copyObjectFromVector(contours, i);
    const area = OpenCV.invoke('contourArea', cnt, false).value;
    if (area < minArea) continue;

    const peri = OpenCV.invoke('arcLength', cnt, true).value;
    const rect = OpenCV.invoke('boundingRect', cnt);
    const r = OpenCV.toJSValue(rect);
    const rectArea = r.width * r.height;
    const rectangularity = rectArea > 0 ? area / rectArea : 0;

    for (const factor of [0.02, 0.035, 0.05, 0.065, 0.08]) {
      const approx = OpenCV.createObject(ObjectType.PointVector);
      OpenCV.invoke('approxPolyDP', cnt, approx, factor * peri, true);
      const ap = OpenCV.toJSValue(approx).array;
      if (ap.length === 4) {
        const pts = ap.map((p) => ({ x: p.x, y: p.y }));
        const score = area * rectangularity;
        if (!best || score > best.score) {
          best = {
            corners: pts,
            score,
            label: `approxPolyDP (${(factor * 100).toFixed(1)}% perimeter)`,
          };
        }
        break;
      }
    }
  }

  if (best) {
    return { corners: best.corners, label: best.label };
  }

  let largest: { idx: number; area: number } | null = null;
  for (let i = 0; i < n; i++) {
    const cnt = OpenCV.copyObjectFromVector(contours, i);
    const area = OpenCV.invoke('contourArea', cnt, false).value;
    if (area < minArea * 0.5) continue;
    if (!largest || area > largest.area) largest = { idx: i, area };
  }

  if (largest) {
    const cnt = OpenCV.copyObjectFromVector(contours, largest.idx);
    const pts = OpenCV.toJSValue(cnt).array;
    if (pts.length >= 4) {
      const flat = pts.flatMap((p) => [p.x, p.y]);
      const ptMat = OpenCV.createObject(
        ObjectType.Mat,
        pts.length,
        1,
        DataTypes.CV_32FC2,
        flat
      );
      const rr = OpenCV.invoke('minAreaRect', ptMat);
      const corners = rotatedBoxCorners(OpenCV.toJSValue(rr));
      return { corners, label: 'minAreaRect (no 4-point poly)' };
    }
  }

  return null;
}

function tryFindQuadWithRetries(
  workGray: Mat,
  imageArea: number
): QuadFind | null {
  const attempts: [number, number][] = [
    [PIPELINE_CONFIG.CANNY_LOW, PIPELINE_CONFIG.CANNY_HIGH],
    [30, 90],
    [20, 60],
  ];
  for (const [lo, hi] of attempts) {
    const q = findBestQuad(workGray, imageArea, lo, hi);
    if (q) return q;
  }
  return null;
}

function fullImageQuad(cols: number, rows: number): { x: number; y: number }[] {
  return [
    { x: 0, y: 0 },
    { x: cols - 1, y: 0 },
    { x: cols - 1, y: rows - 1 },
    { x: 0, y: rows - 1 },
  ];
}

/**
 * Estimate skew from largest blob (adaptive per plan: block 11, C 2), minAreaRect angle.
 * Returns degrees to rotate (counter-clockwise) to deskew, or 0.
 */
function estimateDeskewAngle(
  gray: Mat,
  cols: number,
  rows: number,
  imageArea: number
): number {
  const bin = OpenCV.createObject(
    ObjectType.Mat,
    0,
    0,
    DataTypes.CV_8UC1
  );
  OpenCV.invoke(
    'adaptiveThreshold',
    gray,
    bin,
    255,
    AdaptiveThresholdTypes.ADAPTIVE_THRESH_GAUSSIAN_C,
    ThresholdTypes.THRESH_BINARY,
    PIPELINE_CONFIG.ILLUM_ADAPTIVE_BLOCK,
    PIPELINE_CONFIG.ILLUM_ADAPTIVE_C
  );

  const contours = OpenCV.createObject(ObjectType.PointVectorOfVectors);
  OpenCV.invoke(
    'findContours',
    bin,
    contours,
    RetrievalModes.RETR_EXTERNAL,
    ContourApproximationModes.CHAIN_APPROX_SIMPLE
  );

  const meta = OpenCV.toJSValue(contours).array;
  let best: { idx: number; area: number } | null = null;
  for (let i = 0; i < meta.length; i++) {
    const cnt = OpenCV.copyObjectFromVector(contours, i);
    const area = OpenCV.invoke('contourArea', cnt, false).value;
    if (area < imageArea * 0.08) continue;
    if (!best || area > best.area) best = { idx: i, area };
  }
  if (!best) return 0;

  const cnt = OpenCV.copyObjectFromVector(contours, best.idx);
  const pts = OpenCV.toJSValue(cnt).array;
  if (pts.length < 4) return 0;

  const flat = pts.flatMap((p) => [p.x, p.y]);
  const ptMat = OpenCV.createObject(
    ObjectType.Mat,
    pts.length,
    1,
    DataTypes.CV_32FC2,
    flat
  );
  const rr = OpenCV.toJSValue(OpenCV.invoke('minAreaRect', ptMat));
  let angle = rr.angle;
  if (rr.width < rr.height) {
    angle = angle + 90;
  }
  const deskew = -angle;
  if (
    Math.abs(deskew) < PIPELINE_CONFIG.MIN_SKEW_ANGLE_DEG ||
    Math.abs(deskew) > 50
  ) {
    return 0;
  }
  return deskew;
}

function rotateGrayInPlane(
  src: Mat,
  angleDeg: number,
  cols: number,
  rows: number
): Mat {
  const rad = (angleDeg * Math.PI) / 180;
  const nw = Math.round(
    Math.abs(cols * Math.cos(rad)) + Math.abs(rows * Math.sin(rad))
  );
  const nh = Math.round(
    Math.abs(cols * Math.sin(rad)) + Math.abs(rows * Math.cos(rad))
  );
  const center = OpenCV.createObject(ObjectType.Point2f, cols / 2, rows / 2);
  const rotMat = OpenCV.createObject(
    ObjectType.Mat,
    2,
    3,
    DataTypes.CV_64FC1
  );
  (OpenCV as unknown as { invoke: (...args: unknown[]) => void }).invoke(
    'getRotationMatrix2D',
    center,
    angleDeg,
    1,
    rotMat
  );
  const dst = OpenCV.createObject(
    ObjectType.Mat,
    0,
    0,
    DataTypes.CV_8UC1
  );
  (OpenCV as unknown as { invoke: (...args: unknown[]) => void }).invoke(
    'warpAffine',
    src,
    dst,
    rotMat,
    OpenCV.createObject(ObjectType.Size, nw, nh)
  );
  return dst;
}

/**
 * Full receipt preprocessing. Buffers cleared on exit; only base64 strings remain.
 *
 * @param imageBase64 — from `expo-image-picker` with `base64: true` (no data-URI prefix required).
 */
export async function preprocessReceipt(
  imageBase64: string,
  options?: PreprocessOptions
): Promise<PreprocessResult> {
  const skipped: string[] = [
    'CLAHE: not exposed in react-native-fast-opencv; using high-pass (background subtract) + adaptive threshold stages instead',
    'cv::Mat::convertTo: using convertScaleAbs for low-light normalization',
  ];
  const stepsCompleted: string[] = [];
  const intermediateSteps: IntermediateStep[] = [];
  const onProgress = options?.onProgress;

  const report = (label: string) => {
    stepsCompleted.push(label);
    onProgress?.(label);
  };

  const payload = stripBase64Payload(imageBase64);
  const src = OpenCV.base64ToMat(payload);

  try {
    report(PIPELINE_STEPS[0]);
    let js0 = OpenCV.toJSValue(src);
    let srcRows = js0.rows;
    let srcCols = js0.cols;

    // Detect if camera returned raw landscape data (happens on many smartphone sensors ignoring EXIF)
    // We assume receipts are portrait and rotate it 90 degrees clockwise to upright it.
    if (srcCols > srcRows) {
      OpenCV.invoke('rotate', src, src, RotateFlags.ROTATE_90_CLOCKWISE);
      srcRows = js0.cols; // old cols is new rows
      srcCols = js0.rows; // old rows is new cols
    }

    const targetH = clampTargetHeight(PIPELINE_CONFIG.TARGET_HEIGHT);
    const scale = targetH / srcRows;
    const newW = Math.round(srcCols * scale);
    const newH = targetH;

    const resized = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC3
    );
    OpenCV.invoke(
      'resize',
      src,
      resized,
      OpenCV.createObject(ObjectType.Size, newW, newH),
      0,
      0,
      InterpolationFlags.INTER_AREA
    );

    report(PIPELINE_STEPS[1]);
    const gray = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    /** Expo / picker JPEGs are RGB; plan references BGR2GRAY for OpenCV BGR buffers — equivalent for luminance. */
    OpenCV.invoke(
      'cvtColor',
      resized,
      gray,
      ColorConversionCodes.COLOR_RGB2GRAY
    );

    report(PIPELINE_STEPS[2]);
    const qualityScore = assessQuality(gray);
    const qualityGateFailed = !qualityScore.isAcceptable;

    const boosted = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    if (qualityScore.brightness < 55) {
      OpenCV.invoke('convertScaleAbs', gray, boosted, 1.35, 35);
    } else {
      OpenCV.invoke('convertScaleAbs', gray, boosted, 1, 0);
    }

    report(PIPELINE_STEPS[3]);
    const denoised = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    if (PIPELINE_CONFIG.USE_MEDIAN_DENOISE) {
      OpenCV.invoke(
        'medianBlur',
        boosted,
        denoised,
        PIPELINE_CONFIG.MEDIAN_KERNEL_SIZE
      );
    } else {
      const k = PIPELINE_CONFIG.BLUR_KERNEL_SIZE | 1;
      OpenCV.invoke(
        'GaussianBlur',
        boosted,
        denoised,
        OpenCV.createObject(ObjectType.Size, k, k),
        PIPELINE_CONFIG.GAUSSIAN_SIGMA,
        PIPELINE_CONFIG.GAUSSIAN_SIGMA,
        BorderTypes.BORDER_DEFAULT
      );
    }

    report(PIPELINE_STEPS[4]);
    const bg = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    const kb = PIPELINE_CONFIG.ILLUM_BG_KERNEL | 1;
    OpenCV.invoke(
      'GaussianBlur',
      denoised,
      bg,
      OpenCV.createObject(ObjectType.Size, kb, kb),
      0,
      0,
      BorderTypes.BORDER_DEFAULT
    );
    const illumGray = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    OpenCV.invoke(
      'addWeighted',
      denoised,
      1,
      bg,
      -1,
      128,
      illumGray
    );

    const illumAdapt = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    OpenCV.invoke(
      'adaptiveThreshold',
      illumGray,
      illumAdapt,
      255,
      AdaptiveThresholdTypes.ADAPTIVE_THRESH_GAUSSIAN_C,
      ThresholdTypes.THRESH_BINARY,
      PIPELINE_CONFIG.ILLUM_ADAPTIVE_BLOCK,
      PIPELINE_CONFIG.ILLUM_ADAPTIVE_C
    );
    intermediateSteps.push({
      name: 'Illumination (high-pass + adaptive 11/2)',
      base64: matToDataUri(illumAdapt, 'jpeg'),
    });

    report(PIPELINE_STEPS[5]);
    const imageArea = newW * newH;
    let deskewDeg = estimateDeskewAngle(denoised, newW, newH, imageArea);
    let workDenoised = denoised;
    let workIllum = illumGray;
    if (Math.abs(deskewDeg) >= PIPELINE_CONFIG.MIN_SKEW_ANGLE_DEG) {
      try {
        const d2 = rotateGrayInPlane(denoised, deskewDeg, newW, newH);
        const dim = OpenCV.toJSValue(d2);
        workDenoised = d2;
        const bg2 = OpenCV.createObject(
          ObjectType.Mat,
          0,
          0,
          DataTypes.CV_8UC1
        );
        OpenCV.invoke(
          'GaussianBlur',
          workDenoised,
          bg2,
          OpenCV.createObject(ObjectType.Size, kb, kb),
          0,
          0,
          BorderTypes.BORDER_DEFAULT
        );
        const ig2 = OpenCV.createObject(
          ObjectType.Mat,
          0,
          0,
          DataTypes.CV_8UC1
        );
        OpenCV.invoke(
          'addWeighted',
          workDenoised,
          1,
          bg2,
          -1,
          128,
          ig2
        );
        workIllum = ig2;
        skipped.push(`Deskew: minAreaRect rotation ${deskewDeg.toFixed(1)}°`);
      } catch {
        skipped.push('Deskew: rotation failed, continuing without');
        deskewDeg = 0;
      }
    } else {
      skipped.push('Deskew: angle within tolerance — skipped');
    }

    const wDim = OpenCV.toJSValue(workIllum);
    const wArea = wDim.cols * wDim.rows;

    report(PIPELINE_STEPS[6]);
    report(PIPELINE_STEPS[7]);
    let quad = tryFindQuadWithRetries(workIllum, wArea);

    if (!quad) {
      quad = {
        corners: fullImageQuad(wDim.cols, wDim.rows),
        label: 'full frame (no document contour)',
      };
      skipped.push('Perspective: no reliable quadrilateral — using full image');
    }

    report(`${PIPELINE_STEPS[8]} & ${PIPELINE_STEPS[9]}`);
    const [tl, tr, br, bl] = orderPoints(quad.corners);
    const { width: dw, height: dh } = destSizeFromOrdered(tl, tr, br, bl);

    const srcPv = point2fVectorFromPoints([tl, tr, br, bl]);
    const dstPv = point2fVectorFromPoints([
      { x: 0, y: 0 },
      { x: dw - 1, y: 0 },
      { x: dw - 1, y: dh - 1 },
      { x: 0, y: dh - 1 },
    ]);

    const M = (
      OpenCV as unknown as {
        invoke(
          name: 'getPerspectiveTransform',
          src: typeof srcPv,
          dst: typeof dstPv,
          solveMethod: DecompTypes
        ): Mat;
      }
    ).invoke('getPerspectiveTransform', srcPv, dstPv, DecompTypes.DECOMP_LU);
    const warped = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    OpenCV.invoke(
      'warpPerspective',
      workDenoised,
      warped,
      M,
      OpenCV.createObject(ObjectType.Size, dw, dh),
      InterpolationFlags.INTER_LINEAR,
      BorderTypes.BORDER_CONSTANT,
      SCALAR_WHITE()
    );

    intermediateSteps.push({
      name: `Perspective (${quad.label})`,
      base64: matToDataUri(warped, 'jpeg'),
    });

    const meanW = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
    const stdW = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
    OpenCV.invoke('meanStdDev', warped, meanW, stdW);
    const postContrast = OpenCV.invoke('minMaxLoc', stdW).minVal;

    let preBinary = warped;
    report(PIPELINE_STEPS[11]);
    if (postContrast < 38) {
      const sharpKernel = OpenCV.createObject(
        ObjectType.Mat,
        3,
        3,
        DataTypes.CV_32FC1,
        [0, -1, 0, -1, 5, -1, 0, -1, 0]
      );
      const sharpened = OpenCV.createObject(
        ObjectType.Mat,
        0,
        0,
        DataTypes.CV_8UC1
      );
      OpenCV.invoke(
        'filter2D',
        warped,
        sharpened,
        -1,
        sharpKernel,
        ANCHOR(),
        0,
        BorderTypes.BORDER_REFLECT_101
      );
      preBinary = sharpened;
    } else {
      skipped.push('Sharpening: contrast sufficient after warp');
    }

    report(PIPELINE_STEPS[10]);
    const binary = OpenCV.createObject(
      ObjectType.Mat,
      0,
      0,
      DataTypes.CV_8UC1
    );
    OpenCV.invoke(
      'adaptiveThreshold',
      preBinary,
      binary,
      255,
      AdaptiveThresholdTypes.ADAPTIVE_THRESH_GAUSSIAN_C,
      ThresholdTypes.THRESH_BINARY,
      PIPELINE_CONFIG.BINARIZE_BLOCK_SIZE,
      PIPELINE_CONFIG.BINARIZE_C
    );

    intermediateSteps.push({
      name: 'Binary (adaptive Gaussian 15/4)',
      base64: matToDataUri(binary, 'png'),
    });

    const processedBase64 = OpenCV.toJSValue(binary, 'png').base64;

    return {
      processedBase64,
      qualityScore,
      skipped,
      processedMime: 'image/png',
      qualityGateFailed,
      stepsCompleted,
      intermediateSteps,
    };
  } finally {
    OpenCV.clearBuffers();
  }
}

export async function writePngBase64ToCache(
  base64: string,
  filename = `receipt_preprocessed_${Date.now()}.png`
): Promise<string> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) throw new Error('cacheDirectory is not available');
  const path = `${dir}${filename}`;
  await FileSystem.writeAsStringAsync(path, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return path;
}
