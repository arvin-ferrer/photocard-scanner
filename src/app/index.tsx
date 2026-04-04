import TextRecognition, { TextRecognitionScript } from '@react-native-ml-kit/text-recognition';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ImagePreview } from '../components/ImagePreview';
import { ProcessingOverlay } from '../components/ProcessingOverlay';
import { QualityIndicator } from '../components/QualityIndicator';
import type { QualityScore } from '../utils/preprocessTypes';
import {
  preprocessReceipt,
  writePngBase64ToCache,
} from '../utils/preprocessReceipt';
import { parseReceiptLineByLine } from '../utils/ocrParser';

export default function HomeScreen() {
  const [preprocessedImage, setPreprocessedImage] = useState<string | null>(null);
  const [qualityScore, setQualityScore] = useState<QualityScore | null>(null);
  const [pipelineSteps, setPipelineSteps] = useState<string[]>([]);
  const [scannedText, setScannedText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [overlayTitle, setOverlayTitle] = useState('Preprocessing…');
  const [currentStep, setCurrentStep] = useState<string | null>(null);
  const [recentSteps, setRecentSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [qualityDismissed, setQualityDismissed] = useState(false);

  async function handleScan() {
    if (Platform.OS === 'web') {
      setError('Camera and on-device OpenCV preprocessing require iOS or Android.');
      return;
    }

    setError(null);
    setQualityDismissed(false);
    setPreprocessedImage(null);
    setQualityScore(null);
    setPipelineSteps([]);
    setScannedText(null);
    setCurrentStep(null);
    setRecentSteps([]);

    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError('Camera permission is required to scan receipts.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
      base64: true,
    });

    if (result.canceled) return;

    const asset = result.assets[0];
    const b64 = asset.base64;
    if (!b64) {
      setError('Camera did not return base64 data. Enable base64 on the image picker.');
      return;
    }

    setLoading(true);
    setOverlayTitle('Preprocessing…');

    try {
      setCurrentStep('Quality check');
      setRecentSteps(['Quality check']);

      const pp = await preprocessReceipt(b64, {
        onProgress: (step) => {
          setCurrentStep(step);
          setRecentSteps((prev) => [...prev, step]);
        },
      });

      setQualityScore(pp.qualityScore);
      setPipelineSteps(pp.stepsCompleted);
      setPreprocessedImage(
        `data:${pp.processedMime};base64,${pp.processedBase64}`
      );

      setOverlayTitle('Running OCR…');
      setCurrentStep('Running OCR on preprocessed image');
      setRecentSteps((prev) => [...prev, 'OCR']);

      const ocrPath = await writePngBase64ToCache(pp.processedBase64);
      const recognition = await TextRecognition.recognize(ocrPath, TextRecognitionScript.LATIN);
      
      const parsedText = parseReceiptLineByLine(recognition);

      setScannedText(parsedText?.trim() || '(No text detected)');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(`Scan failed: ${msg}`);
    } finally {
      setLoading(false);
      setCurrentStep(null);
    }
  }

  const showQualityWarning =
    qualityScore &&
    !qualityScore.isAcceptable &&
    !qualityDismissed &&
    !loading;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0f0f1a" />

      <ProcessingOverlay
        visible={loading}
        title={overlayTitle}
        currentStep={currentStep}
        recentSteps={recentSteps}
      />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Receipt Scanner</Text>
        <Text style={styles.headerSub}>OpenCV preprocess · Google ML Kit OCR</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.previewSection}>
          <Text style={styles.sectionLabel}>Preprocessed (OCR-ready)</Text>
          <ImagePreview
            imageUri={preprocessedImage}
            qualityScore={qualityScore}
          />
          {qualityScore && (
            <View style={styles.qualityRow}>
              <QualityIndicator quality={qualityScore} />
            </View>
          )}
        </View>

        {showQualityWarning && (
          <View style={styles.warnBox}>
            <View style={styles.warnHeader}>
              <Text style={styles.warnTitle}>Image quality</Text>
              <Pressable
                onPress={() => setQualityDismissed(true)}
                hitSlop={12}
                style={styles.dismissBtn}
              >
                <Text style={styles.dismissText}>Dismiss</Text>
              </Pressable>
            </View>
            <Text style={styles.warnBody}>
              {qualityScore.issues.join('\n')}
            </Text>
          </View>
        )}

        <View style={styles.buttonWrapper}>
          <Pressable
            style={({ pressed }) => [styles.scanButton, pressed && styles.scanButtonPressed]}
            onPress={handleScan}
            disabled={loading}
          >
            <Text style={styles.scanIcon}>📷</Text>
            <Text style={styles.scanLabel}>Scan Receipt</Text>
          </Pressable>
        </View>

        {pipelineSteps.length > 0 && !loading && (
          <View style={styles.debugBox}>
            <Text style={styles.debugTitle}>Pipeline</Text>
            <Text style={styles.debugBody}>{pipelineSteps.join(' → ')}</Text>
          </View>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <View style={styles.resultSection}>
          <Text style={styles.sectionLabel}>Extracted text</Text>
          <View style={styles.resultBox}>
            {scannedText ? (
              <Text style={styles.resultText} selectable>
                {scannedText}
              </Text>
            ) : (
              !loading &&
              !error && (
                <Text style={styles.placeholderText}>
                  OCR output appears here after preprocessing.
                </Text>
              )
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e30',
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: 13,
    color: '#7c6fff',
    marginTop: 4,
    fontWeight: '500',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9090b0',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 10,
  },
  previewSection: {
    paddingHorizontal: 24,
    paddingTop: 20,
  },
  qualityRow: {
    marginTop: 12,
  },
  warnBox: {
    marginHorizontal: 24,
    marginTop: 12,
    backgroundColor: '#1e1a10',
    borderRadius: 12,
    padding: 14,
    borderLeftWidth: 3,
    borderLeftColor: '#e6a23c',
  },
  warnHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  warnTitle: {
    color: '#e6a23c',
    fontSize: 12,
    fontWeight: '700',
  },
  dismissBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  dismissText: {
    color: '#7c6fff',
    fontSize: 13,
    fontWeight: '600',
  },
  warnBody: {
    color: '#c9b896',
    fontSize: 13,
    lineHeight: 20,
  },
  buttonWrapper: {
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  scanButton: {
    backgroundColor: '#7c6fff',
    borderRadius: 20,
    paddingVertical: 22,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    shadowColor: '#7c6fff',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 10,
  },
  scanButtonPressed: {
    backgroundColor: '#6355e0',
    transform: [{ scale: 0.97 }],
  },
  scanIcon: {
    fontSize: 24,
  },
  scanLabel: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.3,
  },
  debugBox: {
    marginHorizontal: 24,
    marginBottom: 12,
    padding: 12,
    backgroundColor: '#12121c',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#252538',
  },
  debugTitle: {
    color: '#606080',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  debugBody: {
    color: '#8080a0',
    fontSize: 11,
    lineHeight: 16,
  },
  errorBox: {
    marginHorizontal: 24,
    marginBottom: 12,
    backgroundColor: '#2a1020',
    borderRadius: 12,
    padding: 14,
    borderLeftWidth: 3,
    borderLeftColor: '#ff4d6d',
  },
  errorText: {
    color: '#ff4d6d',
    fontSize: 13,
    lineHeight: 20,
  },
  resultSection: {
    paddingHorizontal: 24,
    marginTop: 8,
  },
  resultBox: {
    backgroundColor: '#151524',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1e1e30',
    padding: 18,
    minHeight: 120,
  },
  resultText: {
    color: '#e2e2f0',
    fontSize: 14,
    lineHeight: 22,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  placeholderText: {
    color: '#3a3a5a',
    fontSize: 14,
    lineHeight: 22,
  },
});
