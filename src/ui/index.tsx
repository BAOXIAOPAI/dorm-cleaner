import React from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text as NativeText, TextProps, View, ViewStyle, StyleProp, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Path } from 'react-native-svg';
import { X } from 'lucide-react-native';
import { colors as c, fonts, serif } from './theme';

export const Text = React.forwardRef<NativeText, TextProps>((props, ref) => (
  <NativeText {...props} ref={ref} style={[{ fontFamily: fonts.body, color: c.ink }, props.style]} />
));
Text.displayName = 'AppText';

interface ButtonProps {
  label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'text' | 'danger';
  disabled?: boolean; loading?: boolean; icon?: React.ReactNode; style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}
export const Button: React.FC<ButtonProps> = ({ label, onPress, variant = 'primary', disabled, loading, icon, style, accessibilityLabel }) => {
  const [focused, setFocused] = React.useState(false);
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || label}
    accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }} disabled={disabled || loading}
    onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({ pressed }) => [s.button, variant === 'secondary' && s.secondary, variant === 'text' && s.textButton,
      variant === 'danger' && { backgroundColor: c.danger }, (disabled || loading) && s.disabled,
      pressed && { opacity: 0.7 }, focused && s.focus, style]}>
    {loading ? <ActivityIndicator size="small" color={variant === 'primary' || variant === 'danger' ? c.surface : c.ink} /> : icon}
    <Text style={[s.buttonLabel, (variant === 'secondary' || variant === 'text' || disabled) && { color: c.ink }]}>{label}</Text>
  </Pressable>;
};

export const Avatar: React.FC<{ name: string; color?: string; size?: number }> = ({ name, color, size = 32 }) => (
  <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: color ? `${color.slice(0, 7)}1C` : c.tonal }}>
    <Text style={{ fontSize: Math.round(size * 0.4), color: c.muted }}>{name.replace(/\s*\(.*?\)/g, '').slice(-1) || '·'}</Text>
  </View>
);

export const Brand: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessible accessibilityLabel="合住，宿舍清洁协作">
    <Svg width={compact ? 27 : 32} height={compact ? 27 : 32} viewBox="0 0 40 40" aria-hidden>
      <G fill="#B56145"><Path d="M19 19C5 20 3 10 9 6c6-4 12 3 10 13Z" /><Path d="M21 19C20 5 30 3 34 9c4 6-3 12-13 10Z" /><Path d="M21 21c14-1 16 9 10 13-6 4-12-3-10-13Z" /><Path d="M19 21C20 35 10 37 6 31c-4-6 3-12 13-10Z" /></G>
    </Svg>
    <Text style={serif(compact ? 23 : 27)}>合住</Text>
  </View>
);

export const PageHeading: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode }> = ({ title, subtitle, action }) => {
  const { width } = useWindowDimensions();
  return <View style={s.headingRow}><View style={{ flex: 1, minWidth: 0 }}>
    <Text accessibilityRole="header" style={serif(width > 900 ? 42 : 30)}>{title}</Text>
    {subtitle && <Text style={{ color: c.muted, fontSize: 12, lineHeight: 21, marginTop: 10 }}>{subtitle}</Text>}
  </View>{action && <View style={{ marginTop: 6 }}>{action}</View>}</View>;
};

export const Sheet: React.FC<{ visible: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }> = ({ visible, title, onClose, children, footer }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > 700;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.backdrop, wide && { justifyContent: 'center', padding: 24 }]}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      <View accessibilityViewIsModal style={[s.sheet, { maxHeight: height - Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 16) }, wide && { maxWidth: 520, borderRadius: 18 }]}>
        <View style={s.sheetHead}><Text accessibilityRole="header" style={[serif(23), { flex: 1, minWidth: 0 }]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭弹窗" onPress={onClose} style={({ pressed }) => [s.close, pressed && { opacity: 0.6 }]}><X size={20} color={c.ink} /></Pressable>
        </View>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        {footer && <View style={s.sheetFooter}>{footer}</View>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
};

export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.paper },
  content: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 28, paddingBottom: 36 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { color: c.ink, fontSize: 13, lineHeight: 21, marginBottom: 8, fontFamily: fonts.body },
  input: { borderColor: c.control, borderWidth: 1, borderRadius: 8, backgroundColor: c.surface, color: c.ink, minHeight: 48, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontFamily: fonts.body },
  meta: { color: c.muted, fontSize: 12, lineHeight: 21 },
  sectionTitle: { ...serif(23), marginBottom: 16 },
  section: { marginTop: 28 },
  rule: { height: 1, backgroundColor: c.line, marginVertical: 20 },
});

const s = StyleSheet.create({
  button: { minHeight: 48, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 8, backgroundColor: c.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: 'transparent' },
  buttonLabel: { color: '#FFF', fontSize: 13, lineHeight: 22, textAlign: 'center', flexShrink: 1 },
  secondary: { backgroundColor: 'transparent', borderColor: c.control },
  textButton: { backgroundColor: 'transparent', paddingHorizontal: 6 },
  disabled: { backgroundColor: c.tonal }, focus: { borderColor: c.ink },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 28 },
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', backgroundColor: c.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 24, paddingRight: 14, paddingTop: 14, paddingBottom: 8 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  sheetBody: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16 },
  sheetFooter: { paddingHorizontal: 24, paddingTop: 12 },
});
