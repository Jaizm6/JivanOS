import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_ID,
  KOTLIN_VERSION,
  REQUIRED_MIN_SDK,
  patchAndroidManifest,
  patchAppBuildGradle,
  patchGradleProperties,
  patchMainActivity,
  patchRootBuildGradle,
  patchVariablesGradle,
} from '../../scripts/android/assemble.mjs';

const TEMPLATE_TAR = path.resolve('node_modules/@capacitor/cli/assets/android-template.tar.gz');

function readTemplate(entryPath: string): string {
  return execFileSync('tar', ['-xOzf', TEMPLATE_TAR, entryPath], { encoding: 'utf8' });
}

describe('scripts/android/assemble.mjs patchers (Capacitor 6.2.4 template fixtures)', () => {
  it('patches AndroidManifest.xml cleanly, idempotently, with explicit exported flags and zero duplicate permissions', () => {
    const template = readTemplate('app/src/main/AndroidManifest.xml');
    const once = patchAndroidManifest(template);
    const twice = patchAndroidManifest(once);

    expect(twice).toBe(once);
    expect(once).toContain('android:allowBackup="false"');
    expect(once).toContain('android:fullBackupContent="false"');
    expect(once).not.toContain('android:allowBackup="true"');
    expect(once).toContain('com.dropbox.core.android.AuthActivity');
    expect(once).toContain('com.jaiz.jivanos.JivanNotificationReceiver');
    expect(once).toContain('com.jaiz.jivanos.JivanReminderBootReceiver');
    expect(once).toContain('android.permission.POST_NOTIFICATIONS');
    expect(once).toContain('android.permission.RECEIVE_BOOT_COMPLETED');

    // Verify zero duplicate <uses-permission> entries
    const permNames = Array.from(
      once.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g),
      (m) => m[1]
    );
    expect(permNames.length).toBeGreaterThan(5);
    expect(new Set(permNames).size).toBe(permNames.length);

    // Verify every component with <intent-filter> has explicit android:exported="true|false"
    const componentRegex = /<(activity|activity-alias|service|receiver)\b([\s\S]*?)<\/\1>/g;
    const components = Array.from(once.matchAll(componentRegex)) as RegExpMatchArray[];
    expect(components.length).toBeGreaterThanOrEqual(4);
    for (const match of components) {
      const tag = match[1];
      const body = match[2];
      if (body.includes('<intent-filter>')) {
        const openTag = body.slice(0, body.indexOf('>'));
        expect(
          /android:exported="(true|false)"/.test(openTag),
          `Expected explicit android:exported on <${tag}> with <intent-filter>`
        ).toBe(true);
      }
    }

    // Verify JivanNotificationReceiver is internal (exported="false")
    const notifBlock = once.slice(
      once.indexOf('com.jaiz.jivanos.JivanNotificationReceiver') - 60,
      once.indexOf('</receiver>', once.indexOf('com.jaiz.jivanos.JivanNotificationReceiver'))
    );
    expect(notifBlock).toContain('android:exported="false"');
  });

  it('throws loudly when AndroidManifest.xml is missing required anchors', () => {
    expect(() => patchAndroidManifest('<manifest></manifest>')).toThrow(/Missing required anchor/);
    expect(() =>
      patchAndroidManifest('<manifest><application></application></manifest>')
    ).toThrow(/Missing required anchor/);
  });

  it('patches root build.gradle with Kotlin plugin classpath idempotently and fails on missing anchor', () => {
    const template = readTemplate('build.gradle');
    const once = patchRootBuildGradle(template);
    const twice = patchRootBuildGradle(once);

    expect(twice).toBe(once);
    expect(once).toContain(`org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_VERSION}`);
    expect(once.match(/kotlin-gradle-plugin/g)?.length).toBe(1);
    expect(() => patchRootBuildGradle('buildscript {}')).toThrow(/Missing required anchor/);
  });

  it('patches app/build.gradle with namespace, applicationId, kotlin-android, JVM 17, lint, testOptions, and deps', () => {
    const template = readTemplate('app/build.gradle');
    const once = patchAppBuildGradle(template);
    const twice = patchAppBuildGradle(once);

    expect(twice).toBe(once);
    expect(once).toContain(`namespace "${APP_ID}"`);
    expect(once).toContain(`applicationId "${APP_ID}"`);
    expect(once).toContain("apply plugin: 'kotlin-android'");
    expect(once).toContain('sourceCompatibility JavaVersion.VERSION_17');
    expect(once).toContain('targetCompatibility JavaVersion.VERSION_17');
    expect(once).toContain('jvmTarget = "17"');
    expect(once).toContain('unitTests.returnDefaultValues = true');
    expect(once).toContain('abortOnError true');
    expect(once).toContain('lintConfig file("lint.xml")');
    expect(once).toContain('com.dropbox.core:dropbox-android-sdk:7.0.0');
    expect(once).toContain('androidx.work:work-runtime:2.9.1');
    expect(once.match(/dropbox-android-sdk/g)?.length).toBe(1);
    expect(() => patchAppBuildGradle('android {}')).toThrow(/Missing required anchor/);
  });

  it('patches variables.gradle to minSdkVersion = 26 idempotently and fails on missing anchor', () => {
    const template = readTemplate('variables.gradle');
    const once = patchVariablesGradle(template);
    const twice = patchVariablesGradle(once);

    expect(twice).toBe(once);
    expect(once).toContain(`minSdkVersion = ${REQUIRED_MIN_SDK}`);
    expect(once).not.toContain('minSdkVersion = 22');
    expect(() => patchVariablesGradle('ext {}')).toThrow(/Missing required anchor/);
  });

  it('patches gradle.properties with Jetifier ignorelist idempotently and fails on missing anchor', () => {
    const template = readTemplate('gradle.properties');
    const once = patchGradleProperties(template);
    const twice = patchGradleProperties(once);

    expect(twice).toBe(once);
    expect(once).toContain('android.jetifier.ignorelist=jackson-core,fastdoubleparser');
    expect(once.match(/android\.jetifier\.ignorelist/g)?.length).toBe(1);
    expect(() => patchGradleProperties('# empty')).toThrow(/Missing required anchor/);
  });

  it('patches MainActivity.java with registerPlugin strictly before super.onCreate idempotently', () => {
    const template = readTemplate('app/src/main/java/com/getcapacitor/myapp/MainActivity.java');
    const once = patchMainActivity(template);
    const twice = patchMainActivity(once);

    expect(twice).toBe(once);
    expect(once).toContain(`package ${APP_ID};`);

    const superIdx = once.indexOf('super.onCreate(savedInstanceState);');
    expect(superIdx).toBeGreaterThan(-1);
    for (const plugin of [
      'JivanGoogleDrivePlugin.class',
      'JivanDropboxPlugin.class',
      'JivanSystemNotificationsPlugin.class',
    ]) {
      const idx = once.indexOf(`registerPlugin(${plugin});`);
      expect(idx, `Expected registerPlugin(${plugin})`).toBeGreaterThan(-1);
      expect(idx, `registerPlugin(${plugin}) must run BEFORE super.onCreate`).toBeLessThan(superIdx);
    }

    expect(() => patchMainActivity('public class Other {}')).toThrow(/Missing required anchor/);
  });

  it('ships complete committed native/android-overlay mirroring generated Android paths', () => {
    const requiredOverlayFiles = [
      'native/android-overlay/app/lint.xml',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/JivanSystemNotificationsPlugin.java',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/JivanNotificationReceiver.java',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/JivanReminderBootReceiver.java',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/ChecklistNotificationHelper.kt',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/ChecklistOutboxLogic.kt',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/ChecklistOutboxStore.kt',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/JivanGoogleDrivePlugin.java',
      'native/android-overlay/app/src/main/java/com/jaiz/jivanos/DropboxSyncProvider.kt',
      'native/android-overlay/app/src/main/res/layout/notif_checklist_collapsed.xml',
      'native/android-overlay/app/src/main/res/layout/notif_checklist_expanded.xml',
      'native/android-overlay/app/src/main/res/values/strings_notif_checklist.xml',
      'native/android-overlay/app/src/main/res/xml/file_paths.xml',
      'native/android-overlay/app/src/test/java/com/jaiz/jivanos/AndroidManifestExportedTest.kt',
      'native/android-overlay/app/src/test/java/com/jaiz/jivanos/ChecklistOutboxLogicTest.kt',
    ];
    for (const rel of requiredOverlayFiles) {
      expect(fs.existsSync(path.resolve(rel)), `Missing overlay file: ${rel}`).toBe(true);
    }
  });
});
