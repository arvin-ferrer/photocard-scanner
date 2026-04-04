/**
 * Shared types for the receipt image preprocessing pipeline.
 */

/** Quality assessment for an image */
export type QualityScore = {
  /** Variance of Laplacian — higher = sharper. Threshold: < 100 is blurry */
  blur: number;
  /** Mean pixel intensity (0–255). < 40 = too dark, > 220 = overexposed */
  brightness: number;
  /** Std deviation of pixel intensities. < 30 = low contrast */
  contrast: number;
  /** Whether the image passes all quality thresholds */
  isAcceptable: boolean;
  /** Human-readable list of issues, e.g. ['Image is too blurry'] */
  issues: string[];
};

/**
 * Result of `preprocessReceipt` (implementation_plan.md).
 * Extended fields are optional for OCR / UI.
 */
export type PreprocessResult = {
  processedBase64: string;
  qualityScore: QualityScore;
  skipped: string[];
  /** Filled for ML Kit / preview */
  processedMime: 'image/png' | 'image/jpeg';
  /** True when blur/brightness/contrast thresholds failed (UI warning; OCR may still run) */
  qualityGateFailed: boolean;
  /** Human-readable steps that completed (for debug / progress) */
  stepsCompleted: string[];
  /** Intermediate checkpoints (optional) */
  intermediateSteps: IntermediateStep[];
};

/** A single intermediate step in the pipeline */
export type IntermediateStep = {
  name: string;
  base64: string;
};

/** Pipeline step labels (aligned with implementation_plan.md) */
export const PIPELINE_STEPS = [
  'Resizing',
  'Converting to Grayscale',
  'Quality check',
  'Reducing Noise',
  'Correcting Illumination',
  'Deskew (minAreaRect)',
  'Detecting Edges',
  'Finding Contours',
  'Correcting Perspective',
  'Cropping',
  'Binarizing',
  'Sharpening',
] as const;

export type PipelineStepName = (typeof PIPELINE_STEPS)[number];

/** Quality thresholds — can be tuned */
export const QUALITY_THRESHOLDS = {
  BLUR_MIN: 100,
  BRIGHTNESS_MIN: 40,
  BRIGHTNESS_MAX: 220,
  CONTRAST_MIN: 30,
} as const;

/**
 * Pipeline configuration (implementation_plan.md + kernel tradeoffs).
 *
 * **Gaussian vs median**
 * - Gaussian (odd k×k): stronger noise suppression with larger k, but thin strokes blur (bad for OCR).
 * - Median (odd k): best for salt-and-pepper; larger k is costly and can erase fine text.
 */
export const PIPELINE_CONFIG = {
  TARGET_HEIGHT_MIN: 1000,
  TARGET_HEIGHT_MAX: 2000,
  TARGET_HEIGHT: 1500,
  GAUSSIAN_SIGMA: 0,
  BLUR_KERNEL_SIZE: 5,
  USE_MEDIAN_DENOISE: false,
  MEDIAN_KERNEL_SIZE: 3,
  /** Background blur for illumination high-pass (σ from ksize) */
  ILLUM_BG_KERNEL: 51,
  /** Illumination adaptive (plan): blockSize=11, C=2 */
  ILLUM_ADAPTIVE_BLOCK: 11,
  ILLUM_ADAPTIVE_C: 2,
  CANNY_LOW: 50,
  CANNY_HIGH: 150,
  /** Final binarization (plan): blockSize=15, C=4 */
  BINARIZE_BLOCK_SIZE: 15,
  BINARIZE_C: 4,
  MIN_CONTOUR_AREA_RATIO: 0.12,
  /** Deskew when |minAreaRect angle| exceeds this (degrees) */
  MIN_SKEW_ANGLE_DEG: 2,
  CONTOUR_EPSILON_FACTOR: 0.02,
} as const;
