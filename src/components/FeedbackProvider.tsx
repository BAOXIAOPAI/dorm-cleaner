import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui';
import { colors as c, serif } from '../ui/theme';

interface Dialog {
  title: string;
  message: string;
  confirmText: string;
  destructive?: boolean;
  resolve?: (confirmed: boolean) => void;
}
interface Feedback {
  notify: (title: string, message: string) => void;
  confirm: (title: string, message: string, confirmText?: string, destructive?: boolean) => Promise<boolean>;
}
const FeedbackContext = createContext<Feedback | null>(null);

// 同一套确认框在安卓和浏览器中均可操作，避免 RN Web 的 Alert 静默失效。
export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<Dialog[]>([]);
  const notify = useCallback((title: string, message: string) => {
    setQueue((items) => [...items, { title, message, confirmText: '知道了' }]);
  }, []);
  const confirm = useCallback((title: string, message: string, confirmText = '确认', destructive = false) => {
    return new Promise<boolean>((resolve) => {
      setQueue((items) => [...items, { title, message, confirmText, destructive, resolve }]);
    });
  }, []);
  const dialog = queue[0];
  const closing = useRef(false);
  useEffect(() => { closing.current = false; }, [dialog]);
  const close = (confirmed: boolean) => {
    if (!dialog || closing.current) return;
    closing.current = true;
    dialog.resolve?.(confirmed);
    setQueue((items) => items.slice(1));
  };
  return <FeedbackContext.Provider value={{ notify, confirm }}>
    {children}
    <Modal visible={Boolean(dialog)} transparent animationType={Platform.OS === 'web' ? 'none' : 'fade'} onRequestClose={() => close(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">{dialog?.title}</Text>
          <ScrollView style={{ flexShrink: 1 }}><Text style={styles.message}>{dialog?.message}</Text></ScrollView>
          <View style={styles.actions}>
            {dialog?.resolve && <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => close(false)}>
              <Text style={styles.cancelText}>取消</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" style={[styles.confirm, dialog?.destructive && styles.destructive]} onPress={() => close(true)}>
              <Text style={styles.confirmText}>{dialog?.confirmText}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  </FeedbackContext.Provider>;
};

export function useFeedback(): Feedback {
  const feedback = useContext(FeedbackContext);
  if (!feedback) throw new Error('FeedbackProvider is missing');
  return feedback;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, maxHeight: '85%', padding: 24, backgroundColor: c.paper, borderRadius: 16 },
  title: { ...serif(23) },
  message: { marginTop: 14, fontSize: 14, lineHeight: 25, color: c.muted },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 24 },
  cancel: { paddingHorizontal: 18, paddingVertical: 12, minHeight: 48, borderRadius: 8, backgroundColor: c.tonal },
  cancelText: { color: c.ink },
  confirm: { paddingHorizontal: 18, paddingVertical: 12, minHeight: 48, borderRadius: 8, backgroundColor: c.accent },
  destructive: { backgroundColor: c.danger },
  confirmText: { color: '#FFF', fontWeight: '600' },
});
