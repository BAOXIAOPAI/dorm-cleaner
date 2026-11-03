import React, { useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { useFeedback } from '../components/FeedbackProvider';
import { DiagnosticsControl } from '../components/DiagnosticsControl';
import { Brand, Button, Text } from '../ui';
import { colors, fonts, serif } from '../ui/theme';
import { APP_CONFIG } from '../config';

type Mode = 'JOIN' | 'CREATE';
type FieldErrors = { room?: string; name?: string; pin?: string };

export const JoinDormScreen: React.FC = () => {
  const { joinOrCreateDorm, isLoading, isMockMode, error, retryStartup } = useDorm();
  const { notify } = useFeedback();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [mode, setMode] = useState<Mode>('JOIN');
  const [joinCode, setJoinCode] = useState('');
  const [memberName, setMemberName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [dormName, setDormName] = useState('');
  const [leaderName, setLeaderName] = useState('');
  const [leaderPin, setLeaderPin] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const roomRef = useRef<TextInput>(null);
  const nameRef = useRef<TextInput>(null);
  const pinRef = useRef<TextInput>(null);
  const busy = isLoading || submitting;
  const creating = mode === 'CREATE';

  const updateField = (field: keyof FieldErrors, value: string) => {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setRequestError('');
    if (field === 'room') (creating ? setDormName : setJoinCode)(value);
    if (field === 'name') (creating ? setLeaderName : setMemberName)(value);
    if (field === 'pin') (creating ? setLeaderPin : setPinCode)(value);
  };

  const enterDorm = async (params: Parameters<typeof joinOrCreateDorm>[0]) => {
    if (isLoading || submitLock.current) return;
    submitLock.current = true;
    setSubmitting(true);
    setRequestError('');
    try {
      await joinOrCreateDorm(params);
    } catch (err) {
      const message = err instanceof Error ? err.message : '暂时无法进入宿舍，请稍后重试。';
      setRequestError(message);
      AccessibilityInfo.announceForAccessibility(message);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  const handleAction = () => {
    if (busy || submitLock.current) return;
    const room = (creating ? dormName : joinCode).trim();
    const name = (creating ? leaderName : memberName).trim();
    const pin = (creating ? leaderPin : pinCode).trim();
    const nextErrors: FieldErrors = {};
    if (!room) nextErrors.room = creating ? '给这间宿舍起个名字吧。' : '填写室友给你的邀请码。';
    if (!name) nextErrors.name = '填写一个室友认识的昵称。';
    if (!/^\d{4,6}$/.test(pin)) nextErrors.pin = 'PIN 需要 4–6 位数字。';
    setFieldErrors(nextErrors);
    setRequestError('');
    if (nextErrors.room || nextErrors.name || nextErrors.pin) {
      const firstError = nextErrors.room || nextErrors.name || nextErrors.pin;
      AccessibilityInfo.announceForAccessibility(firstError!);
      (nextErrors.room ? roomRef : nextErrors.name ? nameRef : pinRef).current?.focus();
      return;
    }
    void enterDorm({
      dormName: creating ? room : undefined,
      dormCode: creating ? '' : room,
      memberName: name,
      pinCode: pin,
      isCreating: creating,
    });
  };

  const changeMode = (next: Mode) => {
    if (busy || submitLock.current) return;
    setMode(next);
    setFieldErrors({});
    setRequestError('');
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, wide && styles.scrollContentWide]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.brand}><Brand /></View>
        <View style={[styles.layout, wide && styles.layoutWide]}>
          {wide && <View style={styles.story}>
            <Text style={styles.storyTitle} accessibilityRole="header">{'一间寝室，\n一起照顾。'}</Text>
            <Text style={styles.storyCopy}>不用每天排表，也不用一个人操心。{ '\n' }脏了投一票，干净了换下一位。</Text>
            <View style={styles.storyRule} />
            <Text style={styles.storyFoot}>苏宿 · 宿舍清洁协作</Text>
          </View>}

          <View style={[styles.form, wide && styles.formWide]}>
            <Text accessibilityRole="header" style={styles.title}>
              {creating ? '有间寝室，一起开始' : '回到你的寝室'}
            </Text>
            <Text style={styles.subtitle}>
              {creating ? '建立清洁轮值，让室友一起分担。' : '输入邀请码和昵称，新室友加入，老室友登录。'}
            </Text>
            {APP_CONFIG.CLOUDBASE_BUSINESS && <Text style={styles.hint}>云端业务内测 · 请创建测试寝室。旧 App 的寝室和打扫记录尚未导入。</Text>}
            {APP_CONFIG.CVM_TEST && <Text style={styles.hint}>CVM 独立测试 · 请创建新的测试寝室。与“苏宿云端体验”分别安装、分别保存记录。</Text>}

            {Boolean(error) && <View style={styles.startupError}>
              <Text style={styles.startupErrorText} accessibilityLiveRegion="polite">{error}</Text>
              <Button label="重试恢复" variant="text" disabled={busy} onPress={async () => {
                try { await retryStartup(); }
                catch (err) { notify('恢复失败', err instanceof Error ? err.message : '请稍后重试。'); }
              }} />
            </View>}

            <View style={styles.tabs}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: !creating, disabled: busy }}
                disabled={busy}
                onPress={() => changeMode('JOIN')}
                style={({ pressed }) => [styles.tab, !creating && styles.activeTab, pressed && styles.pressed]}
              >
                <Text style={[styles.tabLabel, !creating && styles.activeTabLabel]}>加入宿舍</Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: creating, disabled: busy }}
                disabled={busy}
                onPress={() => changeMode('CREATE')}
                style={({ pressed }) => [styles.tab, creating && styles.activeTab, pressed && styles.pressed]}
              >
                <Text style={[styles.tabLabel, creating && styles.activeTabLabel]}>创建宿舍</Text>
              </Pressable>
            </View>

            <View style={styles.field}>
              <Text style={styles.label} nativeID="entry-room-label">{creating ? '宿舍名称' : '宿舍邀请码'}</Text>
              <TextInput
                ref={roomRef}
                nativeID="entry-room"
                accessibilityLabel={creating ? '宿舍名称' : '宿舍邀请码'}
                accessibilityHint={fieldErrors.room}
                style={[styles.input, Boolean(fieldErrors.room) && styles.inputError]}
                placeholder={creating ? '例如：我们 602…' : '例如：60201…'}
                placeholderTextColor={colors.muted}
                value={creating ? dormName : joinCode}
                onChangeText={(value) => updateField('room', value)}
                maxLength={creating ? 100 : 16}
                autoCorrect={false}
                autoCapitalize={creating ? 'none' : 'characters'}
                autoComplete="off"
                editable={!busy}
                returnKeyType="next"
                onSubmitEditing={() => nameRef.current?.focus()}
                blurOnSubmit={false}
              />
              {fieldErrors.room && <Text style={styles.fieldError} accessibilityLiveRegion="polite">{fieldErrors.room}</Text>}
            </View>

            <View style={styles.field}>
              <Text style={styles.label} nativeID="entry-name-label">你的昵称</Text>
              <TextInput
                ref={nameRef}
                nativeID="entry-name"
                accessibilityLabel="你的昵称"
                accessibilityHint={fieldErrors.name}
                style={[styles.input, Boolean(fieldErrors.name) && styles.inputError]}
                placeholder="室友认识的名字…"
                placeholderTextColor={colors.muted}
                value={creating ? leaderName : memberName}
                onChangeText={(value) => updateField('name', value)}
                maxLength={50}
                autoCorrect={false}
                autoCapitalize="none"
                autoComplete="username"
                editable={!busy}
                returnKeyType="next"
                onSubmitEditing={() => pinRef.current?.focus()}
                blurOnSubmit={false}
              />
              {fieldErrors.name && <Text style={styles.fieldError} accessibilityLiveRegion="polite">{fieldErrors.name}</Text>}
            </View>

            <View style={styles.field}>
              <Text style={styles.label} nativeID="entry-pin-label">{creating ? '设置 PIN' : '你的 PIN'}</Text>
              <TextInput
                ref={pinRef}
                nativeID="entry-pin"
                accessibilityLabel={creating ? '设置 PIN' : '你的 PIN'}
                accessibilityHint={fieldErrors.pin || '4–6 位数字，首次设置后，再次进入请使用相同 PIN。'}
                style={[styles.input, Boolean(fieldErrors.pin) && styles.inputError]}
                placeholder="4–6 位数字…"
                placeholderTextColor={colors.muted}
                value={creating ? leaderPin : pinCode}
                onChangeText={(value) => updateField('pin', value)}
                secureTextEntry
                keyboardType="numeric"
                inputMode="numeric"
                maxLength={6}
                autoComplete={creating ? 'new-password' : 'current-password'}
                textContentType={creating ? 'newPassword' : 'password'}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
                returnKeyType="done"
                onSubmitEditing={handleAction}
              />
              <Text style={styles.hint}>首次设置后，再次进入请使用相同的昵称与 PIN。</Text>
              {fieldErrors.pin && <Text style={styles.fieldError} accessibilityLiveRegion="polite">{fieldErrors.pin}</Text>}
            </View>

            {Boolean(requestError) && <View style={styles.requestError}>
              <Text style={styles.fieldError} accessibilityLiveRegion="polite">{requestError}</Text>
              <Text style={styles.hint}>填写的内容已保留，检查后可以重试。</Text>
            </View>}

            <Button
              label={creating ? '创建宿舍' : '进入宿舍'}
              onPress={handleAction}
              loading={submitting}
              disabled={busy}
              icon={<ArrowRight size={17} color={colors.surface} />}
              style={styles.submit}
            />

            {isMockMode && <View style={styles.demo}>
              <Button
                label="体验 602 演示寝室"
                variant="secondary"
                disabled={busy}
                onPress={() => { void enterDorm({ dormCode: '60201', memberName: '老王 (舍长)', pinCode: '1234', isCreating: false }); }}
              />
              <Text style={styles.demoHint}>内置 4 位室友，可切换身份体验完整轮值。</Text>
            </View>}
            <Text style={styles.privacyHint}>
              {isMockMode ? '本机保存 · 重启可恢复 · 设备之间不共享' : '云端协作 · 无需手机号 · 请保管好邀请码与 PIN'}
            </Text>
            <DiagnosticsControl />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.paper },
  scrollContent: { flexGrow: 1, width: '100%', maxWidth: 1200, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 28, paddingBottom: 36 },
  scrollContentWide: { paddingHorizontal: 40, paddingTop: 36 },
  brand: { marginBottom: 36, alignSelf: 'flex-start' },
  layout: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  layoutWide: { maxWidth: 1200, flexDirection: 'row', alignItems: 'center', gap: 64, flex: 1, paddingVertical: 36 },
  story: { flex: 1, paddingBottom: 36 },
  storyTitle: { ...serif(58), lineHeight: 86, letterSpacing: -2 },
  storyCopy: { marginTop: 26, fontSize: 15, lineHeight: 28, color: colors.muted },
  storyRule: { width: 68, height: 1, backgroundColor: colors.line, marginTop: 42 },
  storyFoot: { marginTop: 24, color: colors.muted, fontSize: 12, lineHeight: 20 },
  form: { width: '100%' },
  formWide: { width: 440, flexShrink: 0, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 32 },
  title: { ...serif(31), letterSpacing: -1 },
  subtitle: { fontSize: 13, lineHeight: 23, color: colors.muted, marginTop: 10 },
  tabs: { flexDirection: 'row', gap: 28, borderBottomWidth: 1, borderBottomColor: colors.line, marginTop: 22, marginBottom: 2 },
  tab: { minHeight: 48, paddingHorizontal: 2, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: 'transparent', marginBottom: -1 },
  activeTab: { borderBottomColor: colors.ink },
  tabLabel: { fontSize: 13, lineHeight: 22, color: colors.muted },
  activeTabLabel: { color: colors.ink },
  pressed: { opacity: 0.65 },
  field: { marginTop: 20 },
  label: { fontSize: 13, lineHeight: 22, color: colors.ink, marginBottom: 8 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.control, borderRadius: 8, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: 14, paddingVertical: 12, fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  inputError: { borderColor: colors.danger },
  hint: { fontSize: 12, lineHeight: 20, color: colors.muted, marginTop: 8 },
  fieldError: { fontSize: 12, lineHeight: 21, color: colors.danger, marginTop: 6 },
  requestError: { backgroundColor: colors.dangerSoft, borderRadius: 8, padding: 12, marginTop: 20 },
  startupError: { backgroundColor: colors.dangerSoft, padding: 14, borderRadius: 8, marginTop: 22 },
  startupErrorText: { color: colors.danger, fontSize: 13, lineHeight: 22 },
  submit: { marginTop: 24 },
  demo: { marginTop: 24, paddingTop: 24, borderTopWidth: 1, borderTopColor: colors.line },
  demoHint: { fontSize: 12, lineHeight: 21, textAlign: 'center', color: colors.muted, marginTop: 12 },
  privacyHint: { fontSize: 12, lineHeight: 21, color: colors.muted, textAlign: 'center', marginTop: 22 },
});
