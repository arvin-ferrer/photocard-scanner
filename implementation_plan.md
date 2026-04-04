# Receipt Image Preprocessing Pipeline

Add a full image preprocessing pipeline to transform raw receipt photos into clean, high-contrast, deskewed images optimized for OCR — using **`react-native-fast-opencv`** for native C++ OpenCV operations.

## User Review Required

> [!IMPORTANT]
> **New native dependency**: `react-native-fast-opencv` requires a rebuild of the native Android app (`npx expo run:android`). Since you already have `expo-dev-client` and a bare workflow (`android/` directory), this should work seamlessly — but you **cannot** test in Expo Go after this change.

> [!WARNING]
> **Expo Image Picker base64**: We need `expo-image-picker` to return base64-encoded data so we can feed it into OpenCV's `base64ToMat()`. This means setting `base64: true` in the picker options, which increases memory usage for large images. We mitigate this by resizing first.

## Proposed Changes

### Dependency Installation

```bash
npm install react-native-fast-opencv
npx expo prebuild --clean
```

No additional config plugins needed — `react-native-fast-opencv` auto-links via JSI.

---

### Preprocessing Pipeline Module

#### [NEW] [preprocessReceipt.ts](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/utils/preprocessReceipt.ts)

Core preprocessing pipeline that processes a base64 image string through these steps **in strict order**:

| Step | Operation | OpenCV Function | Details |
|------|-----------|-----------------|---------|
| 1 | **Resize** | `resize` | Maintain aspect ratio, target ~1500px height for OCR |
| 2 | **Grayscale** | `cvtColor` | RGB → `COLOR_BGR2GRAY` |
| 3 | **Noise Reduction** | `GaussianBlur` | Kernel `(5,5)`, σ=0. Tradeoff: larger kernel = more blur = less noise but risk losing fine text |
| 4 | **Illumination Correction** | `CLAHE` + `adaptiveThreshold` | CLAHE for local contrast enhancement; adaptive Gaussian threshold (blockSize=11, C=2) for uneven lighting |
| 5 | **Edge Detection** | `Canny` | Thresholds `(50, 150)` — tuned for receipt edges (white paper on dark background) |
| 6 | **Contour Detection** | `findContours` + `approxPolyDP` | Find largest 4-point contour. Score candidates by area × rectangularity |
| 7 | **Perspective Correction** | `getPerspectiveTransform` + `warpPerspective` | 4-point transform to top-down "scanned" view |
| 8 | **Crop** | ROI extraction | Tight crop to receipt boundaries (implicit from perspective transform) |
| 9 | **Binarization** | `adaptiveThreshold` | Adaptive Gaussian, blockSize=15, C=4. Produces clean B&W for OCR |
| 10 | **Sharpening** (conditional) | `filter2D` | Applied only if text appears faint (low contrast score). Uses `[[0,-1,0],[-1,5,-1],[0,-1,0]]` kernel |

**Edge Case Handling:**
- **No contour detected** → Skip perspective transform, use full image
- **Multiple contours** → Select best by `(area / boundingRectArea) × area` score
- **Extreme skew** → Apply `minAreaRect` rotation heuristic before contour search
- **Low-light images** → Apply brightness normalization (`convertTo` with alpha/beta) before thresholding

**Returns**: `{ processedBase64: string, qualityScore: QualityScore, skipped: string[] }`

---

#### [NEW] [imageQuality.ts](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/utils/imageQuality.ts)

Image quality scoring module:

| Metric | Method | Threshold |
|--------|--------|-----------|
| **Blur** | Variance of Laplacian (`Laplacian` → `meanStdDev`) | < 100 = blurry |
| **Brightness** | Mean pixel intensity (`mean`) | < 40 = too dark, > 220 = overexposed |
| **Contrast** | Standard deviation of pixel intensities (`meanStdDev`) | < 30 = low contrast |

```typescript
type QualityScore = {
  blur: number;       // Higher = sharper
  brightness: number; // 0-255
  contrast: number;   // Higher = better
  isAcceptable: boolean;
  issues: string[];   // e.g. ['Image is too blurry', 'Low contrast']
};
```

If `isAcceptable === false`, the UI will show a warning suggesting the user retake the photo.

---

#### [NEW] [preprocessTypes.ts](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/utils/preprocessTypes.ts)

Shared TypeScript types for the preprocessing pipeline (configs, results, quality scores).

---

### UI Updates

#### [MODIFY] [index.tsx](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/app/index.tsx)

**Layout change** (per user's request): 
- **Above the button**: Preprocessed receipt image (shown in an `Image` component)
- **Button**: "Scan Receipt" (unchanged position)
- **Below the button**: OCR extracted text (unchanged)

**New state variables:**
- `preprocessedImage: string | null` — base64 of the processed image
- `qualityScore: QualityScore | null` — image quality assessment
- `pipelineSteps: string[]` — which steps ran / were skipped (for debug info)

**New UI elements:**
- Image preview card (above button) — shows the preprocessed B&W receipt image with rounded corners, subtle border
- Quality score badge — small colored indicator (green/yellow/red) showing image quality
- Quality issues warning — dismissible alert if image quality is poor
- Processing pipeline indicator — subtle step-by-step progress during preprocessing

**Flow change:**
1. User taps "Scan Receipt"
2. Camera opens → image captured
3. Show "Preprocessing…" indicator
4. Run quality check → show score
5. Run full preprocessing pipeline
6. Display preprocessed image above button
7. Run OCR on the **preprocessed** image (not the raw one)
8. Display OCR text below button

---

### Component Extraction

#### [NEW] [ImagePreview.tsx](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/components/ImagePreview.tsx)

Reusable component to display the preprocessed receipt image with:
- Rounded container matching the app's dark theme
- Quality score badge overlay (top-right corner)
- Pinch-to-zoom (optional, stretch goal)

#### [NEW] [QualityIndicator.tsx](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/components/QualityIndicator.tsx)

Small badge component showing quality metrics:
- Green dot + "Good" if all metrics pass
- Yellow dot + "Fair" with issue list if marginal
- Red dot + "Poor — retake suggested" if below thresholds

#### [NEW] [ProcessingOverlay.tsx](file:///home/natex15/ProgrammingStudy/Projects/receipt-scanner/src/components/ProcessingOverlay.tsx)

Full-screen semi-transparent overlay shown during processing with:
- Step-by-step pipeline progress (e.g., "Detecting edges…", "Correcting perspective…")
- Animated progress indicator

---

## Open Questions

> [!IMPORTANT]
> **1. Should quality-failed images be auto-rejected?**
> Currently planned: show a **warning** but still let the user proceed with OCR. Alternative: block OCR and force retake. Which do you prefer?

> [!IMPORTANT] 
> **2. Should we show intermediate pipeline images?**
> We could show a carousel of intermediate steps (grayscale → blurred → edges → contours → final) for debugging/educational purposes. This adds complexity but is visually interesting. Want this?

> [!NOTE]
> **3. Processing overlay complexity**: The step-by-step processing overlay with animations adds polish but is optional. A simpler loading spinner would also work. The plan includes the full version — let me know if you'd prefer simpler.

## Verification Plan

### Automated Tests
- `npx expo run:android` — verify the app builds successfully with the new native dependency
- Manual testing with various receipt photos (well-lit, skewed, low-light, wrinkled)

### Manual Verification
- Capture a skewed receipt → verify it gets deskewed in the preview
- Capture a low-light receipt → verify brightness enhancement + quality warning
- Capture a clean receipt → verify quality score shows "Good"
- Compare OCR accuracy: raw image vs preprocessed image
- Test edge case: no receipt in frame → verify fallback to full image
