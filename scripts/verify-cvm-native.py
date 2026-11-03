"""Synthetic Android UI acceptance against the real isolated CVM HTTPS endpoint.
No production dorm code, PIN, token or data is read. Screenshots contain fixtures only.
"""
import json
import os
import pathlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PACKAGE = 'com.dorm.cleaner.cvmtest'
OLD_PACKAGE = 'com.dorm.cleaner.cloudbaseverify'
OUT = pathlib.Path('dist/cvm-apk/native-ui')
OUT.mkdir(parents=True, exist_ok=True)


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
        if any(text in n.get('text', '') or text in n.get('content-desc', '') for n in nodes):
            return nodes
        # A real foreground reminder can cover the task that just changed state.
        # Dismiss only this known successful notification, retaining other dialogs.
        if any(n.get('text') == '轮到你打扫了' for n in nodes) and any(n.get('text') == '知道了' for n in nodes):
            screenshot('foreground-cleaning-reminder')
            tap('知道了')
        time.sleep(0.5)
    screenshot('failure')
    # A private test credential must never be dumped to CI logs.
    raise AssertionError('Expected UI marker missing: ' + text)


def tap(text, last=False, scroll=False, prefix=False):
    for attempt in range(5 if scroll else 1):
        nodes = tree()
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


def main():
    # Both identities must remain installed throughout the test.
    old_before = adb('shell', 'dumpsys', 'package', OLD_PACKAGE)
    assert 'versionCode=4 ' in old_before
    assert PACKAGE in adb('shell', 'pm', 'list', 'packages', PACKAGE)
    start()
    contains('CVM 独立测试', 60)
    screenshot('01-independent-login')
    tap('创建宿舍')
    name = 'CVMPhone'+str(int(time.time()))
    fill('宿舍名称', name)
    fill('你的昵称', 'PhoneTest')
    fill('设置 PIN', '5839')
    tap('创建宿舍', last=True, scroll=True)
    contains('清洁任务', 40)
    contains(name, 40)
    screenshot('02-https-created-dorm')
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
    old_after = adb('shell', 'dumpsys', 'package', OLD_PACKAGE)
    assert 'versionCode=4 ' in old_after
    assert 'com.dorm.cleaner.cloudbaseverify' in adb('shell', 'pm', 'path', OLD_PACKAGE)
    (OUT/'RESULT.json').write_text(json.dumps({
        'ok': True, 'package': PACKAGE, 'coexistsWith': OLD_PACKAGE,
        'oldVersionCode': 4, 'checks': ['isolated install', 'HTTPS create dorm', 'manual task participants', 'leader poll', 'complete cleaning', 'cleaning records', 'force-stop restore'],
        'realDeviceDeliveryTested': False,
    }, ensure_ascii=False, indent=2)+'\n')
    print('Native UI acceptance passed; old package versionCode=4 preserved.')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        screenshot('failure')
        raise
