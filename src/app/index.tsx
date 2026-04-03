import TextRecognition from '@react-native-ml-kit/text-recognition';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export default function HomeScreen() {
  const [scannedText, setScannedText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleScan() {
    if (Platform.OS === 'web') {
      setError('Camera OCR is not supported on web.');
      return;
    }

    setError(null);

    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError('Camera permission is required to scan receipts.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
    });

    if (result.canceled) return;

    setLoading(true);
    setScannedText(null);

    try {
      const recognition = await TextRecognition.recognize(result.assets[0].uri);
      setScannedText(recognition.text || '(No text detected)');
    } catch (e: any) {
      setError(`OCR failed: ${e?.message ?? 'Unknown error'}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0f0f1a" />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Receipt Scanner</Text>
        <Text style={styles.headerSub}>Powered by Google ML Kit</Text>
      </View>

      {/* Scan Button */}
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

      {/* Status */}
      {loading && (
        <View style={styles.statusRow}>
          <ActivityIndicator color="#7c6fff" size="small" />
          <Text style={styles.statusText}>Running OCR…</Text>
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Result */}
      <ScrollView
        style={styles.resultArea}
        contentContainerStyle={styles.resultContent}
        showsVerticalScrollIndicator={false}
      >
        {scannedText ? (
          <Text style={styles.resultText} selectable>{scannedText}</Text>
        ) : (
          !loading && !error && (
            <Text style={styles.placeholderText}>
              Tap the button above to capture a receipt.{'\n'}The extracted text will appear here.
            </Text>
          )
        )}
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
    paddingTop: 32,
    paddingBottom: 20,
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
  buttonWrapper: {
    paddingHorizontal: 24,
    paddingVertical: 28,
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
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 24,
    marginBottom: 12,
  },
  statusText: {
    color: '#9090b0',
    fontSize: 14,
    fontWeight: '500',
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
  resultArea: {
    flex: 1,
    marginHorizontal: 24,
    marginBottom: 16,
    backgroundColor: '#151524',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1e1e30',
  },
  resultContent: {
    padding: 18,
    flexGrow: 1,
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
    textAlign: 'center',
    marginTop: 40,
  },
});
