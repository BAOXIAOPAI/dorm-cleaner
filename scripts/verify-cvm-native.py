"""Synthetic Android UI acceptance against the real isolated CVM HTTPS endpoint.
No production dorm code, PIN, token or data is read. Screenshots contain fixtures only.
"""
import json
import os
import pathlib
import re
import subprocess
import time
import ssl
import urllib.request
import sys
import xml.etree.ElementTree as ET

PACKAGE = 'com.dorm.cleaner.cvmtest'
OLD_PACKAGE = 'com.dorm.cleaner.cloudbaseverify'
OUT = pathlib.Path('dist/cvm-apk/native-ui')
OUT.mkdir(parents=True, exist_ok=True)
VERIFY_PUSH = os.environ.get('CVM_VERIFY_PUSH') == '1'


def handle_dialog(nodes):
    texts = {n.get('text', '') for n in nodes}
    action = None
    if '开启后台通知' in texts and '同意并开启' in texts:
        action = '同意并开启' if VERIFY_PUSH else '取消'
    elif texts.intersection({'轮到你打扫了', '有新的清洁投票'}) and '知道了' in texts:
        action = '知道了'
    if not action:
        return False
    node = next(n for n in nodes if n.get('text') == action)
    bounds = list(map(int, re.findall(r'\d+', node.get('bounds', ''))))
    screenshot('known-notification-dialog')
    adb('shell', 'input', 'tap', str((bounds[0]+bounds[2])//2), str((bounds[1]+bounds[3])//2))
    time.sleep(0.5)
    return True


def adb(*args, binary=False):
    return subprocess.check_output(['adb', *args], text=not binary, timeout=30)


def tree():
    adb('shell', 'uiautomator', 'dump', '/sdcard/cvm-window.xml')
    raw = adb('shell', 'cat', '/sdcard/cvm-window.xml')
    return list(ET.fromstring(raw).iter('node'))


def contains(text, timeout=30):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        nodes = tree()
        if handle_dialog(nodes):
            continue
        if any(text in n.get('text', '') or text in n.get('content-desc', '') for n in nodes):
            return nodes
        time.sleep(0.5)
    screenshot('failure')
    # A private test credential must never be dumped to CI logs.
    raise AssertionError('Expected UI marker missing: ' + text)


def tap(text, last=False, scroll=False, prefix=False):
    for attempt in range(6 if scroll else 3):
        nodes = tree()
        if handle_dialog(nodes):
            continue
        matches = [n for n in nodes if n.get('text') == text or n.get('content-desc') == text
                   or prefix and n.get('content-desc', '').startswith(text)]
        if matches:
            node = matches[-1] if last else matches[0]
            bounds = list(map(int, re.findall(r'\d+', node.get('bounds', ''))))
            if len(bounds) == 4 and bounds[2] > bounds[0] and bounds[3] > bounds[1]:
                adb('shell', 'input', 'tap', str((bounds[0]+bounds[2])//2), str((bounds[1]+bounds[3])//2))
                time.sleep(0.5)
                return
        if scroll:
            adb('shell', 'input', 'swipe', '500', '1450', '500', '650', '350')
    raise AssertionError('Cannot tap UI marker: ' + text)


def fill(label, value):
    tap(label, last=True, scroll=True)
    adb('shell', 'input', 'text', value)
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)


def screenshot(name):
    (OUT / (name + '.png')).write_bytes(adb('exec-out', 'screencap', '-p', binary=True))


def start():
    adb('shell', 'am', 'start', '-n', PACKAGE+'/.MainActivity')


def request(path, body, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer '+token
    req = urllib.request.Request('https://192.0.2.10'+path, data=json.dumps(body).encode(), headers=headers)
    context = ssl.create_default_context(cafile='config/cvm-test-ca.pem')
    with urllib.request.urlopen(req, context=context, timeout=15) as response:
        return json.load(response)


def verify_realtime_members():
    # Read only the invitation of the synthetic room just created by this test.
    tap('我的寝室')
    nodes = contains('寝室邀请码')
    codes = [n.get('text') for n in nodes if re.fullmatch(r'[A-Z0-9]{6}', n.get('text', ''))]
    assert len(codes) == 1
    before = time.monotonic()
    for number in [1, 2]:
        token = request('/v1/session', {})['token']
        request('/v1/rpc/join_or_create_dorm', {
            'p_dorm_name': '', 'p_dorm_code': codes[0], 'p_member_name': 'RealtimePeer'+str(number),
            'p_pin': '5839', 'p_is_creating': False,
        }, token)
        # Two separate remote changes under 30s rule out the 60s fallback poll.
        # Do not pull to refresh, navigate or background/foreground the app.
        contains(str(number+1)+' 位室友', 12)
        request('/v1/session/logout', {}, token)
    assert time.monotonic()-before < 30
    screenshot('realtime-two-remote-joins')
    tap('关闭弹窗')
    return codes[0]


def verify_background_push(code, name):
    tap('消息', prefix=True)
    nodes = contains('寝室消息')
    if any(n.get('text') == '开启系统通知' for n in nodes):
        tap('开启系统通知')
    contains('设备已登记', 100)
    screenshot('push-device-registered')
    tap('关闭弹窗')
    # The local operator enables only this exact CI fixture's registered device.
    # No SSH key or administrative credential is placed in GitHub Actions.
    time.sleep(20)
    peer = request('/v1/session', {})['token']
    try:
        identity = request('/v1/rpc/join_or_create_dorm', {
            'p_dorm_name': '', 'p_dorm_code': code, 'p_member_name': 'RealtimePeer1',
            'p_pin': '5839', 'p_is_creating': False,
        }, peer)
        scope = {'p_dorm_id': identity['dorm']['id'], 'p_member_id': identity['member']['id']}
        details = request('/v1/rpc/sync_dorm', scope, peer)['details']
        task = next(t for t in details['tasks'] if t['title'] == 'NativeFloor')
        assert task['status'] == 'CLEAN'
        adb('shell', 'input', 'keyevent', '3')
        time.sleep(2)
        request('/v1/rpc/create_cleaning_poll', {
            'p_dorm_id': identity['dorm']['id'], 'p_task_id': task['id'],
            'p_actor_id': identity['member']['id'], 'p_reason': 'Native background push acceptance',
        }, peer)
        adb('shell', 'cmd', 'statusbar', 'expand-notifications')
        contains('有新的清洁投票', 100)
        screenshot('background-remote-notification')
        # Kill the background activity after receipt, then verify the existing
        # notification opens the correct poll. This does not claim delivery to a force-stopped app.
        adb('shell', 'am', 'kill', PACKAGE)
        tap('有新的清洁投票，打开查看最新状态。')
        contains('NativeFloor的清洁投票', 45)
        contains('赞成', 30)
        screenshot('push-opened-poll')
        tap('关闭弹窗')
        contains(name)
        tap('消息', prefix=True)
        contains('寝室消息')
        tap('关闭系统通知')
        contains('系统通知已关闭', 30)
        screenshot('push-disabled-and-unregistered')
        tap('关闭弹窗')
    finally:
        request('/v1/session/logout', {}, peer)


def main():
    # Both identities must remain installed throughout the test.
    old_before = adb('shell', 'dumpsys', 'package', OLD_PACKAGE)
    assert 'versionCode=4 ' in old_before
    assert PACKAGE in adb('shell', 'pm', 'list', 'packages', PACKAGE)
    start()
    upgrade = '--verify-upgrade' in sys.argv
    if upgrade:
        name = json.loads((OUT/'UPGRADE.json').read_text())['name']
        contains(name, 60)
        screenshot('upgraded-with-session-preserved')
    else:
        contains('CVM 独立测试', 60)
        screenshot('01-independent-login')
        tap('创建宿舍')
        name = 'CVMPhone'+os.environ.get('GITHUB_RUN_ID', str(int(time.time())))+'R'+os.environ.get('GITHUB_RUN_ATTEMPT', '1')
        fill('宿舍名称', name)
        fill('你的昵称', 'PhoneTest')
        fill('设置 PIN', '5839')
        tap('创建宿舍', last=True, scroll=True)
        contains('清洁任务', 40)
        contains(name, 40)
    screenshot('02-https-created-dorm')
    if '--seed-upgrade' in sys.argv:
        (OUT/'UPGRADE.json').write_text(json.dumps({'name': name})+'\n')
        return
    metadata = json.loads(pathlib.Path('dist/cvm-apk/BUILD.json').read_text())
    assert 'versionCode='+str(metadata['versionCode'])+' ' in adb('shell', 'dumpsys', 'package', PACKAGE)
    realtime = metadata['versionCode'] >= 2
    if realtime:
        code = verify_realtime_members()
    tap('排班')
    contains('新建任务')
    tap('新建任务')
    fill('项目名称', 'NativeFloor')
    tap('让PhoneTest参与新任务', scroll=True)
    tap('创建任务', scroll=True)
    contains('管理排班', 40)
    contains('NativeFloor')
    screenshot('03-manual-roster-screen')
    tap('清洁')
    contains('NativeFloor')
    tap('发起投票')
    tap('确认需要打扫', scroll=True)
    contains('待打扫', 40)
    tap('确认完成')
    tap('确认打扫完成', scroll=True)
    contains('目前整洁', 40)
    tap('记录')
    contains('NativeFloor')
    contains('PhoneTest')
    screenshot('04-records-screen')
    # Force-stop relaunch must restore this installation's original identity.
    adb('shell', 'am', 'force-stop', PACKAGE)
    start()
    contains(name, 40)
    screenshot('05-restored-session')
    if VERIFY_PUSH:
        assert realtime, 'Push acceptance requires the new CVM client'
        verify_background_push(code, name)
    old_after = adb('shell', 'dumpsys', 'package', OLD_PACKAGE)
    assert 'versionCode=4 ' in old_after
    assert 'com.dorm.cleaner.cloudbaseverify' in adb('shell', 'pm', 'path', OLD_PACKAGE)
    (OUT/'RESULT.json').write_text(json.dumps({
        'ok': True, 'package': PACKAGE, 'coexistsWith': OLD_PACKAGE,
        'apkCommit': metadata['commit'], 'versionCode': metadata['versionCode'],
        'oldVersionCode': 4, 'realtimeVerified': realtime, 'upgradeVerified': upgrade, 'backgroundPushVerified': VERIFY_PUSH,
        'checks': ['isolated install', 'HTTPS create dorm', 'manual task participants', 'leader poll', 'complete cleaning', 'cleaning records', 'force-stop restore'] + (['two remote joins without refresh'] if realtime else []) + (['background remote notification', 'notification opens poll', 'disable unregisters device'] if VERIFY_PUSH else []),
        'realDeviceDeliveryTested': False,
    }, ensure_ascii=False, indent=2)+'\n')
    print('Native UI acceptance passed; old package versionCode=4 preserved.')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        screenshot('failure')
        raise
